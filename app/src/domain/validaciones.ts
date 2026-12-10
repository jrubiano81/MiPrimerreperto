import type {
  ErrorValidacion, InspeccionCalidad, Maestros, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision,
  NuevoIngreso, OrdenCorte, Remision, IngresoBodega,
} from './types'

/** Reglas de la orden de corte: satélite activo de tipo SATELITE, referencia y tallas válidas, cantidades > 0, etc. */
export function validarOrdenCorte(input: NuevaOrdenCorte, maestros: Maestros): ErrorValidacion[] {
  void input; void maestros
  throw new Error('TODO')
}

/**
 * Reglas de una remisión contra el estado actual del lote:
 * - el proceso está en la ruta del lote y el tercero es del tipo correcto;
 * - ENVIO: no se manda más de lo disponible (por talla y base/tono) que salió del paso anterior;
 *   para CONFECCION el disponible es lo cortado;
 * - ENVIO a TINTORERIA: cada línea trae tono y el tono es compatible con la base;
 * - RECIBO: no se recibe más de lo que ese tercero tiene en su poder (por talla y base/tono);
 * - cantidades enteras ≥ 0 y al menos una línea > 0.
 */
export function validarRemision(
  input: NuevaRemision,
  orden: OrdenCorte,
  remisiones: Remision[],
  maestros: Maestros,
): ErrorValidacion[] {
  void input; void orden; void remisiones; void maestros
  throw new Error('TODO')
}

/** revisado = primera + segunda; no se revisa más de lo que volvió del último proceso y no se ha revisado. */
export function validarInspeccion(
  input: NuevaInspeccion,
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
): ErrorValidacion[] {
  void input; void orden; void remisiones; void inspecciones
  throw new Error('TODO')
}

/** No se ingresa a bodega más de lo aprobado (primera) o rechazado (segunda) que aún no ha ingresado. */
export function validarIngreso(
  input: NuevoIngreso,
  orden: OrdenCorte,
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
): ErrorValidacion[] {
  void input; void orden; void inspecciones; void ingresos
  throw new Error('TODO')
}

/** Se puede cambiar de satélite solo si aún no hay ENVIO de CONFECCION. */
export function puedeReasignarSatelite(orden: OrdenCorte, remisiones: Remision[]): boolean {
  void orden; void remisiones
  throw new Error('TODO')
}
