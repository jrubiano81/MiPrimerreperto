/**
 * Motor interno del dominio (no se exporta desde index.ts).
 *
 * Lleva la "cuenta corriente" de cada lote con cada tercero por proceso y por clave
 * (talla + base [+ tono]) y calcula el balance completo del lote. Lo usan balance,
 * validaciones, liquidación, reportes y costos para que todos cuenten igual.
 */
import type {
  AvanceProceso, Base, BalanceLote, CurvaPorBase, EstadoLote, Fecha, IngresoBodega,
  InspeccionCalidad, LineaRemision, OrdenCorte, Proceso, Remision, Tercero, TipoTercero, Tono,
} from './types'

// ---------- Nombres para mensajes ----------

export const NOMBRE_BASE: Record<Base, string> = { INDIGO: 'Índigo', NEGRO: 'Negro', APT: 'APT' }

export const NOMBRE_PROCESO: Record<Proceso, string> = {
  CONFECCION: 'confección',
  TINTORERIA: 'tintorería',
  GARRA: 'garra',
  ACABADO: 'acabados',
}

export const NOMBRE_TIPO_TERCERO: Record<TipoTercero, string> = {
  SATELITE: 'un satélite',
  TINTORERIA: 'una tintorería',
  ACABADOS: 'un taller de acabados',
}

export function plural(n: number, singular: string, varias: string): string {
  return n === 1 ? singular : varias
}

// ---------- Fechas ----------

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/

export function esFecha(f: unknown): f is Fecha {
  if (typeof f !== 'string' || !RE_FECHA.test(f)) return false
  const d = new Date(`${f}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f
}

/** Días calendario de `desde` a `hasta` (puede ser negativo). Solo mira la parte YYYY-MM-DD. */
export function diasEntre(desde: Fecha, hasta: Fecha): number {
  const a = Date.parse(`${desde.slice(0, 10)}T00:00:00Z`)
  const b = Date.parse(`${hasta.slice(0, 10)}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

export function enRango(fecha: Fecha, desde?: Fecha, hasta?: Fecha): boolean {
  const f = fecha.slice(0, 10)
  if (desde && f < desde.slice(0, 10)) return false
  if (hasta && f > hasta.slice(0, 10)) return false
  return true
}

// ---------- Números ----------

export function esEnteroNoNegativo(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0
}

/** Número seguro: lo que no sea un número finito cuenta como 0. */
export function num(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

// ---------- Claves ----------

/**
 * TB  = talla + base (antes de tintorería el tono no importa).
 * TBT = talla + base + tono (de tintorería en adelante).
 */
export type Granularidad = 'TB' | 'TBT'

const SEP = '|'

export function clave(talla: string, base: Base, tono?: string): string {
  return [talla, base, tono ?? ''].join(SEP)
}

export function partesClave(k: string): { talla: string; base: Base; tono: string } {
  const [talla, base, tono] = k.split(SEP)
  return { talla, base: base as Base, tono: tono ?? '' }
}

export function proyectar(k: string, g: Granularidad): string {
  if (g === 'TBT') return k
  const { talla, base } = partesClave(k)
  return clave(talla, base)
}

export function claveLinea(l: LineaRemision, g: Granularidad): string {
  return proyectar(clave(l.talla, l.base, l.tono || undefined), g)
}

/** Clave de calidad e ingreso: talla + tono. */
export function claveCalidad(talla: string, tono: string): string {
  return `${talla}${SEP}${tono}`
}

export function partesClaveCalidad(k: string): { talla: string; tono: string } {
  const [talla, tono] = k.split(SEP)
  return { talla, tono: tono ?? '' }
}

/** Recibido físico de una línea = buenas + defecto. */
export function fisico(l: LineaRemision): number {
  return num(l.cantidad) + num(l.defecto)
}

/** Granularidad con que se lleva la cuenta (envíos y recibos) de un proceso. */
export function granularidadCuenta(ruta: readonly Proceso[], proceso: Proceso): Granularidad {
  const iT = ruta.indexOf('TINTORERIA')
  const iP = ruta.indexOf(proceso)
  if (iP < 0) return proceso === 'CONFECCION' ? 'TB' : 'TBT'
  return iT >= 0 && iT <= iP ? 'TBT' : 'TB'
}

/** Granularidad con que se mide lo disponible para enviar a un proceso. */
export function granularidadDisponible(ruta: readonly Proceso[], proceso: Proceso): Granularidad {
  const iT = ruta.indexOf('TINTORERIA')
  const iP = ruta.indexOf(proceso)
  return iT >= 0 && iP >= 0 && iT < iP ? 'TBT' : 'TB'
}

/** ¿Las líneas de este proceso deben traer tono? (envío a tintorería en adelante). */
export function exigeTono(ruta: readonly Proceso[], proceso: Proceso): boolean {
  return ruta.includes(proceso) && granularidadCuenta(ruta, proceso) === 'TBT'
}

// ---------- Mapas ----------

export type Conteo = Map<string, number>

export function sumar(m: Conteo, k: string, v: number): void {
  m.set(k, (m.get(k) ?? 0) + v)
}

export function totalConteo(m: Conteo, soloPositivos = false): number {
  let t = 0
  for (const v of m.values()) t += soloPositivos ? Math.max(0, v) : v
  return t
}

export function totalCurvaPorBase(curva: CurvaPorBase): number {
  let t = 0
  for (const c of Object.values(curva)) {
    if (!c) continue
    for (const q of Object.values(c)) t += num(q)
  }
  return t
}

// ---------- Etiquetas para mensajes ----------

export function nombreTono(cod: string, tonos?: Tono[]): string {
  const t = tonos?.find((x) => x.cod === cod)
  return t ? `${t.nombre} (${t.cod})` : cod
}

/** "Talla 10 Índigo" o "Talla 10 Índigo Industrial (IN)". */
export function etiquetaClave(k: string, tonos?: Tono[]): string {
  const { talla, base, tono } = partesClave(k)
  const b = NOMBRE_BASE[base] ?? base
  return tono ? `Talla ${talla} ${b} ${nombreTono(tono, tonos)}` : `Talla ${talla} ${b}`
}

// ---------- Cuentas por tercero ----------

/** Orden cronológico de remisiones: fecha, luego número, luego hora de creación. */
export function ordenarRemisiones<T extends Pick<Remision, 'fecha'> & Partial<Pick<Remision, 'numero' | 'creadoEn'>>>(
  rs: T[],
): T[] {
  return [...rs].sort((a, b) => {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1
    const na = a.numero ?? Number.MAX_SAFE_INTEGER
    const nb = b.numero ?? Number.MAX_SAFE_INTEGER
    if (na !== nb) return na - nb
    const ca = a.creadoEn ?? ''
    const cb = b.creadoEn ?? ''
    return ca < cb ? -1 : ca > cb ? 1 : 0
  })
}

export interface Cuenta {
  proceso: Proceso
  terceroId: string
  granularidad: Granularidad
  enviado: Conteo
  /** Recibido físico (buenas + defecto). */
  recibido: Conteo
  defecto: Conteo
  faltante: Conteo
  /** Lo que el tercero tiene: puede quedar negativo si hay datos inconsistentes (se recorta a 0 al leer). */
  saldo: Conteo
  envios: Remision[]
  recibos: Remision[]
}

export interface Cierre {
  remision: Remision
  /** Unidades que quedaron como faltante con este recibo de cierre. */
  faltante: number
}

export function enPoderCuenta(c: Cuenta): number {
  return totalConteo(c.saldo, true)
}

/**
 * Lleva la cuenta corriente de un lote con cada (proceso, tercero), en orden cronológico:
 * cada ENVIO suma al saldo, cada RECIBO resta lo físico; un RECIBO con `cierraEnvio`
 * pasa todo el saldo pendiente a faltante y deja el saldo en 0.
 * (Si después se le vuelve a enviar al mismo tercero, la cuenta sigue desde 0.)
 */
export function cuentasDeOrden(orden: OrdenCorte, remisiones: Remision[]): { cuentas: Cuenta[]; cierres: Cierre[] } {
  const porLlave = new Map<string, Cuenta>()
  const cierres: Cierre[] = []
  const propias = ordenarRemisiones(remisiones.filter((r) => r.ordenCorteId === orden.id))
  for (const r of propias) {
    const llave = `${r.proceso}#${r.terceroId}`
    let c = porLlave.get(llave)
    if (!c) {
      c = {
        proceso: r.proceso,
        terceroId: r.terceroId,
        granularidad: granularidadCuenta(orden.ruta, r.proceso),
        enviado: new Map(),
        recibido: new Map(),
        defecto: new Map(),
        faltante: new Map(),
        saldo: new Map(),
        envios: [],
        recibos: [],
      }
      porLlave.set(llave, c)
    }
    if (r.tipo === 'ENVIO') {
      c.envios.push(r)
      for (const l of r.lineas ?? []) {
        const k = claveLinea(l, c.granularidad)
        const q = num(l.cantidad)
        sumar(c.enviado, k, q)
        sumar(c.saldo, k, q)
      }
    } else {
      c.recibos.push(r)
      for (const l of r.lineas ?? []) {
        const k = claveLinea(l, c.granularidad)
        const f = fisico(l)
        sumar(c.recibido, k, f)
        sumar(c.defecto, k, num(l.defecto))
        sumar(c.saldo, k, -f)
      }
      if (r.cierraEnvio) {
        let falt = 0
        for (const [k, v] of c.saldo) {
          if (v > 0) {
            sumar(c.faltante, k, v)
            falt += v
          }
          c.saldo.set(k, 0)
        }
        cierres.push({ remision: r, faltante: falt })
      }
    }
  }
  return { cuentas: [...porLlave.values()], cierres }
}

/**
 * Disponible para enviar a `proceso` por clave (puede traer negativos si hubo inconsistencias):
 * lo recibido físico del proceso anterior de la ruta (o lo cortado si es el primero)
 * menos lo ya enviado a este proceso.
 */
export function disponiblePara(orden: OrdenCorte, cuentas: Cuenta[], proceso: Proceso): Conteo {
  const m: Conteo = new Map()
  const i = orden.ruta.indexOf(proceso)
  if (i < 0) return m
  const g = granularidadDisponible(orden.ruta, proceso)
  if (i === 0) {
    for (const [base, curva] of Object.entries(orden.curva) as [Base, Record<string, number> | undefined][]) {
      if (!curva) continue
      for (const [talla, q] of Object.entries(curva)) sumar(m, clave(talla, base), num(q))
    }
  } else {
    const anterior = orden.ruta[i - 1]
    for (const c of cuentas) {
      if (c.proceso !== anterior) continue
      for (const [k, v] of c.recibido) sumar(m, proyectar(k, g), v)
    }
  }
  for (const c of cuentas) {
    if (c.proceso !== proceso) continue
    for (const [k, v] of c.enviado) sumar(m, proyectar(k, g), -v)
  }
  return m
}

// ---------- Calidad e ingreso ----------

/** Lo que volvió (físico) del último proceso de la ruta, por talla + tono. Sin ruta: lo cortado. */
export function llegadoACalidad(orden: OrdenCorte, cuentas: Cuenta[]): Conteo {
  const m: Conteo = new Map()
  const ultimo = orden.ruta[orden.ruta.length - 1]
  if (!ultimo) {
    for (const curva of Object.values(orden.curva)) {
      if (!curva) continue
      for (const [talla, q] of Object.entries(curva)) sumar(m, claveCalidad(talla, ''), num(q))
    }
    return m
  }
  for (const c of cuentas) {
    if (c.proceso !== ultimo) continue
    for (const [k, v] of c.recibido) {
      const { talla, tono } = partesClave(k)
      sumar(m, claveCalidad(talla, tono), v)
    }
  }
  return m
}

export interface ConteoCalidad {
  revisado: Conteo
  primera: Conteo
  segunda: Conteo
}

export function conteoInspecciones(ordenId: string, inspecciones: InspeccionCalidad[]): ConteoCalidad {
  const res: ConteoCalidad = { revisado: new Map(), primera: new Map(), segunda: new Map() }
  for (const ins of inspecciones) {
    if (ins.ordenCorteId !== ordenId) continue
    for (const l of ins.lineas ?? []) {
      const k = claveCalidad(l.talla, l.tono ?? '')
      sumar(res.revisado, k, num(l.primera) + num(l.segunda))
      sumar(res.primera, k, num(l.primera))
      sumar(res.segunda, k, num(l.segunda))
    }
  }
  return res
}

export function conteoIngresos(ordenId: string, ingresos: IngresoBodega[]): { primera: Conteo; segunda: Conteo } {
  const res = { primera: new Map() as Conteo, segunda: new Map() as Conteo }
  for (const ing of ingresos) {
    if (ing.ordenCorteId !== ordenId) continue
    for (const l of ing.lineas ?? []) {
      const k = claveCalidad(l.talla, l.tono ?? '')
      sumar(l.calidad === 'SEGUNDA' ? res.segunda : res.primera, k, num(l.cantidad))
    }
  }
  return res
}

// ---------- Balance ----------

export interface BalanceDetallado extends BalanceLote {
  cuentas: Cuenta[]
  cierres: Cierre[]
}

/**
 * Balance del lote. `terceros` es opcional: si viene, el atraso sin fecha estimada se mide
 * contra `diasEstimados` del tercero.
 */
export function calcularBalance(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  hoy: Fecha,
  terceros?: Tercero[],
): BalanceDetallado {
  const { cuentas, cierres } = cuentasDeOrden(orden, remisiones)
  const cortado = totalCurvaPorBase(orden.curva)

  const procesos: AvanceProceso[] = orden.ruta.map((proceso) => {
    const cs = cuentas.filter((c) => c.proceso === proceso)
    let enviado = 0
    let recibido = 0
    let defecto = 0
    let faltante = 0
    let enPoder = 0
    for (const c of cs) {
      enviado += totalConteo(c.enviado)
      recibido += totalConteo(c.recibido)
      defecto += totalConteo(c.defecto)
      faltante += totalConteo(c.faltante)
      enPoder += enPoderCuenta(c)
    }
    const disponibleParaEnviar = totalConteo(disponiblePara(orden, cuentas, proceso), true)
    const envios = ordenarRemisiones(cs.flatMap((c) => c.envios))
    const recibos = ordenarRemisiones(cs.flatMap((c) => c.recibos))
    const ultimoEnvio = envios[envios.length - 1]
    const primeraFechaEnvio = envios[0]?.fecha
    const ultimaFechaRecibo = recibos.length ? recibos[recibos.length - 1].fecha : undefined
    const fechaEstimadaRegreso = ultimoEnvio?.fechaEstimadaRegreso || undefined

    let diasEnTercero: number | undefined
    if (primeraFechaEnvio) {
      const fin = enPoder === 0 && ultimaFechaRecibo ? ultimaFechaRecibo : hoy
      diasEnTercero = Math.max(0, diasEntre(primeraFechaEnvio, fin))
    }
    let atrasado = false
    if (enPoder > 0 && diasEnTercero !== undefined) {
      if (fechaEstimadaRegreso) atrasado = hoy.slice(0, 10) > fechaEstimadaRegreso.slice(0, 10)
      else {
        const dias = terceros?.find((t) => t.id === ultimoEnvio?.terceroId)?.diasEstimados
        atrasado = typeof dias === 'number' && diasEnTercero > dias
      }
    }
    return {
      proceso,
      terceroId: ultimoEnvio?.terceroId,
      enviado,
      recibido,
      defecto,
      faltante,
      enPoder,
      disponibleParaEnviar,
      primeraFechaEnvio,
      ultimaFechaRecibo,
      fechaEstimadaRegreso,
      diasEnTercero,
      atrasado,
    }
  })

  const llegado = llegadoACalidad(orden, cuentas)
  const cal = conteoInspecciones(orden.id, inspecciones)
  const ing = conteoIngresos(orden.id, ingresos)

  let pendienteCalidad = 0
  for (const [k, v] of llegado) pendienteCalidad += Math.max(0, v - (cal.revisado.get(k) ?? 0))
  const primera = totalConteo(cal.primera)
  const segunda = totalConteo(cal.segunda)
  const revisado = primera + segunda
  const ingresadoPrimera = totalConteo(ing.primera)
  const ingresadoSegunda = totalConteo(ing.segunda)
  const ingresado = ingresadoPrimera + ingresadoSegunda
  const faltanteTotal = procesos.reduce((s, p) => s + p.faltante, 0)

  const hayEnvios = cuentas.some((c) => c.envios.length > 0 && orden.ruta.includes(c.proceso))
  const enPoderTotal = procesos.reduce((s, p) => s + p.enPoder, 0)
  const disponiblePosterior = procesos.slice(1).reduce((s, p) => s + p.disponibleParaEnviar, 0)
  const todoIngresado = ingresadoPrimera >= primera && ingresadoSegunda >= segunda

  let estado: EstadoLote
  if (orden.anulada) estado = 'ANULADO'
  else if (!hayEnvios) estado = 'CORTADO'
  else if (enPoderTotal === 0 && disponiblePosterior === 0 && pendienteCalidad > 0) estado = 'EN_CALIDAD'
  else if (enPoderTotal === 0 && pendienteCalidad === 0 && todoIngresado && cortado - faltanteTotal === revisado)
    estado = 'TERMINADO'
  else estado = 'EN_PROCESO'

  let etapaActual: BalanceLote['etapaActual']
  if (!hayEnvios) etapaActual = 'CORTE'
  else if (estado === 'TERMINADO') etapaActual = 'BODEGA'
  else if (enPoderTotal > 0) {
    let mejor = procesos[0]
    for (const p of procesos) if (p.enPoder >= mejor.enPoder) mejor = p
    etapaActual = mejor.proceso
  } else if (pendienteCalidad > 0 || revisado > ingresado) etapaActual = 'CALIDAD'
  else {
    // Nada en poder de terceros: las prendas esperan en sede después del último proceso al que se envió.
    const conEnvio = procesos.filter((p) => p.enviado > 0)
    etapaActual = conEnvio.length ? conEnvio[conEnvio.length - 1].proceso : 'CORTE'
  }

  return {
    ordenCorteId: orden.id,
    cortado,
    procesos,
    pendienteCalidad,
    primera,
    segunda,
    ingresado,
    faltanteTotal,
    estado,
    etapaActual,
    cuentas,
    cierres,
  }
}
