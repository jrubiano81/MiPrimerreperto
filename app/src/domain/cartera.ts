/**
 * Cartera (crédito a mayoristas, v4). Los abonos se aplican a las ventas a crédito más viejas primero (FIFO).
 * TODO (dominio): implementar.
 */
import type { AbonoCartera, Cliente, ErrorValidacion, Fecha, NuevoAbono, SaldoCliente, Venta } from './types'

const pendiente = (): never => { throw new Error('pendiente (dominio)') }

/** Valor a crédito de una venta = Σ pagos CREDITO (vigente). */
export function creditoDeVenta(v: Venta): number { void v; return pendiente() }

/**
 * Saldo de cada cliente CON crédito o con deuda (aunque le hayan quitado el crédito), a la fecha `hoy`.
 * vence = fecha de la venta + plazoDias (sin crédito: plazo 0). Ventas anuladas no cuentan.
 * Abonos de más dejan `debe` negativo (saldo a favor). Orden: más vencido primero, luego más debe.
 */
export function saldosCartera(clientes: Cliente[], ventas: Venta[], abonos: AbonoCartera[], hoy: Fecha): SaldoCliente[] {
  void clientes; void ventas; void abonos; void hoy; return pendiente()
}

/** Abono: cliente existe, valor entero > 0, medio no CREDITO, fecha. Avisa si abona más de lo que debe (campo 'valor'). */
export function validarAbono(a: NuevoAbono, clientes: Cliente[], saldo?: SaldoCliente): ErrorValidacion[] {
  void a; void clientes; void saldo; return pendiente()
}

/** Cliente: nombre, teléfono de 10 dígitos (3xx…) o con 57 adelante (se guarda con 57), sin repetir teléfono con otro cliente activo; crédito cupo > 0 y plazo 1–120. */
export function validarCliente(c: Cliente, otros: Cliente[]): ErrorValidacion[] { void c; void otros; return pendiente() }

/** Normaliza un celular colombiano a '57XXXXXXXXXX' (null si no es válido). */
export function normalizarTelefono(t: string): string | null { void t; return pendiente() }
