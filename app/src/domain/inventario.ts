import type {
  CodigoBarras, ConteoFisico, ErrorValidacion, IngresoBodega, LineaSku, Maestros, MovimientoProducto, NuevoConteo,
  NuevoTraslado, OrdenCorte, Sku, StockProducto, Traslado, Venta,
} from './types'
import { BODEGAS, PRIMER_CODIGO_BARRAS } from './types'
import { esFecha, num } from './motor'
import { codigoTraslado, parseSku } from './ventas'

/**
 * SKU de inventario según calidad: primera 'PT-SK-10-NG', segunda 'PT-SK-10-NG-2DA'.
 * Si el lote no pasó por tintorería (tono vacío) el SKU queda sin tono: 'PT-SK-10' / 'PT-SK-10-2DA'.
 */
export function skuInventario(categoria: string, refCod: string, talla: string, tono: string, calidad: 'PRIMERA' | 'SEGUNDA'): Sku {
  const partes = [categoria, refCod, talla]
  if (tono) partes.push(tono)
  if (calidad === 'SEGUNDA') partes.push('2DA')
  return partes.join('-')
}

function categoriaDe(orden: OrdenCorte, maestros: Maestros): string {
  return maestros.referencias.find((r) => r.cod === orden.referenciaCod)?.categoria ?? 'PT'
}

/** SKUs (sin repetir) que trae un ingreso a bodega (solo líneas con cantidad > 0, en el orden del ingreso). */
export function skusDeIngreso(ingreso: IngresoBodega, orden: OrdenCorte, maestros: Maestros): Sku[] {
  const cat = categoriaDe(orden, maestros)
  const vistos = new Set<Sku>()
  for (const l of ingreso.lineas ?? []) {
    if (num(l.cantidad) <= 0) continue
    vistos.add(skuInventario(cat, orden.referenciaCod, l.talla, l.tono ?? '', l.calidad))
  }
  return [...vistos]
}

/**
 * Asigna códigos a los SKUs que no tienen: siguiente = max(PRIMER_CODIGO_BARRAS − 1, mayor código numérico existente) + 1.
 * Devuelve SOLO los nuevos (en el orden de `skus`, sin repetir). Puro: el Repo los guarda.
 */
export function nuevosCodigosBarras(skus: Sku[], existentes: CodigoBarras[], ahora: string): CodigoBarras[] {
  const conCodigo = new Set(existentes.map((c) => c.sku))
  let ultimo = PRIMER_CODIGO_BARRAS - 1
  for (const c of existentes) {
    if (/^\d+$/.test(c.codigo ?? '')) ultimo = Math.max(ultimo, Number(c.codigo))
  }
  const nuevos: CodigoBarras[] = []
  for (const sku of skus) {
    if (!sku || conCodigo.has(sku)) continue
    conCodigo.add(sku)
    ultimo++
    nuevos.push({ sku, codigo: String(ultimo), creadoEn: ahora })
  }
  return nuevos
}

/**
 * Stock de producto terminado por SKU y bodega. Sin filas en 0 (sí puede haber negativas: vendido sin stock).
 *   ingresos a bodega + Σ movimientos (inventario inicial, ajustes, traslados, con su signo)
 *   − lo que llevan las ventas vigentes + lo devuelto que `reingresa`.
 * Orden: referencia, talla (como en la referencia), tono, primera antes que segunda, bodega (como en BODEGAS).
 * Ingresos de órdenes que no aparecen en `ordenes` se ignoran. `ventas` y `movimientos` son opcionales.
 */
export function stockProducto(
  ingresos: IngresoBodega[],
  ordenes: OrdenCorte[],
  maestros: Maestros,
  codigos: CodigoBarras[],
  ventas?: Venta[],
  movimientos?: MovimientoProducto[],
): StockProducto[] {
  const porId = new Map(ordenes.map((o) => [o.id, o]))
  const codigoDe = new Map(codigos.map((c) => [c.sku, c.codigo]))
  const filas = new Map<string, StockProducto>()
  const agregar = (p: Omit<LineaSku, 'cantidad'>, bodega: string, q: number) => {
    if (q === 0) return
    const k = `${p.sku}#${bodega}`
    const f = filas.get(k)
    if (f) f.cantidad += q
    else {
      const fila: StockProducto = {
        sku: p.sku, referenciaCod: p.referenciaCod, talla: p.talla, tono: p.tono ?? '',
        calidad: p.calidad === 'SEGUNDA' ? 'SEGUNDA' : 'PRIMERA', bodega, cantidad: q,
      }
      const codigo = codigoDe.get(p.sku)
      if (codigo) fila.codigoBarras = codigo
      filas.set(k, fila)
    }
  }
  for (const ing of ingresos) {
    const orden = porId.get(ing.ordenCorteId)
    if (!orden) continue
    const cat = categoriaDe(orden, maestros)
    for (const l of ing.lineas ?? []) {
      const tono = l.tono ?? ''
      const calidad = l.calidad === 'SEGUNDA' ? 'SEGUNDA' : 'PRIMERA'
      const sku = skuInventario(cat, orden.referenciaCod, l.talla, tono, calidad)
      agregar({ sku, referenciaCod: orden.referenciaCod, talla: l.talla, tono, calidad }, ing.bodega, num(l.cantidad))
    }
  }
  for (const v of ventas ?? []) {
    if (v.anulada) continue
    for (const l of v.lineas ?? []) {
      const q = num(l.cantidad)
      if (q > 0) agregar(l, v.bodega, -q)
      else if (q < 0 && l.reingresa) agregar(l, v.bodega, -q)
    }
  }
  for (const m of movimientos ?? []) agregar(m, m.bodega, num(m.cantidad))

  const idxTalla = (f: StockProducto) => {
    const i = maestros.referencias.find((r) => r.cod === f.referenciaCod)?.tallas.indexOf(f.talla) ?? -1
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  return [...filas.values()]
    .filter((f) => f.cantidad !== 0)
    .sort(
      (a, b) =>
        a.referenciaCod.localeCompare(b.referenciaCod) ||
        idxTalla(a) - idxTalla(b) ||
        a.talla.localeCompare(b.talla) ||
        a.tono.localeCompare(b.tono) ||
        Number(a.calidad === 'SEGUNDA') - Number(b.calidad === 'SEGUNDA') ||
        idxBodega(a.bodega) - idxBodega(b.bodega) ||
        a.bodega.localeCompare(b.bodega),
    )
}

function idxBodega(b: string): number {
  const i = BODEGAS.findIndex((x) => x.id === b)
  return i < 0 ? Number.MAX_SAFE_INTEGER : i
}

const nombreBodega = (b: string) => BODEGAS.find((x) => x.id === b)?.nombre ?? b
const esEntero = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)

// ---------- v4: traslados y conteos ----------

/** Prendas en camino: por traslado EN_CAMINO, sus líneas (para mostrar 'En camino a Puesto 1'). Orden: fecha, código. */
export function enTransito(traslados: Traslado[]): { trasladoId: string; codigo: string; origen: string; destino: string; prendas: number }[] {
  return traslados
    .filter((t) => t.estado === 'EN_CAMINO')
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.codigo.localeCompare(b.codigo))
    .map((t) => ({
      trasladoId: t.id, codigo: t.codigo, origen: t.origen, destino: t.destino,
      prendas: (t.lineas ?? []).reduce((s, l) => s + num(l.cantidad), 0),
    }))
}

/** true si el campo de un ErrorValidacion es solo un aviso (no bloquea): 'aviso:<sku>'. */
export function esAviso(e: ErrorValidacion): boolean {
  return e.campo.startsWith('aviso:')
}

/** Revisa que una línea con SKU cuadre con el catálogo. */
function revisarLineaSku(l: Omit<LineaSku, 'cantidad'>, maestros: Maestros): string | null {
  const p = parseSku(l.sku, maestros)
  if (!p) return `El código ${l.sku || '(vacío)'} no es una prenda del catálogo.`
  if (p.referenciaCod !== l.referenciaCod || p.talla !== l.talla || p.tono !== (l.tono ?? '') || p.calidad !== l.calidad) {
    return `Los datos de la línea no cuadran con el código ${l.sku}.`
  }
  return null
}

/** Traslado: caja activa, origen ≠ destino, ambos en BODEGAS, líneas con SKU válido y cantidad entera > 0, sin repetir SKU. Stock insuficiente en origen = aviso con campo 'aviso:<sku>' (no bloquea). */
export function validarTraslado(t: NuevoTraslado, maestros: Maestros, stock: StockProducto[]): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!t.id) err('id', 'El traslado no tiene identificador: vuelve a intentarlo.')
  const caja = (maestros.cajas ?? []).find((c) => c.prefijo === t.cajaPrefijo)
  if (!t.cajaPrefijo) err('cajaPrefijo', 'Este celular no está registrado como caja.')
  else if (!caja) err('cajaPrefijo', `La caja ${t.cajaPrefijo} no está registrada.`)
  else {
    if (!caja.activo) err('cajaPrefijo', `La caja ${caja.prefijo} está desactivada.`)
    if (!esEntero(t.consecutivo) || t.consecutivo < 1) err('consecutivo', 'El consecutivo del traslado no es válido.')
    else if (t.codigo !== codigoTraslado(caja.prefijo, t.consecutivo)) {
      err('codigo', `El código del traslado debería ser ${codigoTraslado(caja.prefijo, t.consecutivo)}.`)
    }
  }
  if (!esFecha(t.fecha)) err('fecha', 'La fecha del traslado no es válida (AAAA-MM-DD).')
  const okOrigen = BODEGAS.some((b) => b.id === t.origen)
  const okDestino = BODEGAS.some((b) => b.id === t.destino)
  if (!okOrigen) err('origen', 'Escoge de dónde sale la mercancía.')
  if (!okDestino) err('destino', 'Escoge para dónde va la mercancía.')
  if (okOrigen && okDestino && t.origen === t.destino) err('destino', 'El origen y el destino no pueden ser el mismo sitio.')
  if (!t.enviadoPor?.trim()) err('enviadoPor', 'Falta quién envía.')
  const lineas = t.lineas ?? []
  if (lineas.length === 0) err('lineas', 'El traslado no tiene prendas.')
  const vistos = new Set<string>()
  lineas.forEach((l, i) => {
    const campo = `lineas.${i}`
    const malo = revisarLineaSku(l, maestros)
    if (malo) err(campo, malo)
    if (!esEntero(l.cantidad) || l.cantidad <= 0) err(campo, `La cantidad de ${l.sku} debe ser un número entero mayor que 0.`)
    if (vistos.has(l.sku)) err(campo, `${l.sku} está repetido: deja una sola línea con el total.`)
    vistos.add(l.sku)
  })
  if (okOrigen) {
    for (const l of lineas) {
      if (!esEntero(l.cantidad) || l.cantidad <= 0) continue
      const hay = stock.filter((s) => s.sku === l.sku && s.bodega === t.origen).reduce((s, f) => s + f.cantidad, 0)
      if (l.cantidad > hay) {
        err(`aviso:${l.sku}`, `En ${nombreBodega(t.origen)} el sistema ve ${Math.max(0, hay)} de ${l.sku} y se mandan ${l.cantidad}.`)
      }
    }
  }
  return errores
}

/** Recepción: traslado EN_CAMINO, cantidades enteras ≥ 0, cada SKU recibido estaba en el traslado y no llega más de lo enviado. */
export function validarRecepcion(t: Traslado, recibido: LineaSku[]): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (t.estado !== 'EN_CAMINO') err('estado', `El traslado ${t.codigo} ya se recibió.`)
  const enviado = new Map<string, number>()
  for (const l of t.lineas ?? []) enviado.set(l.sku, (enviado.get(l.sku) ?? 0) + num(l.cantidad))
  const llega = new Map<string, number>()
  ;(recibido ?? []).forEach((l, i) => {
    const campo = `recibido.${i}`
    if (!esEntero(l.cantidad) || l.cantidad < 0) err(campo, `La cantidad recibida de ${l.sku} debe ser un número entero de 0 o más.`)
    if (!enviado.has(l.sku)) err(campo, `${l.sku} no venía en el traslado ${t.codigo}.`)
    llega.set(l.sku, (llega.get(l.sku) ?? 0) + num(l.cantidad))
  })
  for (const [sku, q] of llega) {
    const env = enviado.get(sku)
    if (env !== undefined && q > env) err(`recibido.${sku}`, `De ${sku} se enviaron ${env} y se están recibiendo ${q}.`)
  }
  return errores
}

/** Diferencias de un traslado recibido: por SKU enviado − recibido (> 0). Si sigue en camino: []. */
export function diferenciasTraslado(t: Traslado): LineaSku[] {
  if (t.estado !== 'RECIBIDO') return []
  const llega = new Map<string, number>()
  for (const l of t.recibido ?? []) llega.set(l.sku, (llega.get(l.sku) ?? 0) + num(l.cantidad))
  const porSku = new Map<string, LineaSku>()
  for (const l of t.lineas ?? []) {
    const f = porSku.get(l.sku)
    if (f) f.cantidad += num(l.cantidad)
    else porSku.set(l.sku, { sku: l.sku, referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono, calidad: l.calidad, cantidad: num(l.cantidad) })
  }
  const res: LineaSku[] = []
  for (const l of porSku.values()) {
    const falta = l.cantidad - (llega.get(l.sku) ?? 0)
    if (falta > 0) res.push({ ...l, cantidad: falta })
  }
  return res
}

const ORDEN_LETRAS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']
function rangoTalla(t: string): number {
  if (/^\d+$/.test(t)) return Number(t)
  const i = ORDEN_LETRAS.indexOf(t.toUpperCase())
  return i < 0 ? 10_000 : 1_000 + i
}

/**
 * Arma las líneas del conteo: por cada SKU contado y (si `referencias` vacío: TODO lo que el sistema tiene en ese sitio;
 * si no: lo del sistema de esas referencias) una línea con sistema y contado (lo no contado = 0).
 * Un SKU escaneado varias veces se suma. Orden: referencia, talla, tono, primera antes que segunda.
 */
export function lineasConteo(bodega: string, contado: LineaSku[], stock: StockProducto[], referencias?: string[]): ConteoFisico['lineas'] {
  type Linea = ConteoFisico['lineas'][number]
  const filtro = referencias && referencias.length ? new Set(referencias) : null
  const sistemaDe = new Map<string, number>()
  for (const s of stock) if (s.bodega === bodega) sistemaDe.set(s.sku, (sistemaDe.get(s.sku) ?? 0) + s.cantidad)
  const lineas = new Map<string, Linea>()
  for (const s of stock) {
    if (s.bodega !== bodega || (filtro && !filtro.has(s.referenciaCod)) || lineas.has(s.sku)) continue
    lineas.set(s.sku, {
      sku: s.sku, referenciaCod: s.referenciaCod, talla: s.talla, tono: s.tono, calidad: s.calidad,
      sistema: sistemaDe.get(s.sku) ?? 0, contado: 0,
    })
  }
  for (const c of contado ?? []) {
    const f = lineas.get(c.sku)
    if (f) f.contado += num(c.cantidad)
    else {
      lineas.set(c.sku, {
        sku: c.sku, referenciaCod: c.referenciaCod, talla: c.talla, tono: c.tono, calidad: c.calidad,
        sistema: sistemaDe.get(c.sku) ?? 0, contado: num(c.cantidad),
      })
    }
  }
  return [...lineas.values()].sort(
    (a, b) =>
      a.referenciaCod.localeCompare(b.referenciaCod) ||
      rangoTalla(a.talla) - rangoTalla(b.talla) ||
      a.talla.localeCompare(b.talla) ||
      a.tono.localeCompare(b.tono) ||
      Number(a.calidad === 'SEGUNDA') - Number(b.calidad === 'SEGUNDA'),
  )
}

/**
 * Conteo: sitio de BODEGAS, fecha, quién contó, al menos una línea, SKU válido sin repetir, sistema entero y
 * contado entero ≥ 0, referencias del filtro que existan.
 */
export function validarConteo(c: NuevoConteo, maestros: Maestros): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!c.id) err('id', 'El conteo no tiene identificador: vuelve a intentarlo.')
  if (!BODEGAS.some((b) => b.id === c.bodega)) err('bodega', 'Escoge el sitio que se contó.')
  if (!esFecha(c.fecha)) err('fecha', 'La fecha del conteo no es válida (AAAA-MM-DD).')
  if (!c.registradoPor?.trim()) err('registradoPor', 'Falta quién hizo el conteo.')
  for (const r of c.referencias ?? []) {
    if (!maestros.referencias.some((x) => x.cod === r)) err('referencias', `La referencia ${r} no existe en el catálogo.`)
  }
  const lineas = c.lineas ?? []
  if (lineas.length === 0) err('lineas', 'El conteo no tiene prendas.')
  const vistos = new Set<string>()
  lineas.forEach((l, i) => {
    const campo = `lineas.${i}`
    const malo = revisarLineaSku(l, maestros)
    if (malo) err(campo, malo)
    if (!esEntero(l.contado) || l.contado < 0) err(campo, `Lo contado de ${l.sku} debe ser un número entero de 0 o más.`)
    if (!esEntero(l.sistema)) err(campo, `Lo del sistema de ${l.sku} no es válido.`)
    if (vistos.has(l.sku)) err(campo, `${l.sku} está repetido en el conteo.`)
    vistos.add(l.sku)
  })
  return errores
}

/** Movimientos que deja un conteo (uno por línea con diferencia). Sin id/creadoEn: los pone el Repo. */
export function movimientosDeConteo(c: NuevoConteo): Omit<MovimientoProducto, 'id' | 'creadoEn'>[] {
  const tipo = c.inicial ? 'INVENTARIO_INICIAL' : 'AJUSTE'
  const res: Omit<MovimientoProducto, 'id' | 'creadoEn'>[] = []
  for (const l of c.lineas ?? []) {
    const dif = num(l.contado) - num(l.sistema)
    if (dif === 0) continue
    res.push({
      sku: l.sku, referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono, calidad: l.calidad, cantidad: dif,
      fecha: c.fecha, tipo, bodega: c.bodega, conteoId: c.id, registradoPor: c.registradoPor,
    })
  }
  return res
}
