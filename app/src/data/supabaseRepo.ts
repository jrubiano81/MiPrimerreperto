import { createClient, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js'
import type {
  Base, Categoria, IngresoBodega, InspeccionCalidad, Maestros, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision,
  NuevoIngreso, OrdenCorte, Proceso, Referencia, Remision, Tela, Tercero, TipoTercero, Tono,
} from '../domain/types'
import { validarPrefijo } from '../domain/consecutivo'
import {
  puedeReasignarSatelite, validarIngreso, validarInspeccion, validarOrdenCorte, validarRemision,
} from '../domain/validaciones'
import { RepoError, type Repo } from './repo'

/**
 * Capa de datos en la nube (Supabase). Esquema en supabase/migrations.
 * - Las filas de la base van en snake_case; la app usa camelCase (types.ts). Los campos jsonb
 *   (curva, trazo, lineas, tarifas…) se guardan tal cual, ya en camelCase.
 * - Toda escritura valida primero con src/domain y lanza RepoError.
 * - Orden de corte, remisión y reasignación se hacen con funciones SQL atómicas (consecutivo por satélite).
 * - Las tarifas de los terceros solo las ve el admin (vista terceros_tarifas); para los demás llegan vacías.
 * - Sin sesión iniciada no se ve nada (seguridad por rol): use iniciarSesion().
 */

type Fila = Record<string, unknown>

/** Tablas que avisan cambios en tiempo real. */
const TABLAS = [
  'ordenes_corte', 'remisiones', 'inspecciones_calidad', 'ingresos_bodega',
  'terceros', 'referencias', 'tonos', 'telas',
] as const

/** Columnas de terceros que puede leer cualquier usuario (tarifas va aparte, solo admin). */
const COLS_TERCERO = 'id,tipo,nombre,prefijo,telefono,ciudad,dias_estimados,capacidad_semanal,activo,notas'

// ---------- Utilidades de mapeo ----------

const str = (v: unknown): string | undefined => (v === null || v === undefined ? undefined : String(v))
const num = (v: unknown): number | undefined => (v === null || v === undefined || v === '' ? undefined : Number(v))
const obj = <T>(v: unknown, def: T): T => (v === null || v === undefined ? def : (v as T))
/** Quita las llaves con valor undefined (los opcionales de types.ts no llegan como null). */
function limpio<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}
/** undefined → null para escribir (así se borra el valor en la base). */
const nulo = <T>(v: T | undefined): T | null => (v === undefined ? null : v)

function aTercero(f: Fila, tarifas?: Tercero['tarifas']): Tercero {
  return limpio({
    id: String(f.id),
    tipo: f.tipo as TipoTercero,
    nombre: String(f.nombre),
    prefijo: str(f.prefijo),
    telefono: str(f.telefono),
    ciudad: str(f.ciudad),
    tarifas: tarifas ?? obj<Tercero['tarifas']>(f.tarifas, {}),
    diasEstimados: num(f.dias_estimados),
    capacidadSemanal: num(f.capacidad_semanal),
    activo: Boolean(f.activo),
    notas: str(f.notas),
  })
}

function aReferencia(f: Fila): Referencia {
  return limpio({
    cod: String(f.cod),
    nombre: String(f.nombre),
    categoria: f.categoria as Categoria,
    tallas: obj<string[]>(f.tallas, []),
    consumoTelaM: num(f.consumo_tela_m),
    precioMayor: num(f.precio_mayor) ?? 0,
    precioDetal: num(f.precio_detal) ?? 0,
    activo: Boolean(f.activo),
  })
}
const deReferencia = (r: Referencia): Fila => ({
  cod: r.cod, nombre: r.nombre, categoria: r.categoria, tallas: r.tallas, consumo_tela_m: nulo(r.consumoTelaM),
  precio_mayor: r.precioMayor, precio_detal: r.precioDetal, activo: r.activo,
})

function aTono(f: Fila): Tono {
  return limpio({
    cod: String(f.cod),
    nombre: String(f.nombre),
    bases: obj<Base[]>(f.bases, []),
    proceso: str(f.proceso),
    costoEstimado: num(f.costo_estimado),
  })
}
const deTono = (t: Tono): Fila => ({
  cod: t.cod, nombre: t.nombre, bases: t.bases, proceso: nulo(t.proceso), costo_estimado: nulo(t.costoEstimado),
})

function aTela(f: Fila): Tela {
  return limpio({
    id: String(f.id),
    nombre: String(f.nombre),
    base: f.base as Base,
    anchoM: num(f.ancho_m),
    precioMetro: num(f.precio_metro),
    proveedor: str(f.proveedor),
    activo: Boolean(f.activo),
  })
}
const deTela = (t: Tela): Fila => ({
  id: t.id, nombre: t.nombre, base: t.base, ancho_m: nulo(t.anchoM), precio_metro: nulo(t.precioMetro),
  proveedor: nulo(t.proveedor), activo: t.activo,
})

function aOrden(f: Fila): OrdenCorte {
  return limpio({
    id: String(f.id),
    numero: Number(f.numero),
    sateliteId: String(f.satelite_id),
    consecutivoSatelite: Number(f.consecutivo_satelite),
    codigoSatelite: String(f.codigo_satelite),
    fecha: String(f.fecha),
    referenciaCod: String(f.referencia_cod),
    coleccion: str(f.coleccion),
    mercado: str(f.mercado),
    descripcion: str(f.descripcion),
    curva: obj<OrdenCorte['curva']>(f.curva, {}),
    telaId: str(f.tela_id),
    telaUsada: obj<OrdenCorte['telaUsada']>(f.tela_usada, {}),
    unidadTela: (f.unidad_tela === 'kg' ? 'kg' : 'm') as OrdenCorte['unidadTela'],
    trazo: obj<OrdenCorte['trazo']>(f.trazo, {}),
    fechaCorte: str(f.fecha_corte),
    ruta: obj<Proceso[]>(f.ruta, []),
    tercerosPlaneados: f.terceros_planeados ? (f.terceros_planeados as OrdenCorte['tercerosPlaneados']) : undefined,
    cortadoPor: str(f.cortado_por),
    revisadoPor: str(f.revisado_por),
    observaciones: str(f.observaciones),
    estado: f.estado as OrdenCorte['estado'],
    anulada: f.anulada ? (f.anulada as OrdenCorte['anulada']) : undefined,
    creadoEn: String(f.creado_en),
    creadoPor: String(f.creado_por ?? ''),
  })
}

/** Campos editables de la orden → columnas. Solo los que vienen en `cambios`. */
const COLUMNA_ORDEN: Record<string, string> = {
  coleccion: 'coleccion', mercado: 'mercado', descripcion: 'descripcion', telaId: 'tela_id',
  telaUsada: 'tela_usada', unidadTela: 'unidad_tela', trazo: 'trazo', fechaCorte: 'fecha_corte', ruta: 'ruta',
  tercerosPlaneados: 'terceros_planeados', cortadoPor: 'cortado_por', revisadoPor: 'revisado_por',
  observaciones: 'observaciones',
}

function aRemision(f: Fila): Remision {
  return limpio({
    id: String(f.id),
    numero: Number(f.numero),
    ordenCorteId: String(f.orden_corte_id),
    tipo: f.tipo as Remision['tipo'],
    proceso: f.proceso as Proceso,
    terceroId: String(f.tercero_id),
    fecha: String(f.fecha),
    fechaEstimadaRegreso: str(f.fecha_estimada_regreso),
    lineas: obj<Remision['lineas']>(f.lineas, []),
    insumos: f.insumos ? (f.insumos as Remision['insumos']) : undefined,
    cierraEnvio: f.cierra_envio === null || f.cierra_envio === undefined ? undefined : Boolean(f.cierra_envio),
    observaciones: str(f.observaciones),
    registradoPor: String(f.registrado_por ?? ''),
    creadoEn: String(f.creado_en),
  })
}

function aInspeccion(f: Fila): InspeccionCalidad {
  return limpio({
    id: String(f.id),
    ordenCorteId: String(f.orden_corte_id),
    fecha: String(f.fecha),
    lineas: obj<InspeccionCalidad['lineas']>(f.lineas, []),
    motivos: obj<InspeccionCalidad['motivos']>(f.motivos, {}),
    responsableId: str(f.responsable_id),
    revisadoPor: String(f.revisado_por ?? ''),
    observaciones: str(f.observaciones),
    creadoEn: String(f.creado_en),
  })
}
const deInspeccion = (i: NuevaInspeccion): Fila => ({
  orden_corte_id: i.ordenCorteId, fecha: i.fecha, lineas: i.lineas, motivos: i.motivos ?? {},
  responsable_id: nulo(i.responsableId), revisado_por: i.revisadoPor, observaciones: nulo(i.observaciones),
})

function aIngreso(f: Fila): IngresoBodega {
  return limpio({
    id: String(f.id),
    ordenCorteId: String(f.orden_corte_id),
    fecha: String(f.fecha),
    bodega: String(f.bodega),
    lineas: obj<IngresoBodega['lineas']>(f.lineas, []),
    registradoPor: String(f.registrado_por ?? ''),
    creadoEn: String(f.creado_en),
  })
}
const deIngreso = (i: NuevoIngreso): Fila => ({
  orden_corte_id: i.ordenCorteId, fecha: i.fecha, bodega: i.bodega, lineas: i.lineas, registrado_por: i.registradoPor,
})

/** Convierte un error de Supabase/Postgres en RepoError con mensaje entendible. */
function errorRepo(e: PostgrestError | Error | null | undefined, campo = 'general'): RepoError {
  const pe = e as Partial<PostgrestError> | null | undefined
  const msg = pe?.message ?? 'Error desconocido'
  switch (pe?.code) {
    case 'P0001': // RAISE EXCEPTION de nuestras funciones: mensaje en español y campo en el "hint"
      return new RepoError([{ campo: pe.hint || campo, mensaje: msg }])
    case '42501':
      return new RepoError([{ campo: 'usuario', mensaje: 'Su usuario no tiene permiso para esta acción.' }])
    case '23505':
      return new RepoError([{ campo, mensaje: `Ya existe un registro con ese dato (${pe.details ?? msg}).` }])
    case '23503':
      return new RepoError([{ campo, mensaje: 'Falta un dato relacionado (tercero, referencia o tela que no existe) o el registro está en uso.' }])
    case '23514':
      return new RepoError([{ campo, mensaje: `Dato inválido: ${msg}` }])
    case 'PGRST116':
      return new RepoError([{ campo, mensaje: 'No se encontró el registro.' }])
    default:
      return new RepoError([{ campo, mensaje: msg }])
  }
}

function exigir(errores: { campo: string; mensaje: string }[]): void {
  if (errores.length > 0) throw new RepoError(errores)
}

let contadorCanales = 0

export class SupabaseRepo implements Repo {
  readonly cliente: SupabaseClient

  constructor(url: string, anonKey: string) {
    this.cliente = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    })
  }

  // ---------- Sesión (extra, fuera de la interfaz Repo) ----------

  async iniciarSesion(email: string, clave: string): Promise<void> {
    const { error } = await this.cliente.auth.signInWithPassword({ email: email.trim(), password: clave })
    if (error) throw new RepoError([{ campo: 'usuario', mensaje: 'Correo o clave incorrectos.' }])
  }

  async cerrarSesion(): Promise<void> {
    await this.cliente.auth.signOut()
  }

  /** Usuario con sesión y su rol (null si no ha iniciado sesión). */
  async usuarioActual(): Promise<{ id: string; email: string; nombre: string; rol: string | null } | null> {
    const { data } = await this.cliente.auth.getSession()
    const u = data.session?.user
    if (!u) return null
    const { data: perfil } = await this.cliente.from('perfiles').select('nombre,rol,activo').eq('usuario_id', u.id).maybeSingle()
    return {
      id: u.id,
      email: u.email ?? '',
      nombre: (perfil?.nombre as string | undefined) ?? u.email ?? '',
      rol: perfil?.activo ? (perfil.rol as string) : null,
    }
  }

  private async exigirSesion(): Promise<void> {
    const { data } = await this.cliente.auth.getSession()
    if (!data.session) throw new RepoError([{ campo: 'usuario', mensaje: 'Inicie sesión para ver y guardar datos.' }])
  }

  // ---------- Maestros ----------

  async getMaestros(): Promise<Maestros> {
    await this.exigirSesion()
    const [ter, tar, ref, ton, tel] = await Promise.all([
      this.cliente.from('terceros').select(COLS_TERCERO).order('tipo').order('nombre'),
      this.cliente.from('terceros_tarifas').select('id,tarifas'),
      this.cliente.from('referencias').select('*').order('cod'),
      this.cliente.from('tonos').select('*').order('cod'),
      this.cliente.from('telas').select('*').order('nombre'),
    ])
    for (const r of [ter, tar, ref, ton, tel]) if (r.error) throw errorRepo(r.error)
    const tarifas = new Map<string, Tercero['tarifas']>()
    for (const f of (tar.data ?? []) as Fila[]) tarifas.set(String(f.id), obj<Tercero['tarifas']>(f.tarifas, {}))
    return {
      terceros: ((ter.data ?? []) as unknown as Fila[]).map((f) => aTercero(f, tarifas.get(String(f.id)) ?? {})),
      referencias: ((ref.data ?? []) as Fila[]).map(aReferencia),
      tonos: ((ton.data ?? []) as Fila[]).map(aTono),
      telas: ((tel.data ?? []) as Fila[]).map(aTela),
    }
  }

  async guardarTercero(t: Tercero): Promise<Tercero> {
    const errores: { campo: string; mensaje: string }[] = []
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escriba el nombre.' })
    if (t.tipo === 'SATELITE') {
      const maestros = await this.getMaestros()
      const satelites = maestros.terceros.filter((x) => x.tipo === 'SATELITE')
      const err = validarPrefijo((t.prefijo ?? '').toUpperCase(), satelites, t.id || undefined)
      if (err) errores.push({ campo: 'prefijo', mensaje: err })
    }
    exigir(errores)
    const { data, error } = await this.cliente.rpc('guardar_tercero', { p: { ...t, prefijo: t.prefijo?.toUpperCase() } })
    if (error) throw errorRepo(error)
    return aTercero(data as Fila)
  }

  async guardarReferencia(r: Referencia): Promise<Referencia> {
    const errores: { campo: string; mensaje: string }[] = []
    if (!r.cod?.trim()) errores.push({ campo: 'cod', mensaje: 'Escriba el código.' })
    if (!r.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escriba el nombre.' })
    if (!r.tallas?.length) errores.push({ campo: 'tallas', mensaje: 'Elija al menos una talla.' })
    exigir(errores)
    await this.exigirSesion()
    const { data, error } = await this.cliente.from('referencias')
      .upsert(deReferencia({ ...r, cod: r.cod.trim().toUpperCase() }), { onConflict: 'cod' }).select('*').single()
    if (error) throw errorRepo(error)
    return aReferencia(data as Fila)
  }

  async guardarTono(t: Tono): Promise<Tono> {
    const errores: { campo: string; mensaje: string }[] = []
    if (!t.cod?.trim()) errores.push({ campo: 'cod', mensaje: 'Escriba el código.' })
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escriba el nombre.' })
    if (!t.bases?.length) errores.push({ campo: 'bases', mensaje: 'Elija al menos una base.' })
    exigir(errores)
    await this.exigirSesion()
    const { data, error } = await this.cliente.from('tonos')
      .upsert(deTono({ ...t, cod: t.cod.trim().toUpperCase() }), { onConflict: 'cod' }).select('*').single()
    if (error) throw errorRepo(error)
    return aTono(data as Fila)
  }

  async guardarTela(t: Tela): Promise<Tela> {
    if (!t.nombre?.trim()) throw new RepoError([{ campo: 'nombre', mensaje: 'Escriba el nombre de la tela.' }])
    await this.exigirSesion()
    const { data, error } = await this.cliente.from('telas')
      .upsert(deTela({ ...t, id: t.id || crypto.randomUUID() }), { onConflict: 'id' }).select('*').single()
    if (error) throw errorRepo(error)
    return aTela(data as Fila)
  }

  // ---------- Órdenes de corte ----------

  async crearOrdenCorte(input: NuevaOrdenCorte): Promise<OrdenCorte> {
    const maestros = await this.getMaestros()
    exigir(validarOrdenCorte(input, maestros))
    const { data, error } = await this.cliente.rpc('crear_orden_corte', { p: input })
    if (error) throw errorRepo(error)
    return aOrden(data as Fila)
  }

  async actualizarOrdenCorte(
    id: string,
    cambios: Parameters<Repo['actualizarOrdenCorte']>[1],
  ): Promise<OrdenCorte> {
    const [actual, maestros] = await Promise.all([this.getOrdenCorte(id), this.getMaestros()])
    if (!actual) throw new RepoError([{ campo: 'id', mensaje: 'La orden no existe.' }])
    if (actual.anulada) throw new RepoError([{ campo: 'id', mensaje: `La orden ${actual.codigoSatelite} está anulada.` }])
    // Se valida la orden como quedaría. El satélite no cambia aquí (si después se inactivó, no impide editar).
    const quedaria = { ...actual, ...cambios }
    exigir(validarOrdenCorte(quedaria, maestros).filter((e) => e.campo !== 'sateliteId'))
    const fila: Fila = {}
    for (const [k, v] of Object.entries(cambios)) {
      const col = COLUMNA_ORDEN[k]
      if (col) fila[col] = v === undefined ? null : v
    }
    if (Object.keys(fila).length === 0) return actual
    const { data, error } = await this.cliente.from('ordenes_corte').update(fila).eq('id', id).select('*').single()
    if (error) throw errorRepo(error)
    return aOrden(data as Fila)
  }

  async anularOrdenCorte(id: string, motivo: string, por: string): Promise<OrdenCorte> {
    if (!motivo?.trim()) throw new RepoError([{ campo: 'motivo', mensaje: 'Escriba el motivo de la anulación.' }])
    const actual = await this.getOrdenCorte(id)
    if (!actual) throw new RepoError([{ campo: 'id', mensaje: 'La orden no existe.' }])
    if (actual.anulada) throw new RepoError([{ campo: 'id', mensaje: `La orden ${actual.codigoSatelite} ya está anulada.` }])
    const { data, error } = await this.cliente.from('ordenes_corte')
      .update({ anulada: { fecha: new Date().toISOString(), motivo: motivo.trim(), por }, estado: 'ANULADO' })
      .eq('id', id).is('anulada', null).select('*').single()
    if (error) throw errorRepo(error, 'id')
    return aOrden(data as Fila)
  }

  async reasignarSatelite(id: string, nuevoSateliteId: string, motivo: string, por: string): Promise<OrdenCorte> {
    if (!motivo?.trim()) throw new RepoError([{ campo: 'motivo', mensaje: 'Escriba el motivo del cambio de satélite.' }])
    const [orden, remisiones] = await Promise.all([this.getOrdenCorte(id), this.listarRemisiones({ ordenCorteId: id })])
    if (!orden) throw new RepoError([{ campo: 'id', mensaje: 'La orden no existe.' }])
    if (!puedeReasignarSatelite(orden, remisiones)) {
      throw new RepoError([{ campo: 'sateliteId', mensaje: `La orden ${orden.codigoSatelite} ya salió a confección o está anulada: no se puede cambiar de satélite.` }])
    }
    const { data, error } = await this.cliente.rpc('reasignar_satelite', {
      p_id: id, p_nuevo_satelite: nuevoSateliteId, p_motivo: motivo.trim(), p_por: por,
    })
    if (error) throw errorRepo(error, 'sateliteId')
    return aOrden(data as Fila)
  }

  async listarOrdenesCorte(
    filtro: { sateliteId?: string; desde?: string; hasta?: string; incluirAnuladas?: boolean } = {},
  ): Promise<OrdenCorte[]> {
    await this.exigirSesion()
    let q = this.cliente.from('ordenes_corte').select('*')
    if (filtro.sateliteId) q = q.eq('satelite_id', filtro.sateliteId)
    if (filtro.desde) q = q.gte('fecha', filtro.desde)
    if (filtro.hasta) q = q.lte('fecha', filtro.hasta)
    if (!filtro.incluirAnuladas) q = q.is('anulada', null)
    const { data, error } = await q.order('numero', { ascending: false })
    if (error) throw errorRepo(error)
    return ((data ?? []) as Fila[]).map(aOrden)
  }

  async getOrdenCorte(id: string): Promise<OrdenCorte | null> {
    await this.exigirSesion()
    const { data, error } = await this.cliente.from('ordenes_corte').select('*').eq('id', id).maybeSingle()
    if (error) throw errorRepo(error)
    return data ? aOrden(data as Fila) : null
  }

  async buscarPorCodigo(codigoSatelite: string): Promise<OrdenCorte | null> {
    await this.exigirSesion()
    const codigo = codigoSatelite.trim().toUpperCase()
    if (!codigo) return null
    const { data, error } = await this.cliente.from('ordenes_corte').select('*').eq('codigo_satelite', codigo).maybeSingle()
    if (error) throw errorRepo(error)
    return data ? aOrden(data as Fila) : null
  }

  // ---------- Movimientos ----------

  async registrarRemision(input: NuevaRemision): Promise<Remision> {
    const [orden, remisiones, maestros] = await Promise.all([
      this.getOrdenCorte(input.ordenCorteId),
      this.listarRemisiones({ ordenCorteId: input.ordenCorteId }),
      this.getMaestros(),
    ])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    exigir(validarRemision(input, orden, remisiones, maestros))
    const { data, error } = await this.cliente.rpc('registrar_remision', { p: input })
    if (error) throw errorRepo(error)
    return aRemision(data as Fila)
  }

  async listarRemisiones(filtro: { ordenCorteId?: string; terceroId?: string } = {}): Promise<Remision[]> {
    await this.exigirSesion()
    let q = this.cliente.from('remisiones').select('*')
    if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
    if (filtro.terceroId) q = q.eq('tercero_id', filtro.terceroId)
    const { data, error } = await q.order('numero', { ascending: true })
    if (error) throw errorRepo(error)
    return ((data ?? []) as Fila[]).map(aRemision)
  }

  async registrarInspeccion(input: NuevaInspeccion): Promise<InspeccionCalidad> {
    const [orden, remisiones, inspecciones] = await Promise.all([
      this.getOrdenCorte(input.ordenCorteId),
      this.listarRemisiones({ ordenCorteId: input.ordenCorteId }),
      this.listarInspecciones({ ordenCorteId: input.ordenCorteId }),
    ])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    if (orden.anulada) throw new RepoError([{ campo: 'ordenCorteId', mensaje: `La orden ${orden.codigoSatelite} está anulada.` }])
    exigir(validarInspeccion(input, orden, remisiones, inspecciones))
    const { data, error } = await this.cliente.from('inspecciones_calidad').insert(deInspeccion(input)).select('*').single()
    if (error) throw errorRepo(error)
    return aInspeccion(data as Fila)
  }

  async listarInspecciones(filtro: { ordenCorteId?: string } = {}): Promise<InspeccionCalidad[]> {
    await this.exigirSesion()
    let q = this.cliente.from('inspecciones_calidad').select('*')
    if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
    const { data, error } = await q.order('creado_en', { ascending: true })
    if (error) throw errorRepo(error)
    return ((data ?? []) as Fila[]).map(aInspeccion)
  }

  async registrarIngreso(input: NuevoIngreso): Promise<IngresoBodega> {
    const [orden, inspecciones, ingresos] = await Promise.all([
      this.getOrdenCorte(input.ordenCorteId),
      this.listarInspecciones({ ordenCorteId: input.ordenCorteId }),
      this.listarIngresos({ ordenCorteId: input.ordenCorteId }),
    ])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    if (orden.anulada) throw new RepoError([{ campo: 'ordenCorteId', mensaje: `La orden ${orden.codigoSatelite} está anulada.` }])
    exigir(validarIngreso(input, orden, inspecciones, ingresos))
    const { data, error } = await this.cliente.from('ingresos_bodega').insert(deIngreso(input)).select('*').single()
    if (error) throw errorRepo(error)
    return aIngreso(data as Fila)
  }

  async listarIngresos(filtro: { ordenCorteId?: string } = {}): Promise<IngresoBodega[]> {
    await this.exigirSesion()
    let q = this.cliente.from('ingresos_bodega').select('*')
    if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
    const { data, error } = await q.order('creado_en', { ascending: true })
    if (error) throw errorRepo(error)
    return ((data ?? []) as Fila[]).map(aIngreso)
  }

  // ---------- Tiempo real ----------

  /** Avisa cuando otro usuario guarda algo, y también al iniciar o cerrar sesión. */
  suscribir(cb: () => void): () => void {
    let espera: ReturnType<typeof setTimeout> | undefined
    // Una reasignación cambia dos filas: se agrupan los avisos seguidos en uno solo.
    const avisar = () => {
      clearTimeout(espera)
      espera = setTimeout(cb, 250)
    }
    const canal = this.cliente.channel(`df-cambios-${++contadorCanales}`)
    for (const table of TABLAS) {
      canal.on('postgres_changes', { event: '*', schema: 'public', table }, avisar)
    }
    canal.subscribe()
    const { data: auth } = this.cliente.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'USER_UPDATED') avisar()
    })
    return () => {
      clearTimeout(espera)
      auth.subscription.unsubscribe()
      void this.cliente.removeChannel(canal)
    }
  }
}
