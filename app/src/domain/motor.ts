/**
 * Motor interno del dominio (no se exporta desde index.ts).
 *
 * Lleva la "cuenta corriente" de cada lote con cada tercero por proceso y por clave
 * (talla [+ tono]) y calcula el balance completo del lote. Lo usan balance,
 * validaciones, liquidación, reportes y costos para que todos cuenten igual.
 */
import type {
  AvanceArreglo, AvanceProceso, BalanceLote, Curva, EstadoLote, Fecha, IngresoBodega,
  InspeccionCalidad, LineaRemision, OrdenCorte, Proceso, Remision, Tercero, TipoTercero, Tono,
} from './types'
import { DIAS_ARREGLO } from './types'

// ---------- Nombres para mensajes ----------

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

/** `fecha` + `dias` días calendario (YYYY-MM-DD). */
export function sumarDiasFecha(fecha: Fecha, dias: number): Fecha {
  const d = new Date(`${fecha.slice(0, 10)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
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
 * T  = solo talla (antes de tintorería el tono no importa).
 * TT = talla + tono (de tintorería en adelante).
 */
export type Granularidad = 'T' | 'TT'

const SEP = '|'

export function clave(talla: string, tono?: string): string {
  return `${talla}${SEP}${tono ?? ''}`
}

export function partesClave(k: string): { talla: string; tono: string } {
  const [talla, tono] = k.split(SEP)
  return { talla, tono: tono ?? '' }
}

export function proyectar(k: string, g: Granularidad): string {
  if (g === 'TT') return k
  return clave(partesClave(k).talla)
}

export function claveLinea(l: LineaRemision, g: Granularidad): string {
  return proyectar(clave(l.talla, l.tono || undefined), g)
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
  if (iP < 0) return proceso === 'CONFECCION' ? 'T' : 'TT'
  return iT >= 0 && iT <= iP ? 'TT' : 'T'
}

/** Granularidad con que se mide lo disponible para enviar a un proceso. */
export function granularidadDisponible(ruta: readonly Proceso[], proceso: Proceso): Granularidad {
  const iT = ruta.indexOf('TINTORERIA')
  const iP = ruta.indexOf(proceso)
  return iT >= 0 && iP >= 0 && iT < iP ? 'TT' : 'T'
}

/** ¿Las líneas de este proceso deben traer tono? (envío a tintorería en adelante). */
export function exigeTono(ruta: readonly Proceso[], proceso: Proceso): boolean {
  return ruta.includes(proceso) && granularidadCuenta(ruta, proceso) === 'TT'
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

/** Total de piezas de una curva por talla (lo que no sea número cuenta 0). */
export function sumaCurva(curva: Curva | undefined | null): number {
  let t = 0
  for (const q of Object.values(curva ?? {})) t += num(q)
  return t
}

// ---------- Etiquetas para mensajes ----------

export function nombreTono(cod: string, tonos?: Tono[]): string {
  const t = tonos?.find((x) => x.cod === cod)
  return t ? `${t.nombre} (${t.cod})` : cod
}

/** "Talla 10" o "Talla 10 Industrial (IN)". */
export function etiquetaClave(k: string, tonos?: Tono[]): string {
  const { talla, tono } = partesClave(k)
  return tono ? `Talla ${talla} ${nombreTono(tono, tonos)}` : `Talla ${talla}`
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
  /** true = cuenta de ARREGLO (remisiones con `arreglo: true`), siempre por talla + tono. */
  arreglo?: boolean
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
 *
 * Solo cuenta las remisiones NORMALES: las de arreglo (`arreglo: true`) van aparte en `cuentasArregloDeOrden`
 * y no tocan el avance de los procesos.
 */
export function cuentasDeOrden(orden: OrdenCorte, remisiones: Remision[]): { cuentas: Cuenta[]; cierres: Cierre[] } {
  return llevarCuentas(orden, remisiones, false)
}

/**
 * Cuentas de ARREGLO del lote con cada (proceso, tercero): mismas reglas de la cuenta corriente
 * (ENVIO suma, RECIBO resta lo físico, `cierraEnvio` pasa el saldo a faltante), siempre por talla + tono.
 */
export function cuentasArregloDeOrden(orden: OrdenCorte, remisiones: Remision[]): { cuentas: Cuenta[]; cierres: Cierre[] } {
  return llevarCuentas(orden, remisiones, true)
}

function llevarCuentas(orden: OrdenCorte, remisiones: Remision[], arreglo: boolean): { cuentas: Cuenta[]; cierres: Cierre[] } {
  const porLlave = new Map<string, Cuenta>()
  const cierres: Cierre[] = []
  const propias = ordenarRemisiones(remisiones.filter((r) => r.ordenCorteId === orden.id && Boolean(r.arreglo) === arreglo))
  for (const r of propias) {
    const llave = `${r.proceso}#${r.terceroId}`
    let c = porLlave.get(llave)
    if (!c) {
      c = {
        proceso: r.proceso,
        terceroId: r.terceroId,
        granularidad: arreglo ? 'TT' : granularidadCuenta(orden.ruta, r.proceso),
        enviado: new Map(),
        recibido: new Map(),
        defecto: new Map(),
        faltante: new Map(),
        saldo: new Map(),
        envios: [],
        recibos: [],
      }
      if (arreglo) c.arreglo = true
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
    for (const [talla, q] of Object.entries(orden.curva ?? {})) sumar(m, clave(talla), num(q))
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
    for (const [talla, q] of Object.entries(orden.curva ?? {})) sumar(m, claveCalidad(talla, ''), num(q))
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
  /** primera + segunda + arreglo + baja. */
  revisado: Conteo
  primera: Conteo
  segunda: Conteo
  arreglo: Conteo
  baja: Conteo
}

export function conteoInspecciones(ordenId: string, inspecciones: InspeccionCalidad[]): ConteoCalidad {
  const res: ConteoCalidad = { revisado: new Map(), primera: new Map(), segunda: new Map(), arreglo: new Map(), baja: new Map() }
  for (const ins of inspecciones) {
    if (ins.ordenCorteId !== ordenId) continue
    for (const l of ins.lineas ?? []) {
      const k = claveCalidad(l.talla, l.tono ?? '')
      sumar(res.revisado, k, num(l.primera) + num(l.segunda) + num(l.arreglo) + num(l.baja))
      sumar(res.primera, k, num(l.primera))
      sumar(res.segunda, k, num(l.segunda))
      sumar(res.arreglo, k, num(l.arreglo))
      sumar(res.baja, k, num(l.baja))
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

// ---------- Arreglos ----------

/** Llave de una cuenta / destino: proceso + tercero. */
export function llaveTercero(proceso: Proceso, terceroId: string): string {
  return `${proceso}#${terceroId}`
}

export function partesLlaveTercero(k: string): { proceso: Proceso; terceroId: string } {
  const i = k.indexOf('#')
  return { proceso: k.slice(0, i) as Proceso, terceroId: k.slice(i + 1) }
}

/** Lo marcado en calidad para un destino (ARREGLO o BAJA), por (proceso#tercero) y talla + tono. */
export function marcadoDestinos(ordenId: string, inspecciones: InspeccionCalidad[], tipo: 'ARREGLO' | 'BAJA'): Map<string, Conteo> {
  const res = new Map<string, Conteo>()
  for (const ins of inspecciones) {
    if (ins.ordenCorteId !== ordenId) continue
    for (const d of ins.destinos ?? []) {
      if (d.tipo !== tipo) continue
      const llave = llaveTercero(d.proceso, d.terceroId)
      let m = res.get(llave)
      if (!m) res.set(llave, (m = new Map()))
      for (const l of d.lineas ?? []) sumar(m, claveCalidad(l.talla, l.tono ?? ''), num(l.cantidad))
    }
  }
  return res
}

/**
 * Marcado para arreglo y aún sin remisión de ENVIO de arreglo, por (proceso#tercero) y talla + tono
 * (nunca negativo).
 */
export function porEnviarArreglo(orden: OrdenCorte, inspecciones: InspeccionCalidad[], cuentasArreglo: Cuenta[]): Map<string, Conteo> {
  const res = new Map<string, Conteo>()
  for (const [llave, marcado] of marcadoDestinos(orden.id, inspecciones, 'ARREGLO')) {
    const c = cuentasArreglo.find((x) => llaveTercero(x.proceso, x.terceroId) === llave)
    const m: Conteo = new Map()
    for (const [k, v] of marcado) {
      const falta = v - (c?.enviado.get(k) ?? 0)
      if (falta > 0) m.set(k, falta)
    }
    if (m.size > 0) res.set(llave, m)
  }
  return res
}

/** Lo que volvió (físico) de los arreglos, por talla + tono: vuelve a quedar pendiente de calidad. */
export function recibidoDeArreglos(cuentasArreglo: Cuenta[]): Conteo {
  const m: Conteo = new Map()
  for (const c of cuentasArreglo) {
    for (const [k, v] of c.recibido) {
      const { talla, tono } = partesClave(k)
      sumar(m, claveCalidad(talla, tono), v)
    }
  }
  return m
}

/**
 * Pendiente de calidad por talla + tono: lo que llegó del último proceso + lo que volvió de arreglos
 * − lo revisado (primera + segunda + arreglo + baja). Solo claves con pendiente > 0.
 */
export function pendienteCalidadPorClave(
  orden: OrdenCorte,
  cuentas: Cuenta[],
  cuentasArreglo: Cuenta[],
  revisado: Conteo,
): Conteo {
  const total: Conteo = new Map()
  for (const [k, v] of llegadoACalidad(orden, cuentas)) sumar(total, k, v)
  for (const [k, v] of recibidoDeArreglos(cuentasArreglo)) sumar(total, k, v)
  const res: Conteo = new Map()
  for (const [k, v] of total) {
    const p = v - (revisado.get(k) ?? 0)
    if (p > 0) res.set(k, p)
  }
  return res
}

/**
 * Fecha en que debía volver el arreglo con un tercero: la estimada del ÚLTIMO envío de arreglo o, si no la trae,
 * su fecha + DIAS_ARREGLO. undefined si no hay envíos.
 */
export function regresoArreglo(c: Cuenta): Fecha | undefined {
  const envios = ordenarRemisiones(c.envios)
  const ultimo = envios[envios.length - 1]
  return ultimo ? ultimo.fechaEstimadaRegreso || sumarDiasFecha(ultimo.fecha, DIAS_ARREGLO) : undefined
}

// ---------- Balance ----------

export interface BalanceDetallado extends BalanceLote {
  cuentas: Cuenta[]
  cierres: Cierre[]
  cuentasArreglo: Cuenta[]
  cierresArreglo: Cierre[]
}

/**
 * Balance del lote. `terceros` es opcional: si viene, el atraso sin fecha estimada se mide
 * contra `diasEstimados` del tercero.
 *
 * Arreglos (v3): las remisiones con `arreglo: true` no cuentan en `procesos`; van en `arreglos` por
 * (tercero, proceso). Lo que vuelve de arreglo queda otra vez pendiente de calidad. El lote solo queda
 * TERMINADO cuando no hay nada en terceros, en arreglo, por enviar a arreglo ni pendiente de calidad,
 * todo lo de primera/segunda ingresó y primera + segunda + bajas + faltanteTotal = cortado.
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
  const { cuentas: cuentasArreglo, cierres: cierresArreglo } = cuentasArregloDeOrden(orden, remisiones)
  const cortado = sumaCurva(orden.curva)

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

  // Arreglos por (tercero, proceso), en el orden de la ruta.
  const arreglos: AvanceArreglo[] = [...cuentasArreglo]
    .sort((a, b) => orden.ruta.indexOf(a.proceso) - orden.ruta.indexOf(b.proceso))
    .map((c) => {
      const enPoder = enPoderCuenta(c)
      const fechaEstimadaRegreso = regresoArreglo(c)
      return {
        terceroId: c.terceroId,
        proceso: c.proceso,
        enviado: totalConteo(c.enviado),
        recibido: totalConteo(c.recibido),
        faltante: totalConteo(c.faltante),
        enPoder,
        fechaEstimadaRegreso,
        atrasado: enPoder > 0 && fechaEstimadaRegreso !== undefined && hoy.slice(0, 10) > fechaEstimadaRegreso.slice(0, 10),
      }
    })
  const enArreglo = arreglos.reduce((s, a) => s + a.enPoder, 0)
  let arregloPorEnviar = 0
  for (const m of porEnviarArreglo(orden, inspecciones, cuentasArreglo).values()) arregloPorEnviar += totalConteo(m)

  const cal = conteoInspecciones(orden.id, inspecciones)
  const ing = conteoIngresos(orden.id, ingresos)

  const pendienteCalidad = totalConteo(pendienteCalidadPorClave(orden, cuentas, cuentasArreglo, cal.revisado))
  const primera = totalConteo(cal.primera)
  const segunda = totalConteo(cal.segunda)
  const bajas = totalConteo(cal.baja)
  const ingresadoPrimera = totalConteo(ing.primera)
  const ingresadoSegunda = totalConteo(ing.segunda)
  const ingresado = ingresadoPrimera + ingresadoSegunda
  const faltanteTotal = procesos.reduce((s, p) => s + p.faltante, 0) + arreglos.reduce((s, a) => s + a.faltante, 0)

  const hayEnvios = cuentas.some((c) => c.envios.length > 0 && orden.ruta.includes(c.proceso))
  const enPoderTotal = procesos.reduce((s, p) => s + p.enPoder, 0)
  const disponiblePosterior = procesos.slice(1).reduce((s, p) => s + p.disponibleParaEnviar, 0)
  const todoIngresado = ingresadoPrimera >= primera && ingresadoSegunda >= segunda
  const nadaAfuera = enPoderTotal === 0 && enArreglo === 0 && arregloPorEnviar === 0

  let estado: EstadoLote
  if (orden.anulada) estado = 'ANULADO'
  else if (!hayEnvios) estado = 'CORTADO'
  else if (nadaAfuera && disponiblePosterior === 0 && pendienteCalidad > 0) estado = 'EN_CALIDAD'
  else if (nadaAfuera && pendienteCalidad === 0 && todoIngresado && primera + segunda + bajas + faltanteTotal === cortado)
    estado = 'TERMINADO'
  else estado = 'EN_PROCESO'

  let etapaActual: BalanceLote['etapaActual']
  if (!hayEnvios) etapaActual = 'CORTE'
  else if (estado === 'TERMINADO') etapaActual = 'BODEGA'
  else if (enPoderTotal > 0 || enArreglo > 0) {
    // Donde haya más prendas en poder de terceros; el arreglo gana solo si tiene más que cualquier proceso.
    let mejor = procesos[0]
    for (const p of procesos) if (p.enPoder >= mejor.enPoder) mejor = p
    etapaActual = enArreglo > (mejor?.enPoder ?? 0) ? 'ARREGLO' : mejor.proceso
  } else if (arregloPorEnviar > 0 && arregloPorEnviar >= pendienteCalidad) etapaActual = 'ARREGLO'
  else if (pendienteCalidad > 0 || primera + segunda > ingresado) etapaActual = 'CALIDAD'
  else {
    // Nada en poder de terceros: las prendas esperan en sede después del último proceso al que se envió.
    const conEnvio = procesos.filter((p) => p.enviado > 0)
    etapaActual = conEnvio.length ? conEnvio[conEnvio.length - 1].proceso : 'CORTE'
  }

  return {
    ordenCorteId: orden.id,
    cortado,
    procesos,
    arreglos,
    enArreglo,
    arregloPorEnviar,
    bajas,
    pendienteCalidad,
    primera,
    segunda,
    ingresado,
    faltanteTotal,
    estado,
    etapaActual,
    cuentas,
    cierres,
    cuentasArreglo,
    cierresArreglo,
  }
}
