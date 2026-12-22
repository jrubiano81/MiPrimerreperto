import type {
  AbonoCartera, Caja, CierreCaja, Cliente, CodigoBarras, ConsumoRollo, ConteoFisico, EstadoSync, IngresoBodega,
  InspeccionCalidad, Insumo, LineaSku, Maestros, MovimientoCaja, MovimientoMaterial, MovimientoProducto,
  NuevaInspeccion, NuevaOrdenCorte, NuevaRemision, NuevaVenta, NuevoAbono, NuevoCierreCaja, NuevoConteo, NuevoIngreso,
  NuevoMovimientoCaja, NuevoMovimientoMaterial, NuevoRollo, NuevoTraslado, OrdenCorte, Referencia, Remision, RolloTela,
  Sku, Tela, Tercero, Tono, Traslado, Venta,
} from '../domain/types'

/**
 * Capa de datos. La UI SOLO habla con esta interfaz.
 * - LocalRepo (src/data/localRepo.ts): guarda en el navegador. Sirve para probar y para el piloto.
 * - SupabaseRepo (src/data/supabaseRepo.ts): base de datos en la nube, multiusuario.
 *
 * Toda escritura valida con src/domain antes de guardar y lanza RepoError con los errores.
 * crearOrdenCorte asigna número global y consecutivo del satélite de forma ATÓMICA
 * (en Supabase con una función SQL que bloquea el contador del satélite).
 */
export interface Repo {
  // Maestros
  getMaestros(): Promise<Maestros>
  guardarTercero(t: Tercero): Promise<Tercero>
  guardarReferencia(r: Referencia): Promise<Referencia>
  guardarTono(t: Tono): Promise<Tono>
  guardarTela(t: Tela): Promise<Tela>
  guardarInsumo(i: Insumo): Promise<Insumo>

  // Órdenes de corte
  crearOrdenCorte(input: NuevaOrdenCorte): Promise<OrdenCorte>
  actualizarOrdenCorte(id: string, cambios: Partial<Pick<OrdenCorte,
    'coleccion' | 'mercado' | 'descripcion' | 'telaId' | 'telaUsada' | 'unidadTela' | 'trazo' |
    'fechaCorte' | 'ruta' | 'tercerosPlaneados' | 'cortadoPor' | 'revisadoPor' | 'observaciones'>>): Promise<OrdenCorte>
  /**
   * Registra de qué rollos salió la tela de la orden: reemplaza `consumoTela`, pone `telaUsada` = suma,
   * y deja en el kardex un CONSUMO_CORTE (−) por rollo (borra/reemplaza los anteriores de esa orden).
   * Si un rollo queda en negativo NO falla: el rollo traía menos metros de los facturados y se ve en el kardex.
   */
  registrarConsumoCorte(ordenCorteId: string, consumos: ConsumoRollo[], por: string): Promise<OrdenCorte>
  /** Anula la orden. El código del satélite queda usado para siempre. */
  anularOrdenCorte(id: string, motivo: string, por: string): Promise<OrdenCorte>
  /** Anula la orden y crea una copia en el nuevo satélite con el siguiente consecutivo de ESE satélite. */
  reasignarSatelite(id: string, nuevoSateliteId: string, motivo: string, por: string): Promise<OrdenCorte>
  listarOrdenesCorte(filtro?: { sateliteId?: string; desde?: string; hasta?: string; incluirAnuladas?: boolean }): Promise<OrdenCorte[]>
  getOrdenCorte(id: string): Promise<OrdenCorte | null>
  buscarPorCodigo(codigoSatelite: string): Promise<OrdenCorte | null>

  // Movimientos del lote
  /**
   * Guarda la remisión. Si es ENVIO y trae insumos con `insumoId`, deja en el kardex un ENTREGA_TALLER (−)
   * por insumo con remisionId, ordenCorteId y terceroId (no falla si el stock queda negativo: avisa la UI).
   */
  registrarRemision(input: NuevaRemision): Promise<Remision>
  listarRemisiones(filtro?: { ordenCorteId?: string; terceroId?: string }): Promise<Remision[]>
  /**
   * Guarda la inspección. Por cada destino ARREGLO crea en la MISMA operación un ENVIO con `arreglo: true`,
   * `inspeccionId`, el proceso y tercero del destino, sus líneas (talla+tono), fecha = la de la inspección y
   * regreso estimado = fecha + DIAS_ARREGLO. Las bajas no mueven inventario: quedan para el cobro al responsable.
   */
  registrarInspeccion(input: NuevaInspeccion): Promise<InspeccionCalidad>
  listarInspecciones(filtro?: { ordenCorteId?: string }): Promise<InspeccionCalidad[]>
  /**
   * Guarda el ingreso y ASIGNA código de barras a cada SKU nuevo del ingreso (primera y segunda),
   * en la misma operación (ver asignarCodigosBarras).
   */
  registrarIngreso(input: NuevoIngreso): Promise<IngresoBodega>
  listarIngresos(filtro?: { ordenCorteId?: string }): Promise<IngresoBodega[]>

  // Inventario de telas e insumos
  /** Entrada de tela por rollos (una compra = varios rollos). Asigna código R0001… y crea la ENTRADA (+) de cada rollo. */
  registrarRollos(rollos: NuevoRollo[]): Promise<RolloTela[]>
  listarRollos(filtro?: { telaId?: string }): Promise<RolloTela[]>
  /** Entradas de insumos, devoluciones y ajustes (los consumos de corte y entregas los crea el sistema). */
  registrarMovimientoMaterial(input: NuevoMovimientoMaterial): Promise<MovimientoMaterial>
  listarMovimientosMaterial(filtro?: { materialId?: string; ordenCorteId?: string }): Promise<MovimientoMaterial[]>

  // Códigos de barras del producto terminado
  listarCodigosBarras(): Promise<CodigoBarras[]>
  /**
   * Devuelve el código de cada SKU pedido. Los que no tienen, reciben el siguiente número de la serie
   * (mayor asignado + 1, empezando en PRIMER_CODIGO_BARRAS) de forma ATÓMICA. Nunca cambia uno existente.
   */
  asignarCodigosBarras(skus: Sku[]): Promise<CodigoBarras[]>

  // Punto de venta (v4)
  /*
   * Documentos de la caja: llegan con `id` UUID (y `codigo`) hechos en el celular. Guardar dos veces el mismo id
   * NO duplica: devuelve el que ya estaba (así la cola sin internet puede reintentar sin miedo).
   * Al guardar, el Repo llena `sincronizadoEn`. Valida con domain y lanza RepoError.
   * En la nube, si no hay señal, estos métodos (y solo estos) quedan en cola y devuelven el documento sin
   * `sincronizadoEn`; ver estadoSync().
   */
  guardarCaja(c: Caja): Promise<Caja>
  listarClientes(): Promise<Cliente[]>
  /** Crea o actualiza (por id). Solo un administrador pone o cambia `credito` (en la nube lo revisa la seguridad). */
  guardarCliente(c: Cliente): Promise<Cliente>
  /** Valida con domain/ventas.ts (pagos = total, crédito dentro del cupo…). El stock negativo NO bloquea: avisa la UI. */
  registrarVenta(v: NuevaVenta): Promise<Venta>
  /** Solo administrador. La mercancía vuelve al sitio y los pagos salen del cuadre de esa caja. */
  anularVenta(id: string, motivo: string, por: string): Promise<Venta>
  listarVentas(filtro?: { desde?: string; hasta?: string; bodega?: string; cajaPrefijo?: string; clienteId?: string }): Promise<Venta[]>
  registrarAbono(a: NuevoAbono): Promise<AbonoCartera>
  listarAbonos(filtro?: { clienteId?: string }): Promise<AbonoCartera[]>
  registrarMovimientoCaja(m: NuevoMovimientoCaja): Promise<MovimientoCaja>
  listarMovimientosCaja(filtro?: { cajaPrefijo?: string; desde?: string; hasta?: string }): Promise<MovimientoCaja[]>
  /** Una caja se cierra una vez por día (un segundo cierre del mismo día y caja se rechaza). */
  registrarCierreCaja(c: NuevoCierreCaja): Promise<CierreCaja>
  listarCierresCaja(filtro?: { cajaPrefijo?: string; desde?: string; hasta?: string }): Promise<CierreCaja[]>
  /** Crea el traslado EN_CAMINO y, en la misma operación, un TRASLADO_SALIDA (−) por línea en el origen. */
  crearTraslado(t: NuevoTraslado): Promise<Traslado>
  /**
   * Marca RECIBIDO con lo que llegó y crea un TRASLADO_ENTRADA (+) por línea en el destino. Lo que no llegó queda
   * como diferencia del traslado (se ve en el traslado; no vuelve solo al origen). Recibir dos veces se rechaza.
   */
  recibirTraslado(id: string, recibido: LineaSku[], por: string): Promise<Traslado>
  listarTraslados(filtro?: { bodega?: string; estado?: Traslado['estado'] }): Promise<Traslado[]>
  /**
   * Guarda el conteo y crea un movimiento por cada línea con diferencia (contado − sistema ≠ 0):
   * INVENTARIO_INICIAL si `inicial`, si no AJUSTE.
   */
  registrarConteo(c: NuevoConteo): Promise<ConteoFisico>
  listarConteos(filtro?: { bodega?: string }): Promise<ConteoFisico[]>
  listarMovimientosProducto(filtro?: { bodega?: string; sku?: Sku }): Promise<MovimientoProducto[]>
  /** Mayor consecutivo guardado de una caja (para que un celular que perdió su contador no repita códigos). */
  ultimosConsecutivos(cajaPrefijo: string): Promise<{ ventas: number; traslados: number }>
  /** Cola sin internet. LocalRepo: siempre { enLinea: true, pendientes: 0 }. */
  estadoSync(): EstadoSync
  /** Intenta mandar ya lo que esté en cola (no falla si sigue sin señal). */
  sincronizar(): Promise<EstadoSync>

  /** Avisa cuando cambian datos (otro usuario u otra pestaña). Devuelve función para desuscribirse. */
  suscribir(cb: () => void): () => void
}

export class RepoError extends Error {
  readonly errores: { campo: string; mensaje: string }[]
  constructor(errores: { campo: string; mensaje: string }[]) {
    super(errores.map((e) => e.mensaje).join('\n'))
    this.errores = errores
  }
}

/** Listas que el celular mantiene al día bajando solo lo que cambió (data/offline.ts). */
export type ListaSync =
  | 'listarOrdenesCorte' | 'listarRemisiones' | 'listarInspecciones' | 'listarIngresos' | 'listarRollos'
  | 'listarMovimientosMaterial' | 'listarCodigosBarras' | 'listarClientes' | 'listarVentas' | 'listarAbonos'
  | 'listarMovimientosCaja' | 'listarCierresCaja' | 'listarTraslados' | 'listarConteos' | 'listarMovimientosProducto'

export interface CambiosNube {
  /** Marca para preguntar la próxima vez. */
  hasta: number
  /** Base, usuario y rol: si cambia, la copia del celular ya no sirve. */
  quien: string
  /** Listas con filas nuevas o modificadas. */
  listas: ListaSync[]
  /** ¿Cambió algún maestro? (se bajan todos juntos: son pocos). */
  maestros: boolean
  borrados: { lista: ListaSync; id: string }[]
}

/** Repo de la nube: además de lo de siempre, sabe decir qué cambió desde una marca. */
export interface RepoNube extends Repo {
  cambiosDesde(desde?: number): Promise<CambiosNube>
  /** Filas nuevas o modificadas desde la marca (las anuladas también); sin marca, todas. */
  listarCambios(lista: ListaSync, desde?: number): Promise<unknown[]>
}
