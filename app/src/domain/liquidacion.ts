import type { COP, Fecha, InspeccionCalidad, Maestros, OrdenCorte, Proceso, Remision } from './types'

export interface LineaLiquidacion {
  ordenCorteId: string
  codigoSatelite: string
  referenciaCod: string
  proceso: Proceso
  fechaRecibo: Fecha
  unidades: number
  tarifa: COP
  subtotal: COP
}

export interface Liquidacion {
  terceroId: string
  desde: Fecha
  hasta: Fecha
  lineas: LineaLiquidacion[]
  unidades: number
  bruto: COP
  /** Descuento por faltantes (unidades faltantes × costo de reposición por prenda). */
  descuentoFaltantes: COP
  /** Descuento por segundas atribuibles al tercero (configurable, por defecto 0). */
  descuentoSegundas: COP
  neto: COP
}

/**
 * Cuánto se le debe a un tercero en un rango de fechas: unidades RECIBIDAS (buenas + defecto)
 * en ese rango × la tarifa del tercero para ese proceso. Faltantes de envíos cerrados se descuentan
 * a `costoReposicion` por prenda (si se pasa). Todo en COP enteros, redondeado al peso.
 */
export function liquidarTercero(
  terceroId: string,
  desde: Fecha,
  hasta: Fecha,
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  maestros: Maestros,
  opciones?: { costoReposicion?: COP; descontarSegundaPorUnidad?: COP },
): Liquidacion {
  void terceroId; void desde; void hasta; void ordenes; void remisiones; void inspecciones; void maestros; void opciones
  throw new Error('TODO')
}
