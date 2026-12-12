/**
 * Cuentas de ventas que (todavía) no están en el dominio. Puras: sin React, sin red.
 * Candidatas a subir a domain/ventas.ts si el director lo decide.
 */
import { saldosCartera } from '../../domain/cartera'
import { stockProducto } from '../../domain/inventario'
import type {
  AbonoCartera, Cliente, SaldoCliente,
  CierreCaja, CodigoBarras, Fecha, IngresoBodega, Maestros, MovimientoProducto, OrdenCorte, StockProducto, Venta,
} from '../../domain/types'
import { diasEntre, intentar, sumarDias } from './util'

// ---------- Rango de fechas ----------

export type Preset = 'HOY' | '7D' | 'MES' | 'MANO'

/** Rango de un preset: hoy, últimos 7 días (con hoy), mes en curso. 'MANO' devuelve hoy..hoy (lo cambia el usuario). */
export function rangoPreset(p: Preset, hoy: Fecha): { desde: Fecha; hasta: Fecha } {
  if (p === '7D') return { desde: sumarDias(hoy, -6), hasta: hoy }
  if (p === 'MES') return { desde: hoy.slice(0, 8) + '01', hasta: hoy }
  return { desde: hoy, hasta: hoy }
}

/** Ventas no anuladas en el rango (incluye extremos) y, si se da, del sitio. */
export function filtrarVentas(ventas: Venta[], desde: Fecha, hasta: Fecha, bodega?: string): Venta[] {
  return ventas.filter((v) =>
    !v.anulada && v.fecha.slice(0, 10) >= desde && v.fecha.slice(0, 10) <= hasta && (!bodega || v.bodega === bodega))
}

// ---------- Resumen ----------

export interface ResumenVentas {
  ventas: number
  /** Prendas que salieron (cantidades > 0). */
  vendidas: number
  /** Prendas devueltas (|cantidades < 0|). */
  devueltas: number
  /** Σ total de las ventas (neto, con devoluciones). */
  valor: number
  valorMayor: number
  valorDetal: number
  prendasMayor: number
  prendasDetal: number
  /** Σ (precioLista − precio) × cantidad de lo vendido, solo cuando se cobró menos que la lista. */
  rebajas: number
  /** Ventas con alguna rebaja. */
  ventasConRebaja: number
}

/** Resumen de un grupo de ventas (ya filtradas: vigentes y en el rango). */
export function resumenVentas(ventas: Venta[]): ResumenVentas {
  const r: ResumenVentas = {
    ventas: 0, vendidas: 0, devueltas: 0, valor: 0, valorMayor: 0, valorDetal: 0, prendasMayor: 0, prendasDetal: 0,
    rebajas: 0, ventasConRebaja: 0,
  }
  for (const v of ventas) {
    if (v.anulada) continue
    r.ventas++
    const total = Number(v.total) || 0
    r.valor += total
    let lleva = 0
    let rebaja = 0
    for (const l of v.lineas) {
      const q = Number(l.cantidad) || 0
      if (q > 0) {
        lleva += q
        const d = (Number(l.precioLista) || 0) - (Number(l.precio) || 0)
        if (d > 0) rebaja += d * q
      } else if (q < 0) r.devueltas += -q
    }
    r.vendidas += lleva
    r.rebajas += rebaja
    if (rebaja > 0) r.ventasConRebaja++
    if (v.tipoPrecio === 'MAYOR') { r.valorMayor += total; r.prendasMayor += lleva } else { r.valorDetal += total; r.prendasDetal += lleva }
  }
  return r
}

/** Porcentaje 0–100 (null si el total es 0). */
export const porcentaje = (parte: number, total: number): number | null => (total ? (parte / total) * 100 : null)

// ---------- Devoluciones y trazabilidad a producción ----------

export interface MotivoDevolucion { motivo: string; prendas: number; conDefecto: number }

export interface DefectoSatelite {
  /** id del satélite ('' = no se sabe: sin lote o lote que no existe). */
  sateliteId: string
  prendas: number
  /** Lotes con prendas devueltas con defecto, más devuelto primero. */
  lotes: { codigo: string; ordenId?: string; referenciaCod?: string; prendas: number }[]
  motivos: Record<string, number>
}

export interface Devoluciones {
  prendas: number
  conDefecto: number
  /** Valor devuelto (Σ |cantidad| × precio). */
  valor: number
  porMotivo: MotivoDevolucion[]
  /** Solo devoluciones con defecto (no reingresan), por satélite que hizo el lote. */
  porSatelite: DefectoSatelite[]
}

const normCodigo = (c: string) => c.trim().toUpperCase().replace(/\s+/g, '')

/**
 * Devoluciones de las ventas: por motivo y, las que vienen con defecto (`reingresa` false), por satélite.
 * El lote se busca por `loteCodigo` de la línea contra `codigoSatelite` de las órdenes (sin importar mayúsculas).
 */
export function devoluciones(ventas: Venta[], ordenes: OrdenCorte[]): Devoluciones {
  const porCodigo = new Map(ordenes.map((o) => [normCodigo(o.codigoSatelite), o]))
  const motivos = new Map<string, MotivoDevolucion>()
  const sats = new Map<string, DefectoSatelite>()
  const r: Devoluciones = { prendas: 0, conDefecto: 0, valor: 0, porMotivo: [], porSatelite: [] }
  for (const v of ventas) {
    if (v.anulada) continue
    for (const l of v.lineas) {
      const q = -(Number(l.cantidad) || 0)
      if (q <= 0) continue
      const defecto = l.reingresa === false
      const motivo = l.motivoDevolucion?.trim() || 'Sin motivo'
      r.prendas += q
      r.valor += q * (Number(l.precio) || 0)
      const m = motivos.get(motivo) ?? { motivo, prendas: 0, conDefecto: 0 }
      m.prendas += q
      if (defecto) m.conDefecto += q
      motivos.set(motivo, m)
      if (!defecto) continue
      r.conDefecto += q
      const codigo = l.loteCodigo ? normCodigo(l.loteCodigo) : ''
      const orden = codigo ? porCodigo.get(codigo) : undefined
      const satId = orden?.sateliteId ?? ''
      const s = sats.get(satId) ?? { sateliteId: satId, prendas: 0, lotes: [], motivos: {} }
      s.prendas += q
      s.motivos[motivo] = (s.motivos[motivo] ?? 0) + q
      const codLote = orden?.codigoSatelite ?? (codigo || 'Sin lote')
      const lote = s.lotes.find((x) => x.codigo === codLote)
      if (lote) lote.prendas += q
      else s.lotes.push({ codigo: codLote, ordenId: orden?.id, referenciaCod: orden?.referenciaCod ?? l.referenciaCod, prendas: q })
      sats.set(satId, s)
    }
  }
  r.porMotivo = [...motivos.values()].sort((a, b) => b.prendas - a.prendas || a.motivo.localeCompare(b.motivo))
  r.porSatelite = [...sats.values()]
    .map((s) => ({ ...s, lotes: s.lotes.sort((a, b) => b.prendas - a.prendas || a.codigo.localeCompare(b.codigo)) }))
    .sort((a, b) => (a.sateliteId === '' ? 1 : 0) - (b.sateliteId === '' ? 1 : 0) || b.prendas - a.prendas)
  return r
}

// ---------- Stock y rotación ----------

/** Stock de producto terminado en tiempo real (contrato v4: ingresos + movimientos − ventas + devoluciones que reingresan). */
export function stockActual(d: {
  ingresos: IngresoBodega[]; ordenes: OrdenCorte[]; maestros: Maestros; codigos: CodigoBarras[]; ventas: Venta[]
  movProducto: MovimientoProducto[]
}): StockProducto[] {
  return stockProducto(d.ingresos, d.ordenes, d.maestros, d.codigos, d.ventas, d.movProducto)
}

export type EstadoRotacion = 'AGOTA' | 'QUIETO' | 'NORMAL' | 'SIN_STOCK'

export interface FilaRotacion {
  clave: string
  referenciaCod: string
  talla?: string
  /** Prendas netas vendidas en los últimos `dias` días. */
  vendidas: number
  /** Stock actual (positivo) en los sitios escogidos. */
  stock: number
  /** stock ÷ venta diaria. null = no se vendió nada (no se puede estimar). */
  diasInventario: number | null
  estado: EstadoRotacion
}

export const DIAS_AGOTA = 15
export const DIAS_QUIETO = 90

/**
 * Días con los que se promedia la venta: `dias`, o menos si el punto de venta arrancó hace menos (desde la primera
 * venta vigente, contando hoy). Sin ventas = `dias`. Evita que al arrancar todo salga 'quieto'.
 */
export function diasDePromedio(ventas: Venta[], hoy: Fecha, dias = 30): number {
  let primera: Fecha | null = null
  for (const v of ventas) if (!v.anulada && v.fecha.slice(0, 10) <= hoy && (!primera || v.fecha < primera)) primera = v.fecha.slice(0, 10)
  return primera ? Math.max(1, Math.min(dias, diasEntre(primera, hoy) + 1)) : dias
}

/**
 * Rotación: por referencia (o referencia + talla), prendas vendidas en los últimos `dias` días (hasta `hoy`, inclusive)
 * contra el stock actual → días de inventario (venta diaria = vendidas ÷ `diasPromedio`, por defecto `dias`). AGOTA si quedan < 15 días (o se vendió y no hay stock), QUIETO si
 * > 90 días o hay stock sin ninguna venta. Solo filas con venta o con stock. Orden: lo que se agota primero.
 */
export function rotacion(
  ventas: Venta[], stock: StockProducto[], hoy: Fecha,
  opc: { dias?: number; bodega?: string; por?: 'REFERENCIA' | 'TALLA'; diasPromedio?: number } = {},
): FilaRotacion[] {
  const dias = opc.dias ?? 30
  const divisor = Math.max(1, Math.min(dias, opc.diasPromedio ?? dias))
  const por = opc.por ?? 'REFERENCIA'
  const desde = sumarDias(hoy, -(dias - 1))
  const filas = new Map<string, FilaRotacion>()
  const fila = (ref: string, talla: string) => {
    const clave = por === 'TALLA' ? `${ref} ${talla}` : ref
    let f = filas.get(clave)
    if (!f) {
      f = { clave, referenciaCod: ref, vendidas: 0, stock: 0, diasInventario: null, estado: 'NORMAL' }
      if (por === 'TALLA') f.talla = talla
      filas.set(clave, f)
    }
    return f
  }
  for (const v of filtrarVentas(ventas, desde, hoy, opc.bodega)) {
    for (const l of v.lineas) {
      const q = Number(l.cantidad) || 0
      if (q === 0) continue
      fila(l.referenciaCod, l.talla).vendidas += q
    }
  }
  for (const s of stock) {
    if (opc.bodega && s.bodega !== opc.bodega) continue
    if (s.cantidad <= 0) continue
    fila(s.referenciaCod, s.talla).stock += s.cantidad
  }
  const r: FilaRotacion[] = []
  for (const f of filas.values()) {
    if (f.vendidas <= 0 && f.stock <= 0) continue
    if (f.vendidas > 0) f.diasInventario = Math.round(f.stock / (f.vendidas / divisor))
    f.estado =
      f.vendidas > 0 && f.stock <= 0 ? 'SIN_STOCK'
        : f.diasInventario !== null && f.diasInventario < DIAS_AGOTA ? 'AGOTA'
          : f.diasInventario === null || f.diasInventario > DIAS_QUIETO ? 'QUIETO'
            : 'NORMAL'
    r.push(f)
  }
  const peso: Record<EstadoRotacion, number> = { SIN_STOCK: 0, AGOTA: 1, NORMAL: 2, QUIETO: 3 }
  return r.sort((a, b) =>
    peso[a.estado] - peso[b.estado] ||
    (a.diasInventario ?? Infinity) - (b.diasInventario ?? Infinity) ||
    b.stock - a.stock || a.clave.localeCompare(b.clave))
}

// ---------- Caja ----------

/** Cierres de caja con diferencia ≠ 0 en los últimos `dias` días (hasta hoy). Más reciente primero. */
export function cierresConDiferencia(cierres: CierreCaja[], hoy: Fecha, dias = 7): CierreCaja[] {
  return cierres
    .filter((c) => (Number(c.diferencia) || 0) !== 0 && diasEntre(c.fecha, hoy) >= 0 && diasEntre(c.fecha, hoy) < dias)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.cajaPrefijo.localeCompare(b.cajaPrefijo))
}

/** Suma de `porMedio` de varias filas (de ventasPorDia). */
export function sumarPorMedio(filas: { porMedio: Record<string, number> }[]): Record<string, number> {
  const t: Record<string, number> = {}
  for (const f of filas) for (const [k, v] of Object.entries(f.porMedio ?? {})) t[k] = (t[k] ?? 0) + (Number(v) || 0)
  return t
}

// ---------- Cartera ----------

export interface ResumenCartera {
  error: string | null
  saldos: SaldoCliente[]
  /** Σ de lo que deben (sin contar saldos a favor). */
  debe: number
  vencido: number
  /** Σ saldos a favor (abonaron de más). */
  aFavor: number
  /** Con algo vencido: más días de mora primero. */
  enMora: SaldoCliente[]
}

/** Cartera a hoy con saldosCartera del dominio; si el dominio falla devuelve el error y todo en cero. */
export function resumenCartera(d: { clientes: Cliente[]; ventas: Venta[]; abonos: AbonoCartera[] }, hoy: Fecha): ResumenCartera {
  const r = intentar(() => saldosCartera(d.clientes, d.ventas, d.abonos, hoy))
  const saldos = r.ok ? r.v : []
  return {
    error: r.ok ? null : r.error,
    saldos,
    debe: saldos.reduce((a, x) => a + Math.max(0, x.debe), 0),
    vencido: saldos.reduce((a, x) => a + Math.max(0, x.vencido), 0),
    aFavor: saldos.reduce((a, x) => a + Math.max(0, -x.debe), 0),
    enMora: saldos.filter((x) => x.vencido > 0).sort((a, b) => b.diasMora - a.diasMora || b.vencido - a.vencido),
  }
}
