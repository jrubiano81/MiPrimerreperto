/*
 * Cálculos de apoyo para las pantallas del flujo (lote y formularios).
 * El balance oficial lo da `balanceLote` (domain); aquí solo se calcula el detalle POR TALLA
 * que necesitan los formularios para precargar cantidades (disponible, en poder, pendientes).
 * Las validaciones finales siempre las hace domain/repo.
 */
import { balanceLote } from '../../domain/balance'
import type {
  AvanceArreglo, AvanceProceso, BalanceLote, Curva, IngresoBodega, InspeccionCalidad, Maestros, MotivoRechazo,
  OrdenCorte, Proceso, Referencia, Remision, Talla, Tercero,
} from '../../domain/types'

/** Clave de una fila: el tono ('' antes de tintorería). Desde v2 no hay bases: la curva es solo por talla. */
export type Clave = string
export const clave = (tono?: string): Clave => tono ?? ''
export const deClave = (k: Clave): { tono?: string } => ({ tono: k || undefined })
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
/** Junta todos los tonos en una sola fila '' (lo que va a tintorería se reparte de nuevo en tonos). */
function sinTono(m: Mapa): Mapa {
  const r: Mapa = {}
  for (const c of Object.values(m)) for (const [t, n] of Object.entries(c)) add(r, '', t, n)
  return r
}

export interface EstadoProceso {
  proceso: Proceso
  /** Lo disponible para mandar a este proceso, por fila y talla. En TINTORERIA hay una sola fila '' (sin tono). */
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

/** Prendas de un lote en arreglo con un tercero (v3), con detalle por tono y talla. */
export interface EstadoArreglo {
  terceroId: string
  proceso: Proceso
  /** Clave para buscarlo: `${proceso}|${terceroId}`. */
  key: string
  enviado: Mapa
  /** Lo que devolvió (buenas + con defecto): vuelve a calidad. */
  recibido: Mapa
  enPoder: Mapa
  /** No lo devolvió y cerró: se cobra a precio por mayor. */
  faltante: Mapa
  primeraFechaEnvio?: string
  ultimaFechaRecibo?: string
  fechaEstimadaRegreso?: string
  /** Motivos con que calidad lo mandó (de las inspecciones). */
  motivos: MotivoRechazo[]
}

/** Prendas dañadas (bajas) que se le cobran a un tercero (v3). */
export interface BajaResponsable {
  terceroId: string
  proceso: Proceso
  cantidad: number
  motivos: MotivoRechazo[]
}

export interface EstadoLote {
  procesos: EstadoProceso[]
  /** v3: arreglos por tercero y proceso (los que tienen movimiento). */
  arreglos: EstadoArreglo[]
  /** v3: marcado para arreglo en calidad y aún sin remisión de envío (normalmente vacío: el Repo la crea sola). */
  arregloPorEnviar: Record<string, Curva>
  /** v3: dañadas por responsable. */
  bajasPorTercero: BajaResponsable[]
  bajas: number
  /** v3: total marcado para arreglo en todas las inspecciones. */
  arreglo: number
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
  const delLote = remisiones.filter((r) => r.ordenCorteId === orden.id).sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? -1 : 1) : a.numero - b.numero))
  // Las remisiones de arreglo no cuentan en el avance normal del proceso.
  const propias = delLote.filter((r) => !r.arreglo)
  const procesos: EstadoProceso[] = []
  let anterior: Mapa = {}
  for (const [t, n] of Object.entries(orden.curva ?? {})) if (typeof n === 'number') add(anterior, '', t, n)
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
        const k = clave(l.tono)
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
    const disponible = proceso === 'TINTORERIA' ? restar(sinTono(anterior), sinTono(enviado)) : restar(anterior, enviado)
    procesos.push({
      proceso, disponible, enPoder, faltante, salida, enviado, recibidoBuenas: buenas, recibidoDefecto: defecto,
      terceros, primeraFechaEnvio, ultimaFechaRecibo, fechaEstimadaRegreso,
    })
    anterior = salida
  }

  // Arreglos: lo que calidad devolvió al tercero que lo dañó, y lo que este ha devuelto.
  const insps = inspecciones.filter((x) => x.ordenCorteId === orden.id)
  const arreglos: EstadoArreglo[] = []
  const arregloDe = (proceso: Proceso, terceroId: string) => {
    const key = `${proceso}|${terceroId}`
    let a = arreglos.find((x) => x.key === key)
    if (!a) {
      a = { terceroId, proceso, key, enviado: {}, recibido: {}, enPoder: {}, faltante: {}, motivos: [] }
      arreglos.push(a)
    }
    return a
  }
  const arregloEnviado: Mapa = {}
  for (const r of delLote.filter((x) => x.arreglo)) {
    const a = arregloDe(r.proceso, r.terceroId)
    for (const l of r.lineas) {
      const k = tonoDeClave(clave(l.tono))
      if (r.tipo === 'ENVIO') {
        add(a.enviado, k, l.talla, l.cantidad); add(a.enPoder, k, l.talla, l.cantidad); add(arregloEnviado, k, l.talla, l.cantidad)
      } else {
        const n = l.cantidad + (l.defecto ?? 0)
        add(a.recibido, k, l.talla, n); add(a.enPoder, k, l.talla, -n)
      }
    }
    if (r.tipo === 'ENVIO') {
      if (!a.primeraFechaEnvio || r.fecha < a.primeraFechaEnvio) a.primeraFechaEnvio = r.fecha
      if (r.fechaEstimadaRegreso && (!a.fechaEstimadaRegreso || r.fechaEstimadaRegreso > a.fechaEstimadaRegreso)) {
        a.fechaEstimadaRegreso = r.fechaEstimadaRegreso
      }
    } else {
      if (!a.ultimaFechaRecibo || r.fecha > a.ultimaFechaRecibo) a.ultimaFechaRecibo = r.fecha
      if (r.cierraEnvio) {
        for (const [k, c] of Object.entries(a.enPoder)) for (const [t, n] of Object.entries(c)) if (n > 0) add(a.faltante, k, t, n)
        a.enPoder = {}
      }
    }
  }
  for (const a of arreglos) a.enPoder = limpiar(a.enPoder)
  const bajasPorTercero: BajaResponsable[] = []
  for (const i of insps) {
    for (const d of i.destinos ?? []) {
      const n = d.lineas.reduce((s, l) => s + (l.cantidad || 0), 0)
      if (d.tipo === 'ARREGLO') {
        const a = arreglos.find((x) => x.key === `${d.proceso}|${d.terceroId}`)
        if (a && d.motivo && !a.motivos.includes(d.motivo)) a.motivos.push(d.motivo)
        continue
      }
      let b = bajasPorTercero.find((x) => x.terceroId === d.terceroId && x.proceso === d.proceso)
      if (!b) bajasPorTercero.push(b = { terceroId: d.terceroId, proceso: d.proceso, cantidad: 0, motivos: [] })
      b.cantidad += n
      if (d.motivo && !b.motivos.includes(d.motivo)) b.motivos.push(d.motivo)
    }
  }

  // Calidad: lo que salió del último proceso (por tono) + lo que volvió de arreglo, menos lo revisado.
  const llegado: Record<string, Curva> = {}
  for (const [k, c] of Object.entries(anterior)) for (const [t, n] of Object.entries(c)) add(llegado, tonoDeClave(k), t, n)
  for (const a of arreglos) for (const [k, c] of Object.entries(a.recibido)) for (const [t, n] of Object.entries(c)) add(llegado, k, t, n)
  const revisadoM: Record<string, Curva> = {}
  const prim: Record<string, Curva> = {}, seg: Record<string, Curva> = {}, arrM: Record<string, Curva> = {}
  let revisado = 0, primera = 0, segunda = 0, arreglo = 0, bajas = 0
  for (const i of insps) {
    for (const l of i.lineas) {
      add(revisadoM, l.tono, l.talla, l.revisado); revisado += l.revisado
      add(prim, l.tono, l.talla, l.primera); primera += l.primera
      add(seg, l.tono, l.talla, l.segunda); segunda += l.segunda
      add(arrM, l.tono, l.talla, l.arreglo ?? 0); arreglo += l.arreglo ?? 0
      bajas += l.baja ?? 0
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
    arreglos, arregloPorEnviar: restar(arrM, arregloEnviado), bajasPorTercero, bajas, arreglo,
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
    // Si el balance de domain aún no trae los campos de arreglo (v3), se completan aquí.
    const arreglos = Array.isArray(b.arreglos) ? b.arreglos : avanceArreglos(est, hoy)
    return {
      balance: {
        ...b, arreglos,
        enArreglo: b.enArreglo ?? arreglos.reduce((s, a) => s + a.enPoder, 0),
        arregloPorEnviar: b.arregloPorEnviar ?? sumaMapa(est.arregloPorEnviar),
        bajas: b.bajas ?? est.bajas,
      },
      deDomain: true,
    }
  } catch {
    const cortado = sumaCurva(orden.curva)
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
    const arreglos = avanceArreglos(est, hoy)
    const enArreglo = arreglos.reduce((s, a) => s + a.enPoder, 0)
    const arregloPorEnviar = sumaMapa(est.arregloPorEnviar)
    if (pendienteCalidad > max) { max = pendienteCalidad; etapaActual = 'CALIDAD' }
    if (enArreglo + arregloPorEnviar > max) { max = enArreglo + arregloPorEnviar; etapaActual = 'ARREGLO' }
    if (est.ingresado > max) etapaActual = 'BODEGA'
    const faltanteArreglo = arreglos.reduce((s, a) => s + a.faltante, 0)
    const estadoFinal = estado === 'TERMINADO' && enArreglo + arregloPorEnviar > 0 ? 'EN_CALIDAD' : estado
    return {
      deDomain: false,
      balance: {
        ordenCorteId: orden.id, cortado, procesos, arreglos, enArreglo, arregloPorEnviar, bajas: est.bajas,
        pendienteCalidad, primera: est.primera, segunda: est.segunda,
        ingresado: est.ingresado, faltanteTotal: faltanteTotal + faltanteArreglo, estado: estadoFinal, etapaActual,
      },
    }
  }
}

/** Resumen de arreglos por tercero (mismo cálculo que domain, para el respaldo). */
export function avanceArreglos(est: EstadoLote, hoy: string): AvanceArreglo[] {
  return est.arreglos.map((a) => {
    const enPoder = sumaMapa(a.enPoder)
    return {
      terceroId: a.terceroId, proceso: a.proceso,
      enviado: sumaMapa(a.enviado), recibido: sumaMapa(a.recibido), faltante: sumaMapa(a.faltante), enPoder,
      fechaEstimadaRegreso: a.fechaEstimadaRegreso,
      atrasado: enPoder > 0 && !!a.fechaEstimadaRegreso && hoy > a.fechaEstimadaRegreso,
    }
  })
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
