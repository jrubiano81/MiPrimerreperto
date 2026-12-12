/**
 * Producto terminado (v4) sin React: stock con ventas y traslados, lectura de códigos, kardex de un SKU,
 * recepción de traslados, remisión para WhatsApp y avance del conteo guardado en el navegador.
 */
import { enTransito, lineasConteo, skuInventario, stockProducto } from '../../domain/inventario'
import { parseSku, siguienteCodigoTraslado } from '../../domain/ventas'
import type {
  CodigoBarras, ConteoFisico, IngresoBodega, LineaSku, Maestros, MovimientoProducto, OrdenCorte, Sku, StockProducto,
  Traslado, Venta,
} from '../../domain/types'
import { fecha, nombreBodega, NOMBRE_MOV_PRODUCTO, num } from '../format'

export type Prenda = Omit<LineaSku, 'cantidad'>

// ---------------------------------------------------------------- Stock

interface FuentesStock {
  ingresos: IngresoBodega[]
  ordenes: OrdenCorte[]
  maestros: Maestros
  codigos: CodigoBarras[]
  ventas: Venta[]
  movProducto: MovimientoProducto[]
}

/**
 * stockProducto(ingresos, ordenes, maestros, codigos, ventas, movProducto). Se llama con una firma suelta porque
 * el dominio agrega los dos últimos parámetros en paralelo; cuando estén, este puente se puede quitar.
 */
export function calcularStock(d: FuentesStock): StockProducto[] {
  const fn = stockProducto as unknown as (...a: unknown[]) => StockProducto[]
  return fn(d.ingresos, d.ordenes, d.maestros, d.codigos, d.ventas, d.movProducto)
}

/** Stock de un sitio: SKU → cantidad. */
export function stockDe(stock: StockProducto[], bodega: string): Map<Sku, number> {
  const m = new Map<Sku, number>()
  for (const f of stock) if (f.bodega === bodega) m.set(f.sku, (m.get(f.sku) ?? 0) + f.cantidad)
  return m
}

/** Prendas por sitio (todas las calidades). */
export function totalesPorSitio(stock: StockProducto[]): Map<string, { primera: number; segunda: number }> {
  const m = new Map<string, { primera: number; segunda: number }>()
  for (const f of stock) {
    const t = m.get(f.bodega) ?? { primera: 0, segunda: 0 }
    if (f.calidad === 'SEGUNDA') t.segunda += f.cantidad
    else t.primera += f.cantidad
    m.set(f.bodega, t)
  }
  return m
}

/** Prendas en camino por traslado (usa domain; si aún no está, las cuenta aquí). */
export function enCamino(traslados: Traslado[]): ReturnType<typeof enTransito> {
  try {
    return enTransito(traslados)
  } catch {
    return traslados
      .filter((t) => t.estado === 'EN_CAMINO')
      .map((t) => ({
        trasladoId: t.id, codigo: t.codigo, origen: t.origen, destino: t.destino,
        prendas: t.lineas.reduce((a, l) => a + l.cantidad, 0),
      }))
  }
}

// ---------------------------------------------------------------- Lectura de códigos

/**
 * Lo que leyó el lector o escribió la persona → prenda. Acepta el número del código de barras (770…),
 * el SKU ('PT-SK-10-NG', '-2DA') en mayúsculas o minúsculas. null si no se reconoce.
 */
export function resolverCodigo(texto: string, codigos: CodigoBarras[], maestros: Maestros, stock: StockProducto[]): Prenda | null {
  const t = texto.trim()
  if (!t) return null
  const porCodigo = codigos.find((c) => c.codigo === t)
  const sku = (porCodigo?.sku ?? t).toUpperCase()
  const f = stock.find((x) => x.sku.toUpperCase() === sku)
  if (f) return { sku: f.sku, referenciaCod: f.referenciaCod, talla: f.talla, tono: f.tono, calidad: f.calidad }
  try {
    const p = parseSku(porCodigo?.sku ?? sku, maestros)
    if (p) return p
  } catch { /* parseSku aún pendiente en el dominio */ }
  return prendaDesdeSku(porCodigo?.sku ?? sku, maestros)
}

/** Respaldo simple de parseSku: CAT-REF-TALLA[-TONO][-2DA] con la referencia y la talla en maestros. */
export function prendaDesdeSku(sku: Sku, maestros: Maestros): Prenda | null {
  const partes = sku.toUpperCase().split('-')
  if (partes.length < 3) return null
  const calidad = partes[partes.length - 1] === '2DA' ? 'SEGUNDA' : 'PRIMERA'
  if (calidad === 'SEGUNDA') partes.pop()
  const [cat, refCod, talla, ...resto] = partes
  const ref = maestros.referencias.find((r) => r.cod.toUpperCase() === refCod && r.categoria.toUpperCase() === cat)
  if (!ref || !ref.tallas.includes(talla)) return null
  const tono = resto.join('-')
  return { sku: skuInventario(ref.categoria, ref.cod, talla, tono, calidad), referenciaCod: ref.cod, talla, tono, calidad }
}

/** Nombre corto de la prenda: 'Skinny T10 · Negro (2da)'. */
export function nombrePrenda(p: Pick<Prenda, 'referenciaCod' | 'talla' | 'tono' | 'calidad'>, maestros: Maestros): string {
  const ref = maestros.referencias.find((r) => r.cod === p.referenciaCod)?.nombre ?? p.referenciaCod
  const tono = p.tono ? maestros.tonos.find((t) => t.cod === p.tono)?.nombre ?? p.tono : ''
  return `${ref} T${p.talla}${tono ? ` · ${tono}` : ''}${p.calidad === 'SEGUNDA' ? ' (2da)' : ''}`
}

/** Suma `n` a la línea del SKU (la crea si no está; la quita si queda en 0 o menos). No cambia el arreglo original. */
export function sumarLinea(lineas: LineaSku[], p: Prenda, n: number): LineaSku[] {
  const i = lineas.findIndex((l) => l.sku === p.sku)
  if (i < 0) return n > 0 ? [{ ...p, cantidad: n }, ...lineas] : lineas
  const q = lineas[i].cantidad + n
  if (q <= 0) return lineas.filter((_, j) => j !== i)
  return lineas.map((l, j) => (j === i ? { ...l, cantidad: q } : l))
}

/** Deja la línea del SKU en `n` exacto (0 = la quita). */
export function fijarLinea(lineas: LineaSku[], p: Prenda, n: number): LineaSku[] {
  const actual = lineas.find((l) => l.sku === p.sku)?.cantidad ?? 0
  return sumarLinea(lineas, p, Math.max(0, Math.floor(n || 0)) - actual)
}

export const totalPrendas = (lineas: { cantidad: number }[]) => lineas.reduce((a, l) => a + l.cantidad, 0)

// ---------------------------------------------------------------- Kardex de un SKU

export interface FilaKardexSku {
  fecha: string
  creadoEn: string
  bodega: string
  concepto: string
  documento: string
  /** + entra, − sale, 0 no mueve stock (devolución con defecto). */
  cantidad: number
}

/** Movimientos de un SKU (ingresos, ventas, devoluciones, conteos y traslados), más viejo primero. */
export function kardexSku(
  sku: Sku,
  d: Pick<FuentesStock, 'ingresos' | 'ordenes' | 'maestros' | 'ventas' | 'movProducto'> & { traslados: Traslado[] },
  bodega?: string,
): FilaKardexSku[] {
  const filas: FilaKardexSku[] = []
  const porId = new Map(d.ordenes.map((o) => [o.id, o]))
  for (const ing of d.ingresos) {
    const o = porId.get(ing.ordenCorteId)
    if (!o) continue
    const cat = d.maestros.referencias.find((r) => r.cod === o.referenciaCod)?.categoria ?? 'PT'
    let q = 0
    for (const l of ing.lineas ?? []) {
      if (skuInventario(cat, o.referenciaCod, l.talla, l.tono ?? '', l.calidad === 'SEGUNDA' ? 'SEGUNDA' : 'PRIMERA') === sku) q += Number(l.cantidad) || 0
    }
    if (q) filas.push({ fecha: ing.fecha, creadoEn: ing.creadoEn, bodega: ing.bodega, concepto: 'Ingreso a bodega', documento: o.codigoSatelite, cantidad: q })
  }
  for (const v of d.ventas) {
    if (v.anulada) continue
    let lleva = 0, vuelve = 0, defecto = 0
    for (const l of v.lineas) {
      if (l.sku !== sku) continue
      if (l.cantidad > 0) lleva += l.cantidad
      else if (l.reingresa) vuelve += -l.cantidad
      else defecto += -l.cantidad
    }
    const base = { fecha: v.fecha, creadoEn: v.creadoEn, bodega: v.bodega, documento: v.codigo }
    if (lleva) filas.push({ ...base, concepto: 'Venta', cantidad: -lleva })
    if (vuelve) filas.push({ ...base, concepto: 'Devolución', cantidad: vuelve })
    if (defecto) filas.push({ ...base, concepto: `Devolución con defecto (${num(defecto)}, no vuelve al stock)`, cantidad: 0 })
  }
  const trasPorId = new Map(d.traslados.map((t) => [t.id, t]))
  for (const m of d.movProducto) {
    if (m.sku !== sku) continue
    const t = m.trasladoId ? trasPorId.get(m.trasladoId) : undefined
    let documento = t?.codigo ?? (m.conteoId ? 'Conteo' : '')
    if (t) documento += m.tipo === 'TRASLADO_SALIDA' ? ` → ${nombreBodega(t.destino)}` : ` ← ${nombreBodega(t.origen)}`
    filas.push({ fecha: m.fecha, creadoEn: m.creadoEn, bodega: m.bodega, concepto: NOMBRE_MOV_PRODUCTO[m.tipo] ?? m.tipo, documento, cantidad: m.cantidad })
  }
  return filas
    .filter((f) => !bodega || f.bodega === bodega)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.creadoEn ?? '').localeCompare(b.creadoEn ?? ''))
}

// ---------------------------------------------------------------- Traslados

export type EstadoRecepcion = 'COMPLETO' | 'FALTA' | 'SOBRA'

export interface FilaRecepcion extends Prenda {
  enviado: number
  llego: number
  estado: EstadoRecepcion
}

/** Lo enviado contra lo leído al recibir. Lo que llegó y no venía en el traslado sale como SOBRA con enviado 0. */
export function compararRecepcion(enviado: LineaSku[], leido: LineaSku[]): FilaRecepcion[] {
  const llego = new Map(leido.map((l) => [l.sku, l]))
  const filas: FilaRecepcion[] = enviado.map((l) => {
    const q = llego.get(l.sku)?.cantidad ?? 0
    return {
      sku: l.sku, referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono, calidad: l.calidad,
      enviado: l.cantidad, llego: q, estado: q === l.cantidad ? 'COMPLETO' : q < l.cantidad ? 'FALTA' : 'SOBRA',
    }
  })
  const envSet = new Set(enviado.map((l) => l.sku))
  for (const l of leido) {
    if (envSet.has(l.sku)) continue
    filas.push({
      sku: l.sku, referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono, calidad: l.calidad,
      enviado: 0, llego: l.cantidad, estado: 'SOBRA',
    })
  }
  const orden: Record<EstadoRecepcion, number> = { FALTA: 0, SOBRA: 1, COMPLETO: 2 }
  return filas.sort((a, b) => orden[a.estado] - orden[b.estado])
}

/** Lo que se guarda como recibido: por SKU enviado, lo que llegó sin pasar de lo enviado (lo que sobra no entra). */
export function recibidoParaGuardar(enviado: LineaSku[], leido: LineaSku[]): LineaSku[] {
  const llego = new Map(leido.map((l) => [l.sku, l.cantidad]))
  return enviado.map((l) => ({ ...l, cantidad: Math.min(l.cantidad, llego.get(l.sku) ?? 0) }))
}

/** Siguiente código de traslado de la caja ('BD-T001'). Usa domain; si aún no está, lo arma igual aquí. */
export function codigoTraslado(prefijo: string, contadorLocal: number, ultimoGuardado: number): { consecutivo: number; codigo: string } {
  try {
    return siguienteCodigoTraslado({ prefijo }, contadorLocal, ultimoGuardado)
  } catch {
    const consecutivo = Math.max(contadorLocal || 0, ultimoGuardado || 0) + 1
    return { consecutivo, codigo: `${prefijo}-T${String(consecutivo).padStart(3, '0')}` }
  }
}

/** Remisión del traslado para mandar por WhatsApp, en palabras sencillas. */
export function textoRemisionTraslado(t: Traslado, maestros: Maestros): string {
  const total = totalPrendas(t.lineas)
  const lineas = [
    `*DF Jeans · Traslado ${t.codigo}*`,
    `${fecha(t.fecha)} · De ${nombreBodega(t.origen)} a ${nombreBodega(t.destino)}`,
    '',
    ...t.lineas.map((l) => `• ${nombrePrenda(l, maestros)} x${num(l.cantidad)}`),
    '',
    `Total: ${num(total)} prendas`,
    `Envió: ${t.enviadoPor}`,
  ]
  if (t.estado === 'RECIBIDO' && t.recibido) {
    const llego = totalPrendas(t.recibido)
    lineas.push(`Recibió: ${t.recibidoPor ?? ''}${t.recibidoEn ? ` el ${fecha(t.recibidoEn)}` : ''} · llegaron ${num(llego)}`)
    const rec = new Map(t.recibido.map((l) => [l.sku, l.cantidad]))
    const faltan = t.lineas.filter((l) => (rec.get(l.sku) ?? 0) < l.cantidad)
    if (faltan.length) {
      lineas.push('No llegaron:')
      for (const l of faltan) lineas.push(`• ${nombrePrenda(l, maestros)} x${num(l.cantidad - (rec.get(l.sku) ?? 0))}`)
    }
  } else {
    lineas.push('Va en camino. Al recibir, escanear todo en el puesto.')
  }
  if (t.observaciones) lineas.push(`Nota: ${t.observaciones}`)
  return lineas.join('\n')
}

/** Link de WhatsApp para escoger a quién mandar el texto. */
export const linkWhatsappTexto = (texto: string) => `https://wa.me/?text=${encodeURIComponent(texto)}`

// ---------------------------------------------------------------- Conteo

/**
 * Líneas del conteo (sistema vs contado). Usa domain/lineasConteo; si aún no está, las arma igual aquí:
 * todo lo que el sistema tiene en el sitio (o de esas referencias) + lo contado; lo no contado = 0.
 */
export function armarLineasConteo(bodega: string, contado: LineaSku[], stock: StockProducto[], referencias?: string[]): ConteoFisico['lineas'] {
  try {
    return lineasConteo(bodega, contado, stock, referencias)
  } catch {
    const refs = referencias?.length ? new Set(referencias) : null
    const m = new Map<Sku, ConteoFisico['lineas'][number]>()
    const base = (p: Prenda) => ({ sku: p.sku, referenciaCod: p.referenciaCod, talla: p.talla, tono: p.tono, calidad: p.calidad, sistema: 0, contado: 0 })
    for (const f of stock) {
      if (f.bodega !== bodega || (refs && !refs.has(f.referenciaCod))) continue
      const l = m.get(f.sku) ?? base(f)
      l.sistema += f.cantidad
      m.set(f.sku, l)
    }
    for (const c of contado) {
      const l = m.get(c.sku) ?? base(c)
      l.contado += c.cantidad
      m.set(c.sku, l)
    }
    return [...m.values()]
  }
}

/** Cuántos SKUs cambian y cuántas prendas suben o bajan. */
export function resumenAjuste(lineas: ConteoFisico['lineas']): { skus: number; mas: number; menos: number } {
  let skus = 0, mas = 0, menos = 0
  for (const l of lineas) {
    const d = l.contado - l.sistema
    if (!d) continue
    skus++
    if (d > 0) mas += d
    else menos += -d
  }
  return { skus, mas, menos }
}

/** Las distintas primero (más diferencia arriba), luego las iguales. */
export function ordenarDiferencias(lineas: ConteoFisico['lineas']): ConteoFisico['lineas'] {
  return [...lineas].sort((a, b) => {
    const da = Math.abs(a.contado - a.sistema), db = Math.abs(b.contado - b.sistema)
    return Number(db > 0) - Number(da > 0) || db - da || a.sku.localeCompare(b.sku)
  })
}

export interface AvanceConteo {
  bodega: string
  modo: 'TODO' | 'REFERENCIAS'
  referencias: string[]
  inicial: boolean
  lineas: LineaSku[]
  empezado: string
}

const CLAVE_AVANCE = 'df-conteo-avance'

export function cargarAvance(): AvanceConteo | null {
  try {
    const t = localStorage.getItem(CLAVE_AVANCE)
    if (!t) return null
    const a = JSON.parse(t) as AvanceConteo
    return a && typeof a.bodega === 'string' && Array.isArray(a.lineas) ? a : null
  } catch {
    return null
  }
}

export function guardarAvance(a: AvanceConteo | null) {
  if (a) localStorage.setItem(CLAVE_AVANCE, JSON.stringify(a))
  else localStorage.removeItem(CLAVE_AVANCE)
}
