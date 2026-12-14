/*
 * Presentación del flujo (lote y formularios). Los números salen del dominio: `balanceLote` (totales del lote) y
 * `detalleLote` (detalle por talla + tono). Aquí solo se pasan esas líneas a cuadros tono × talla para CurvaGrid y los
 * formularios, y se arman nombres y textos. Las validaciones finales siempre las hace domain/repo.
 */
import { detalleLote, type BajaPorTercero, type LineaTallaTono } from '../../domain/balance'
import type { Curva, IngresoBodega, InspeccionCalidad, Maestros, MotivoRechazo, OrdenCorte, Proceso, Referencia, Remision, Talla, Tercero } from '../../domain/types'

/** Clave de una fila: el tono ('' antes de tintorería). Desde v2 no hay bases: la curva es solo por talla. */
export type Clave = string
export const clave = (tono?: string): Clave => tono ?? ''
export const deClave = (k: Clave): { tono?: string } => ({ tono: k || undefined })
/** Cuadro tono × talla. */
export type Mapa = Record<Clave, Curva>

export const sumaCurva = (c: Curva | undefined) => Object.values(c ?? {}).reduce((s, n) => s + (n || 0), 0)
export const sumaMapa = (m: Record<string, Curva>) => Object.values(m).reduce((s, c) => s + sumaCurva(c), 0)

/** Líneas talla + tono del dominio → cuadro tono × talla (sin ceros). */
export function aMapa(lineas: LineaTallaTono[]): Mapa {
  const m: Mapa = {}
  for (const l of lineas) {
    if (l.cantidad <= 0) continue
    const c = (m[clave(l.tono)] ??= {})
    c[l.talla] = (c[l.talla] ?? 0) + l.cantidad
  }
  return m
}

/** Un proceso de la ruta en cuadros tono × talla. */
export interface VistaProceso {
  proceso: Proceso
  /** Terceros que han tenido el lote en este proceso, en el orden de su primera remisión. */
  terceros: string[]
  /** Lo disponible para mandar a este proceso. En TINTORERIA hay una sola fila '' (sin tono). */
  disponible: Mapa
  /** Lo que tiene cada tercero de este proceso (solo los que tienen algo). */
  enPoder: Record<string, Mapa>
}

/** Prendas de un lote en arreglo con un tercero, por tono y talla. */
export interface VistaArreglo {
  terceroId: string
  proceso: Proceso
  /** Clave para buscarlo: `${proceso}|${terceroId}`. */
  key: string
  enPoder: Mapa
  /** Motivos con que calidad lo mandó. */
  motivos: MotivoRechazo[]
  fechaEstimadaRegreso?: string
}

/** Detalle del lote (de `detalleLote`) listo para pantalla. */
export interface VistaLote {
  procesos: VistaProceso[]
  /** Arreglos con algo pendiente (por enviar o en poder del tercero). */
  arreglos: VistaArreglo[]
  bajasPorTercero: BajaPorTercero[]
  /** Total marcado para arreglo en todas las inspecciones. */
  marcadoArreglo: number
  /** Por tono ('' si no pasó por tintorería) y talla: lo que llegó a calidad y no se ha revisado. */
  pendienteCalidad: Mapa
  /** Primera y segunda aprobadas que aún no entran a bodega, por tono y talla. */
  pendienteIngreso: { PRIMERA: Mapa; SEGUNDA: Mapa }
}

export const llaveArreglo = (proceso: Proceso, terceroId: string) => `${proceso}|${terceroId}`

export function vistaLote(
  orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[], ingresos: IngresoBodega[],
): VistaLote {
  const d = detalleLote(orden, remisiones, inspecciones, ingresos)
  return {
    procesos: d.procesos.map((p) => ({
      proceso: p.proceso,
      terceros: p.terceros,
      disponible: aMapa(p.disponible),
      enPoder: Object.fromEntries(p.enPoder.map((x) => [x.terceroId, aMapa(x.lineas)])),
    })),
    arreglos: d.arreglos.map((a) => ({
      terceroId: a.terceroId, proceso: a.proceso, key: llaveArreglo(a.proceso, a.terceroId), enPoder: aMapa(a.enPoder), motivos: a.motivos,
      fechaEstimadaRegreso: a.fechaEstimadaRegreso,
    })),
    bajasPorTercero: d.bajasPorTercero,
    marcadoArreglo: d.marcadoArreglo,
    pendienteCalidad: aMapa(d.pendienteCalidad),
    pendienteIngreso: { PRIMERA: aMapa(d.pendienteIngreso.primera), SEGUNDA: aMapa(d.pendienteIngreso.segunda) },
  }
}

const dias = (desde: string, hasta: string) =>
  Math.max(0, Math.round((Date.parse(hasta.slice(0, 10)) - Date.parse(desde.slice(0, 10))) / 86_400_000))

export const sumarDias = (iso: string, n: number) => {
  const d = new Date(iso.slice(0, 10) + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Días de atraso contra la fecha estimada (0 si no está atrasado). */
export const diasAtraso = (fechaEstimada: string | undefined, hoy: string) =>
  fechaEstimada && hoy > fechaEstimada ? dias(fechaEstimada, hoy) : 0

// ---------- Nombres y textos ----------

export const nombreTercero = (m: Maestros, id?: string) => m.terceros.find((t) => t.id === id)?.nombre ?? (id ? '¿?' : '—')
export const tercero = (m: Maestros, id?: string): Tercero | undefined => m.terceros.find((t) => t.id === id)
export const nombreTono = (m: Maestros, cod: string) =>
  !cod ? 'Sin tono' : m.tonos.find((t) => t.cod === cod)?.nombre ?? cod
/** Nombre de una fila de curva: el tono (con su código) o 'Piezas' antes de tintorería. */
export const etiquetaClave = (m: Maestros, k: Clave) => (k ? `${nombreTono(m, k)} (${k})` : 'Piezas')

export function tallasDe(orden: OrdenCorte, ref?: Referencia): Talla[] {
  if (ref?.tallas.length) return ref.tallas
  const s = new Set<string>()
  for (const t of Object.keys(orden.curva ?? {})) s.add(t)
  return [...s].sort()
}

export const NOMBRE_ESTADO: Record<string, string> = {
  CORTADO: 'Cortado', EN_PROCESO: 'En proceso', EN_CALIDAD: 'En calidad', TERMINADO: 'Terminado', ANULADO: 'Anulado',
}
export const CHIP_ESTADO: Record<string, string> = {
  CORTADO: 'chip', EN_PROCESO: 'chip cu', EN_CALIDAD: 'chip cu', TERMINADO: 'chip ok', ANULADO: 'chip bad',
}

/** Link de WhatsApp. Con teléfono colombiano si existe. */
export function linkWhatsApp(texto: string, telefono?: string) {
  let tel = (telefono ?? '').replace(/\D/g, '')
  if (tel.length === 12 && tel.startsWith('57')) tel = tel.slice(2)
  return tel ? `https://wa.me/57${tel}?text=${encodeURIComponent(texto)}` : `https://wa.me/?text=${encodeURIComponent(texto)}`
}

/** '06:10 08:20 10:5' */
export const curvaTexto = (tallas: Talla[], c: Curva) =>
  tallas.filter((t) => (c[t] ?? 0) > 0).map((t) => `${t}:${c[t]}`).join('  ')
