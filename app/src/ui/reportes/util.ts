import { balanceLote } from '../../domain/balance'
import { formatearCodigoSatelite, siguienteConsecutivoSatelite } from '../../domain/consecutivo'
import type {
  BalanceLote, CurvaPorBase, EstadoLote, Fecha, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Proceso,
  Remision, Tercero,
} from '../../domain/types'
import type { Datos } from '../hooks'

/** Ejecuta un cálculo del dominio sin tumbar la pantalla si falla (o si aún está en construcción). */
export function intentar<T>(f: () => T): { ok: true; v: T } | { ok: false; error: string } {
  try {
    return { ok: true, v: f() }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Total de prendas de una curva (local, para no depender de nada más). */
export function sumaCurva(c: CurvaPorBase): number {
  let s = 0
  for (const porTalla of Object.values(c)) for (const n of Object.values(porTalla ?? {})) s += n || 0
  return s
}

/** Movimientos agrupados por orden, para no recorrer todo por cada lote. */
export interface PorOrden {
  remisiones: Map<string, Remision[]>
  inspecciones: Map<string, InspeccionCalidad[]>
  ingresos: Map<string, IngresoBodega[]>
}

function agrupar<T extends { ordenCorteId: string }>(xs: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of xs) {
    const l = m.get(x.ordenCorteId)
    if (l) l.push(x)
    else m.set(x.ordenCorteId, [x])
  }
  return m
}

export function agruparPorOrden(d: Datos): PorOrden {
  return { remisiones: agrupar(d.remisiones), inspecciones: agrupar(d.inspecciones), ingresos: agrupar(d.ingresos) }
}

export interface Balances {
  /** Balance de cada orden no anulada (las que no se pudieron calcular no aparecen). */
  porOrden: Map<string, BalanceLote>
  /** Primer error al calcular (para avisar). */
  error: string | null
}

export function calcularBalances(d: Datos, g: PorOrden, hoyStr: Fecha): Balances {
  const porOrden = new Map<string, BalanceLote>()
  let error: string | null = null
  for (const o of d.ordenes) {
    if (o.estado === 'ANULADO') continue
    const r = intentar(() =>
      balanceLote(o, g.remisiones.get(o.id) ?? [], g.inspecciones.get(o.id) ?? [], g.ingresos.get(o.id) ?? [], hoyStr))
    if (r.ok) porOrden.set(o.id, conAtrasoPorTercero(r.v, d.maestros.terceros))
    else error ??= r.error
  }
  return { porOrden, error }
}

/**
 * balanceLote no recibe maestros: sin fecha estimada de regreso no puede saber si va tarde.
 * Aquí se completa con los días estimados del tercero (si los tiene).
 */
function conAtrasoPorTercero(b: BalanceLote, terceros: Tercero[]): BalanceLote {
  let cambio = false
  const procesos = b.procesos.map((p) => {
    if (p.atrasado || p.enPoder <= 0 || p.fechaEstimadaRegreso || p.diasEnTercero === undefined) return p
    const dias = terceros.find((t) => t.id === p.terceroId)?.diasEstimados
    if (typeof dias !== 'number' || p.diasEnTercero <= dias) return p
    cambio = true
    return { ...p, atrasado: true }
  })
  return cambio ? { ...b, procesos } : b
}

/** Estado vigente: el calculado si existe; si no, el guardado. */
export const estadoDe = (o: OrdenCorte, b?: BalanceLote): EstadoLote =>
  o.estado === 'ANULADO' ? 'ANULADO' : (b?.estado ?? o.estado)

export const NOMBRE_ESTADO: Record<EstadoLote, string> = {
  CORTADO: 'Cortado', EN_PROCESO: 'En proceso', EN_CALIDAD: 'En calidad', TERMINADO: 'Terminado', ANULADO: 'Anulado',
}

export const CHIP_ESTADO: Record<EstadoLote, string> = {
  CORTADO: 'chip', EN_PROCESO: 'chip cu', EN_CALIDAD: 'chip cu', TERMINADO: 'chip ok', ANULADO: 'chip bad',
}

export const NOMBRE_ETAPA: Record<BalanceLote['etapaActual'], string> = {
  CORTE: 'En corte', CONFECCION: 'Confección', TINTORERIA: 'Tintorería', GARRA: 'Garra', ACABADO: 'Acabados',
  CALIDAD: 'Calidad', BODEGA: 'Bodega',
}

export const NOMBRE_TIPO = { SATELITE: 'Satélite', TINTORERIA: 'Tintorería', ACABADOS: 'Acabados' } as const

/** Tercero que tiene un proceso del lote (el del balance, o el planeado, o el satélite de la orden). */
export function terceroDeProceso(o: OrdenCorte, proceso: Proceso, terceroId?: string): string | undefined {
  if (terceroId) return terceroId
  if (proceso === 'CONFECCION' || proceso === 'GARRA') return o.tercerosPlaneados?.[proceso] ?? o.sateliteId
  return o.tercerosPlaneados?.[proceso]
}

export function mapaTerceros(m: Maestros): Map<string, Tercero> {
  return new Map(m.terceros.map((t) => [t.id, t]))
}

export const nombreRef = (m: Maestros, cod: string) => m.referencias.find((r) => r.cod === cod)?.nombre ?? cod
export const nombreTono = (m: Maestros, cod: string) => m.tonos.find((t) => t.cod === cod)?.nombre ?? cod

// ---------- Fechas ----------

const ms = (f: Fecha) => Date.parse(f.slice(0, 10) + 'T00:00:00Z')
export const diasEntre = (desde: Fecha, hasta: Fecha) => Math.round((ms(hasta) - ms(desde)) / 86_400_000)
export function sumarDias(f: Fecha, n: number): Fecha {
  return new Date(ms(f) + n * 86_400_000).toISOString().slice(0, 10)
}
/** Lunes de la semana de esa fecha. */
export function lunesDe(f: Fecha): Fecha {
  const dia = new Date(ms(f)).getUTCDay() // 0 = domingo
  return sumarDias(f, -((dia + 6) % 7))
}
export const enRango = (f: Fecha, desde?: Fecha, hasta?: Fecha) =>
  (!desde || f.slice(0, 10) >= desde) && (!hasta || f.slice(0, 10) <= hasta)

// ---------- Consecutivo ----------

/** Último código usado y el siguiente de un satélite (cuenta las anuladas: el código no se reutiliza). */
export function codigosSatelite(ordenes: OrdenCorte[], sat: Tercero): { ultimo: string | null; siguiente: string } {
  const suyas = ordenes.filter((o) => o.sateliteId === sat.id)
  const ultimaOrden = suyas.reduce<OrdenCorte | null>(
    (a, o) => (!a || o.consecutivoSatelite > a.consecutivoSatelite ? o : a), null)
  const prefijo = sat.prefijo ?? ''
  const sig = intentar(() => siguienteConsecutivoSatelite(ordenes, sat.id))
  const n = sig.ok ? sig.v : (ultimaOrden?.consecutivoSatelite ?? 0) + 1
  const cod = intentar(() => formatearCodigoSatelite(prefijo, n))
  return {
    ultimo: ultimaOrden?.codigoSatelite ?? null,
    siguiente: cod.ok ? cod.v : prefijo + String(n).padStart(3, '0'),
  }
}

// ---------- CSV ----------

/** Descarga un CSV que Excel en español abre bien: separador ';', BOM UTF-8 y saltos CRLF. */
export function descargarCSV(nombreArchivo: string, filas: (string | number | null | undefined)[][]) {
  const celda = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return ''
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const texto = '﻿' + filas.map((f) => f.map(celda).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo.endsWith('.csv') ? nombreArchivo : nombreArchivo + '.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Porcentaje legible: 0.034 → '3,4 %', 3.4 → '3,4 %' (acepta fracción o porcentaje). */
export function pct(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const p = v <= 1 ? v * 100 : v
  return `${p.toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`
}

/** Número de teléfono para wa.me: solo dígitos y con 57 adelante. */
export function telefonoWa(tel?: string): string | null {
  const d = (tel ?? '').replace(/\D/g, '')
  if (d.length < 7) return null
  if (d.length === 12 && d.startsWith('57')) return d
  return '57' + d
}
