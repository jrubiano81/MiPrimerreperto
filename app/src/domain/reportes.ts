import type {
  Base, COP, Fecha, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Remision,
} from './types'

export interface FilaCortesPorSatelite {
  sateliteId: string
  nombre: string
  prefijo: string
  ordenes: number
  unidadesCortadas: number
  enPoder: number // lo que tiene hoy (confección + garra)
  recibidas: number
  faltantes: number
  segundas: number
  /** % de segundas sobre revisadas de sus lotes. */
  porcentajeSegunda: number
  /** Promedio de días entre envío y recibo de confección. */
  diasPromedio: number | null
  atrasadas: number
}

/** Reporte de cortes por satélite (filtrable por fechas de la orden). */
export function cortesPorSatelite(
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  maestros: Maestros,
  hoy: Fecha,
  filtro?: { desde?: Fecha; hasta?: Fecha },
): FilaCortesPorSatelite[] {
  void ordenes; void remisiones; void inspecciones; void ingresos; void maestros; void hoy; void filtro
  throw new Error('TODO')
}

export interface ReporteTintoreria {
  /** Tabla 1 — colores primarios (base) enviados a tintorería por referencia. */
  primarios: { referenciaCod: string; base: Base; unidades: number }[]
  /** Tabla 2 — colores secundarios (tono) por referencia. Solo tonos con cantidad > 0 (lista dinámica). */
  secundarios: { referenciaCod: string; tono: string; enviadas: number; recibidas: number; enPoder: number }[]
  costoEstimado: COP
}

/** Reporte de tintorería en dos tablas: primarios (base) y secundarios (tono). */
export function reporteTintoreria(
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  maestros: Maestros,
  filtro?: { desde?: Fecha; hasta?: Fecha; terceroId?: string },
): ReporteTintoreria {
  void ordenes; void remisiones; void maestros; void filtro
  throw new Error('TODO')
}
