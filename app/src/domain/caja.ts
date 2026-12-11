/**
 * Caja del punto de venta (v4): cuadre del día y cierre.
 * TODO (dominio): implementar.
 */
import type {
  AbonoCartera, Caja, CierreCaja, ErrorValidacion, Fecha, MovimientoCaja, NuevoCierreCaja, NuevoMovimientoCaja,
  ResumenCaja, Venta,
} from './types'

const pendiente = (): never => { throw new Error('pendiente (dominio)') }

/**
 * Resumen del día de una caja con sus ventas vigentes, abonos (cajaPrefijo = la caja) y movimientos de caja.
 * efectivoEsperado = base + ventasPorMedio.EFECTIVO + abonosPorMedio.EFECTIVO − gastos − retiros.
 */
export function resumenCaja(cajaPrefijo: string, fecha: Fecha, ventas: Venta[], abonos: AbonoCartera[], movimientos: MovimientoCaja[]): ResumenCaja {
  void cajaPrefijo; void fecha; void ventas; void abonos; void movimientos; return pendiente()
}

/** Movimiento de caja: caja activa, valor entero > 0, concepto (GASTO y RETIRO), una sola BASE por caja y día. */
export function validarMovimientoCaja(m: NuevoMovimientoCaja, cajas: Caja[], existentes: MovimientoCaja[]): ErrorValidacion[] {
  void m; void cajas; void existentes; return pendiente()
}

/** Cierre: caja activa, contado entero ≥ 0, diferencia = contado − resumen.efectivoEsperado, un cierre por caja y día. */
export function validarCierre(c: NuevoCierreCaja, cajas: Caja[], existentes: CierreCaja[]): ErrorValidacion[] {
  void c; void cajas; void existentes; return pendiente()
}

/** Caja: prefijo 1–4 letras/números en mayúscula, único; bodega de BODEGAS; nombre. */
export function validarCaja(c: Caja, otras: Caja[]): ErrorValidacion[] { void c; void otras; return pendiente() }
