import { createClient, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js'
import type {
  Categoria, CodigoBarras, ConsumoRollo, DestinoCalidad, ErrorValidacion, IngresoBodega, InspeccionCalidad, Insumo,
  Maestros, MotivoRechazo, MovimientoMaterial, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision, NuevoIngreso,
  NuevoMovimientoMaterial, NuevoRollo, OrdenCorte, Proceso, Referencia, Remision, RolloTela, Sku, Tela, Tercero,
  TipoTercero, Tono,
} from '../domain/types'
import { DIAS_ARREGLO } from '../domain/types'
import { validarPrefijo } from '../domain/consecutivo'
import { insumosDeOrden } from '../domain/ficha'
import { validarMovimientoMaterial } from '../domain/materiales'
import {
  puedeReasignarSatelite, validarIngreso, validarInspeccion, validarOrdenCorte, validarRemision,
} from '../domain/validaciones'
import { RepoError, type Repo } from './repo'

/**
 * Capa de datos en la nube (Supabase). Esquema en supabase/migrations (0001…0005).
 * - Las filas de la base van en snake_case; la app usa camelCase (types.ts). Los campos jsonb
 *   (curva, trazo, lineas, tarifas, ficha…) se guardan tal cual, ya en camelCase.
 * - Toda escritura valida primero con src/domain y lanza RepoError.
 * - Lo que lleva consecutivo o mueve inventario se hace con funciones SQL atómicas: orden de corte (WA001…),
 *   reasignación, remisión (+ entrega de insumos al kardex), rollos (R0001…), consumo de tela, movimientos
 *   del kardex y códigos de barras (77000000001…; el ingreso a bodega los asigna solo, con un trigger).
 * - La inspección de calidad se guarda con registrar_inspeccion, que crea en la misma transacción un ENVIO de
 *   arreglo por cada destino ARREGLO (v3).
 * - Tarifas y COSTOS solo los ve el admin: las columnas de costo no se pueden leer directo; el admin las lee por
 *   las vistas terceros_tarifas y costos (para los demás salen vacías y los costos llegan sin definir).
 * - Sin sesión iniciada no se ve nada (seguridad por rol): use iniciarSesion().
 */

type Fila = Record<string, unknown>
type Errores = ErrorValidacion[]

/** Tablas que avisan cambios en tiempo real. */
const TABLAS = [
  'ordenes_corte', 'remisiones', 'inspecciones_calidad', 'ingresos_bodega',
  'terceros', 'referencias', 'tonos', 'telas', 'insumos',
  'rollos_tela', 'movimientos_material', 'codigos_barras',
] as const

// Columnas que puede leer cualquier usuario (los costos van aparte, solo admin).
const COLS_TERCERO = 'id,tipo,nombre,prefijo,telefono,ciudad,dias_estimados,capacidad_semanal,activo,notas'
const COLS_TELA = 'id,nombre,color,ancho_m,proveedor,composicion,stock_minimo_m,activo'
const COLS_TONO = 'cod,nombre,proceso,activo'
const COLS_INSUMO = 'id,nombre,tipo,color,largo_cm,unidad,proveedor,stock_minimo,se_entrega_en,activo'
const COLS_ROLLO = 'id,numero,codigo,tela_id,fecha_entrada,proveedor,factura,partida,metros,ancho_m,creado_en,registrado_por'
const COLS_MOV = 'id,numero,fecha,tipo,material,material_id,rollo_id,cantidad,orden_corte_id,remision_id,tercero_id,' +
  'documento,observaciones,registrado_por,creado_en'

/** Filas por página: el límite por defecto de Supabase (max_rows) es 1000. */
const PAGINA = 1000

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
/** Lista vacía → undefined (los opcionales de types.ts). */
const listaOpc = <T>(v: unknown): T[] | undefined => (Array.isArray(v) && v.length > 0 ? (v as T[]) : undefined)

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
    anchoConsumoM: num(f.ancho_consumo_m),
    telaIds: listaOpc<string>(f.tela_ids),
    ficha: listaOpc<NonNullable<Referencia['ficha']>[number]>(f.ficha),
    precioMayor: num(f.precio_mayor) ?? 0,
    precioDetal: num(f.precio_detal) ?? 0,
    activo: Boolean(f.activo),
  })
}
const deReferencia = (r: Referencia): Fila => ({
  cod: r.cod, nombre: r.nombre, categoria: r.categoria, tallas: r.tallas, consumo_tela_m: nulo(r.consumoTelaM),
  ancho_consumo_m: nulo(r.anchoConsumoM), tela_ids: r.telaIds ?? [], ficha: r.ficha ?? [],
  precio_mayor: r.precioMayor, precio_detal: r.precioDetal, activo: r.activo,
})

function aTono(f: Fila, costo?: number): Tono {
  return limpio({
    cod: String(f.cod),
    nombre: String(f.nombre),
    proceso: str(f.proceso),
    costoEstimado: costo ?? num(f.costo_estimado),
    activo: f.activo === null || f.activo === undefined ? true : Boolean(f.activo),
  })
}

function aTela(f: Fila, costo?: number): Tela {
  return limpio({
    id: String(f.id),
    nombre: String(f.nombre),
    color: str(f.color),
    anchoM: num(f.ancho_m),
    precioMetro: costo ?? num(f.precio_metro),
    proveedor: str(f.proveedor),
    composicion: str(f.composicion),
    stockMinimoM: num(f.stock_minimo_m),
    activo: Boolean(f.activo),
  })
}

function aInsumo(f: Fila, costo?: number): Insumo {
  return limpio({
    id: String(f.id),
    nombre: String(f.nombre),
    tipo: f.tipo as Insumo['tipo'],
    color: str(f.color),
    largoCm: num(f.largo_cm),
    unidad: (f.unidad ?? 'und') as Insumo['unidad'],
    costoUnitario: costo ?? num(f.costo_unitario),
    proveedor: str(f.proveedor),
    stockMinimo: num(f.stock_minimo),
    seEntregaEn: str(f.se_entrega_en) as Proceso | undefined,
    activo: Boolean(f.activo),
  })
}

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
    telaUsada: num(f.tela_usada),
    unidadTela: (f.unidad_tela === 'kg' ? 'kg' : 'm') as OrdenCorte['unidadTela'],
    consumoTela: listaOpc<ConsumoRollo>(f.consumo_tela)?.map((c) => ({ rolloId: String(c.rolloId), metros: Number(c.metros) })),
    insumosRequeridos: Array.isArray(f.insumos_requeridos) ? (f.insumos_requeridos as OrdenCorte['insumosRequeridos']) : undefined,
    trazo: obj<OrdenCorte['trazo']>(f.trazo, {}),
    fechaCorte: str(f.fecha_corte),
    ruta: obj<Proceso[]>(f.ruta, []),
    tercerosPlaneados: f.terceros_planeados ? (f.terceros_planeados as OrdenCorte['tercerosPlaneados']) : undefined,
    cortadoPor: str(f.cortado_por),
    revisadoPor: str(f.revisado_por),
    observaciones: str(f.observaciones),
    estado: f.estado as OrdenCorte['estado'],
    reemplazaAId: str(f.reemplaza_a_id),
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
    arreglo: f.arreglo === true ? true : undefined,
    inspeccionId: str(f.inspeccion_id),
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
    destinos: listaOpc<DestinoCalidad>(f.destinos),
    revisadoPor: String(f.revisado_por ?? ''),
    observaciones: str(f.observaciones),
    creadoEn: String(f.creado_en),
  })
}

const NOMBRE_MOTIVO: Record<MotivoRechazo, string> = {
  COSTURA: 'costura', MANCHA: 'mancha', TONO: 'tono', TALLA: 'talla', GARRA: 'garra', BOTON: 'botón',
  CREMALLERA: 'cremallera', OTRO: 'otro motivo',
}

/** Suma `dias` a una fecha 'YYYY-MM-DD'. */
function sumarDias(f: string, dias: number): string {
  return new Date(Date.parse(f) + dias * 86_400_000).toISOString().slice(0, 10)
}

/**
 * ENVIOS de arreglo que va a crear registrar_inspeccion (uno por destino ARREGLO con prendas), para validarlos
 * con el dominio ANTES de llamar a la base. Mismo armado que la función SQL y que el repo local.
 */
function enviosDeArreglo(x: InspeccionCalidad): NuevaRemision[] {
  const out: NuevaRemision[] = []
  for (const d of x.destinos ?? []) {
    if (d.tipo !== 'ARREGLO') continue
    const lineas = (d.lineas ?? []).filter((l) => l.cantidad > 0).map((l) => ({ talla: l.talla, tono: l.tono, cantidad: l.cantidad }))
    if (!lineas.length) continue
    const total = lineas.reduce((t, l) => t + l.cantidad, 0)
    const motivo = d.motivo ? ` por ${NOMBRE_MOTIVO[d.motivo] ?? d.motivo}` : ''
    out.push({
      ordenCorteId: x.ordenCorteId, tipo: 'ENVIO', proceso: d.proceso, terceroId: d.terceroId, fecha: x.fecha,
      fechaEstimadaRegreso: sumarDias(x.fecha, DIAS_ARREGLO), lineas, arreglo: true, inspeccionId: x.id,
      observaciones: `Arreglo${motivo} (${total} ${total === 1 ? 'prenda' : 'prendas'}) devuelto por calidad.`,
      registradoPor: x.revisadoPor,
    })
  }
  return out
}

function aIngreso(f: Fila): IngresoBodega {
  return limpio({
    id: String(f.id),
    ordenCorteId: String(f.orden_corte_id),
    fecha: String(f.fecha),
    bodega: String(f.bodega),
    lineas: obj<IngresoBodega['lineas']>(f.lineas, []),
    observaciones: str(f.observaciones),
    registradoPor: String(f.registrado_por ?? ''),
    creadoEn: String(f.creado_en),
  })
}
const deIngreso = (i: NuevoIngreso): Fila => ({
  orden_corte_id: i.ordenCorteId, fecha: i.fecha, bodega: i.bodega, lineas: i.lineas,
  observaciones: nulo(i.observaciones), registrado_por: i.registradoPor,
})

function aRollo(f: Fila, costo?: number): RolloTela {
  return limpio({
    id: String(f.id),
    codigo: String(f.codigo),
    telaId: String(f.tela_id),
    fechaEntrada: String(f.fecha_entrada),
    proveedor: str(f.proveedor),
    factura: str(f.factura),
    partida: str(f.partida),
    metros: Number(f.metros),
    anchoM: Number(f.ancho_m),
    costoMetro: costo ?? num(f.costo_metro),
    creadoEn: String(f.creado_en),
    registradoPor: String(f.registrado_por ?? ''),
  })
}

function aMovimiento(f: Fila, costo?: number): MovimientoMaterial {
  return limpio({
    id: String(f.id),
    numero: Number(f.numero),
    fecha: String(f.fecha),
    tipo: f.tipo as MovimientoMaterial['tipo'],
    material: f.material as MovimientoMaterial['material'],
    materialId: String(f.material_id),
    rolloId: str(f.rollo_id),
    cantidad: Number(f.cantidad),
    costoUnitario: costo ?? num(f.costo_unitario),
    ordenCorteId: str(f.orden_corte_id),
    remisionId: str(f.remision_id),
    terceroId: str(f.tercero_id),
    documento: str(f.documento),
    observaciones: str(f.observaciones),
    registradoPor: String(f.registrado_por ?? ''),
    creadoEn: String(f.creado_en),
  })
}

const aCodigo = (f: Fila): CodigoBarras => ({ sku: String(f.sku), codigo: String(f.codigo), creadoEn: String(f.creado_en) })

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
      return new RepoError([{ campo, mensaje: 'Falta un dato relacionado (tercero, referencia, tela, rollo o insumo que no existe) o el registro está en uso.' }])
    case '23514':
      return new RepoError([{ campo, mensaje: `Dato inválido: ${msg}` }])
    case 'PGRST116':
      return new RepoError([{ campo, mensaje: 'No se encontró el registro.' }])
    default:
      return new RepoError([{ campo, mensaje: msg }])
  }
}

function exigir(errores: Errores): void {
  if (errores.length > 0) throw new RepoError(errores)
}

type Pagina = PromiseLike<{ data: unknown; error: PostgrestError | null }>

/** Trae TODAS las filas, de a PAGINA (Supabase corta en 1000). `pagina` debe ordenar por una columna única. */
async function todas(pagina: (desde: number, hasta: number) => Pagina): Promise<Fila[]> {
  const out: Fila[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1)
    if (error) throw errorRepo(error)
    const filas = (data ?? []) as Fila[]
    out.push(...filas)
    if (filas.length < PAGINA) return out
  }
}

/** Fecha 'AAAA-MM-DD' válida. */
const esFecha = (f: string | undefined): boolean => !!f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f))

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

  /** Costos (solo admin; para los demás el mapa sale vacío). Clave: id de la fila. */
  private async costos(tabla: 'TELA' | 'TONO' | 'INSUMO' | 'ROLLO' | 'MOVIMIENTO'): Promise<Map<string, number>> {
    const filas = await todas((a, b) =>
      this.cliente.from('costos').select('id,costo').eq('tabla', tabla).order('id').range(a, b))
    return new Map(filas.map((f) => [String(f.id), Number(f.costo)]))
  }

  // ---------- Maestros ----------

  async getMaestros(): Promise<Maestros> {
    await this.exigirSesion()
    const [ter, tar, ref, ton, tel, ins, costos] = await Promise.all([
      this.cliente.from('terceros').select(COLS_TERCERO).order('tipo').order('nombre'),
      this.cliente.from('terceros_tarifas').select('id,tarifas'),
      this.cliente.from('referencias').select('*').order('cod'),
      this.cliente.from('tonos').select(COLS_TONO).order('cod'),
      this.cliente.from('telas').select(COLS_TELA).order('nombre'),
      this.cliente.from('insumos').select(COLS_INSUMO).order('id'),
      this.cliente.from('costos').select('tabla,id,costo').in('tabla', ['TELA', 'TONO', 'INSUMO']),
    ])
    for (const r of [ter, tar, ref, ton, tel, ins, costos]) if (r.error) throw errorRepo(r.error)
    const tarifas = new Map<string, Tercero['tarifas']>()
    for (const f of (tar.data ?? []) as Fila[]) tarifas.set(String(f.id), obj<Tercero['tarifas']>(f.tarifas, {}))
    const costo = new Map<string, number>()
    for (const f of (costos.data ?? []) as Fila[]) costo.set(`${f.tabla}:${f.id}`, Number(f.costo))
    return {
      terceros: ((ter.data ?? []) as unknown as Fila[]).map((f) => aTercero(f, tarifas.get(String(f.id)) ?? {})),
      referencias: ((ref.data ?? []) as Fila[]).map(aReferencia),
      tonos: ((ton.data ?? []) as unknown as Fila[]).map((f) => aTono(f, costo.get(`TONO:${f.cod}`))),
      telas: ((tel.data ?? []) as unknown as Fila[]).map((f) => aTela(f, costo.get(`TELA:${f.id}`))),
      insumos: ((ins.data ?? []) as unknown as Fila[]).map((f) => aInsumo(f, costo.get(`INSUMO:${f.id}`))),
    }
  }

  async guardarTercero(t: Tercero): Promise<Tercero> {
    const errores: Errores = []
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
    const errores: Errores = []
    if (!r.cod?.trim()) errores.push({ campo: 'cod', mensaje: 'Escriba el código.' })
    if (!r.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escriba el nombre.' })
    if (!r.tallas?.length) errores.push({ campo: 'tallas', mensaje: 'Elija al menos una talla.' })
    const maestros = await this.getMaestros()
    ;(r.ficha ?? []).forEach((l, i) => {
      const ins = maestros.insumos.find((x) => x.id === l.insumoId)
      if (!ins) errores.push({ campo: `ficha[${i}].insumoId`, mensaje: `La ficha usa un insumo que no existe (${l.insumoId}).` })
      if (!(Number.isFinite(l.cantidad) && l.cantidad > 0)) {
        errores.push({ campo: `ficha[${i}].cantidad`, mensaje: `Ficha: la cantidad de ${ins?.nombre ?? l.insumoId} debe ser mayor que 0.` })
      }
    })
    for (const id of r.telaIds ?? []) {
      if (!maestros.telas.some((t) => t.id === id)) errores.push({ campo: 'telaIds', mensaje: `La tela ${id} no existe.` })
    }
    exigir(errores)
    const { data, error } = await this.cliente.from('referencias')
      .upsert(deReferencia({ ...r, cod: r.cod.trim().toUpperCase() }), { onConflict: 'cod' }).select('*').single()
    if (error) throw errorRepo(error)
    return aReferencia(data as Fila)
  }

  async guardarTono(t: Tono): Promise<Tono> {
    const errores: Errores = []
    if (!t.cod?.trim()) errores.push({ campo: 'cod', mensaje: 'Escriba el código.' })
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escriba el nombre.' })
    exigir(errores)
    await this.exigirSesion()
    const { data, error } = await this.cliente.rpc('guardar_tono', { p: { ...t, cod: t.cod.trim().toUpperCase() } })
    if (error) throw errorRepo(error)
    return aTono(data as Fila)
  }

  async guardarTela(t: Tela): Promise<Tela> {
    if (!t.nombre?.trim()) throw new RepoError([{ campo: 'nombre', mensaje: 'Escriba el nombre de la tela.' }])
    await this.exigirSesion()
    const { data, error } = await this.cliente.rpc('guardar_tela', { p: { ...t, id: t.id || crypto.randomUUID() } })
    if (error) throw errorRepo(error)
    return aTela(data as Fila)
  }

  async guardarInsumo(i: Insumo): Promise<Insumo> {
    const errores: Errores = []
    if (!i.id?.trim()) errores.push({ campo: 'id', mensaje: 'Escriba el código del insumo (ej. CRE-AZ-12).' })
    else if (!/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(i.id.trim().toUpperCase())) {
      errores.push({ campo: 'id', mensaje: 'El código del insumo solo lleva letras, números y guiones (ej. CRE-AZ-12).' })
    }
    if (!i.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escriba el nombre del insumo.' })
    if (i.costoUnitario !== undefined && (!Number.isInteger(i.costoUnitario) || i.costoUnitario < 0)) {
      errores.push({ campo: 'costoUnitario', mensaje: 'El costo va en pesos enteros, 0 o más.' })
    }
    exigir(errores)
    await this.exigirSesion()
    const { data, error } = await this.cliente.rpc('guardar_insumo', { p: { ...i, id: i.id.trim().toUpperCase() } })
    if (error) throw errorRepo(error)
    return aInsumo(data as Fila)
  }

  // ---------- Órdenes de corte ----------

  async crearOrdenCorte(input: NuevaOrdenCorte): Promise<OrdenCorte> {
    const maestros = await this.getMaestros()
    exigir(validarOrdenCorte(input, maestros))
    if (!input.creadoPor?.trim()) throw new RepoError([{ campo: 'creadoPor', mensaje: 'Escriba su nombre antes de crear la orden.' }])
    // Foto de la ficha técnica al crear la orden (si la pantalla no la mandó ya calculada).
    const ref = maestros.referencias.find((r) => r.cod === input.referenciaCod)
    const insumosRequeridos = input.insumosRequeridos ?? (ref ? insumosDeOrden(ref, input.curva, input.telaId, maestros) : [])
    const { data, error } = await this.cliente.rpc('crear_orden_corte', { p: { ...input, insumosRequeridos } })
    if (error) throw errorRepo(error)
    return aOrden(data as Fila)
  }

  async actualizarOrdenCorte(
    id: string,
    cambios: Parameters<Repo['actualizarOrdenCorte']>[1],
  ): Promise<OrdenCorte> {
    const [actual, maestros, remisiones] = await Promise.all([
      this.getOrdenCorte(id), this.getMaestros(), this.listarRemisiones({ ordenCorteId: id }),
    ])
    if (!actual) throw new RepoError([{ campo: 'id', mensaje: 'La orden no existe.' }])
    if (actual.anulada) throw new RepoError([{ campo: 'id', mensaje: `La orden ${actual.codigoSatelite} está anulada.` }])
    // Se valida la orden como quedaría. El satélite no cambia aquí (si después se inactivó, no impide editar).
    const quedaria = { ...actual, ...cambios }
    exigir(validarOrdenCorte(quedaria, maestros).filter((e) => e.campo !== 'sateliteId'))
    if (cambios.ruta) {
      const quitados = [...new Set(remisiones.map((r) => r.proceso))].filter((p) => !quedaria.ruta.includes(p))
      if (quitados.length) {
        throw new RepoError([{ campo: 'ruta', mensaje: `No se puede quitar de la ruta un proceso que ya tiene movimientos (${quitados.join(', ')}).` }])
      }
    }
    const fila: Fila = {}
    for (const [k, v] of Object.entries(cambios)) {
      const col = COLUMNA_ORDEN[k]
      if (col) fila[col] = v === undefined ? null : v
    }
    // Con otra tela cambian los insumos (ej. cremallera azul ↔ negra).
    if ('telaId' in cambios && cambios.telaId !== actual.telaId) {
      const ref = maestros.referencias.find((r) => r.cod === actual.referenciaCod)
      if (ref) fila.insumos_requeridos = insumosDeOrden(ref, actual.curva, cambios.telaId, maestros)
    }
    if (Object.keys(fila).length === 0) return actual
    const { data, error } = await this.cliente.from('ordenes_corte').update(fila).eq('id', id).select('*').single()
    if (error) throw errorRepo(error)
    return aOrden(data as Fila)
  }

  async registrarConsumoCorte(ordenCorteId: string, consumos: ConsumoRollo[], por: string): Promise<OrdenCorte> {
    const [orden, rollos] = await Promise.all([this.getOrdenCorte(ordenCorteId), this.listarRollos()])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    if (orden.anulada) throw new RepoError([{ campo: 'ordenCorteId', mensaje: `La orden ${orden.codigoSatelite} está anulada.` }])
    const errores: Errores = []
    if (!por?.trim()) errores.push({ campo: 'por', mensaje: 'Escriba quién registra la tela usada.' })
    const vistos = new Set<string>()
    consumos.forEach((c, i) => {
      const rollo = rollos.find((r) => r.id === c.rolloId)
      if (!rollo) { errores.push({ campo: `consumos[${i}].rolloId`, mensaje: 'Uno de los rollos no existe.' }); return }
      if (vistos.has(rollo.id)) errores.push({ campo: `consumos[${i}].rolloId`, mensaje: `El rollo ${rollo.codigo} está repetido.` })
      vistos.add(rollo.id)
      if (!(Number.isFinite(c.metros) && c.metros > 0)) {
        errores.push({ campo: `consumos[${i}].metros`, mensaje: `Rollo ${rollo.codigo}: los metros deben ser mayores que 0.` })
      }
    })
    exigir(errores)
    const { data, error } = await this.cliente.rpc('registrar_consumo_corte', {
      p_orden_id: ordenCorteId,
      p_consumos: consumos.map((c) => ({ rolloId: c.rolloId, metros: Math.round(c.metros * 100) / 100 })),
      p_por: por.trim(),
    })
    if (error) throw errorRepo(error, 'consumos')
    const nueva = aOrden(data as Fila)
    // La orden no tenía tela y la tomó de los rollos: la ficha ahora sabe qué cremallera lleva.
    if (!orden.telaId && nueva.telaId) {
      const maestros = await this.getMaestros()
      const ref = maestros.referencias.find((r) => r.cod === nueva.referenciaCod)
      if (ref) {
        const { data: d2, error: e2 } = await this.cliente.from('ordenes_corte')
          .update({ insumos_requeridos: insumosDeOrden(ref, nueva.curva, nueva.telaId, maestros) })
          .eq('id', nueva.id).select('*').single()
        if (e2) throw errorRepo(e2)
        return aOrden(d2 as Fila)
      }
    }
    return nueva
  }

  async anularOrdenCorte(id: string, motivo: string, por: string): Promise<OrdenCorte> {
    if (!motivo?.trim()) throw new RepoError([{ campo: 'motivo', mensaje: 'Escriba el motivo de la anulación.' }])
    if (!por?.trim()) throw new RepoError([{ campo: 'por', mensaje: 'Escriba quién anula la orden.' }])
    const [actual, remisiones] = await Promise.all([this.getOrdenCorte(id), this.listarRemisiones({ ordenCorteId: id })])
    if (!actual) throw new RepoError([{ campo: 'id', mensaje: 'La orden no existe.' }])
    if (actual.anulada) throw new RepoError([{ campo: 'id', mensaje: `La orden ${actual.codigoSatelite} ya está anulada.` }])
    if (remisiones.length > 0) {
      throw new RepoError([{ campo: 'ordenCorteId', mensaje: `La orden ${actual.codigoSatelite} ya tiene movimientos (envíos o recibos): no se puede anular.` }])
    }
    const { data, error } = await this.cliente.from('ordenes_corte')
      .update({ anulada: { fecha: new Date().toISOString(), motivo: motivo.trim(), por: por.trim() }, estado: 'ANULADO' })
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
    const filas = await todas((a, b) => {
      let q = this.cliente.from('ordenes_corte').select('*')
      if (filtro.sateliteId) q = q.eq('satelite_id', filtro.sateliteId)
      if (filtro.desde) q = q.gte('fecha', filtro.desde)
      if (filtro.hasta) q = q.lte('fecha', filtro.hasta)
      if (!filtro.incluirAnuladas) q = q.is('anulada', null)
      return q.order('numero', { ascending: false }).range(a, b)
    })
    return filas.map(aOrden)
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
    const [orden, remisiones, maestros, inspecciones] = await Promise.all([
      this.getOrdenCorte(input.ordenCorteId),
      this.listarRemisiones({ ordenCorteId: input.ordenCorteId }),
      this.getMaestros(),
      // Las de arreglo se validan contra lo que calidad marcó para arreglo.
      input.arreglo ? this.listarInspecciones({ ordenCorteId: input.ordenCorteId }) : Promise.resolve([]),
    ])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    if (!input.registradoPor?.trim()) throw new RepoError([{ campo: 'registradoPor', mensaje: 'Escriba quién registra.' }])
    exigir(validarRemision(input, orden, remisiones, maestros, inspecciones))
    // Los insumos con insumoId salen del inventario (la función SQL deja el ENTREGA_TALLER en el kardex).
    const conId = input.tipo === 'ENVIO' ? (input.insumos ?? []).filter((x) => x.insumoId && x.cantidad > 0) : []
    exigir(conId.filter((x) => !maestros.insumos.some((i) => i.id === x.insumoId))
      .map((x) => ({ campo: 'insumos', mensaje: `El insumo ${x.insumo} no existe en el inventario.` })))
    const { data, error } = await this.cliente.rpc('registrar_remision', { p: input })
    if (error) throw errorRepo(error)
    return aRemision(data as Fila)
  }

  async listarRemisiones(filtro: { ordenCorteId?: string; terceroId?: string } = {}): Promise<Remision[]> {
    await this.exigirSesion()
    const filas = await todas((a, b) => {
      let q = this.cliente.from('remisiones').select('*')
      if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
      if (filtro.terceroId) q = q.eq('tercero_id', filtro.terceroId)
      return q.order('numero', { ascending: true }).range(a, b)
    })
    return filas.map(aRemision)
  }

  /**
   * Valida con el dominio la inspección y los ENVIOS de arreglo que va a generar (con la inspección ya incluida,
   * como el repo local) y guarda todo con registrar_inspeccion: inspección + remisiones de arreglo en UNA transacción.
   */
  async registrarInspeccion(input: NuevaInspeccion): Promise<InspeccionCalidad> {
    const [orden, remisiones, inspecciones, maestros] = await Promise.all([
      this.getOrdenCorte(input.ordenCorteId),
      this.listarRemisiones({ ordenCorteId: input.ordenCorteId }),
      this.listarInspecciones({ ordenCorteId: input.ordenCorteId }),
      this.getMaestros(),
    ])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    if (orden.anulada) throw new RepoError([{ campo: 'ordenCorteId', mensaje: `La orden ${orden.codigoSatelite} está anulada.` }])
    if (!input.revisadoPor?.trim()) throw new RepoError([{ campo: 'revisadoPor', mensaje: 'Escriba quién revisó.' }])
    exigir(validarInspeccion(input, orden, remisiones, inspecciones, maestros))

    const provisional: InspeccionCalidad = { ...input, id: 'nueva', creadoEn: new Date().toISOString() }
    const conNueva = [...inspecciones, provisional]
    const simuladas = [...remisiones]
    for (const envio of enviosDeArreglo(provisional)) {
      exigir(validarRemision(envio, orden, simuladas, maestros, conNueva))
      simuladas.push({ ...envio, id: `nueva-${simuladas.length}`, numero: 0, creadoEn: provisional.creadoEn })
    }

    const { data, error } = await this.cliente.rpc('registrar_inspeccion', { p: input, p_dias_arreglo: DIAS_ARREGLO })
    if (error) throw errorRepo(error)
    return aInspeccion(data as Fila)
  }

  async listarInspecciones(filtro: { ordenCorteId?: string } = {}): Promise<InspeccionCalidad[]> {
    await this.exigirSesion()
    const filas = await todas((a, b) => {
      let q = this.cliente.from('inspecciones_calidad').select('*')
      if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
      return q.order('creado_en', { ascending: true }).order('id').range(a, b)
    })
    return filas.map(aInspeccion)
  }

  /** El trigger de la base asigna en la misma operación el código de barras de cada SKU nuevo del ingreso. */
  async registrarIngreso(input: NuevoIngreso): Promise<IngresoBodega> {
    const [orden, inspecciones, ingresos] = await Promise.all([
      this.getOrdenCorte(input.ordenCorteId),
      this.listarInspecciones({ ordenCorteId: input.ordenCorteId }),
      this.listarIngresos({ ordenCorteId: input.ordenCorteId }),
    ])
    if (!orden) throw new RepoError([{ campo: 'ordenCorteId', mensaje: 'La orden de corte no existe.' }])
    if (orden.anulada) throw new RepoError([{ campo: 'ordenCorteId', mensaje: `La orden ${orden.codigoSatelite} está anulada.` }])
    if (!input.registradoPor?.trim()) throw new RepoError([{ campo: 'registradoPor', mensaje: 'Escriba quién registra.' }])
    exigir(validarIngreso(input, orden, inspecciones, ingresos))
    const { data, error } = await this.cliente.from('ingresos_bodega').insert(deIngreso(input)).select('*').single()
    if (error) throw errorRepo(error)
    return aIngreso(data as Fila)
  }

  async listarIngresos(filtro: { ordenCorteId?: string } = {}): Promise<IngresoBodega[]> {
    await this.exigirSesion()
    const filas = await todas((a, b) => {
      let q = this.cliente.from('ingresos_bodega').select('*')
      if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
      return q.order('creado_en', { ascending: true }).order('id').range(a, b)
    })
    return filas.map(aIngreso)
  }

  // ---------- Inventario de telas e insumos ----------

  async registrarRollos(rollos: NuevoRollo[]): Promise<RolloTela[]> {
    const maestros = await this.getMaestros()
    const errores: Errores = []
    if (!rollos.length) errores.push({ campo: 'rollos', mensaje: 'Agregue al menos un rollo.' })
    rollos.forEach((r, i) => {
      const n = rollos.length > 1 ? `Rollo ${i + 1}: ` : ''
      if (!maestros.telas.some((t) => t.id === r.telaId)) errores.push({ campo: `rollos[${i}].telaId`, mensaje: `${n}elija una tela que exista.` })
      if (!esFecha(r.fechaEntrada)) errores.push({ campo: `rollos[${i}].fechaEntrada`, mensaje: `${n}la fecha de entrada no es válida.` })
      if (!(Number.isFinite(r.metros) && r.metros > 0)) errores.push({ campo: `rollos[${i}].metros`, mensaje: `${n}los metros deben ser mayores que 0.` })
      if (!(Number.isFinite(r.anchoM) && r.anchoM > 0.5 && r.anchoM < 3.5)) {
        errores.push({ campo: `rollos[${i}].anchoM`, mensaje: `${n}el ancho medido va en metros (ej. 1,48).` })
      }
      if (r.costoMetro !== undefined && (!Number.isInteger(r.costoMetro) || r.costoMetro < 0)) {
        errores.push({ campo: `rollos[${i}].costoMetro`, mensaje: `${n}el costo por metro va en pesos enteros, 0 o más.` })
      }
      if (!r.registradoPor?.trim()) errores.push({ campo: `rollos[${i}].registradoPor`, mensaje: 'Escriba quién registra la entrada.' })
    })
    exigir(errores.filter((x, i) => errores.findIndex((y) => y.mensaje === x.mensaje) === i))
    const r2 = (x: number) => Math.round(x * 100) / 100
    const { data, error } = await this.cliente.rpc('registrar_rollos', {
      p: rollos.map((r) => ({ ...r, metros: r2(r.metros), anchoM: r2(r.anchoM) })),
    })
    if (error) throw errorRepo(error, 'rollos')
    return ((data ?? []) as Fila[]).map((f) => aRollo(f))
  }

  async listarRollos(filtro: { telaId?: string } = {}): Promise<RolloTela[]> {
    await this.exigirSesion()
    const [filas, costos] = await Promise.all([
      todas((a, b) => {
        let q = this.cliente.from('rollos_tela').select(COLS_ROLLO)
        if (filtro.telaId) q = q.eq('tela_id', filtro.telaId)
        return q.order('numero', { ascending: true }).range(a, b)
      }),
      this.costos('ROLLO'),
    ])
    return filas.map((f) => aRollo(f, costos.get(String(f.id))))
  }

  async registrarMovimientoMaterial(input: NuevoMovimientoMaterial): Promise<MovimientoMaterial> {
    if (input.tipo === 'CONSUMO_CORTE' || input.tipo === 'ENTREGA_TALLER') {
      throw new RepoError([{ campo: 'tipo', mensaje: 'Los consumos de corte y las entregas a taller los registra el sistema desde la orden y la remisión.' }])
    }
    if (!input.registradoPor?.trim()) throw new RepoError([{ campo: 'registradoPor', mensaje: 'Escriba quién registra.' }])
    const [maestros, rollos] = await Promise.all([this.getMaestros(), this.listarRollos()])
    exigir(validarMovimientoMaterial(input, maestros, rollos))
    const { data, error } = await this.cliente.rpc('registrar_movimiento_material', { p: input })
    if (error) throw errorRepo(error)
    return aMovimiento(data as Fila)
  }

  async listarMovimientosMaterial(filtro: { materialId?: string; ordenCorteId?: string } = {}): Promise<MovimientoMaterial[]> {
    await this.exigirSesion()
    const [filas, costos] = await Promise.all([
      todas((a, b) => {
        let q = this.cliente.from('movimientos_material').select(COLS_MOV)
        if (filtro.materialId) q = q.eq('material_id', filtro.materialId)
        if (filtro.ordenCorteId) q = q.eq('orden_corte_id', filtro.ordenCorteId)
        return q.order('numero', { ascending: true }).range(a, b)
      }),
      this.costos('MOVIMIENTO'),
    ])
    return filas.map((f) => aMovimiento(f, costos.get(String(f.id))))
  }

  // ---------- Códigos de barras ----------

  async listarCodigosBarras(): Promise<CodigoBarras[]> {
    await this.exigirSesion()
    const filas = await todas((a, b) =>
      this.cliente.from('codigos_barras').select('sku,codigo,creado_en').order('codigo', { ascending: true }).range(a, b))
    return filas.map(aCodigo)
  }

  async asignarCodigosBarras(skus: Sku[]): Promise<CodigoBarras[]> {
    const lista = skus.map((s) => s.trim().toUpperCase()).filter(Boolean)
    if (lista.length === 0) return []
    const malos = lista.filter((s) => !/^[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+(-2DA)?$/.test(s))
    if (malos.length) {
      throw new RepoError([{ campo: 'skus', mensaje: `SKU inválido: ${malos.join(', ')} (debe ser CATEGORIA-REF-TALLA-TONO, ej. PT-SK-10-NG).` }])
    }
    await this.exigirSesion()
    const { data, error } = await this.cliente.rpc('asignar_codigos_barras', { p_skus: lista })
    if (error) throw errorRepo(error, 'skus')
    return ((data ?? []) as Fila[]).map(aCodigo)
  }

  // ---------- Tiempo real ----------

  /** Avisa cuando otro usuario guarda algo, y también al iniciar o cerrar sesión. */
  suscribir(cb: () => void): () => void {
    let espera: ReturnType<typeof setTimeout> | undefined
    // Una reasignación o un consumo cambian varias filas: se agrupan los avisos seguidos en uno solo.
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
