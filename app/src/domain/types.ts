/**
 * Modelo de datos del ERP DF Jeans — módulo de Producción.
 *
 * Flujo: Orden de corte (en sede) → Confección (satélite) → Tintorería → [Garra (satélite)]
 *        → Acabados (tercero) → Calidad (sede) → Ingreso a bodega.
 *
 * Regla clave: toda orden de corte nace con un satélite asignado y recibe un código
 * consecutivo PROPIO de ese satélite (WA001, WA002… y aparte WIG001…). Ese código
 * identifica las prendas en calidad, así que nunca se reutiliza, ni si la orden se anula.
 *
 * Este archivo es el contrato entre módulos. Solo se agregan campos/tipos; no se renombra
 * ni se borra nada sin acordarlo en PLAN.md.
 */

// ---------- Básicos ----------

/** Base de tela con la que se corta. El jean NUNCA se corta en color: el tono sale en tintorería. */
export type Base = 'INDIGO' | 'NEGRO' | 'APT'
export const BASES: readonly Base[] = ['INDIGO', 'NEGRO', 'APT'] as const

export type Categoria = 'PT' | 'FA' | 'SH' | 'CH' // Pantalón, Falda, Short, Chaqueta

/** Tipo de tercero. Hoy en sede solo se corta; todo lo demás es tercerizado. */
export type TipoTercero = 'SATELITE' | 'TINTORERIA' | 'ACABADOS'

/** Procesos tercerizados por los que pasa un lote. */
export type Proceso = 'CONFECCION' | 'TINTORERIA' | 'GARRA' | 'ACABADO'
export const PROCESOS: readonly Proceso[] = ['CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO'] as const

/** Qué tipo de tercero hace cada proceso. */
export const TERCERO_DE_PROCESO: Record<Proceso, TipoTercero> = {
  CONFECCION: 'SATELITE',
  TINTORERIA: 'TINTORERIA',
  GARRA: 'SATELITE',
  ACABADO: 'ACABADOS',
}

/** Ruta por defecto de un lote. GARRA es opcional (cuando el satélite pone la garra después del lavado). */
export const RUTA_DEFECTO: readonly Proceso[] = ['CONFECCION', 'TINTORERIA', 'ACABADO'] as const

/** Talla tal como se escribe en el catálogo: '06','08',…,'20' o 'S','M','L','XL'. */
export type Talla = string

/** Cantidades por talla. Ej: { '06': 10, '08': 20 } */
export type Curva = Record<Talla, number>

/** Cantidades por base y por talla (un mismo corte puede llevar índigo y negro). */
export type CurvaPorBase = Partial<Record<Base, Curva>>

/** Fecha ISO 'YYYY-MM-DD'. */
export type Fecha = string
/** Fecha-hora ISO. */
export type FechaHora = string
/** Pesos colombianos, enteros. */
export type COP = number

// ---------- Maestros ----------

export interface Tercero {
  id: string
  tipo: TipoTercero
  nombre: string
  /** Solo satélites: prefijo del consecutivo (WA, WIG, WIM, JSQ…). Único entre satélites. */
  prefijo?: string
  telefono?: string
  ciudad?: string
  /** Tarifa por prenda (COP) por proceso que hace este tercero. */
  tarifas: Partial<Record<Proceso, COP>>
  /** Días que normalmente se demora (para alertas de atraso). */
  diasEstimados?: number
  /** Capacidad aproximada de prendas por semana (para el tablero de carga). */
  capacidadSemanal?: number
  activo: boolean
  notas?: string
}

export interface Referencia {
  cod: string // 'SK', 'AC', 'PL'…
  nombre: string
  categoria: Categoria
  tallas: Talla[]
  /** Metros de tela por prenda (estándar). */
  consumoTelaM?: number
  precioMayor: COP
  precioDetal: COP
  activo: boolean
}

/** Tono / color final (sale de tintorería). */
export interface Tono {
  cod: string // 'NG','GR','IN','MO','ME','MC','FM','FB','FV','GF','VE','FA2'
  nombre: string
  /** Bases desde las que se puede obtener este tono. */
  bases: Base[]
  proceso?: string // 'Stone wash moderado', 'Bleach + tintura marrón'…
  costoEstimado?: COP
}

export interface Tela {
  id: string
  nombre: string // 'Magnun Azul 12.75Onz'
  base: Base
  anchoM?: number
  precioMetro?: COP
  proveedor?: string
  activo: boolean
}

export interface Maestros {
  terceros: Tercero[]
  referencias: Referencia[]
  tonos: Tono[]
  telas: Tela[]
}

// ---------- Orden de corte (= lote) ----------

export type EstadoLote =
  | 'CORTADO' // creado, aún no sale a satélite
  | 'EN_PROCESO' // tiene prendas en algún tercero
  | 'EN_CALIDAD' // todo volvió, falta revisar
  | 'TERMINADO' // todo lo aprobado ya ingresó a bodega
  | 'ANULADO'

export interface Trazo {
  anchoM?: number
  largoM?: number
  capas?: number
  piezasTrazadas?: number
  fechaTrazo?: Fecha
  balaca?: boolean
}

export interface OrdenCorte {
  id: string
  /** Consecutivo global de órdenes de corte (1, 2, 3…). */
  numero: number
  sateliteId: string
  /** Consecutivo propio del satélite (1, 2, 3…). */
  consecutivoSatelite: number
  /** Código visible: prefijo + consecutivo a 3 dígitos. Ej 'WA001'. */
  codigoSatelite: string
  fecha: Fecha
  referenciaCod: string
  coleccion?: string
  mercado?: string
  descripcion?: string
  /** Lo que se cortó, por base y talla. */
  curva: CurvaPorBase
  telaId?: string
  /** Tela usada por base. */
  telaUsada: Partial<Record<Base, number>>
  unidadTela: 'm' | 'kg'
  trazo: Trazo
  fechaCorte?: Fecha
  /** Ruta de procesos que seguirá el lote. */
  ruta: Proceso[]
  /** Terceros planeados (opcional) para cada proceso distinto a confección. */
  tercerosPlaneados?: Partial<Record<Proceso, string>>
  cortadoPor?: string
  revisadoPor?: string
  observaciones?: string
  estado: EstadoLote
  /** Si esta orden nació de reasignar otra de satélite: id de la orden anulada. */
  reemplazaAId?: string
  /** Si se anuló o se reasignó de satélite: queda el historial, el código nunca se reutiliza. */
  anulada?: { fecha: FechaHora; motivo: string; por: string; reemplazadaPorId?: string }
  creadoEn: FechaHora
  creadoPor: string
}

export type NuevaOrdenCorte = Omit<
  OrdenCorte,
  'id' | 'numero' | 'consecutivoSatelite' | 'codigoSatelite' | 'estado' | 'anulada' | 'creadoEn'
>

// ---------- Remisiones (salidas y entradas a terceros) ----------

export type TipoRemision = 'ENVIO' | 'RECIBO'

export interface LineaRemision {
  talla: Talla
  base: Base
  /** Tono: obligatorio desde el envío a tintorería en adelante. */
  tono?: string
  /** ENVIO: piezas enviadas. RECIBO: piezas recibidas buenas. */
  cantidad: number
  /** Solo RECIBO: piezas que llegaron con defecto (se reciben, pero marcadas). */
  defecto?: number
}

export interface InsumoEntregado {
  insumo: string // 'Cremallera 12 cm', 'Etiqueta de talla', 'Garra'…
  detalle?: string // 'Azul', 'Negra'
  cantidad: number
}

export interface Remision {
  id: string
  /** Consecutivo global de remisiones. */
  numero: number
  ordenCorteId: string
  tipo: TipoRemision
  proceso: Proceso
  terceroId: string
  fecha: Fecha
  /** Solo ENVIO: cuándo debe volver. */
  fechaEstimadaRegreso?: Fecha
  lineas: LineaRemision[]
  /** Solo ENVIO a confección/garra: insumos que se le entregan al taller. */
  insumos?: InsumoEntregado[]
  /** Solo RECIBO: si el tercero declara que con esto cierra (lo que falte queda como faltante). */
  cierraEnvio?: boolean
  observaciones?: string
  registradoPor: string
  creadoEn: FechaHora
}

export type NuevaRemision = Omit<Remision, 'id' | 'numero' | 'creadoEn'>

// ---------- Calidad e ingreso ----------

export type MotivoRechazo =
  | 'COSTURA'
  | 'MANCHA'
  | 'TONO'
  | 'TALLA'
  | 'GARRA'
  | 'BOTON'
  | 'CREMALLERA'
  | 'OTRO'

export interface LineaCalidad {
  talla: Talla
  tono: string
  revisado: number
  primera: number // aprobadas
  segunda: number // rechazadas
}

export interface InspeccionCalidad {
  id: string
  ordenCorteId: string
  fecha: Fecha
  lineas: LineaCalidad[]
  /** Motivos por cantidad. Ej { COSTURA: 3, MANCHA: 1 } */
  motivos: Partial<Record<MotivoRechazo, number>>
  /** Tercero responsable de la segunda (para cobrar / medir calidad por taller). */
  responsableId?: string
  revisadoPor: string
  observaciones?: string
  creadoEn: FechaHora
}

export type NuevaInspeccion = Omit<InspeccionCalidad, 'id' | 'creadoEn'>

/** Sitios donde se guarda producto terminado. */
export const BODEGAS = [
  { id: 'BODEGA', nombre: 'Bodega principal' },
  { id: 'MADRUGON-1', nombre: 'Madrugón · Puesto 1' },
  { id: 'MADRUGON-2', nombre: 'Madrugón · Puesto 2' },
] as const

export interface LineaIngreso {
  talla: Talla
  tono: string
  cantidad: number
  calidad: 'PRIMERA' | 'SEGUNDA'
}

export interface IngresoBodega {
  id: string
  ordenCorteId: string
  fecha: Fecha
  bodega: string // 'BODEGA', 'MADRUGON-1', 'MADRUGON-2'
  lineas: LineaIngreso[]
  observaciones?: string
  registradoPor: string
  creadoEn: FechaHora
}

export type NuevoIngreso = Omit<IngresoBodega, 'id' | 'creadoEn'>

/** SKU de inventario: CATEGORIA-REF-TALLA-TONO. Ej 'PT-SK-10-NG'. */
export type Sku = string

// ---------- Resultados de cálculo (los produce src/domain) ----------

/** Estado de un proceso dentro de un lote. */
export interface AvanceProceso {
  proceso: Proceso
  terceroId?: string
  enviado: number
  recibido: number
  defecto: number
  /** Enviado − recibido de envíos ya cerrados. */
  faltante: number
  /** Enviado − recibido − faltante: lo que el tercero tiene en su poder. */
  enPoder: number
  /** Disponible para mandar a este proceso (lo que salió del paso anterior y no se ha enviado). */
  disponibleParaEnviar: number
  primeraFechaEnvio?: Fecha
  ultimaFechaRecibo?: Fecha
  fechaEstimadaRegreso?: Fecha
  diasEnTercero?: number
  atrasado: boolean
}

export interface BalanceLote {
  ordenCorteId: string
  cortado: number
  procesos: AvanceProceso[]
  pendienteCalidad: number
  primera: number
  segunda: number
  ingresado: number
  faltanteTotal: number
  estado: EstadoLote
  /** Dónde está la mayoría de las prendas ahora. */
  etapaActual: Proceso | 'CORTE' | 'CALIDAD' | 'BODEGA'
}

export interface ErrorValidacion {
  campo: string
  mensaje: string
}
