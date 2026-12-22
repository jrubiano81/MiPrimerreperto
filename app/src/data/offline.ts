import type {
  AbonoCartera, Caja, CierreCaja, Cliente, CodigoBarras, ConsumoRollo, ConteoFisico, EstadoSync, IngresoBodega,
  InspeccionCalidad, Insumo, LineaSku, Maestros, MovimientoCaja, MovimientoMaterial, MovimientoProducto,
  NuevaInspeccion, NuevaOrdenCorte, NuevaRemision, NuevaVenta, NuevoAbono, NuevoCierreCaja, NuevoConteo, NuevoIngreso,
  NuevoMovimientoCaja, NuevoMovimientoMaterial, NuevoRollo, NuevoTraslado, OrdenCorte, Referencia, Remision, RolloTela,
  Sku, Tela, Tercero, Tono, Traslado, Venta,
} from '../domain/types'
import { RepoError, type ListaSync, type Repo, type RepoNube } from './repo'

/**
 * Caja sin internet (v4). `RepoConCola` envuelve otro Repo (el de Supabase) y lo deja trabajar sin señal:
 *
 * - LECTURAS: el celular tiene copia de todo (IndexedDB; si no hay, localStorage) y siempre responde de ahí. Con señal,
 *   primero baja SOLO lo que cambió desde la última vez (clase `Copias`, SQL 0007). Las ventas se guardan TODAS: el stock y la
 *   cartera se calculan con el historial completo; con solo las recientes saldrían prendas y cupos que no existen.
 * - ESCRITURAS DE LA CAJA (venta, abono, cliente, base/gasto/retiro, cierre, crear/recibir traslado, conteo): sin
 *   señal van a una COLA persistente y devuelven el documento sin `sincronizadoEn`. Las listas incluyen lo que está
 *   en cola (y los movimientos de producto que dejarán los traslados y conteos) para que el stock y el cuadre se vean
 *   bien sin señal.
 * - Al volver la señal (evento 'online', `sincronizar()` y cada `intervaloMs`) manda la cola EN ORDEN. El repo de la
 *   nube es idempotente por id: reenviar no duplica. Si la nube RECHAZA un documento (RepoError de validación), no se
 *   pierde: queda en la cola marcado con el error (`estadoSync().error`) y se sigue con los demás. Los rechazados solo
 *   se reintentan con `sincronizar()` (botón "Reintentar"), o se descartan con `descartarDeCola(id)`.
 * - ESCRITURAS DE PRODUCCIÓN (órdenes, remisiones, calidad, rollos…) sin señal: RepoError "Sin señal: esto necesita
 *   internet. Las ventas sí se guardan sin señal".
 *
 * Uso: `new RepoConCola(new SupabaseRepo(url, llave))`.
 */

// ---------------------------------------------------------------- Errores de red

/** Error de red (sin señal). Es un RepoError para que la UI lo muestre igual que los demás. */
export class ErrorSinSenal extends RepoError {
  readonly sinSenal = true
  constructor(mensaje = 'Sin señal: no se pudo hablar con el servidor.') {
    super([{ campo: 'red', mensaje }])
  }
}

export const MENSAJE_SOLO_EN_LINEA = 'Sin señal: esto necesita internet. Las ventas sí se guardan sin señal.'

const PATRON_RED =
  /failed to fetch|fetch failed|networkerror|network request failed|network error|load failed|err_internet|err_network|econnrefused|econnreset|enotfound|etimedout|socket hang up/i

/** ¿El error es por falta de señal (y no un rechazo de la nube)? */
export function esErrorDeRed(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  if ((e as { sinSenal?: unknown }).sinSenal === true) return true
  if (e instanceof RepoError) return false // validación o permisos: la nube sí respondió
  const nombre = (e as { name?: unknown }).name
  if (nombre === 'AuthRetryableFetchError') return true
  const msg = (e as { message?: unknown }).message
  return typeof msg === 'string' && PATRON_RED.test(msg)
}

// ---------------------------------------------------------------- Almacén en el celular

/** Dónde se guardan la cola y las copias. Todo como texto (JSON). */
export interface Almacen {
  leer(clave: string): Promise<string | undefined>
  guardar(clave: string, valor: string): Promise<void>
  borrar(clave: string): Promise<void>
  /** Guarda (o borra, con null) varias claves TODO o NADA. Falla si no se pudo. */
  guardarVarios(entradas: Entrada[]): Promise<void>
}
export type Entrada = [clave: string, valor: string | null]

/** En memoria (pruebas, o si el navegador no deja guardar nada). */
export class AlmacenMemoria implements Almacen {
  readonly datos = new Map<string, string>()
  async leer(clave: string) { return this.datos.get(clave) }
  async guardar(clave: string, valor: string) { this.datos.set(clave, valor) }
  async borrar(clave: string) { this.datos.delete(clave) }
  async guardarVarios(entradas: Entrada[]) {
    for (const [k, v] of entradas) if (v === null) this.datos.delete(k); else this.datos.set(k, v)
  }
}

/** localStorage (≈5 MB). Respaldo si no hay IndexedDB. */
class AlmacenLocalStorage implements Almacen {
  private readonly prefijo: string
  constructor(prefijo: string) { this.prefijo = prefijo }
  async leer(clave: string) { return localStorage.getItem(this.prefijo + clave) ?? undefined }
  async guardar(clave: string, valor: string) { localStorage.setItem(this.prefijo + clave, valor) }
  async borrar(clave: string) { localStorage.removeItem(this.prefijo + clave) }
  /** Aquí no hay "todo o nada", pero la marca va de última: si se llena a la mitad, lo que falte se vuelve a pedir. */
  async guardarVarios(entradas: Entrada[]) {
    for (const [k, v] of entradas) await (v === null ? this.borrar(k) : this.guardar(k, v))
  }
}

/** IndexedDB (cabe mucho más: ventas, códigos de barras, ingresos…). Sin dependencias. */
class AlmacenIndexedDB implements Almacen {
  private readonly db: Promise<IDBDatabase>
  constructor(nombre: string) {
    this.db = new Promise((ok, mal) => {
      const r = indexedDB.open(nombre, 1)
      r.onupgradeneeded = () => { r.result.createObjectStore('kv') }
      r.onsuccess = () => ok(r.result)
      r.onerror = () => mal(r.error)
      r.onblocked = () => mal(new Error('IndexedDB bloqueado'))
    })
  }
  private async tx<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db
    return new Promise((ok, mal) => {
      const t = db.transaction('kv', modo)
      const req = f(t.objectStore('kv'))
      t.oncomplete = () => ok(req.result)
      t.onerror = () => mal(t.error)
      t.onabort = () => mal(t.error)
    })
  }
  async leer(clave: string) {
    const v = await this.tx('readonly', (s) => s.get(clave))
    return typeof v === 'string' ? v : undefined
  }
  async guardar(clave: string, valor: string) { await this.tx('readwrite', (s) => s.put(valor, clave)) }
  async borrar(clave: string) { await this.tx('readwrite', (s) => s.delete(clave)) }
  async guardarVarios(entradas: Entrada[]) {
    const db = await this.db
    await new Promise<void>((ok, mal) => {
      const t = db.transaction('kv', 'readwrite')
      const s = t.objectStore('kv')
      for (const [k, v] of entradas) if (v === null) s.delete(k); else s.put(v, k)
      t.oncomplete = () => ok()
      t.onerror = () => mal(t.error)
      t.onabort = () => mal(t.error)
    })
  }
}

/**
 * IndexedDB; si falla (modo privado, celular lleno), localStorage; si tampoco, memoria. El respaldo es por clave: lo que
 * no cupo en IndexedDB queda en el respaldo hasta que se pueda guardar bien, y al leer manda el respaldo (es más nuevo).
 */
export function almacenNavegador(nombre = 'df-erp-offline'): Almacen {
  const respaldo: Almacen = typeof localStorage !== 'undefined' ? new AlmacenLocalStorage(`${nombre}:`) : new AlmacenMemoria()
  if (typeof indexedDB === 'undefined') return respaldo
  return conRespaldo(new AlmacenIndexedDB(nombre), respaldo)
}

/** Usa `principal`; lo que no se pueda guardar ahí va a `respaldo`, sin perder de vista ninguno de los dos. */
export function conRespaldo(principal: Almacen, respaldo: Almacen): Almacen {
  return {
    async leer(k) {
      const r = await respaldo.leer(k).catch(() => undefined)
      if (r !== undefined) return r
      try { return await principal.leer(k) } catch { return undefined }
    },
    async guardar(k, v) {
      try {
        await principal.guardar(k, v)
      } catch {
        await respaldo.guardar(k, v)
        return
      }
      await respaldo.borrar(k).catch(() => undefined)
    },
    async borrar(k) {
      await principal.borrar(k).catch(() => undefined)
      await respaldo.borrar(k).catch(() => undefined)
    },
    // Son copias de la nube (grandes): si no caben no se pasan al respaldo, se vuelven a bajar.
    guardarVarios: (entradas) => principal.guardarVarios(entradas),
  }
}

// ---------------------------------------------------------------- Cola

/** Escrituras que pueden esperar a la señal (solo las de la caja). */
export type OpCola =
  | 'guardarCliente' | 'registrarVenta' | 'registrarAbono' | 'registrarMovimientoCaja' | 'registrarCierreCaja'
  | 'crearTraslado' | 'recibirTraslado' | 'registrarConteo'

export interface ItemCola {
  /** Id del item en la cola (no del documento). */
  id: string
  op: OpCola
  args: unknown[]
  /** Para mostrar: 'Venta M1-0005', 'Abono de $50.000'… */
  etiqueta: string
  creadoEn: string
  intentos: number
  /** La nube lo rechazó (validación): queda aquí para revisar. */
  error?: string
}

export interface OpcionesCola {
  almacen?: Almacen
  /** ¿Hay señal? Por defecto navigator.onLine. */
  enLinea?: () => boolean
  /** Cada cuánto intenta mandar la cola (ms). 0 = nunca solo. Por defecto 30 s. */
  intervaloMs?: number
  /** Tiempo máximo de espera de la nube antes de tratarlo como sin señal (ms). Por defecto 12 s. */
  esperaMs?: number
  /** Escuchar los eventos 'online' del navegador (por defecto sí, si hay window). */
  escucharEventos?: boolean
  /** Bajar todo lo que la caja necesita al arrancar (por defecto sí, si hay window). */
  precargarAlIniciar?: boolean
}

type Doc = Record<string, unknown>
type Filtro = Record<string, unknown> | undefined

/** Listas que se guardan en el celular: cómo se identifica cada documento y cómo se filtra sin señal. */
const vacio = (v: unknown) => v === undefined || v === null || v === ''
const igual = (x: Doc, f: Filtro, campo: string) => vacio(f?.[campo]) || x[campo] === f?.[campo]
const enRango = (x: Doc, f: Filtro) =>
  (vacio(f?.desde) || String(x.fecha) >= String(f?.desde)) && (vacio(f?.hasta) || String(x.fecha) <= String(f?.hasta))
/** `orden`: el mismo de la nube ('-' = de mayor a menor), para que las pantallas vean igual con y sin señal. */
const POR_FECHA = ['fecha', 'creadoEn', 'id'] as const
const LISTAS: Record<ListaSync, { id: (x: Doc) => string; orden: readonly string[]; filtro: (x: Doc, f: Filtro) => boolean }> = {
  listarOrdenesCorte: {
    id: (x: Doc) => String(x.id), orden: ['-numero'],
    filtro: (x: Doc, f: Filtro) => igual(x, f, 'sateliteId') && enRango(x, f) && (!!f?.incluirAnuladas || !x.anulada),
  },
  listarRemisiones: { id: (x: Doc) => String(x.id), orden: ['numero'], filtro: (x: Doc, f: Filtro) => igual(x, f, 'ordenCorteId') && igual(x, f, 'terceroId') },
  listarInspecciones: { id: (x: Doc) => String(x.id), orden: ['creadoEn', 'id'], filtro: (x: Doc, f: Filtro) => igual(x, f, 'ordenCorteId') },
  listarIngresos: { id: (x: Doc) => String(x.id), orden: ['creadoEn', 'id'], filtro: (x: Doc, f: Filtro) => igual(x, f, 'ordenCorteId') },
  listarRollos: { id: (x: Doc) => String(x.id), orden: ['numero'], filtro: (x: Doc, f: Filtro) => igual(x, f, 'telaId') },
  listarMovimientosMaterial: {
    id: (x: Doc) => String(x.id), orden: ['numero'], filtro: (x: Doc, f: Filtro) => igual(x, f, 'materialId') && igual(x, f, 'ordenCorteId'),
  },
  listarCodigosBarras: { id: (x: Doc) => String(x.sku), orden: ['codigo'], filtro: () => true },
  listarClientes: { id: (x: Doc) => String(x.id), orden: ['nombre', 'id'], filtro: () => true },
  listarVentas: {
    id: (x: Doc) => String(x.id), orden: POR_FECHA,
    filtro: (x: Doc, f: Filtro) =>
      enRango(x, f) && igual(x, f, 'bodega') && igual(x, f, 'cajaPrefijo') && igual(x, f, 'clienteId'),
  },
  listarAbonos: { id: (x: Doc) => String(x.id), orden: POR_FECHA, filtro: (x: Doc, f: Filtro) => igual(x, f, 'clienteId') },
  listarMovimientosCaja: { id: (x: Doc) => String(x.id), orden: POR_FECHA, filtro: (x: Doc, f: Filtro) => igual(x, f, 'cajaPrefijo') && enRango(x, f) },
  listarCierresCaja: { id: (x: Doc) => String(x.id), orden: ['fecha', 'cajaPrefijo', 'id'], filtro: (x: Doc, f: Filtro) => igual(x, f, 'cajaPrefijo') && enRango(x, f) },
  listarTraslados: {
    id: (x: Doc) => String(x.id), orden: POR_FECHA,
    filtro: (x: Doc, f: Filtro) =>
      (vacio(f?.bodega) || x.origen === f?.bodega || x.destino === f?.bodega) && igual(x, f, 'estado'),
  },
  listarConteos: { id: (x: Doc) => String(x.id), orden: POR_FECHA, filtro: (x: Doc, f: Filtro) => igual(x, f, 'bodega') },
  listarMovimientosProducto: {
    id: (x: Doc) => String(x.id), orden: ['creadoEn', 'id'],
    filtro: (x: Doc, f: Filtro) =>
      igual(x, f, 'bodega') && (vacio(f?.sku) || x.sku === String(f?.sku).trim().toUpperCase()),
  },
}
type NombreLista = ListaSync
const NOMBRES = Object.keys(LISTAS) as NombreLista[]

function comparar(orden: readonly string[]) {
  return (a: Doc, b: Doc): number => {
    for (const campo of orden) {
      const baja = campo.startsWith('-')
      const k = baja ? campo.slice(1) : campo
      const x = a[k] as string | number
      const y = b[k] as string | number
      if (x === y) continue
      return (x < y ? -1 : 1) * (baja ? -1 : 1)
    }
    return 0
  }
}

const copia = <T>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T))
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`
const nuevoId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
/** Fecha en Colombia (UTC−5 todo el año) de una hora ISO. */
const fechaColombia = (iso: string): string => new Date(Date.parse(iso) - 5 * 3_600_000).toISOString().slice(0, 10)
/** La nube pide volver a entrar (sesión acabada). No es culpa del documento: se queda en cola sin marcarlo rechazado. */
const pideEntrar = (e: unknown): boolean => e instanceof RepoError && e.errores.some((x) => x.campo === 'sesion')

/** Clave del documento de cada operación (para no encolar dos veces lo mismo). */
function docId(op: OpCola, args: unknown[]): string {
  return op === 'recibirTraslado' ? String(args[0]) : String((args[0] as Doc).id)
}

function etiquetaDe(op: OpCola, args: unknown[]): string {
  const d = args[0] as Doc
  switch (op) {
    case 'registrarVenta': return `Venta ${d.codigo}`
    case 'registrarAbono': return `Abono de ${pesos(Number(d.valor))}`
    case 'guardarCliente': return `Cliente ${d.nombre}`
    case 'registrarMovimientoCaja': return `${String(d.tipo).charAt(0)}${String(d.tipo).slice(1).toLowerCase()} de ${pesos(Number(d.valor))} (${d.cajaPrefijo})`
    case 'registrarCierreCaja': return `Cierre de ${d.cajaPrefijo} del ${d.fecha}`
    case 'crearTraslado': return `Traslado ${d.codigo}`
    case 'recibirTraslado': return 'Recibo de traslado'
    case 'registrarConteo': return `Conteo de ${d.bodega} del ${d.fecha}`
  }
}

/** Mezcla por id: lo de la nube manda; lo de la cola que no esté se agrega al final. */
function mezclar<T>(base: T[], extra: T[], id: (x: T) => string): T[] {
  const vistos = new Set(base.map(id))
  return [...base, ...extra.filter((x) => !vistos.has(id(x)))]
}

// ---------------------------------------------------------------- Copias de la nube en el celular

/** Con más cambios que estos se juntan con la base (así no se reescribe todo el historial en cada venta). */
const MAX_CAMBIOS_SUELTOS = 300
/** Por si acaso, cada mes se baja todo otra vez. */
const DIAS_COMPLETA = 30

interface EstadoCopias {
  /** Usuario y rol dueños de la copia: otro usuario no hereda lo que este podía ver. */
  quien: string
  marca: number
  /** Lo que todavía no se ha bajado completo. */
  faltan: (NombreLista | 'maestros')[]
  completaEn: string
}
interface CopiaLista {
  /** Todas las filas, en orden. */
  docs: Doc[]
  /** Lo que ha cambiado desde la última vez que se guardó la base (null = se borró). */
  sueltos: Map<string, Doc | null>
}

/**
 * Copia de cada lista, al día con la nube bajando solo lo que cambió.
 * En el almacén: `sync:base:<lista>` (todo), `sync:cambios:<lista>` (lo nuevo, poquito) y `sync:estado` (la marca).
 * Regla que evita perder datos: las listas que cambiaron y la marca se guardan JUNTAS (todo o nada), así que lo guardado
 * siempre está completo hasta su marca, también con la app abierta en dos partes.
 */
class Copias {
  private readonly nube: RepoNube
  private readonly almacen: Almacen
  private readonly listas = new Map<NombreLista, CopiaLista>()
  private datosMaestros?: Maestros
  private estado?: EstadoCopias
  private lectura?: Promise<void>
  private enCurso: Promise<unknown> = Promise.resolve()
  private turno?: Promise<boolean>
  private guardando: Promise<void> = Promise.resolve()
  /** Lo que guardó este celular mientras se bajaba: es más nuevo que lo que viene en camino. */
  private propios: { lista: NombreLista; doc: Doc }[] = []

  constructor(nube: RepoNube, almacen: Almacen) {
    this.nube = nube
    this.almacen = almacen
  }

  private leer(): Promise<void> {
    this.lectura ??= (async () => {
      const json = async <T>(k: string): Promise<T | undefined> => {
        try {
          const t = await this.almacen.leer(k)
          return t === undefined ? undefined : (JSON.parse(t) as T)
        } catch { return undefined }
      }
      const estado = await json<EstadoCopias>('sync:estado')
      await Promise.all(NOMBRES.map(async (n) => {
        const base = await json<Doc[]>(`sync:base:${n}`)
        const cambios = await json<[string, Doc | null][]>(`sync:cambios:${n}`)
        const c: CopiaLista = { docs: base ?? [], sueltos: new Map() }
        this.listas.set(n, c)
        if (cambios) this.aplicar(n, cambios)
        if (!base && estado && !estado.faltan.includes(n)) estado.faltan.push(n)
      }))
      this.datosMaestros = await json<Maestros>('sync:maestros')
      if (!this.datosMaestros && estado && !estado.faltan.includes('maestros')) estado.faltan.push('maestros')
      this.estado = estado
    })()
    return this.lectura
  }

  async lista(n: NombreLista): Promise<Doc[]> {
    await this.leer()
    return this.listas.get(n)!.docs
  }

  async maestros(): Promise<Maestros | undefined> {
    await this.leer()
    return this.datosMaestros
  }

  /** ¿Hay una copia completa (así no sea la última)? */
  async tiene(que: NombreLista | 'maestros'): Promise<boolean> {
    await this.leer()
    return que === 'maestros' ? !!this.datosMaestros : !!this.estado && !this.estado.faltan.includes(que)
  }

  private aplicar(n: NombreLista, cambios: [string, Doc | null][]): void {
    if (!cambios.length) return
    const def = LISTAS[n]
    const c = this.listas.get(n)!
    for (const [id, doc] of cambios) c.sueltos.set(id, doc)
    const nuevos = new Map(cambios)
    const docs = c.docs.filter((x) => !nuevos.has(def.id(x)))
    for (const doc of nuevos.values()) if (doc) docs.push(doc)
    c.docs = docs.sort(comparar(def.orden))
  }

  /** Lo que hay que guardar de una lista: los cambios sueltos o, si ya son muchos, la base entera otra vez. */
  private entradas(n: NombreLista, entera: boolean): Entrada[] {
    const c = this.listas.get(n)!
    if (entera || c.sueltos.size > MAX_CAMBIOS_SUELTOS) {
      c.sueltos = new Map()
      return [[`sync:base:${n}`, JSON.stringify(c.docs)], [`sync:cambios:${n}`, null]]
    }
    return [[`sync:cambios:${n}`, JSON.stringify([...c.sueltos])]]
  }

  /** Guarda en orden. Si el celular está lleno no pasa nada: la copia sigue en memoria y lo guardado sigue completo. */
  private guardar(entradas: Entrada[]): Promise<void> {
    if (this.estado) entradas.push(['sync:estado', JSON.stringify(this.estado)])
    this.guardando = this.guardando.then(() => this.almacen.guardarVarios(entradas)).catch(() => undefined)
    return this.guardando
  }

  /** Un documento que acaba de guardar este celular. */
  async anotar(n: NombreLista, doc: Doc): Promise<void> {
    await this.leer()
    this.propios.push({ lista: n, doc })
    this.aplicar(n, [[LISTAS[n].id(doc), doc]])
    await this.guardar(this.entradas(n, false))
  }

  /**
   * Pone la copia al día. Las pantallas piden 16 listas a la vez: todas comparten la misma bajada. Quien llegue cuando
   * ya hay una andando espera la siguiente (la que anda pudo empezar antes de su cambio). Devuelve si algo cambió.
   */
  ponerAlDia(): Promise<boolean> {
    if (!this.turno) {
      const previo = this.enCurso
      const este = (async () => {
        await previo.catch(() => undefined)
        await new Promise((r) => setTimeout(r, 0))
        this.turno = undefined
        return this.bajar()
      })()
      this.turno = este
      this.enCurso = este
    }
    return this.turno
  }

  private async bajar(): Promise<boolean> {
    await this.leer()
    this.propios = []
    const antes = this.estado
    const c = await this.nube.cambiosDesde(antes?.marca)
    const otro = !!antes && antes.quien !== c.quien
    if (otro) {
      for (const n of NOMBRES) this.listas.set(n, { docs: [], sueltos: new Map() })
      this.datosMaestros = undefined
    }
    // Primera vez, otro usuario, base restaurada (la marca se devolvió) o la revisión del mes: se baja todo.
    const todo = !antes || otro || c.hasta < antes.marca || Date.now() - Date.parse(antes.completaEn) > DIAS_COMPLETA * 86_400_000
    const faltan = new Set<NombreLista | 'maestros'>(todo ? [...NOMBRES, 'maestros'] : antes.faltan)
    const cambiaron = new Set(todo ? [] : [...c.listas, ...c.borrados.map((b) => b.lista)])

    const tocadas = new Map<NombreLista, boolean>()
    let huecos = false
    const bajarLista = async (n: NombreLista) => {
      const def = LISTAS[n]
      if (faltan.has(n)) {
        const filas = (await this.nube.listarCambios(n)) as Doc[]
        this.listas.set(n, { docs: filas.sort(comparar(def.orden)), sueltos: new Map() })
        faltan.delete(n)
        tocadas.set(n, true)
      } else {
        const filas = c.listas.includes(n) ? ((await this.nube.listarCambios(n, antes!.marca)) as Doc[]) : []
        // Primero lo borrado: si una fila se borró y se volvió a crear, vale la que existe.
        const cambios = new Map<string, Doc | null>(c.borrados.filter((b) => b.lista === n).map((b) => [b.id, null]))
        for (const f of filas) cambios.set(def.id(f), f)
        this.aplicar(n, [...cambios])
        if (!tocadas.has(n)) tocadas.set(n, false)
      }
      this.aplicar(n, this.propios.filter((p) => p.lista === n).map((p) => [def.id(p.doc), p.doc]))
    }
    const tareas: Promise<void>[] = NOMBRES.filter((n) => faltan.has(n) || cambiaron.has(n))
      .map((n) => bajarLista(n).catch((e) => { huecos ||= !faltan.has(n); throw e }))
    let maestros = false
    if (faltan.has('maestros') || (!todo && c.maestros)) {
      tareas.push((async () => {
        try { this.datosMaestros = await this.nube.getMaestros() } catch (e) { faltan.add('maestros'); throw e }
        faltan.delete('maestros')
        maestros = true
      })())
    }
    const resultados = await Promise.allSettled(tareas)
    // La marca solo avanza si entró todo lo que cambió. Lo que apenas se está bajando completo queda en `faltan`.
    this.estado = {
      quien: c.quien, marca: huecos ? antes!.marca : c.hasta, faltan: [...faltan],
      completaEn: todo ? new Date().toISOString() : antes.completaEn,
    }
    const entradas = [...tocadas].flatMap(([n, entera]) => this.entradas(n, entera))
    if (maestros) entradas.push(['sync:maestros', JSON.stringify(this.datosMaestros)])
    if (otro) for (const n of NOMBRES) if (!tocadas.has(n)) entradas.push([`sync:base:${n}`, null], [`sync:cambios:${n}`, null])
    if (otro && !maestros) entradas.push(['sync:maestros', null])
    if (entradas.length || c.hasta !== antes?.marca) await this.guardar(entradas)
    const fallo = resultados.find((r) => r.status === 'rejected')
    if (fallo) throw fallo.reason
    return tocadas.size > 0 || maestros
  }
}

// ---------------------------------------------------------------- RepoConCola

export class RepoConCola implements Repo {
  private cola: ItemCola[] = []
  /** Items que esta pestaña ya conoce (para no perder ni revivir los de otra pestaña abierta en el mismo celular). */
  private readonly vistos = new Set<string>()
  private guardado: Promise<void> = Promise.resolve()
  private ultimoSync?: string
  private redCaida = false
  private readonly listo: Promise<void>
  private readonly almacen: Almacen
  private readonly oyentes = new Set<() => void>()
  private readonly memoria = new Map<string, unknown>()
  /** Resultado de los items que se mandaron (para devolverlo a quien esperaba). */
  private readonly resultados = new Map<string, unknown>()
  /** Error original de los rechazados en esta sesión. */
  private readonly rechazos = new Map<string, unknown>()
  private envio: Promise<void> = Promise.resolve()
  private temporizador?: ReturnType<typeof setInterval>
  private readonly alVolverSenal = () => { void this.enviarCola(false).then(() => this.precargar()) }
  private readonly opciones: Required<Pick<OpcionesCola, 'esperaMs'>> & OpcionesCola

  readonly interno: RepoNube
  private readonly copias: Copias

  constructor(interno: RepoNube, opciones: OpcionesCola = {}) {
    this.interno = interno
    const hayVentana = typeof window !== 'undefined'
    this.opciones = { esperaMs: 12_000, ...opciones }
    this.almacen = opciones.almacen ?? almacenNavegador()
    this.copias = new Copias(interno, this.almacen)
    this.listo = this.cargar()
    const cada = opciones.intervaloMs ?? 30_000
    if (cada > 0) {
      this.temporizador = setInterval(() => {
        if (this.cola.some((i) => !i.error) && this.hayRed()) void this.enviarCola(false)
      }, cada)
    }
    if ((opciones.escucharEventos ?? hayVentana) && hayVentana) window.addEventListener('online', this.alVolverSenal)
    if ((opciones.precargarAlIniciar ?? hayVentana) && hayVentana) {
      setTimeout(() => { void this.listo.then(() => this.enviarCola(false)).then(() => this.precargar()) }, 1500)
    }
  }

  /** Quita el intervalo y el evento 'online' (pruebas, o al cerrar sesión). */
  detener(): void {
    if (this.temporizador) clearInterval(this.temporizador)
    if (typeof window !== 'undefined') window.removeEventListener('online', this.alVolverSenal)
  }

  // ---------- Estado y cola ----------

  private hayRed(): boolean {
    if (this.opciones.enLinea) return this.opciones.enLinea()
    return typeof navigator === 'undefined' || navigator.onLine !== false
  }

  private async cargar(): Promise<void> {
    try {
      const c = await this.almacen.leer('cola')
      if (c) this.cola = JSON.parse(c) as ItemCola[]
      for (const i of this.cola) this.vistos.add(i.id)
      this.ultimoSync = (await this.almacen.leer('ultimoSync')) ?? undefined
    } catch {
      this.cola = []
    }
  }

  private avisar(): void {
    for (const cb of this.oyentes) {
      try { cb() } catch { /* un oyente roto no tumba la cola */ }
    }
  }

  /**
   * Guarda la cola en el celular, una vez a la vez. Si la app está abierta en dos partes (el APK y Chrome comparten lo
   * guardado), primero recoge lo que la otra haya encolado: así ninguna le borra ventas a la otra. Mandar algo dos veces
   * no duplica (la nube reconoce el id).
   */
  private persistirCola(): Promise<void> {
    const guardar = async () => {
      try {
        const guardada = JSON.parse((await this.almacen.leer('cola')) ?? '[]') as ItemCola[]
        for (const i of guardada) {
          if (this.vistos.has(i.id)) continue
          this.vistos.add(i.id)
          this.cola.push(i)
        }
      } catch { /* copia ilegible: se reemplaza por la de esta pestaña */ }
      await this.almacen.guardar('cola', JSON.stringify(this.cola))
      if (this.ultimoSync) await this.almacen.guardar('ultimoSync', this.ultimoSync)
      this.avisar()
    }
    this.guardado = this.guardado.then(guardar, guardar)
    return this.guardado
  }

  private conRed(): void { this.redCaida = false }
  private sinRed(): void { this.redCaida = true }

  /** Espera a la nube como mucho `esperaMs`: con señal débil fetch se puede quedar colgado. */
  private aTiempo<T>(p: Promise<T>): Promise<T> {
    const ms = this.opciones.esperaMs
    if (!ms) return p
    let t: ReturnType<typeof setTimeout> | undefined
    const limite = new Promise<never>((_, mal) => {
      t = setTimeout(() => mal(new ErrorSinSenal('Sin señal: el servidor no respondió a tiempo.')), ms)
    })
    return Promise.race([p, limite]).finally(() => clearTimeout(t))
  }

  estadoSync(): EstadoSync {
    const rechazados = this.cola.filter((i) => i.error)
    const estado: EstadoSync = { enLinea: this.hayRed() && !this.redCaida, pendientes: this.cola.length }
    if (this.ultimoSync) estado.ultimoSync = this.ultimoSync
    if (rechazados.length) {
      const primero = `${rechazados[0].etiqueta}: ${rechazados[0].error}`
      estado.error = rechazados.length === 1 ? primero : `${rechazados.length} documentos rechazados. ${primero}`
    }
    return estado
  }

  /** Lo que está en cola (para mostrarlo en la pantalla de sincronización). */
  pendientesDeSync(): ItemCola[] {
    return copia(this.cola)
  }

  /** Quita un documento de la cola (p. ej. uno que la nube rechazó y ya se arregló a mano). */
  async descartarDeCola(idItem: string): Promise<void> {
    await this.listo
    this.cola = this.cola.filter((i) => i.id !== idItem)
    await this.persistirCola()
  }

  /** Manda ya la cola, INCLUIDOS los rechazados (botón "Reintentar"). No falla si sigue sin señal. */
  async sincronizar(): Promise<EstadoSync> {
    await this.enviarCola(true)
    return this.estadoSync()
  }

  /** Un envío a la vez, en orden. `conRechazados`: reintentar también los que la nube rechazó. */
  private enviarCola(conRechazados: boolean): Promise<void> {
    this.envio = this.envio.then(() => this.enviar(conRechazados)).catch(() => undefined)
    return this.envio
  }

  private async enviar(conRechazados: boolean): Promise<void> {
    await this.listo
    if (!this.cola.length || !this.hayRed()) return
    for (const item of [...this.cola]) {
      if (!this.cola.includes(item)) continue // lo descartaron mientras tanto
      if (item.error && !conRechazados) continue
      item.intentos += 1
      try {
        const r = await this.aTiempo(this.ejecutar(item))
        this.cola = this.cola.filter((i) => i !== item)
        this.resultados.set(item.id, r)
        this.rechazos.delete(item.id)
        this.ultimoSync = new Date().toISOString()
        this.conRed()
        await this.recordarEscritura(item.op, r)
        await this.persistirCola()
      } catch (e) {
        if (esErrorDeRed(e)) {
          // Sigue sin señal: se para aquí para no desordenar la cola.
          this.sinRed()
          await this.persistirCola()
          return
        }
        if (pideEntrar(e)) return // al volver a entrar se manda sola
        // La nube lo rechazó: no se pierde, queda marcado, y se sigue con los demás.
        item.error = e instanceof Error ? e.message : String(e)
        this.rechazos.set(item.id, e)
        this.conRed()
        await this.persistirCola()
      }
    }
  }

  private ejecutar(item: ItemCola): Promise<unknown> {
    const a = item.args
    const r = this.interno
    switch (item.op) {
      case 'guardarCliente': return r.guardarCliente(a[0] as Cliente)
      case 'registrarVenta': return r.registrarVenta(a[0] as NuevaVenta)
      case 'registrarAbono': return r.registrarAbono(a[0] as NuevoAbono)
      case 'registrarMovimientoCaja': return r.registrarMovimientoCaja(a[0] as NuevoMovimientoCaja)
      case 'registrarCierreCaja': return r.registrarCierreCaja(a[0] as NuevoCierreCaja)
      case 'crearTraslado': return r.crearTraslado(a[0] as NuevoTraslado)
      case 'recibirTraslado': return r.recibirTraslado(a[0] as string, a[1] as LineaSku[], a[2] as string)
      case 'registrarConteo': return r.registrarConteo(a[0] as NuevoConteo)
    }
  }

  private enCola<T>(op: OpCola): T[] {
    return this.cola.filter((i) => i.op === op).map((i) => copia(i.args[0]) as T)
  }

  /**
   * Escritura de la caja: con señal (y sin nada pendiente antes) va directo; sin señal va a la cola y devuelve
   * `optimista()`. Si hay pendientes, se encola DETRÁS de ellos (el orden importa: cliente antes que su venta) y se
   * intenta mandar ya; si la nube lo rechaza en ese momento, se quita de la cola y se lanza el error a la pantalla.
   */
  private async escribir<T>(op: OpCola, args: unknown[], llamar: () => Promise<T>, optimista: () => T): Promise<T> {
    await this.listo
    const hayPendientes = this.cola.some((i) => !i.error)
    if (this.hayRed() && !hayPendientes) {
      try {
        const r = await this.aTiempo(llamar())
        this.conRed()
        await this.recordarEscritura(op, r)
        this.avisar()
        return r
      } catch (e) {
        if (!esErrorDeRed(e)) throw e
        this.sinRed()
      }
    }
    // Ya está en cola el mismo documento (doble toque, o reintento de la pantalla): no se encola otra vez.
    const id = docId(op, args)
    const repetido = op !== 'guardarCliente' && this.cola.find((i) => i.op === op && docId(i.op, i.args) === id)
    if (repetido) {
      if (op === 'recibirTraslado' && JSON.stringify(repetido.args) !== JSON.stringify(args)) {
        throw new RepoError([{ campo: 'id', mensaje: 'Ese traslado ya se recibió en este celular (pendiente por sincronizar).' }])
      }
      return optimista()
    }
    const resultado = optimista()
    const item: ItemCola = {
      id: nuevoId(), op, args: copia(args), etiqueta: etiquetaDe(op, args), creadoEn: new Date().toISOString(), intentos: 0,
    }
    this.vistos.add(item.id)
    this.cola.push(item)
    await this.persistirCola()
    if (this.hayRed() && hayPendientes) {
      await this.enviarCola(false)
      if (this.resultados.has(item.id)) return this.resultados.get(item.id) as T
      if (item.error && this.cola.includes(item)) {
        // Quien guardó está mirando: el rechazo se le muestra ya y no se deja en la cola.
        this.cola = this.cola.filter((i) => i !== item)
        await this.persistirCola()
        const e = this.rechazos.get(item.id)
        this.rechazos.delete(item.id)
        throw e instanceof Error ? e : new RepoError([{ campo: 'general', mensaje: item.error }])
      }
    }
    return resultado
  }

  /** Escritura de producción: necesita internet. */
  private async soloEnLinea<T>(llamar: () => Promise<T>): Promise<T> {
    await this.listo
    if (!this.hayRed()) throw new ErrorSinSenal(MENSAJE_SOLO_EN_LINEA)
    try {
      const r = await this.aTiempo(llamar())
      this.conRed()
      return r
    } catch (e) {
      if (esErrorDeRed(e)) {
        this.sinRed()
        throw new ErrorSinSenal(MENSAJE_SOLO_EN_LINEA)
      }
      throw e
    }
  }

  // ---------- Copias en el celular ----------

  private async leerCopia<T>(clave: string): Promise<T | undefined> {
    if (this.memoria.has(clave)) return copia(this.memoria.get(clave) as T)
    try {
      const txt = await this.almacen.leer(clave)
      if (txt === undefined) return undefined
      const v = JSON.parse(txt) as T
      this.memoria.set(clave, v)
      return copia(v)
    } catch {
      return undefined
    }
  }

  private async guardarCopia(clave: string, valor: unknown): Promise<void> {
    this.memoria.set(clave, copia(valor))
    try {
      await this.almacen.guardar(clave, JSON.stringify(valor))
    } catch {
      /* celular lleno: queda en memoria mientras la app esté abierta */
    }
  }

  private async recordarEscritura(op: OpCola, r: unknown): Promise<void> {
    const lista: Record<OpCola, NombreLista> = {
      guardarCliente: 'listarClientes', registrarVenta: 'listarVentas', registrarAbono: 'listarAbonos',
      registrarMovimientoCaja: 'listarMovimientosCaja', registrarCierreCaja: 'listarCierresCaja',
      crearTraslado: 'listarTraslados', recibirTraslado: 'listarTraslados', registrarConteo: 'listarConteos',
    }
    if (r) await this.copias.anotar(lista[op], r as Doc)
  }

  /**
   * Lista: primero se pone al día la copia (baja solo lo que cambió) y se responde de la copia. Sin señal, la copia como
   * esté. Si ya hay copia no se espera más de `esperaMs`; la primera bajada sí se espera completa, dure lo que dure.
   */
  private async lista<T>(metodo: NombreLista, filtro: Filtro): Promise<T[]> {
    await this.refrescar(metodo)
    return (await this.copias.lista(metodo)).filter((x) => LISTAS[metodo].filtro(x, filtro)) as T[]
  }

  private async refrescar(que: NombreLista | 'maestros'): Promise<void> {
    await this.listo
    if (!this.hayRed()) return
    try {
      const p = this.copias.ponerAlDia()
      if (await this.copias.tiene(que)) {
        await this.aTiempo(p).catch((e: unknown) => {
          // Se dejó de esperar, pero sigue bajando: al terminar se avisa para que la pantalla se actualice.
          if (esErrorDeRed(e)) this.avisarAlTerminar(p)
          throw e
        })
      } else await p
      this.conRed()
    } catch (e) {
      if (!esErrorDeRed(e)) throw e
      this.sinRed()
    }
  }

  private readonly esperados = new WeakSet<Promise<boolean>>()
  private avisarAlTerminar(p: Promise<boolean>): void {
    if (this.esperados.has(p)) return
    this.esperados.add(p)
    p.then((huboCambios) => {
      this.conRed()
      if (huboCambios) this.avisar()
    }, () => undefined)
  }

  /** Valor suelto (una orden, consecutivos): de la nube o la última copia. */
  private async valor<T>(clave: string, llamar: () => Promise<T>, sinCopia: () => Promise<T>): Promise<T> {
    await this.listo
    if (this.hayRed()) {
      try {
        const r = await this.aTiempo(llamar())
        this.conRed()
        await this.guardarCopia(`valor:${clave}`, r)
        return r
      } catch (e) {
        if (!esErrorDeRed(e)) throw e
        this.sinRed()
      }
    }
    const c = await this.leerCopia<T>(`valor:${clave}`)
    return c !== undefined ? c : sinCopia()
  }

  /**
   * Baja todo lo que la caja necesita para trabajar sin señal: maestros, códigos de barras, clientes, ventas,
   * abonos, caja, traslados, conteos, movimientos de producto, ingresos y órdenes (para el stock).
   * No falla: lo que no se pueda (sin permiso o sin señal) se salta.
   */
  async precargar(): Promise<void> {
    if (!this.hayRed()) return
    await this.listo
    await this.copias.ponerAlDia().catch(() => undefined)
  }

  // ---------- Maestros ----------

  async getMaestros(): Promise<Maestros> {
    await this.refrescar('maestros')
    const m = await this.copias.maestros()
    if (!m) throw new ErrorSinSenal('Sin señal y este celular todavía no tiene el catálogo. Ábralo una vez con internet.')
    return copia(m)
  }
  guardarTercero(t: Tercero) { return this.soloEnLinea(() => this.interno.guardarTercero(t)) }
  guardarReferencia(r: Referencia) { return this.soloEnLinea(() => this.interno.guardarReferencia(r)) }
  guardarTono(t: Tono) { return this.soloEnLinea(() => this.interno.guardarTono(t)) }
  guardarTela(t: Tela) { return this.soloEnLinea(() => this.interno.guardarTela(t)) }
  guardarInsumo(i: Insumo) { return this.soloEnLinea(() => this.interno.guardarInsumo(i)) }

  // ---------- Producción (lectura con copia; escritura solo con señal) ----------

  crearOrdenCorte(input: NuevaOrdenCorte) { return this.soloEnLinea(() => this.interno.crearOrdenCorte(input)) }
  actualizarOrdenCorte(id: string, cambios: Parameters<Repo['actualizarOrdenCorte']>[1]) {
    return this.soloEnLinea(() => this.interno.actualizarOrdenCorte(id, cambios))
  }
  registrarConsumoCorte(ordenCorteId: string, consumos: ConsumoRollo[], por: string) {
    return this.soloEnLinea(() => this.interno.registrarConsumoCorte(ordenCorteId, consumos, por))
  }
  anularOrdenCorte(id: string, motivo: string, por: string) {
    return this.soloEnLinea(() => this.interno.anularOrdenCorte(id, motivo, por))
  }
  reasignarSatelite(id: string, nuevoSateliteId: string, motivo: string, por: string) {
    return this.soloEnLinea(() => this.interno.reasignarSatelite(id, nuevoSateliteId, motivo, por))
  }
  listarOrdenesCorte(filtro?: Parameters<Repo['listarOrdenesCorte']>[0]): Promise<OrdenCorte[]> {
    return this.lista('listarOrdenesCorte', filtro)
  }
  async getOrdenCorte(id: string): Promise<OrdenCorte | null> {
    const o = await this.valor<OrdenCorte | null>(`orden:${id}`, () => this.interno.getOrdenCorte(id), async () => {
      const todas = (await this.copias.lista('listarOrdenesCorte')) as unknown as OrdenCorte[]
      return todas.find((x) => x.id === id) ?? null
    })
    return o
  }
  async buscarPorCodigo(codigoSatelite: string): Promise<OrdenCorte | null> {
    const codigo = codigoSatelite.trim().toUpperCase()
    return this.valor<OrdenCorte | null>(`codigo:${codigo}`, () => this.interno.buscarPorCodigo(codigoSatelite), async () => {
      const todas = (await this.copias.lista('listarOrdenesCorte')) as unknown as OrdenCorte[]
      return todas.find((x) => x.codigoSatelite === codigo) ?? null
    })
  }
  registrarRemision(input: NuevaRemision) { return this.soloEnLinea(() => this.interno.registrarRemision(input)) }
  listarRemisiones(filtro?: { ordenCorteId?: string; terceroId?: string }): Promise<Remision[]> {
    return this.lista('listarRemisiones', filtro)
  }
  registrarInspeccion(input: NuevaInspeccion) { return this.soloEnLinea(() => this.interno.registrarInspeccion(input)) }
  listarInspecciones(filtro?: { ordenCorteId?: string }): Promise<InspeccionCalidad[]> {
    return this.lista('listarInspecciones', filtro)
  }
  registrarIngreso(input: NuevoIngreso) { return this.soloEnLinea(() => this.interno.registrarIngreso(input)) }
  listarIngresos(filtro?: { ordenCorteId?: string }): Promise<IngresoBodega[]> {
    return this.lista('listarIngresos', filtro)
  }
  registrarRollos(rollos: NuevoRollo[]) { return this.soloEnLinea(() => this.interno.registrarRollos(rollos)) }
  listarRollos(filtro?: { telaId?: string }): Promise<RolloTela[]> {
    return this.lista('listarRollos', filtro)
  }
  registrarMovimientoMaterial(input: NuevoMovimientoMaterial) {
    return this.soloEnLinea(() => this.interno.registrarMovimientoMaterial(input))
  }
  listarMovimientosMaterial(filtro?: { materialId?: string; ordenCorteId?: string }): Promise<MovimientoMaterial[]> {
    return this.lista('listarMovimientosMaterial', filtro)
  }
  listarCodigosBarras(): Promise<CodigoBarras[]> {
    return this.lista('listarCodigosBarras', undefined)
  }
  asignarCodigosBarras(skus: Sku[]) { return this.soloEnLinea(() => this.interno.asignarCodigosBarras(skus)) }

  // ---------- Punto de venta ----------

  guardarCaja(c: Caja) { return this.soloEnLinea(() => this.interno.guardarCaja(c)) }

  async listarClientes(): Promise<Cliente[]> {
    const base = await this.lista<Cliente>('listarClientes', undefined)
    // Lo de la cola manda (es más nuevo): el último guardado de cada cliente reemplaza al de la nube.
    const porId = new Map(base.map((c) => [c.id, c]))
    for (const c of this.enCola<Cliente>('guardarCliente')) porId.set(c.id, c)
    return [...porId.values()]
  }

  guardarCliente(c: Cliente): Promise<Cliente> {
    return this.escribir('guardarCliente', [c], () => this.interno.guardarCliente(c), () => copia(c))
  }

  registrarVenta(v: NuevaVenta): Promise<Venta> {
    return this.escribir('registrarVenta', [v], () => this.interno.registrarVenta(v), () => copia(v) as Venta)
  }

  anularVenta(id: string, motivo: string, por: string) {
    return this.soloEnLinea(() => this.interno.anularVenta(id, motivo, por))
  }

  async listarVentas(filtro?: Parameters<Repo['listarVentas']>[0]): Promise<Venta[]> {
    const base = await this.lista<Venta>('listarVentas', filtro)
    const cola = this.enCola<Venta>('registrarVenta').filter((v) => LISTAS.listarVentas.filtro(v as unknown as Doc, filtro))
    return mezclar(base, cola, (v) => v.id)
  }

  registrarAbono(a: NuevoAbono): Promise<AbonoCartera> {
    return this.escribir('registrarAbono', [a], () => this.interno.registrarAbono(a), () => copia(a) as AbonoCartera)
  }

  async listarAbonos(filtro?: { clienteId?: string }): Promise<AbonoCartera[]> {
    const base = await this.lista<AbonoCartera>('listarAbonos', filtro)
    const cola = this.enCola<AbonoCartera>('registrarAbono').filter((a) => LISTAS.listarAbonos.filtro(a as unknown as Doc, filtro))
    return mezclar(base, cola, (a) => a.id)
  }

  registrarMovimientoCaja(m: NuevoMovimientoCaja): Promise<MovimientoCaja> {
    return this.escribir('registrarMovimientoCaja', [m], () => this.interno.registrarMovimientoCaja(m), () => copia(m) as MovimientoCaja)
  }

  async listarMovimientosCaja(filtro?: { cajaPrefijo?: string; desde?: string; hasta?: string }): Promise<MovimientoCaja[]> {
    const base = await this.lista<MovimientoCaja>('listarMovimientosCaja', filtro)
    const cola = this.enCola<MovimientoCaja>('registrarMovimientoCaja')
      .filter((m) => LISTAS.listarMovimientosCaja.filtro(m as unknown as Doc, filtro))
    return mezclar(base, cola, (m) => m.id)
  }

  registrarCierreCaja(c: NuevoCierreCaja): Promise<CierreCaja> {
    return this.escribir('registrarCierreCaja', [c], () => this.interno.registrarCierreCaja(c), () => copia(c) as CierreCaja)
  }

  async listarCierresCaja(filtro?: { cajaPrefijo?: string; desde?: string; hasta?: string }): Promise<CierreCaja[]> {
    const base = await this.lista<CierreCaja>('listarCierresCaja', filtro)
    const cola = this.enCola<CierreCaja>('registrarCierreCaja')
      .filter((c) => LISTAS.listarCierresCaja.filtro(c as unknown as Doc, filtro))
    return mezclar(base, cola, (c) => c.id)
  }

  crearTraslado(t: NuevoTraslado): Promise<Traslado> {
    return this.escribir('crearTraslado', [t], () => this.interno.crearTraslado(t), () => ({ ...copia(t), estado: 'EN_CAMINO' }))
  }

  /** Traslado como lo ve este celular (copia + cola), para recibirlo sin señal. */
  private async trasladoLocal(id: string): Promise<Traslado | undefined> {
    const conocidos = (await this.copias.lista('listarTraslados')) as unknown as Traslado[]
    const base = conocidos.find((t) => t.id === id) ??
      this.enCola<NuevoTraslado>('crearTraslado').map((t) => ({ ...t, estado: 'EN_CAMINO' as const })).find((t) => t.id === id)
    return base ? this.aplicarRecibos(base) : undefined
  }

  /** Aplica a un traslado el recibo que esté en cola. */
  private aplicarRecibos(t: Traslado): Traslado {
    const r = this.cola.find((i) => i.op === 'recibirTraslado' && i.args[0] === t.id)
    if (!r || t.estado === 'RECIBIDO') return t
    return {
      ...t, estado: 'RECIBIDO', recibido: copia(r.args[1] as LineaSku[]), recibidoPor: String(r.args[2]), recibidoEn: r.creadoEn,
    }
  }

  async recibirTraslado(id: string, recibido: LineaSku[], por: string): Promise<Traslado> {
    await this.listo
    const ahora = new Date().toISOString()
    // Se busca antes, por si toca encolar: sin el traslado no se sabe adónde entra la mercancía.
    const local = await this.trasladoLocal(id)
    return this.escribir('recibirTraslado', [id, recibido, por], () => this.interno.recibirTraslado(id, recibido, por), () => {
      if (!local) {
        throw new RepoError([{ campo: 'id', mensaje: 'Sin señal y este celular no tiene ese traslado. Recíbalo cuando vuelva la señal.' }])
      }
      if (local.estado === 'RECIBIDO' && !this.cola.some((i) => i.op === 'recibirTraslado' && i.args[0] === id)) {
        throw new RepoError([{ campo: 'id', mensaje: `El traslado ${local.codigo} ya se recibió.` }])
      }
      return { ...local, estado: 'RECIBIDO', recibido: copia(recibido), recibidoPor: por, recibidoEn: local.recibidoEn ?? ahora }
    })
  }

  async listarTraslados(filtro?: { bodega?: string; estado?: Traslado['estado'] }): Promise<Traslado[]> {
    // Se pide sin filtro de estado: un traslado que la nube ve EN_CAMINO puede estar RECIBIDO en la cola.
    const sinEstado = filtro?.estado ? { ...filtro, estado: undefined } : filtro
    const base = await this.lista<Traslado>('listarTraslados', sinEstado)
    const cola = this.enCola<NuevoTraslado>('crearTraslado').map((t) => ({ ...t, estado: 'EN_CAMINO' as const }))
    return mezclar(base, cola, (t) => t.id)
      .map((t) => this.aplicarRecibos(t))
      .filter((t) => LISTAS.listarTraslados.filtro(t as unknown as Doc, filtro))
  }

  registrarConteo(c: NuevoConteo): Promise<ConteoFisico> {
    return this.escribir('registrarConteo', [c], () => this.interno.registrarConteo(c), () => copia(c) as ConteoFisico)
  }

  async listarConteos(filtro?: { bodega?: string }): Promise<ConteoFisico[]> {
    const base = await this.lista<ConteoFisico>('listarConteos', filtro)
    const cola = this.enCola<ConteoFisico>('registrarConteo').filter((c) => LISTAS.listarConteos.filtro(c as unknown as Doc, filtro))
    return mezclar(base, cola, (c) => c.id)
  }

  /** Movimientos que dejarán los traslados, recibos y conteos que siguen en cola (mismo armado que la nube). */
  private async movimientosEnCola(): Promise<MovimientoProducto[]> {
    const out: MovimientoProducto[] = []
    const linea = (l: LineaSku) => ({
      sku: l.sku.trim().toUpperCase(), referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono ?? '', calidad: l.calidad,
    })
    for (const item of this.cola) {
      if (item.op === 'crearTraslado') {
        const t = item.args[0] as NuevoTraslado
        t.lineas.forEach((l, i) => out.push({
          ...linea(l), id: `${t.id}:salida:${i}`, fecha: t.fecha, tipo: 'TRASLADO_SALIDA', bodega: t.origen,
          cantidad: -l.cantidad, trasladoId: t.id, registradoPor: t.enviadoPor, creadoEn: t.creadoEn,
        }))
      } else if (item.op === 'recibirTraslado') {
        const id = String(item.args[0])
        const t = await this.trasladoLocal(id)
        if (!t) continue
        ;(item.args[1] as LineaSku[]).filter((l) => l.cantidad > 0).forEach((l, i) => out.push({
          ...linea(l), id: `${id}:entrada:${i}`, fecha: fechaColombia(item.creadoEn), tipo: 'TRASLADO_ENTRADA',
          bodega: t.destino, cantidad: l.cantidad, trasladoId: id, registradoPor: String(item.args[2]), creadoEn: item.creadoEn,
        }))
      } else if (item.op === 'registrarConteo') {
        const c = item.args[0] as NuevoConteo
        c.lineas.filter((l) => l.contado - l.sistema !== 0).forEach((l, i) => out.push({
          ...linea({ ...l, cantidad: 0 }), id: `${c.id}:conteo:${i}`, fecha: c.fecha,
          tipo: c.inicial ? 'INVENTARIO_INICIAL' : 'AJUSTE', bodega: c.bodega, cantidad: l.contado - l.sistema,
          conteoId: c.id, registradoPor: c.registradoPor, creadoEn: c.creadoEn,
        }))
      }
    }
    return out
  }

  async listarMovimientosProducto(filtro?: { bodega?: string; sku?: Sku }): Promise<MovimientoProducto[]> {
    const base = await this.lista<MovimientoProducto>('listarMovimientosProducto', filtro)
    const cola = (await this.movimientosEnCola()).filter((m) => LISTAS.listarMovimientosProducto.filtro(m as unknown as Doc, filtro))
    return [...base, ...cola]
  }

  async ultimosConsecutivos(cajaPrefijo: string): Promise<{ ventas: number; traslados: number }> {
    const caja = cajaPrefijo.trim().toUpperCase()
    const conocidos = async () => {
      const ventas = (await this.copias.lista('listarVentas')) as unknown as Venta[]
      const traslados = (await this.copias.lista('listarTraslados')) as unknown as Traslado[]
      return {
        ventas: ventas.reduce((a, v) => (v.cajaPrefijo === caja ? Math.max(a, v.consecutivo) : a), 0),
        traslados: traslados.reduce((a, t) => (t.cajaPrefijo === caja ? Math.max(a, t.consecutivo) : a), 0),
      }
    }
    const base = await this.valor(`consecutivos:${caja}`, () => this.interno.ultimosConsecutivos(caja), conocidos)
    const sabidos = await conocidos()
    const v = this.enCola<NuevaVenta>('registrarVenta').filter((x) => x.cajaPrefijo === caja).map((x) => x.consecutivo)
    const t = this.enCola<NuevoTraslado>('crearTraslado').filter((x) => x.cajaPrefijo === caja).map((x) => x.consecutivo)
    return { ventas: Math.max(base.ventas, sabidos.ventas, ...v), traslados: Math.max(base.traslados, sabidos.traslados, ...t) }
  }

  // ---------- Avisos ----------

  /** Reenvía los avisos del repo interno y avisa también cuando cambia la cola. */
  suscribir(cb: () => void): () => void {
    this.oyentes.add(cb)
    const quitar = this.interno.suscribir(cb)
    return () => {
      this.oyentes.delete(cb)
      quitar()
    }
  }
}
