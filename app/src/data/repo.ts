import type {
  IngresoBodega, InspeccionCalidad, Maestros, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision,
  NuevoIngreso, OrdenCorte, Referencia, Remision, Tela, Tercero, Tono,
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

  // Órdenes de corte
  crearOrdenCorte(input: NuevaOrdenCorte): Promise<OrdenCorte>
  actualizarOrdenCorte(id: string, cambios: Partial<Pick<OrdenCorte,
    'coleccion' | 'mercado' | 'descripcion' | 'telaId' | 'telaUsada' | 'unidadTela' | 'trazo' |
    'fechaCorte' | 'ruta' | 'tercerosPlaneados' | 'cortadoPor' | 'revisadoPor' | 'observaciones'>>): Promise<OrdenCorte>
  /** Anula la orden. El código del satélite queda usado para siempre. */
  anularOrdenCorte(id: string, motivo: string, por: string): Promise<OrdenCorte>
  /** Anula la orden y crea una copia en el nuevo satélite con el siguiente consecutivo de ESE satélite. */
  reasignarSatelite(id: string, nuevoSateliteId: string, motivo: string, por: string): Promise<OrdenCorte>
  listarOrdenesCorte(filtro?: { sateliteId?: string; desde?: string; hasta?: string; incluirAnuladas?: boolean }): Promise<OrdenCorte[]>
  getOrdenCorte(id: string): Promise<OrdenCorte | null>
  buscarPorCodigo(codigoSatelite: string): Promise<OrdenCorte | null>

  // Movimientos del lote
  registrarRemision(input: NuevaRemision): Promise<Remision>
  listarRemisiones(filtro?: { ordenCorteId?: string; terceroId?: string }): Promise<Remision[]>
  registrarInspeccion(input: NuevaInspeccion): Promise<InspeccionCalidad>
  listarInspecciones(filtro?: { ordenCorteId?: string }): Promise<InspeccionCalidad[]>
  registrarIngreso(input: NuevoIngreso): Promise<IngresoBodega>
  listarIngresos(filtro?: { ordenCorteId?: string }): Promise<IngresoBodega[]>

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
