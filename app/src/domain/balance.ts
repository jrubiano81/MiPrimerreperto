import type {
  BalanceLote, CurvaPorBase, IngresoBodega, InspeccionCalidad, OrdenCorte, Remision, Fecha,
} from './types'

/** Total de prendas de una curva por base. */
export function totalCurva(curva: CurvaPorBase): number {
  void curva
  throw new Error('TODO')
}

/**
 * Calcula en qué va un lote: por cada proceso de su ruta cuánto se envió, recibió,
 * cuánto falta, cuánto tiene el tercero, días que lleva y si está atrasado.
 * `hoy` se pasa para poder probar.
 */
export function balanceLote(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  hoy: Fecha,
): BalanceLote {
  void orden; void remisiones; void inspecciones; void ingresos; void hoy
  throw new Error('TODO')
}
