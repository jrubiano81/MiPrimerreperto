/*
 * Cálculos de apoyo para las pantallas del flujo (lote y formularios).
 * El balance oficial lo da `balanceLote` (domain); aquí solo se calcula el detalle POR TALLA
 * que necesitan los formularios para precargar cantidades (disponible, en poder, pendientes).
 * Las validaciones finales siempre las hace domain/repo.
 */
import { balanceLote } from '../../domain/balance'
import type {
  AvanceProceso, Base, BalanceLote, Curva, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Proceso,
  Referencia, Remision, Talla, Tercero,
} from '../../domain/types'
import { NOMBRE_BASE } from '../format'

/** Clave de una fila: base + tono (tono vacío antes de tintorería). */
export type Clave = string
export const clave = (base: Base, tono?: string): Clave => `${base}|${tono ?? ''}`
export const deClave = (k: Clave): { base: Base; tono?: string } => {
  const [b, t] = k.split('|')
  return { base: b as Base, tono: t || undefined }
}
export type Mapa = Record<Clave, Curva>

export const sumaCurva = (c: Curva | undefined) => Object.values(c ?? {}).reduce((s, n) => s + (n || 0), 0)
export const sumaMapa = (m: Record<string, Curva>) => Object.values(m).reduce((s, c) => s + sumaCurva(c), 0)

function add(m: Mapa, k: Clave, t: Talla, n: number) {
  if (!n) return
  const c = (m[k] ??= {})
  c[t] = (c[t] ?? 0) + n
}
/** Quita filas y tallas en cero (y deja en 0 lo negativo). */
export function limpiar(m: Record<string, Curva>): Record<string, Curva> {
  const r: Record<string, Curva> = {}
  for (const [k, c] of Object.entries(m)) {
    for (const [t, n] of Object.entries(c)) if (n > 0) (r[k] ??= {})[t] = n
  }
  return r
}
function restar(a: Mapa, b: Mapa): Mapa {
  const r: Mapa = {}
  for (const [k, c] of Object.entries(a)) for (const [t, n] of Object.entries(c)) add(r, k, t, n)
  for (const [k, c] of Object.entries(b)) for (const [t, n] of Object.entries(c)) add(r, k, t, -n)
  return limpiar(r)
}
/** Junta tonos de una misma base (para comparar con lo que va a tintorería). */
function porBase(m: Mapa): Mapa {
  const r: Mapa = {}
  for (const [k, c] of Object.entries(m)) for (const [t, n] of Object.entries(c)) add(r, clave(deClave(k).base), t, n)
  return r
}

export interface EstadoProceso {
  proceso: Proceso
  /** Lo disponible para mandar a este proceso, por fila y talla. En TINTORERIA las filas son solo base. */
  disponible: Mapa
  /** Lo que tiene cada tercero de este proceso, por fila y talla. */
  enPoder: Record<string, Mapa>
  /** Lo que quedó como faltante por tercero. */
  faltante: Record<string, Mapa>
  /** Lo que volvió (buenas + defecto), por fila y talla. */
  salida: Mapa
  enviado: Mapa
  recibidoBuenas: Mapa
  recibidoDefecto: Mapa
  terceros: string[]
  primeraFechaEnvio?: string
  ultimaFechaRecibo?: string
  fechaEstimadaRegreso?: string
}

export interface EstadoLote {
  procesos: EstadoProceso[]
  /** Por tono ('' si no pasó por tintorería) y talla: lo que volvió del último proceso y no se ha revisado. */
  pendienteCalidad: Record<string, Curva>
  /** Primera y segunda aprobadas que aún no entran a bodega, por tono y talla. */
  pendienteIngreso: { PRIMERA: Record<string, Curva>; SEGUNDA: Record<string, Curva> }
  revisado: number
  primera: number
  segunda: number
  ingresado: number
}

/** Tono con el que una fila entra a calidad/bodega ('' si el lote no pasó por tintorería, igual que domain). */
export const tonoDeClave = (k: Clave) => deClave(k).tono ?? ''

export function estadoLote(
  orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[], ingresos: IngresoBodega[],
): EstadoLote {
  const propias = remisiones.filter((r) => r.ordenCorteId === orden.id).sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? -1 : 1) : a.numero - b.numero))
  const procesos: EstadoProceso[] = []
  let anterior: Mapa = {}
  for (const b of Object.keys(orden.curva) as Base[]) {
    for (const [t, n] of Object.entries(orden.curva[b] ?? {})) add(anterior, clave(b), t, n)
  }
  for (const proceso of orden.ruta) {
    const rem = propias.filter((r) => r.proceso === proceso)
    const enviado: Mapa = {}, buenas: Mapa = {}, defecto: Mapa = {}, salida: Mapa = {}
    const enPoder: Record<string, Mapa> = {}, faltante: Record<string, Mapa> = {}
    const terceros: string[] = []
    let primeraFechaEnvio: string | undefined, ultimaFechaRecibo: string | undefined
    let fechaEstimadaRegreso: string | undefined
    for (const r of rem) {
      if (!terceros.includes(r.terceroId)) terceros.push(r.terceroId)
      const poder = (enPoder[r.terceroId] ??= {})
      for (const l of r.lineas) {
        const k = clave(l.base, l.tono)
        if (r.tipo === 'ENVIO') {
          add(enviado, k, l.talla, l.cantidad)
          add(poder, k, l.talla, l.cantidad)
        } else {
          add(buenas, k, l.talla, l.cantidad)
          add(defecto, k, l.talla, l.defecto ?? 0)
          add(salida, k, l.talla, l.cantidad + (l.defecto ?? 0))
          add(poder, k, l.talla, -(l.cantidad + (l.defecto ?? 0)))
        }
      }
      if (r.tipo === 'ENVIO') {
        if (!primeraFechaEnvio || r.fecha < primeraFechaEnvio) primeraFechaEnvio = r.fecha
        if (r.fechaEstimadaRegreso && (!fechaEstimadaRegreso || r.fechaEstimadaRegreso > fechaEstimadaRegreso)) {
          fechaEstimadaRegreso = r.fechaEstimadaRegreso
        }
      } else {
        if (!ultimaFechaRecibo || r.fecha > ultimaFechaRecibo) ultimaFechaRecibo = r.fecha
        if (r.cierraEnvio) {
          const f = (faltante[r.terceroId] ??= {})
          for (const [k, c] of Object.entries(poder)) for (const [t, n] of Object.entries(c)) if (n > 0) add(f, k, t, n)
          enPoder[r.terceroId] = {}
        }
      }
    }
    for (const id of Object.keys(enPoder)) enPoder[id] = limpiar(enPoder[id])
    const disponible = proceso === 'TINTORERIA' ? restar(porBase(anterior), porBase(enviado)) : restar(anterior, enviado)
    procesos.push({
      proceso, disponible, enPoder, faltante, salida, enviado, recibidoBuenas: buenas, recibidoDefecto: defecto,
      terceros, primeraFechaEnvio, ultimaFechaRecibo, fechaEstimadaRegreso,
    })
    anterior = salida
  }

  // Calidad: lo que salió del último proceso (por tono) menos lo revisado.
  const llegado: Record<string, Curva> = {}
  for (const [k, c] of Object.entries(anterior)) for (const [t, n] of Object.entries(c)) add(llegado, tonoDeClave(k), t, n)
  const revisadoM: Record<string, Curva> = {}
  const prim: Record<string, Curva> = {}, seg: Record<string, Curva> = {}
  let revisado = 0, primera = 0, segunda = 0
  for (const i of inspecciones.filter((x) => x.ordenCorteId === orden.id)) {
    for (const l of i.lineas) {
      add(revisadoM, l.tono, l.talla, l.revisado); revisado += l.revisado
      add(prim, l.tono, l.talla, l.primera); primera += l.primera
      add(seg, l.tono, l.talla, l.segunda); segunda += l.segunda
    }
  }
  const ingP: Record<string, Curva> = {}, ingS: Record<string, Curva> = {}
  let ingresado = 0
  for (const g of ingresos.filter((x) => x.ordenCorteId === orden.id)) {
    for (const l of g.lineas) {
      add(l.calidad === 'PRIMERA' ? ingP : ingS, l.tono, l.talla, l.cantidad)
      ingresado += l.cantidad
    }
  }
  return {
    procesos,
    pendienteCalidad: restar(llegado, revisadoM),
    pendienteIngreso: { PRIMERA: restar(prim, ingP), SEGUNDA: restar(seg, ingS) },
    revisado, primera, segunda, ingresado,
  }
}

const dias = (desde: string, hasta: string) =>
  Math.max(0, Math.round((Date.parse(hasta.slice(0, 10)) - Date.parse(desde.slice(0, 10))) / 86_400_000))

export const sumarDias = (iso: string, n: number) => {
  const d = new Date(iso.slice(0, 10) + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Balance del lote con domain; si domain aún no está listo, se calcula aquí lo básico. */
export function balanceSeguro(
  orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[], ingresos: IngresoBodega[],
  hoy: string, est: EstadoLote, terceros?: Tercero[],
): { balance: BalanceLote; deDomain: boolean } {
  try {
    const b = balanceLote(
      orden, remisiones.filter((r) => r.ordenCorteId === orden.id),
      inspecciones.filter((i) => i.ordenCorteId === orden.id), ingresos.filter((g) => g.ordenCorteId === orden.id), hoy,
      terceros,
    )
    return { balance: b, deDomain: true }
  } catch {
    let cortado = 0
    for (const c of Object.values(orden.curva)) cortado += sumaCurva(c)
    const procesos: AvanceProceso[] = est.procesos.map((p) => {
      const enPoder = Object.values(p.enPoder).reduce((s, m) => s + sumaMapa(m), 0)
      const faltante = Object.values(p.faltante).reduce((s, m) => s + sumaMapa(m), 0)
      const diasEnTercero = p.primeraFechaEnvio
        ? dias(p.primeraFechaEnvio, enPoder > 0 ? hoy : (p.ultimaFechaRecibo ?? hoy)) : undefined
      return {
        proceso: p.proceso, terceroId: p.terceros[p.terceros.length - 1],
        enviado: sumaMapa(p.enviado), recibido: sumaMapa(p.recibidoBuenas) + sumaMapa(p.recibidoDefecto),
        defecto: sumaMapa(p.recibidoDefecto), faltante, enPoder, disponibleParaEnviar: sumaMapa(p.disponible),
        primeraFechaEnvio: p.primeraFechaEnvio, ultimaFechaRecibo: p.ultimaFechaRecibo,
        fechaEstimadaRegreso: p.fechaEstimadaRegreso, diasEnTercero,
        atrasado: enPoder > 0 && !!p.fechaEstimadaRegreso && hoy > p.fechaEstimadaRegreso,
      }
    })
    const pendienteCalidad = sumaMapa(est.pendienteCalidad)
    const faltanteTotal = procesos.reduce((s, p) => s + p.faltante, 0)
    const enTerceros = procesos.reduce((s, p) => s + p.enPoder, 0)
    const disponibles = procesos.reduce((s, p) => s + p.disponibleParaEnviar, 0)
    const pendIngreso = sumaMapa(est.pendienteIngreso.PRIMERA) + sumaMapa(est.pendienteIngreso.SEGUNDA)
    const estado = orden.anulada ? 'ANULADO'
      : procesos.every((p) => p.enviado === 0) ? 'CORTADO'
        : enTerceros > 0 || disponibles > 0 ? 'EN_PROCESO'
          : pendienteCalidad > 0 || pendIngreso > 0 ? 'EN_CALIDAD' : 'TERMINADO'
    let etapaActual: BalanceLote['etapaActual'] = 'CORTE'
    let max = procesos[0]?.disponibleParaEnviar ?? 0
    for (const p of procesos) if (p.enPoder > max) { max = p.enPoder; etapaActual = p.proceso }
    if (pendienteCalidad > max) { max = pendienteCalidad; etapaActual = 'CALIDAD' }
    if (est.ingresado > max) etapaActual = 'BODEGA'
    return {
      deDomain: false,
      balance: {
        ordenCorteId: orden.id, cortado, procesos, pendienteCalidad, primera: est.primera, segunda: est.segunda,
        ingresado: est.ingresado, faltanteTotal, estado, etapaActual,
      },
    }
  }
}

// ---------- Nombres y textos ----------

export const nombreTercero = (m: Maestros, id?: string) => m.terceros.find((t) => t.id === id)?.nombre ?? (id ? '¿?' : '—')
export const tercero = (m: Maestros, id?: string): Tercero | undefined => m.terceros.find((t) => t.id === id)
export const nombreTono = (m: Maestros, cod: string) =>
  !cod ? 'Sin tono' : m.tonos.find((t) => t.cod === cod)?.nombre ?? (NOMBRE_BASE as Record<string, string>)[cod] ?? cod
export const etiquetaClave = (m: Maestros, k: Clave) => {
  const { base, tono } = deClave(k)
  return tono ? `${NOMBRE_BASE[base]} · ${nombreTono(m, tono)}` : NOMBRE_BASE[base]
}

export function tallasDe(orden: OrdenCorte, ref?: Referencia): Talla[] {
  if (ref?.tallas.length) return ref.tallas
  const s = new Set<string>()
  for (const c of Object.values(orden.curva)) for (const t of Object.keys(c ?? {})) s.add(t)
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
