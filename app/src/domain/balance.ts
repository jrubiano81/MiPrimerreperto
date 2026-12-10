import type {
  BalanceLote, Tercero, CurvaPorBase, IngresoBodega, InspeccionCalidad, OrdenCorte, Remision, Fecha,
} from './types'
import { calcularBalance, totalCurvaPorBase } from './motor'

/** Total de prendas de una curva por base. */
export function totalCurva(curva: CurvaPorBase): number {
  return totalCurvaPorBase(curva)
}

/**
 * Calcula en qué va un lote: por cada proceso de su ruta cuánto se envió, recibió,
 * cuánto falta, cuánto tiene el tercero, días que lleva y si está atrasado.
 * `hoy` se pasa para poder probar.
 *
 * Notas: `recibido` de cada proceso es lo FÍSICO (buenas + defecto); `defecto` es la parte de eso
 * que llegó con defecto. Sin maestros, el atraso solo se mide con la fecha estimada de regreso
 * del último envío (los reportes, que sí tienen maestros, usan además `diasEstimados` del tercero).
 */
export function balanceLote(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  hoy: Fecha,
  /** Opcional: si viene, el atraso sin fecha estimada se mide contra diasEstimados del tercero. */
  terceros?: Tercero[],
): BalanceLote {
  const { cuentas, cierres, ...balance } = calcularBalance(orden, remisiones, inspecciones, ingresos, hoy, terceros)
  void cuentas; void cierres
  return balance
}
