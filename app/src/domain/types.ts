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
 *
 * v2 (dic 2026): se QUITARON las bases Índigo/Negro/APT. La curva es solo por talla; el color de partida
 * lo da la tela elegida y el tono sale en tintorería (cualquier tono activo). Se agregan inventario de
 * telas (por rollo, con ancho medido) e insumos, ficha técnica de la referencia (qué insumos lleva y en
 * qué tallas/telas) y códigos de barras Code 128 para el producto terminado.
 */

// ---------- Básicos ----------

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

/**
 * Línea de la ficha técnica: un insumo que lleva cada prenda de la referencia.
 * Ej. cremallera azul 12 cm, 1 por prenda, solo tallas 06/08/10 y solo si se corta en tela azul.
 */
export interface LineaFicha {
  insumoId: string
  /** Cantidad por prenda (puede ser decimal, ej. 0,05 conos de hilo). */
  cantidad: number
  /** Solo en estas tallas. Vacío o sin definir = todas las tallas. */
  tallas?: Talla[]
  /** Solo cuando el corte se hace en estas telas (ej. cremallera negra solo con telas negras). Vacío = cualquier tela. */
  telaIds?: string[]
}

export interface Referencia {
  cod: string // 'SK', 'AC', 'PL'…
  nombre: string
  categoria: Categoria
  tallas: Talla[]
  /** Metros de tela por prenda (estándar). */
  consumoTelaM?: number
  /** Ancho de tela con el que se midió el consumo estándar (para ajustar si el rollo es más angosto/ancho). */
  anchoConsumoM?: number
  /** Telas en que se corta normalmente esta referencia (sugeridas en la orden de corte). */
  telaIds?: string[]
  /** Ficha técnica: insumos por prenda. De aquí salen solas las cremalleras, botones, etiquetas… de cada orden. */
  ficha?: LineaFicha[]
  precioMayor: COP
  precioDetal: COP
  /**
   * v4: precio de la SEGUNDA (prenda con defecto leve que se vende más barata). Es uno solo, para mayor y detal.
   * Sin definir = se vende a precio por mayor y la caja avisa que falta el precio.
   */
  precioSegunda?: COP
  activo: boolean
}

/** Tono / color final (sale de tintorería). Cualquier tono activo se puede sacar de cualquier tela. */
export interface Tono {
  cod: string // 'NG','GR','IN','MO','ME','MC','FM','FB','FV','GF','VE','FA2'
  nombre: string
  proceso?: string // 'Stone wash moderado', 'Bleach + tintura marrón'…
  costoEstimado?: COP
  /** Si es false no aparece para mandar a tintorería (default true). */
  activo?: boolean
}

export interface Tela {
  id: string
  nombre: string // 'Magnun Azul 12.75Onz'
  /** Color de la tela tal como llega del proveedor (texto libre: 'Azul', 'Negra', 'Cruda'). */
  color?: string
  /** Ancho nominal del proveedor. El ancho REAL sale del promedio de los rollos en bodega. */
  anchoM?: number
  precioMetro?: COP
  proveedor?: string
  composicion?: string // '99% algodón 1% spandex'
  /** Alerta cuando quedan menos metros que esto. */
  stockMinimoM?: number
  activo: boolean
}

export type TipoInsumo =
  | 'CREMALLERA'
  | 'BOTON'
  | 'REMACHE'
  | 'ETIQUETA_TALLA'
  | 'MARQUILLA'
  | 'INSTRUCCION_LAVADO'
  | 'GARRA'
  | 'CARTON'
  | 'BOLSA'
  | 'HILO'
  | 'OTRO'

export interface Insumo {
  id: string // 'CRE-AZ-12'
  nombre: string // 'Cremallera azul 12 cm'
  tipo: TipoInsumo
  color?: string // 'Azul', 'Negra'
  largoCm?: number // 10, 12, 15
  unidad: 'und' | 'm' | 'cono' | 'kg'
  costoUnitario?: COP
  proveedor?: string
  /** Alerta cuando el stock baja de aquí. */
  stockMinimo?: number
  /**
   * A quién se le entrega con el lote: CONFECCION = al satélite con el corte (cremallera, etiqueta de talla…),
   * ACABADO = al taller de acabados (botón, cartón…). Sin definir = CONFECCION.
   */
  seEntregaEn?: Proceso
  activo: boolean
}

export interface Maestros {
  terceros: Tercero[]
  referencias: Referencia[]
  tonos: Tono[]
  telas: Tela[]
  insumos: Insumo[]
  /** v4: cajas del punto de venta (un celular que vende = una caja). */
  cajas?: Caja[]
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

/** Tela sacada de un rollo para una orden de corte. */
export interface ConsumoRollo {
  rolloId: string
  metros: number
}

/** Insumo que necesita una orden según la ficha técnica (lo calcula domain/ficha.ts). */
export interface InsumoRequerido {
  insumoId: string
  cantidad: number
  /** A quién se entrega (copiado del insumo). */
  seEntregaEn: Proceso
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
  /** Lo que se cortó, por talla. */
  curva: Curva
  telaId?: string
  /** Tela usada en total (en `unidadTela`). Si se descontó por rollos, es la suma de `consumoTela`. */
  telaUsada?: number
  unidadTela: 'm' | 'kg'
  /** Rollos de los que salió la tela (descuenta del inventario de telas). */
  consumoTela?: ConsumoRollo[]
  /** Foto de lo que pedía la ficha técnica al crear la orden (insumos por talla ya calculados). */
  insumosRequeridos?: InsumoRequerido[]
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
  /** Tono: obligatorio desde el envío a tintorería en adelante. */
  tono?: string
  /** ENVIO: piezas enviadas. RECIBO: piezas recibidas buenas. */
  cantidad: number
  /** Solo RECIBO: piezas que llegaron con defecto (se reciben, pero marcadas). */
  defecto?: number
}

export interface InsumoEntregado {
  /** Id del insumo del inventario. Si viene, la entrega DESCUENTA del inventario de insumos. */
  insumoId?: string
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
  /**
   * Remisión de ARREGLO (v3): prendas que calidad devolvió al tercero que las dañó, y su regreso.
   * No cuentan en el avance normal del proceso ni se pagan: el arreglo corre por cuenta del tercero.
   * El ENVIO de arreglo lo crea el Repo al guardar la inspección; el RECIBO lo registra la UI.
   * Lo que vuelve de arreglo queda otra vez pendiente de calidad.
   */
  arreglo?: boolean
  /** Solo ENVIO de arreglo: inspección de calidad que lo originó. */
  inspeccionId?: string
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
  /** revisado = primera + segunda + arreglo + baja. */
  revisado: number
  primera: number // aprobadas
  segunda: number // con defecto sin arreglo, se venden más baratas
  /** Vuelven al tercero que las dañó para que las arregle (v3). */
  arreglo?: number
  /** Dañadas, no se pueden vender: se le cobran al responsable a precio por mayor (v3). */
  baja?: number
}

/**
 * Para dónde va lo que no pasó calidad (v3). Por cada talla+tono, la suma de los destinos ARREGLO = `arreglo`
 * de la línea y la de los BAJA = `baja`.
 */
export interface DestinoCalidad {
  tipo: 'ARREGLO' | 'BAJA'
  /** Tercero responsable: a quién se le manda el arreglo / a quién se le cobra la baja. */
  terceroId: string
  /** Proceso donde se dañó (CONFECCION, TINTORERIA, GARRA o ACABADO). El arreglo va a ese proceso. */
  proceso: Proceso
  lineas: { talla: Talla; tono: string; cantidad: number }[]
  motivo?: MotivoRechazo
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
  /** Arreglos y bajas por responsable (v3). */
  destinos?: DestinoCalidad[]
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

/** SKU de inventario: CATEGORIA-REF-TALLA-TONO. Ej 'PT-SK-10-NG'. La segunda lleva '-2DA' al final. */
export type Sku = string

// ---------- Inventario de telas e insumos ----------

/** Rollo de tela en bodega. Su saldo sale de los movimientos (no se guarda). */
export interface RolloTela {
  id: string
  /** Código consecutivo para el rótulo del rollo: 'R0001'. Nunca se repite. */
  codigo: string
  telaId: string
  fechaEntrada: Fecha
  proveedor?: string
  factura?: string
  /** Partida/lote de tintura del proveedor (rollos de partidas distintas pueden variar de tono). */
  partida?: string
  /** Metros que dice el proveedor. */
  metros: number
  /** Ancho medido en bodega (m). Con esto se calcula el ancho promedio para el trazo. */
  anchoM: number
  costoMetro?: COP
  creadoEn: FechaHora
  registradoPor: string
}

export type NuevoRollo = Omit<RolloTela, 'id' | 'codigo' | 'creadoEn'>

export type TipoMovMaterial =
  | 'ENTRADA' // compra / inventario inicial (+)
  | 'CONSUMO_CORTE' // tela que se gastó en una orden de corte (−)
  | 'ENTREGA_TALLER' // insumos entregados a un satélite o taller con una remisión (−)
  | 'DEVOLUCION' // el taller devuelve insumos que no usó (+)
  | 'AJUSTE' // conteo físico, daño, pérdida (+ o −)

/** Kardex de telas e insumos. El stock es la suma de los movimientos. */
export interface MovimientoMaterial {
  id: string
  /** Consecutivo global de movimientos de material. */
  numero: number
  fecha: Fecha
  tipo: TipoMovMaterial
  material: 'TELA' | 'INSUMO'
  /** telaId o insumoId. */
  materialId: string
  /** Solo telas: el rollo. */
  rolloId?: string
  /** Con signo: + entra, − sale. En la unidad del material (m de tela, und de insumo…). */
  cantidad: number
  costoUnitario?: COP
  ordenCorteId?: string
  remisionId?: string
  terceroId?: string
  /** Factura o documento soporte. */
  documento?: string
  observaciones?: string
  registradoPor: string
  creadoEn: FechaHora
}

export type NuevoMovimientoMaterial = Omit<MovimientoMaterial, 'id' | 'numero' | 'creadoEn'>

/** Saldo de un material (lo calcula domain/materiales.ts). */
export interface StockMaterial {
  material: 'TELA' | 'INSUMO'
  materialId: string
  nombre: string
  unidad: string
  saldo: number
  /** Comprometido por órdenes de corte que aún no han entregado el insumo al taller. */
  comprometido: number
  /** saldo − comprometido. */
  disponible: number
  stockMinimo?: number
  bajoMinimo: boolean
  /** Solo telas: promedio del ancho de los rollos con saldo, ponderado por metros. */
  anchoPromedioM?: number
  /** Solo telas: rollos con saldo > 0. */
  rollosConSaldo?: number
  valor: COP
}

// ---------- Códigos de barras del producto terminado ----------

/**
 * Código de barras de un SKU (Code 128). Numeración del catálogo: 77000000001, 77000000002…
 * Se asigna SOLO la primera vez que el SKU entra a bodega y nunca cambia.
 */
export interface CodigoBarras {
  sku: Sku
  codigo: string
  creadoEn: FechaHora
}

/** Primer número de la serie del catálogo. Los nuevos siguen después del mayor ya asignado. */
export const PRIMER_CODIGO_BARRAS = 77000000001

/** Saldo de producto terminado por SKU y bodega (lo calcula domain/inventario.ts). */
export interface StockProducto {
  sku: Sku
  referenciaCod: string
  talla: Talla
  tono: string
  calidad: 'PRIMERA' | 'SEGUNDA'
  bodega: string
  cantidad: number
  codigoBarras?: string
}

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

/** Prendas de un lote que están en arreglo con un tercero (v3). */
export interface AvanceArreglo {
  terceroId: string
  proceso: Proceso
  enviado: number
  recibido: number
  /** De envíos de arreglo cerrados sin devolver todo: se cobra a precio por mayor. */
  faltante: number
  enPoder: number
  fechaEstimadaRegreso?: Fecha
  atrasado: boolean
}

export interface BalanceLote {
  ordenCorteId: string
  cortado: number
  procesos: AvanceProceso[]
  /** v3: arreglos por tercero y proceso (solo los que tienen movimiento). */
  arreglos: AvanceArreglo[]
  /** v3: prendas en poder de terceros por arreglo (Σ arreglos.enPoder). */
  enArreglo: number
  /** v3: marcadas en calidad para arreglo y aún sin remisión de envío (normalmente 0: el Repo la crea sola). */
  arregloPorEnviar: number
  /** v3: dañadas (bajas) en calidad. */
  bajas: number
  pendienteCalidad: number
  primera: number
  segunda: number
  ingresado: number
  faltanteTotal: number
  estado: EstadoLote
  /** Dónde está la mayoría de las prendas ahora. */
  etapaActual: Proceso | 'CORTE' | 'CALIDAD' | 'ARREGLO' | 'BODEGA'
}

export interface ErrorValidacion {
  campo: string
  mensaje: string
}

/** Días que normalmente se demora un arreglo (regreso estimado del ENVIO de arreglo). */
export const DIAS_ARREGLO = 5

// ---------- Punto de venta (v4, dic 2026) ----------
/*
 * Lo que dijo Julián: en el Madrugón la señal va y viene → la caja vende SIN internet y sincroniza después.
 * Pagos: efectivo, Nequi, Daviplata y llave (Bre-B). Crédito solo a unos pocos mayoristas.
 * Precio por mayor desde una curva completa de una referencia o desde 5 prendas.
 *
 * Por eso los documentos de la caja (ventas, abonos, movimientos de caja, cierres, traslados, conteos) llevan un
 * `id` UUID creado en el celular y un `codigo` con el prefijo de la caja + consecutivo del celular: al sincronizar,
 * reenviar el mismo documento no lo duplica (el Repo lo guarda una sola vez por id).
 *
 * El stock de producto terminado (por SKU y sitio) =
 *   ingresos a bodega + Σ movimientos de producto (inventario inicial, ajustes de conteo, traslados)
 *   − prendas vendidas + prendas devueltas que reingresan (de las ventas no anuladas).
 */

/** Medios de pago. CREDITO = el cliente queda debiendo (solo clientes con crédito autorizado). */
export type MedioPago = 'EFECTIVO' | 'NEQUI' | 'DAVIPLATA' | 'LLAVE' | 'CREDITO'
export const MEDIOS_PAGO: readonly MedioPago[] = ['EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE', 'CREDITO'] as const

/** Desde cuántas prendas en una misma venta aplica el precio por mayor (o con una curva completa de una referencia). */
export const MIN_PRENDAS_MAYOR = 5

/** Una caja = un celular (o PC) que vende o mueve mercancía en un sitio. Su prefijo arma los consecutivos sin internet. */
export interface Caja {
  /** 'M1', 'M2', 'M1B', 'BD'. Único. Letras y números, máx. 4. */
  prefijo: string
  /** Sitio donde vende (id de BODEGAS). */
  bodega: string
  nombre: string // 'Puesto 1 · celular de Andrea'
  activo: boolean
}

export interface Cliente {
  /** UUID (se puede crear sin internet desde la caja). */
  id: string
  nombre: string
  /** Celular/WhatsApp, solo dígitos con indicativo: '573001234567'. Sirve para buscarlo y mandarle el recibo. */
  telefono?: string
  tipo: 'MAYORISTA' | 'DETAL'
  /** Cédula o NIT. */
  documento?: string
  ciudad?: string
  /** Crédito autorizado por un administrador. Sin esto NO se le puede fiar. */
  credito?: { cupo: COP; plazoDias: number }
  activo: boolean
  notas?: string
  creadoEn: FechaHora
}

export interface LineaVenta {
  sku: Sku
  referenciaCod: string
  talla: Talla
  tono: string
  calidad: 'PRIMERA' | 'SEGUNDA'
  /** + lo que lleva; − lo que devuelve (cambio o devolución). Nunca 0. */
  cantidad: number
  /** Precio de lista por unidad que aplicaba (mayor, detal o segunda). */
  precioLista: COP
  /** Precio cobrado por unidad (menor que la lista si el vendedor rebajó). */
  precio: COP
  /** Solo devoluciones (cantidad < 0): true = vuelve al inventario vendible; false = viene con defecto, no suma stock. */
  reingresa?: boolean
  /** Solo devoluciones: por qué la devuelven ('Talla', 'Costura', 'No le gustó'…). */
  motivoDevolucion?: string
  /** Código del lote si se sabe (WA001): para saber qué satélite hizo la prenda devuelta. */
  loteCodigo?: string
}

export interface PagoVenta {
  medio: MedioPago
  /** + recibido del cliente; − devuelto al cliente (devolución en plata). */
  valor: COP
  /** Nequi/Daviplata/llave: número de comprobante o últimos dígitos. */
  referencia?: string
}

export interface Venta {
  /** UUID creado en el celular. */
  id: string
  /** Prefijo de la caja + consecutivo de ventas de esa caja, 4 dígitos: 'M1-0001'. Único. */
  codigo: string
  cajaPrefijo: string
  consecutivo: number
  /** Sitio de donde sale (y adonde vuelve lo devuelto). */
  bodega: string
  fecha: Fecha
  clienteId?: string
  /** MAYOR por regla (curva completa o ≥ MIN_PRENDAS_MAYOR prendas) o porque el vendedor lo marcó (`mayorManual`). */
  tipoPrecio: 'MAYOR' | 'DETAL'
  mayorManual?: boolean
  lineas: LineaVenta[]
  /** Σ pagos = total. Puede haber varios medios. CREDITO solo con cliente con crédito y sin pasarse del cupo. */
  pagos: PagoVenta[]
  /** Σ cantidad × precio. Negativo si devolvió más de lo que llevó. */
  total: COP
  /** Solo para el recibo: efectivo que entregó el cliente (las vueltas = recibido − pago en efectivo). */
  efectivoRecibido?: COP
  /** En cambios/devoluciones: venta original, si se encontró. */
  ventaOrigenId?: string
  /** Solo un administrador anula. Al anular, la mercancía vuelve al sitio y los pagos salen de la caja. */
  anulada?: { fecha: FechaHora; motivo: string; por: string }
  observaciones?: string
  vendedor: string
  /** Hora en el celular al hacer la venta. */
  creadoEn: FechaHora
  /** Hora en que la guardó el Repo de verdad (nube o navegador). Vacío = en cola, pendiente por sincronizar. */
  sincronizadoEn?: FechaHora
}

export type NuevaVenta = Omit<Venta, 'anulada' | 'sincronizadoEn'>

/** Pago de un cliente a su cuenta de crédito. Se aplica a las ventas a crédito más viejas primero. */
export interface AbonoCartera {
  id: string // UUID del celular
  clienteId: string
  fecha: Fecha
  valor: COP
  medio: Exclude<MedioPago, 'CREDITO'>
  referencia?: string
  /** Caja donde se recibió (para el cierre). Sin caja = se recibió en la oficina. */
  cajaPrefijo?: string
  observaciones?: string
  registradoPor: string
  creadoEn: FechaHora
  sincronizadoEn?: FechaHora
}

export type NuevoAbono = Omit<AbonoCartera, 'sincronizadoEn'>

/** Cartera de un cliente con crédito (la calcula domain/cartera.ts). */
export interface SaldoCliente {
  clienteId: string
  cupo: COP
  /** Ventas a crédito − abonos. */
  debe: COP
  /** cupo − debe (puede ser negativo si se pasó). */
  disponible: COP
  /** Lo que ya pasó el plazo. */
  vencido: COP
  /** Días de la deuda vencida más vieja (0 si no hay). */
  diasMora: number
  /** Ventas a crédito con saldo, la más vieja primero. */
  pendientes: { ventaId: string; codigo: string; fecha: Fecha; vence: Fecha; valor: COP; saldo: COP }[]
}

export type TipoMovCaja =
  | 'BASE' // efectivo con que abre la caja (+)
  | 'GASTO' // almuerzo, transporte, bolsas… (−)
  | 'RETIRO' // el dueño se lleva plata de la caja (−)

export interface MovimientoCaja {
  id: string // UUID del celular
  cajaPrefijo: string
  fecha: Fecha
  tipo: TipoMovCaja
  /** Siempre positivo; el tipo dice si suma o resta. Solo efectivo. */
  valor: COP
  concepto: string
  registradoPor: string
  creadoEn: FechaHora
  sincronizadoEn?: FechaHora
}

export type NuevoMovimientoCaja = Omit<MovimientoCaja, 'sincronizadoEn'>

/** Cuadre del día de una caja (lo calcula domain/caja.ts). */
export interface ResumenCaja {
  cajaPrefijo: string
  fecha: Fecha
  ventas: number
  prendasVendidas: number
  prendasDevueltas: number
  /** Ventas a precio por mayor / al detal (valor). */
  totalMayor: COP
  totalDetal: COP
  /** Rebajas: Σ (precioLista − precio) × cantidad de lo vendido. */
  descuentos: COP
  /** Neto por medio de pago de las ventas del día (con signo). */
  ventasPorMedio: Partial<Record<MedioPago, COP>>
  /** Abonos de cartera recibidos en esta caja por medio. */
  abonosPorMedio: Partial<Record<MedioPago, COP>>
  base: COP
  gastos: COP
  retiros: COP
  /** base + efectivo de ventas + efectivo de abonos − gastos − retiros. */
  efectivoEsperado: COP
}

export interface CierreCaja {
  id: string // UUID del celular
  cajaPrefijo: string
  fecha: Fecha
  /** Foto del resumen al cerrar. */
  resumen: ResumenCaja
  efectivoContado: COP
  /** contado − esperado (negativo = falta plata). */
  diferencia: COP
  observaciones?: string
  cerradoPor: string
  creadoEn: FechaHora
  sincronizadoEn?: FechaHora
}

export type NuevoCierreCaja = Omit<CierreCaja, 'sincronizadoEn'>

/** Prenda identificada por SKU (se repite en traslados y conteos). */
export interface LineaSku {
  sku: Sku
  referenciaCod: string
  talla: Talla
  tono: string
  calidad: 'PRIMERA' | 'SEGUNDA'
  cantidad: number
}

/** Mercancía que va de un sitio a otro (bodega → puesto, puesto → puesto, puesto → bodega). */
export interface Traslado {
  id: string // UUID del celular
  /** Prefijo de la caja que lo envía + 'T' + consecutivo de traslados de esa caja, 3 dígitos: 'BD-T001'. */
  codigo: string
  cajaPrefijo: string
  consecutivo: number
  fecha: Fecha
  origen: string
  destino: string
  /** Lo que salió. Al enviar se descuenta del origen. */
  lineas: LineaSku[]
  estado: 'EN_CAMINO' | 'RECIBIDO'
  /** Lo que llegó (al recibir se suma al destino). Si falta algo queda como diferencia del traslado. */
  recibido?: LineaSku[]
  enviadoPor: string
  recibidoPor?: string
  recibidoEn?: FechaHora
  observaciones?: string
  creadoEn: FechaHora
  sincronizadoEn?: FechaHora
}

export type NuevoTraslado = Omit<Traslado, 'estado' | 'recibido' | 'recibidoPor' | 'recibidoEn' | 'sincronizadoEn'>

/** Conteo físico de un sitio con el celular. Las diferencias contra el sistema quedan como ajustes. */
export interface ConteoFisico {
  id: string // UUID del celular
  bodega: string
  fecha: Fecha
  /** Solo se contaron estas referencias (vacío = todo el sitio: lo que no se contó queda en 0). */
  referencias?: string[]
  /** true = primer conteo del sitio (carga el inventario que ya existía antes del sistema). */
  inicial?: boolean
  /** Por SKU: lo que decía el sistema al contar y lo contado. */
  lineas: (Omit<LineaSku, 'cantidad'> & { sistema: number; contado: number })[]
  registradoPor: string
  creadoEn: FechaHora
  sincronizadoEn?: FechaHora
}

export type NuevoConteo = Omit<ConteoFisico, 'sincronizadoEn'>

export type TipoMovProducto =
  | 'INVENTARIO_INICIAL' // primer conteo del sitio (+)
  | 'AJUSTE' // diferencia de un conteo (+ o −)
  | 'TRASLADO_SALIDA' // sale del origen al enviar (−)
  | 'TRASLADO_ENTRADA' // entra al destino al recibir (+)

/**
 * Kardex de producto terminado (aparte de ingresos y ventas, que ya tienen su documento). Lo crea el Repo al
 * registrar conteos y traslados; la UI no lo escribe directo.
 */
export interface MovimientoProducto extends LineaSku {
  id: string
  fecha: Fecha
  tipo: TipoMovProducto
  bodega: string
  /** `cantidad` (de LineaSku) va con signo: + entra, − sale. */
  trasladoId?: string
  conteoId?: string
  registradoPor: string
  creadoEn: FechaHora
}

/** Cómo va la cola de documentos hechos sin internet (solo en la nube; en modo local siempre 0 pendientes). */
export interface EstadoSync {
  enLinea: boolean
  pendientes: number
  ultimoSync?: FechaHora
  /** Último error al sincronizar (ej. un documento que la nube rechazó: queda en la cola para revisar). */
  error?: string
}
