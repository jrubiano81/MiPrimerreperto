import type {
  CodigoBarras, ConsumoRollo, IngresoBodega, InspeccionCalidad, Insumo, Maestros, MovimientoMaterial,
  NuevaInspeccion, NuevaOrdenCorte, NuevaRemision, NuevoIngreso, NuevoMovimientoMaterial, NuevoRollo,
  OrdenCorte, Referencia, Remision, RolloTela, Sku, Tela, Tercero, Tono,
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
