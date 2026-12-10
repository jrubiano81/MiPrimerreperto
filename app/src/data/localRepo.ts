import { balanceLote } from '../domain/balance'
import {
  formatearCodigoSatelite, siguienteConsecutivoSatelite, siguienteNumeroOrden, validarPrefijo,
} from '../domain/consecutivo'
import {
  puedeReasignarSatelite, validarIngreso, validarInspeccion, validarOrdenCorte, validarRemision,
} from '../domain/validaciones'
import type {
  ErrorValidacion, IngresoBodega, InspeccionCalidad, Maestros, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision,
  NuevoIngreso, OrdenCorte, Referencia, Remision, Tela, Tercero, Tono,
} from '../domain/types'
import { RepoError, type Repo } from './repo'
import { datosDeEjemplo, maestrosIniciales } from './seed'

export const CLAVE_LOCAL = 'df-produccion-v1'

interface Estado {
  version: 1
  maestros: Maestros
  ordenes: OrdenCorte[]
  remisiones: Remision[]
  inspecciones: InspeccionCalidad[]
  ingresos: IngresoBodega[]
}

const ahora = () => new Date().toISOString()
/** Hoy en hora de Colombia, 'YYYY-MM-DD'. */
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)
const uuid = () => crypto.randomUUID()
const err = (campo: string, mensaje: string): RepoError => new RepoError([{ campo, mensaje }])
const lanzarSiHay = (errores: ErrorValidacion[]) => {
  if (errores.length) throw new RepoError(errores)
}

/** La orden sin los campos que pone el sistema (para validarla o copiarla). */
function comoNueva(o: OrdenCorte): NuevaOrdenCorte {
  const c: Partial<OrdenCorte> = structuredClone(o)
  delete c.id; delete c.numero; delete c.consecutivoSatelite; delete c.codigoSatelite
  delete c.estado; delete c.anulada; delete c.creadoEn
  return c as NuevaOrdenCorte
}

function estadoInicial(): Estado {
  return { version: 1, maestros: maestrosIniciales(), ordenes: [], remisiones: [], inspecciones: [], ingresos: [] }
}

/**
 * Capa de datos en el navegador (localStorage). Sirve para el piloto en un solo equipo.
 * Cada operación lee, valida con `domain`, modifica y guarda de forma síncrona: dentro de una
 * pestaña no hay carreras entre lectura y escritura del consecutivo.
 */
export class LocalRepo implements Repo {
  private oyentes = new Set<() => void>()
  /** Mientras es > 0 no se avisa a los oyentes (cargas masivas). */
  private silencio = 0

  // ---------- almacenamiento ----------

  private leer(): Estado {
    const raw = localStorage.getItem(CLAVE_LOCAL)
    if (raw) {
      try {
        const e = JSON.parse(raw) as Estado
        if (e && e.version === 1 && e.maestros) return e
      } catch {
        /* dato dañado: se vuelve a sembrar abajo */
      }
    }
    const e = estadoInicial()
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(e))
    return e
  }

  private escribir(e: Estado): void {
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(e))
    this.avisar()
  }

  private avisar(): void {
    if (this.silencio > 0) return
    for (const cb of [...this.oyentes]) {
      try { cb() } catch { /* un oyente roto no tumba a los demás */ }
    }
  }

  private movimientosDe(e: Estado, ordenId: string) {
    return {
      remisiones: e.remisiones.filter((r) => r.ordenCorteId === ordenId),
      inspecciones: e.inspecciones.filter((i) => i.ordenCorteId === ordenId),
      ingresos: e.ingresos.filter((i) => i.ordenCorteId === ordenId),
    }
  }

  /** Recalcula el estado de la orden con el balance del lote (la anulada se queda anulada). */
  private refrescarEstado(e: Estado, orden: OrdenCorte): void {
    if (orden.anulada) { orden.estado = 'ANULADO'; return }
    const m = this.movimientosDe(e, orden.id)
    orden.estado = balanceLote(orden, m.remisiones, m.inspecciones, m.ingresos, hoy()).estado
  }

  private ordenViva(e: Estado, id: string): OrdenCorte {
    const o = e.ordenes.find((x) => x.id === id)
    if (!o) throw err('ordenCorteId', 'No se encontró la orden de corte.')
    if (o.anulada) throw err('ordenCorteId', `La orden ${o.codigoSatelite} está anulada: no admite cambios ni movimientos.`)
    return o
  }

  // ---------- maestros ----------

  async getMaestros(): Promise<Maestros> {
    return structuredClone(this.leer().maestros)
  }

  async guardarTercero(t: Tercero): Promise<Tercero> {
    const e = this.leer()
    const errores: ErrorValidacion[] = []
    const nombre = (t.nombre ?? '').trim()
    if (!nombre) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre.' })
    const nuevo: Tercero = { ...t, id: t.id || uuid(), nombre }
    if (nuevo.tipo === 'SATELITE') {
      nuevo.prefijo = (nuevo.prefijo ?? '').trim().toUpperCase()
      const satelites = e.maestros.terceros.filter((x) => x.tipo === 'SATELITE')
      const msg = validarPrefijo(nuevo.prefijo, satelites, nuevo.id)
      if (msg) errores.push({ campo: 'prefijo', mensaje: msg })
      const anterior = e.maestros.terceros.find((x) => x.id === nuevo.id)
      const tieneOrdenes = e.ordenes.some((o) => o.sateliteId === nuevo.id)
      if (anterior && tieneOrdenes && (anterior.prefijo ?? '') !== nuevo.prefijo) {
        errores.push({
          campo: 'prefijo',
          mensaje: `El prefijo ${anterior.prefijo} ya está en órdenes y prendas; no se puede cambiar.`,
        })
      }
    } else {
      delete nuevo.prefijo
    }
    for (const [proc, v] of Object.entries(nuevo.tarifas ?? {})) {
      if (v !== undefined && (!Number.isInteger(v) || v < 0)) {
        errores.push({ campo: `tarifas.${proc}`, mensaje: 'La tarifa debe ser un valor entero en pesos, 0 o más.' })
      }
    }
    lanzarSiHay(errores)
    const i = e.maestros.terceros.findIndex((x) => x.id === nuevo.id)
    if (i >= 0) e.maestros.terceros[i] = nuevo
    else e.maestros.terceros.push(nuevo)
    this.escribir(e)
    return structuredClone(nuevo)
  }

  async guardarReferencia(r: Referencia): Promise<Referencia> {
    const e = this.leer()
    const cod = (r.cod ?? '').trim().toUpperCase()
    const tallas = (r.tallas ?? []).map((t) => t.trim()).filter(Boolean)
    const errores: ErrorValidacion[] = []
    if (!/^[A-Z0-9]{1,4}$/.test(cod)) errores.push({ campo: 'cod', mensaje: 'El código lleva de 1 a 4 letras o números (ej. SK).' })
    if (!r.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre de la referencia.' })
    if (!tallas.length) errores.push({ campo: 'tallas', mensaje: 'La referencia necesita al menos una talla.' })
    if (new Set(tallas).size !== tallas.length) errores.push({ campo: 'tallas', mensaje: 'Hay tallas repetidas.' })
    for (const [k, v] of [['precioMayor', r.precioMayor], ['precioDetal', r.precioDetal]] as const) {
      if (!Number.isInteger(v) || v < 0) errores.push({ campo: k, mensaje: 'Los precios van en pesos enteros, 0 o más.' })
    }
    lanzarSiHay(errores)
    const nueva: Referencia = { ...r, cod, nombre: r.nombre.trim(), tallas }
    const i = e.maestros.referencias.findIndex((x) => x.cod === cod)
    if (i >= 0) e.maestros.referencias[i] = nueva
    else e.maestros.referencias.push(nueva)
    this.escribir(e)
    return structuredClone(nueva)
  }

  async guardarTono(t: Tono): Promise<Tono> {
    const e = this.leer()
    const cod = (t.cod ?? '').trim().toUpperCase()
    const errores: ErrorValidacion[] = []
    if (!/^[A-Z0-9]{1,4}$/.test(cod)) errores.push({ campo: 'cod', mensaje: 'El código lleva de 1 a 4 letras o números (ej. NG).' })
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre del tono.' })
    if (!t.bases?.length) errores.push({ campo: 'bases', mensaje: 'Marca al menos una base desde la que sale el tono.' })
    if (t.costoEstimado !== undefined && (!Number.isInteger(t.costoEstimado) || t.costoEstimado < 0)) {
      errores.push({ campo: 'costoEstimado', mensaje: 'El costo va en pesos enteros, 0 o más.' })
    }
    lanzarSiHay(errores)
    const nuevo: Tono = { ...t, cod, nombre: t.nombre.trim() }
    const i = e.maestros.tonos.findIndex((x) => x.cod === cod)
    if (i >= 0) e.maestros.tonos[i] = nuevo
    else e.maestros.tonos.push(nuevo)
    this.escribir(e)
    return structuredClone(nuevo)
  }

  async guardarTela(t: Tela): Promise<Tela> {
    const e = this.leer()
    const errores: ErrorValidacion[] = []
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre de la tela.' })
    if (!t.base) errores.push({ campo: 'base', mensaje: 'Elige la base de la tela.' })
    if (t.anchoM !== undefined && !(t.anchoM > 0)) errores.push({ campo: 'anchoM', mensaje: 'El ancho debe ser mayor que 0.' })
    if (t.precioMetro !== undefined && (!Number.isInteger(t.precioMetro) || t.precioMetro < 0)) {
      errores.push({ campo: 'precioMetro', mensaje: 'El precio va en pesos enteros, 0 o más.' })
    }
    lanzarSiHay(errores)
    const nueva: Tela = { ...t, id: t.id || uuid(), nombre: t.nombre.trim() }
    const i = e.maestros.telas.findIndex((x) => x.id === nueva.id)
    if (i >= 0) e.maestros.telas[i] = nueva
    else e.maestros.telas.push(nueva)
    this.escribir(e)
    return structuredClone(nueva)
  }

  // ---------- órdenes de corte ----------

  /** Crea la orden dentro de un estado ya leído (sin guardar). */
  private crearEn(e: Estado, input: NuevaOrdenCorte): OrdenCorte {
    lanzarSiHay(validarOrdenCorte(input, e.maestros))
    if (!input.creadoPor?.trim()) throw err('creadoPor', 'Escribe tu nombre antes de crear la orden.')
    const sat = e.maestros.terceros.find((t) => t.id === input.sateliteId)
    if (!sat || sat.tipo !== 'SATELITE' || !sat.prefijo) throw err('sateliteId', 'Elige un satélite con prefijo.')
    const consecutivo = siguienteConsecutivoSatelite(e.ordenes, sat.id)
    const codigo = formatearCodigoSatelite(sat.prefijo, consecutivo)
    if (e.ordenes.some((o) => o.codigoSatelite === codigo)) {
      throw err('codigoSatelite', `El código ${codigo} ya existe. Revisa el prefijo del satélite.`)
    }
    const orden: OrdenCorte = {
      ...structuredClone(input),
      id: uuid(),
      numero: siguienteNumeroOrden(e.ordenes),
      consecutivoSatelite: consecutivo,
      codigoSatelite: codigo,
      estado: 'CORTADO',
      creadoEn: ahora(),
    }
    e.ordenes.push(orden)
    return orden
  }

  async crearOrdenCorte(input: NuevaOrdenCorte): Promise<OrdenCorte> {
    const e = this.leer()
    const orden = this.crearEn(e, input)
    this.escribir(e)
    return structuredClone(orden)
  }

  async actualizarOrdenCorte(
    id: string,
    cambios: Parameters<Repo['actualizarOrdenCorte']>[1],
  ): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, id)
    const m = this.movimientosDe(e, id)
    const permitidos = [
      'coleccion', 'mercado', 'descripcion', 'telaId', 'telaUsada', 'unidadTela', 'trazo', 'fechaCorte', 'ruta',
      'tercerosPlaneados', 'cortadoPor', 'revisadoPor', 'observaciones',
    ] as const
    const limpio: Partial<OrdenCorte> = {}
    for (const k of permitidos) if (k in cambios) (limpio as Record<string, unknown>)[k] = structuredClone(cambios[k])
    const nueva: OrdenCorte = { ...o, ...limpio }
    if (limpio.ruta) {
      const usados = new Set(m.remisiones.map((r) => r.proceso))
      const quitados = [...usados].filter((p) => !nueva.ruta.includes(p))
      if (quitados.length) throw err('ruta', `No puedes quitar de la ruta un proceso que ya tiene movimientos (${quitados.join(', ')}).`)
    }
    lanzarSiHay(validarOrdenCorte(comoNueva(nueva), e.maestros))
    const i = e.ordenes.findIndex((x) => x.id === id)
    e.ordenes[i] = nueva
    this.refrescarEstado(e, nueva)
    this.escribir(e)
    return structuredClone(nueva)
  }

  async anularOrdenCorte(id: string, motivo: string, por: string): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, id)
    if (!motivo?.trim()) throw err('motivo', 'Escribe el motivo de la anulación.')
    if (!por?.trim()) throw err('por', 'Escribe quién anula la orden.')
    if (e.remisiones.some((r) => r.ordenCorteId === id)) {
      throw err('ordenCorteId', `La orden ${o.codigoSatelite} ya tiene movimientos (envíos o recibos): no se puede anular.`)
    }
    o.anulada = { fecha: ahora(), motivo: motivo.trim(), por: por.trim() }
    o.estado = 'ANULADO'
    this.escribir(e)
    return structuredClone(o)
  }

  async reasignarSatelite(id: string, nuevoSateliteId: string, motivo: string, por: string): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, id)
    if (!motivo?.trim()) throw err('motivo', 'Escribe el motivo del cambio de satélite.')
    if (!por?.trim()) throw err('por', 'Escribe quién hace el cambio.')
    if (nuevoSateliteId === o.sateliteId) throw err('sateliteId', 'Elige un satélite distinto al actual.')
    if (!puedeReasignarSatelite(o, this.movimientosDe(e, id).remisiones)) {
      throw err('sateliteId', `La orden ${o.codigoSatelite} ya salió a confección: no se puede cambiar de satélite.`)
    }
    const base = comoNueva(o)
    const tp = { ...(base.tercerosPlaneados ?? {}) }
    if (tp.GARRA === o.sateliteId) tp.GARRA = nuevoSateliteId
    const copia = this.crearEn(e, {
      ...base,
      sateliteId: nuevoSateliteId,
      reemplazaAId: o.id,
      tercerosPlaneados: tp,
      creadoPor: por.trim(),
      observaciones: [base.observaciones, `Reasignada desde ${o.codigoSatelite}: ${motivo.trim()}`].filter(Boolean).join('\n'),
    })
    o.anulada = { fecha: ahora(), motivo: motivo.trim(), por: por.trim(), reemplazadaPorId: copia.id }
    o.estado = 'ANULADO'
    this.escribir(e)
    return structuredClone(copia)
  }

  async listarOrdenesCorte(filtro?: { sateliteId?: string; desde?: string; hasta?: string; incluirAnuladas?: boolean }): Promise<OrdenCorte[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().ordenes
        .filter((o) => (f.incluirAnuladas ? true : !o.anulada))
        .filter((o) => !f.sateliteId || o.sateliteId === f.sateliteId)
        .filter((o) => !f.desde || o.fecha >= f.desde)
        .filter((o) => !f.hasta || o.fecha <= f.hasta)
        .sort((a, b) => b.numero - a.numero),
    )
  }

  async getOrdenCorte(id: string): Promise<OrdenCorte | null> {
    const o = this.leer().ordenes.find((x) => x.id === id)
    return o ? structuredClone(o) : null
  }

  async buscarPorCodigo(codigoSatelite: string): Promise<OrdenCorte | null> {
    const c = codigoSatelite.trim().toUpperCase()
    const o = this.leer().ordenes.find((x) => x.codigoSatelite.toUpperCase() === c)
    return o ? structuredClone(o) : null
  }

  // ---------- movimientos ----------

  async registrarRemision(input: NuevaRemision): Promise<Remision> {
    const e = this.leer()
    const o = this.ordenViva(e, input.ordenCorteId)
    if (!input.registradoPor?.trim()) throw err('registradoPor', 'Escribe quién registra.')
    const m = this.movimientosDe(e, o.id)
    lanzarSiHay(validarRemision(input, o, m.remisiones, e.maestros))
    const numero = e.remisiones.reduce((mx, r) => Math.max(mx, r.numero), 0) + 1
    const r: Remision = { ...structuredClone(input), id: uuid(), numero, creadoEn: ahora() }
    e.remisiones.push(r)
    this.refrescarEstado(e, o)
    this.escribir(e)
    return structuredClone(r)
  }

  async listarRemisiones(filtro?: { ordenCorteId?: string; terceroId?: string }): Promise<Remision[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().remisiones
        .filter((r) => !f.ordenCorteId || r.ordenCorteId === f.ordenCorteId)
        .filter((r) => !f.terceroId || r.terceroId === f.terceroId)
        .sort((a, b) => a.numero - b.numero),
    )
  }

  async registrarInspeccion(input: NuevaInspeccion): Promise<InspeccionCalidad> {
    const e = this.leer()
    const o = this.ordenViva(e, input.ordenCorteId)
    if (!input.revisadoPor?.trim()) throw err('revisadoPor', 'Escribe quién revisó.')
    const m = this.movimientosDe(e, o.id)
    lanzarSiHay(validarInspeccion(input, o, m.remisiones, m.inspecciones))
    const x: InspeccionCalidad = { ...structuredClone(input), id: uuid(), creadoEn: ahora() }
    e.inspecciones.push(x)
    this.refrescarEstado(e, o)
    this.escribir(e)
    return structuredClone(x)
  }

  async listarInspecciones(filtro?: { ordenCorteId?: string }): Promise<InspeccionCalidad[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().inspecciones
        .filter((i) => !f.ordenCorteId || i.ordenCorteId === f.ordenCorteId)
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn)),
    )
  }

  async registrarIngreso(input: NuevoIngreso): Promise<IngresoBodega> {
    const e = this.leer()
    const o = this.ordenViva(e, input.ordenCorteId)
    if (!input.registradoPor?.trim()) throw err('registradoPor', 'Escribe quién registra.')
    const m = this.movimientosDe(e, o.id)
    lanzarSiHay(validarIngreso(input, o, m.inspecciones, m.ingresos))
    const x: IngresoBodega = { ...structuredClone(input), id: uuid(), creadoEn: ahora() }
    e.ingresos.push(x)
    this.refrescarEstado(e, o)
    this.escribir(e)
    return structuredClone(x)
  }

  async listarIngresos(filtro?: { ordenCorteId?: string }): Promise<IngresoBodega[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().ingresos
        .filter((i) => !f.ordenCorteId || i.ordenCorteId === f.ordenCorteId)
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn)),
    )
  }

  // ---------- avisos ----------

  suscribir(cb: () => void): () => void {
    this.oyentes.add(cb)
    const alCambiarOtraPestana = (ev: StorageEvent) => {
      if (ev.key === CLAVE_LOCAL || ev.key === null) cb()
    }
    window.addEventListener('storage', alCambiarOtraPestana)
    return () => {
      this.oyentes.delete(cb)
      window.removeEventListener('storage', alCambiarOtraPestana)
    }
  }

  // ---------- extras del piloto (no están en la interfaz Repo) ----------

  /**
   * Borra todo y carga maestros + órdenes de ejemplo en distintas etapas.
   * Devuelve avisos de los ejemplos que no se pudieron completar (si las reglas los rechazan).
   */
  async cargarEjemplo(): Promise<string[]> {
    this.silencio++
    let avisos: string[]
    try {
      localStorage.setItem(CLAVE_LOCAL, JSON.stringify(estadoInicial()))
      avisos = await datosDeEjemplo(this)
    } finally {
      this.silencio--
    }
    this.avisar()
    return avisos
  }

  /** Borra órdenes, movimientos y cambios a maestros. Vuelve a los maestros iniciales. */
  async borrarTodo(): Promise<void> {
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(estadoInicial()))
    this.avisar()
  }
}
