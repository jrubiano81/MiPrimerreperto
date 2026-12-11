import type { Curva, Fecha, Maestros, MovimientoMaterial, OrdenCorte, Proceso, Remision, RolloTela, StockMaterial } from './types'
import { cuentasDeOrden, esFecha, num, sumaCurva, totalConteo } from './motor'
import { insumosDeOrden, techo } from './ficha'

/** Quita el ruido de coma flotante en saldos (50,3 − 12,1 = 38,2 y no 38,199999…). */
const limpio = (n: number) => Math.round(n * 1000) / 1000

/** Saldo de cada rollo (suma de movimientos con su rolloId). Map rolloId → metros. */
export function saldoRollos(rollos: RolloTela[], movimientos: MovimientoMaterial[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rollos) m.set(r.id, 0)
  for (const mov of movimientos) {
    if (!mov.rolloId) continue
    m.set(mov.rolloId, (m.get(mov.rolloId) ?? 0) + num(mov.cantidad))
  }
  for (const [k, v] of m) m.set(k, limpio(v))
  return m
}

/** Promedio del ancho de los rollos de la tela con saldo > 0, ponderado por saldo. undefined si no hay rollos con saldo. */
export function anchoPromedio(telaId: string, rollos: RolloTela[], movimientos: MovimientoMaterial[]): number | undefined {
  const saldos = saldoRollos(rollos, movimientos)
  let metros = 0
  let suma = 0
  for (const r of rollos) {
    if (r.telaId !== telaId) continue
    const s = saldos.get(r.id) ?? 0
    if (s <= 0 || !(num(r.anchoM) > 0)) continue
    metros += s
    suma += s * r.anchoM
  }
  return metros > 0 ? Math.round((suma / metros) * 10000) / 10000 : undefined
}

/**
 * Stock de TODAS las telas e insumos activos (aunque estén en 0).
 * - saldo: suma de movimientos del material.
 * - comprometido (solo insumos): de órdenes no anuladas, Σ insumosRequeridos − lo ya entregado (ENTREGA_TALLER de esa
 *   orden y ese insumo), nunca negativo. Telas: comprometido 0.
 * - valor: saldo × (costoUnitario del insumo | precioMetro de la tela), mínimo 0.
 * - bajoMinimo: si tiene mínimo y disponible < mínimo.
 * Orden: primero las telas y luego los insumos, como están en los maestros.
 */
export function stockMateriales(
  maestros: Maestros,
  rollos: RolloTela[],
  movimientos: MovimientoMaterial[],
  ordenes: OrdenCorte[],
): StockMaterial[] {
  const saldo = new Map<string, number>() // 'TELA|id' / 'INSUMO|id'
  for (const mov of movimientos) {
    const k = `${mov.material}|${mov.materialId}`
    saldo.set(k, (saldo.get(k) ?? 0) + num(mov.cantidad))
  }
  const saldos = saldoRollos(rollos, movimientos)

  // Comprometido por insumo: lo que piden las órdenes vigentes menos lo que ya se les entregó.
  const comprometido = new Map<string, number>()
  for (const o of ordenes) {
    if (o.anulada || !o.insumosRequeridos?.length) continue
    const entregado = new Map<string, number>()
    for (const mov of movimientos) {
      if (mov.tipo !== 'ENTREGA_TALLER' || mov.material !== 'INSUMO' || mov.ordenCorteId !== o.id) continue
      entregado.set(mov.materialId, (entregado.get(mov.materialId) ?? 0) - num(mov.cantidad))
    }
    const requerido = new Map<string, number>()
    for (const req of o.insumosRequeridos) requerido.set(req.insumoId, (requerido.get(req.insumoId) ?? 0) + num(req.cantidad))
    for (const [id, q] of requerido) {
      const pendiente = Math.max(0, q - (entregado.get(id) ?? 0))
      if (pendiente > 0) comprometido.set(id, (comprometido.get(id) ?? 0) + pendiente)
    }
  }

  const filas: StockMaterial[] = []
  for (const t of maestros.telas) {
    if (!t.activo) continue
    const s = limpio(saldo.get(`TELA|${t.id}`) ?? 0)
    const rollosConSaldo = rollos.filter((r) => r.telaId === t.id && (saldos.get(r.id) ?? 0) > 0).length
    filas.push({
      material: 'TELA',
      materialId: t.id,
      nombre: t.nombre,
      unidad: 'm',
      saldo: s,
      comprometido: 0,
      disponible: s,
      stockMinimo: t.stockMinimoM,
      bajoMinimo: t.stockMinimoM !== undefined && s < t.stockMinimoM,
      anchoPromedioM: anchoPromedio(t.id, rollos, movimientos),
      rollosConSaldo,
      valor: Math.max(0, Math.round(s * num(t.precioMetro))),
    })
  }
  for (const i of maestros.insumos ?? []) {
    if (!i.activo) continue
    const s = limpio(saldo.get(`INSUMO|${i.id}`) ?? 0)
    const c = limpio(comprometido.get(i.id) ?? 0)
    const disponible = limpio(s - c)
    filas.push({
      material: 'INSUMO',
      materialId: i.id,
      nombre: i.nombre,
      unidad: i.unidad,
      saldo: s,
      comprometido: c,
      disponible,
      stockMinimo: i.stockMinimo,
      bajoMinimo: i.stockMinimo !== undefined && disponible < i.stockMinimo,
      valor: Math.max(0, Math.round(s * num(i.costoUnitario))),
    })
  }
  return filas
}

/** Siguiente código de rollo: 'R0001', 'R0002'… (4 dígitos, sigue R10000 después de R9999). */
export function siguienteCodigoRollo(rollos: RolloTela[]): string {
  let max = 0
  for (const r of rollos) {
    const m = /^R(\d+)$/.exec(r.codigo ?? '')
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `R${String(max + 1).padStart(4, '0')}`
}

/**
 * Piezas de la orden que todavía no se han enviado a `proceso` y que algún día le llegarán:
 * lo cortado − faltantes de los procesos anteriores de la ruta − lo ya enviado a ese proceso.
 */
export function piezasPorEnviar(orden: OrdenCorte, proceso: Proceso, remisiones: Remision[]): number {
  const { cuentas } = cuentasDeOrden(orden, remisiones)
  const i = orden.ruta.indexOf(proceso)
  let faltanteAntes = 0
  let enviado = 0
  for (const c of cuentas) {
    const j = orden.ruta.indexOf(c.proceso)
    if (i >= 0 && j >= 0 && j < i) faltanteAntes += totalConteo(c.faltante)
    if (c.proceso === proceso) enviado += totalConteo(c.enviado)
  }
  return Math.max(0, sumaCurva(orden.curva) - faltanteAntes - enviado)
}

/**
 * Insumos que la UI debe proponer en el ENVIO a un proceso: lo requerido por la orden para ese proceso
 * (insumosRequeridos con seEntregaEn === proceso) menos lo ya entregado en envíos anteriores de esa orden,
 * proporcional a las piezas que se envían ahora: pendiente × (piezasEnvio / piezasPendientesDeEnviar), redondeado arriba,
 * sin pasarse del pendiente. Si no hay insumosRequeridos devuelve [].
 *
 * - "Ya entregado" = Σ insumos con ese insumoId en los ENVIOS de la orden (cualquier proceso).
 * - piezasPendientesDeEnviar = `piezasPorEnviar` (cortado − faltantes de pasos anteriores − ya enviado al proceso).
 *   Si se envía todo lo pendiente (o más), se propone todo el pendiente de insumos.
 * - Solo devuelve insumos con cantidad > 0, en el orden de insumosRequeridos.
 *
 * `curvaEnvio` (opcional, recomendado): las piezas por talla que se envían ahora. Si viene, en vez del reparto
 * proporcional se calcula por talla con la ficha de la referencia (insumosDeOrden con esa curva y la tela de la orden,
 * solo los que se entregan en `proceso`), limitado a lo pendiente de la orden por insumo (requerido − ya entregado).
 * Así, si la talla 06 va en 0, no se proponen cremalleras de 12 cm para ella. En ese modo `piezasEnvio` no se usa.
 */
export function insumosParaEnvio(
  orden: OrdenCorte,
  proceso: 'CONFECCION' | 'GARRA' | 'ACABADO',
  piezasEnvio: number,
  remisiones: Remision[],
  maestros: Maestros,
  curvaEnvio?: Curva,
): { insumoId: string; nombre: string; cantidad: number }[] {
  const reqs = (orden.insumosRequeridos ?? []).filter((r) => r.seEntregaEn === proceso)
  if (reqs.length === 0) return []
  const envio = Math.max(0, num(piezasEnvio))
  if (!curvaEnvio && envio === 0) return []

  const propias = remisiones.filter((r) => r.ordenCorteId === orden.id)
  const entregado = new Map<string, number>()
  for (const r of propias) {
    if (r.tipo !== 'ENVIO') continue
    for (const ins of r.insumos ?? []) {
      if (ins.insumoId) entregado.set(ins.insumoId, (entregado.get(ins.insumoId) ?? 0) + num(ins.cantidad))
    }
  }
  const requerido = new Map<string, number>()
  for (const r of reqs) requerido.set(r.insumoId, (requerido.get(r.insumoId) ?? 0) + num(r.cantidad))
  const nombreDe = (id: string) => (maestros.insumos ?? []).find((i) => i.id === id)?.nombre ?? id

  if (curvaEnvio) {
    const ref = maestros.referencias.find((r) => r.cod === orden.referenciaCod)
    if (!ref) return []
    const porTalla = new Map<string, number>()
    for (const r of insumosDeOrden(ref, curvaEnvio, orden.telaId, maestros)) {
      if (r.seEntregaEn === proceso) porTalla.set(r.insumoId, (porTalla.get(r.insumoId) ?? 0) + r.cantidad)
    }
    const res: { insumoId: string; nombre: string; cantidad: number }[] = []
    for (const [insumoId, q] of requerido) {
      const pendiente = Math.max(0, q - (entregado.get(insumoId) ?? 0))
      const cantidad = Math.min(pendiente, porTalla.get(insumoId) ?? 0)
      if (cantidad > 0) res.push({ insumoId, nombre: nombreDe(insumoId), cantidad })
    }
    return res
  }

  const porEnviar = piezasPorEnviar(orden, proceso, propias)

  const res: { insumoId: string; nombre: string; cantidad: number }[] = []
  for (const [insumoId, q] of requerido) {
    const pendiente = Math.max(0, q - (entregado.get(insumoId) ?? 0))
    if (pendiente === 0) continue
    const cantidad = porEnviar <= 0 || envio >= porEnviar ? pendiente : Math.min(pendiente, techo((pendiente * envio) / porEnviar))
    if (cantidad <= 0) continue
    res.push({ insumoId, nombre: nombreDe(insumoId), cantidad })
  }
  return res
}

const TIPOS_MOV: readonly MovimientoMaterial['tipo'][] = ['ENTRADA', 'CONSUMO_CORTE', 'ENTREGA_TALLER', 'DEVOLUCION', 'AJUSTE']

/**
 * Validación de un movimiento manual (ENTRADA/DEVOLUCION positivos, AJUSTE ≠ 0, material existe, fecha válida).
 * Además: CONSUMO_CORTE y ENTREGA_TALLER son salidas (negativos); la tela se mueve por rollo (rolloId obligatorio
 * y del mismo tipo de tela); los insumos no llevan rollo; insumos en unidades ('und') van en números enteros.
 * No revisa que alcance el stock: la falta de stock avisa pero no bloquea.
 */
export function validarMovimientoMaterial(
  input: { fecha: Fecha; tipo: MovimientoMaterial['tipo']; material: 'TELA' | 'INSUMO'; materialId: string; cantidad: number; rolloId?: string },
  maestros: Maestros,
  rollos: RolloTela[],
): { campo: string; mensaje: string }[] {
  const errores: { campo: string; mensaje: string }[] = []
  const err = (campo: string, mensaje: string) => errores.push({ campo, mensaje })

  if (!esFecha(input.fecha)) err('fecha', 'Escribe una fecha válida para el movimiento (AAAA-MM-DD).')
  if (!TIPOS_MOV.includes(input.tipo)) err('tipo', 'Elige el tipo de movimiento (entrada, devolución, ajuste…).')

  let nombre = 'El material'
  let unidad = ''
  if (input.material !== 'TELA' && input.material !== 'INSUMO') err('material', 'Indica si el movimiento es de TELA o de INSUMO.')
  else if (!input.materialId) err('materialId', input.material === 'TELA' ? 'Elige la tela.' : 'Elige el insumo.')
  else if (input.material === 'TELA') {
    const tela = maestros.telas.find((t) => t.id === input.materialId)
    if (!tela) err('materialId', 'La tela elegida no existe en los maestros.')
    else {
      nombre = tela.nombre
      unidad = 'm'
    }
  } else {
    const insumo = (maestros.insumos ?? []).find((i) => i.id === input.materialId)
    if (!insumo) err('materialId', 'El insumo elegido no existe en los maestros.')
    else {
      nombre = insumo.nombre
      unidad = insumo.unidad
    }
  }

  const q = input.cantidad
  if (typeof q !== 'number' || !Number.isFinite(q)) err('cantidad', `${nombre}: la cantidad debe ser un número.`)
  else {
    if ((input.tipo === 'ENTRADA' || input.tipo === 'DEVOLUCION') && q <= 0) {
      err('cantidad', `${nombre}: en una ${input.tipo === 'ENTRADA' ? 'entrada' : 'devolución'} la cantidad debe ser mayor que 0.`)
    }
    if (input.tipo === 'AJUSTE' && q === 0) err('cantidad', `${nombre}: un ajuste de 0 no cambia nada; escribe cuánto sobra (+) o falta (−).`)
    if ((input.tipo === 'CONSUMO_CORTE' || input.tipo === 'ENTREGA_TALLER') && q >= 0) {
      err('cantidad', `${nombre}: un consumo o una entrega al taller es una salida: la cantidad va en negativo.`)
    }
    if (input.material === 'INSUMO' && unidad === 'und' && !Number.isInteger(q)) {
      err('cantidad', `${nombre}: se cuenta por unidades, la cantidad debe ser un número entero.`)
    }
  }

  if (input.material === 'TELA') {
    if (!input.rolloId) err('rolloId', 'Elige el rollo: la tela se maneja por rollo.')
    else {
      const rollo = rollos.find((r) => r.id === input.rolloId)
      if (!rollo) err('rolloId', 'El rollo elegido no existe.')
      else if (input.materialId && rollo.telaId !== input.materialId) {
        err('rolloId', `El rollo ${rollo.codigo} no es de ${nombre}.`)
      }
    }
  } else if (input.material === 'INSUMO' && input.rolloId) {
    err('rolloId', 'Los insumos no llevan rollo: el rollo es solo para telas.')
  }
  return errores
}
