import type { COP, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Remision } from './types'

export interface CostoLote {
  ordenCorteId: string
  tela: COP
  confeccion: COP
  tintoreria: COP
  garra: COP
  acabado: COP
  insumos: COP
  total: COP
  unidadesPrimera: number
  /** Costo real por prenda buena (total / primera). null si aún no hay primera. */
  costoPorPrendaBuena: COP | null
}

/** Costo real del lote con lo que de verdad pasó: tela usada × precio, tarifas × unidades recibidas, insumos. */
export function costoLote(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  maestros: Maestros,
  preciosInsumos?: Record<string, COP>,
): CostoLote {
  void orden; void remisiones; void inspecciones; void ingresos; void maestros; void preciosInsumos
  throw new Error('TODO')
}
