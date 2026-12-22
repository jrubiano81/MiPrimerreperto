/** Pagos de la venta (sin React): mixtos, vueltas, crédito. */
import type { Cliente, MedioPago, PagoVenta, SaldoCliente } from '../../domain/types'

export interface PagoEdit {
  medio: MedioPago
  /** Siempre positivo en pantalla; si la venta da negativo (devolución) se guarda en negativo. */
  valor: number
  referencia: string
}

export const sumaPagos = (p: PagoEdit[]) => p.reduce((a, x) => a + (x.valor || 0), 0)

/** Con qué arranca la pantalla de cobro: todo en efectivo; una devolución de quien debe se descuenta primero de la cuenta. */
export function pagosIniciales(total: number, debe: number): PagoEdit[] {
  const abs = Math.abs(total)
  if (!abs) return []
  const cuenta = total < 0 ? Math.min(abs, Math.max(0, debe)) : 0
  const p: PagoEdit[] = []
  if (cuenta > 0) p.push({ medio: 'CREDITO', valor: cuenta, referencia: '' })
  if (abs - cuenta > 0) p.push({ medio: 'EFECTIVO', valor: abs - cuenta, referencia: '' })
  return p
}

/** Lo que falta por cubrir (en positivo). Negativo = se pasó. */
export const faltaPorPagar = (total: number, p: PagoEdit[]) => Math.abs(total) - sumaPagos(p)

/** Vueltas = recibido − lo que se paga en efectivo (0 si no aplica). */
export function vueltas(recibido: number, p: PagoEdit[]): number {
  const efe = p.filter((x) => x.medio === 'EFECTIVO').reduce((a, x) => a + x.valor, 0)
  return recibido > 0 && efe > 0 ? Math.max(0, recibido - efe) : 0
}

/** Pagos para guardar: sin valores en 0, con el signo del total. */
export function pagosVenta(p: PagoEdit[], total: number): PagoVenta[] {
  const signo = total < 0 ? -1 : 1
  return p.filter((x) => x.valor > 0).map((x) => {
    const pago: PagoVenta = { medio: x.medio, valor: signo * x.valor }
    if (x.referencia.trim() && x.medio !== 'EFECTIVO' && x.medio !== 'CREDITO') pago.referencia = x.referencia.trim()
    return pago
  })
}

/** ¿Se le puede fiar `monto` a este cliente? Si no, por qué (en palabras para la vendedora). */
export function puedeFiar(cliente: Cliente | undefined, saldo: SaldoCliente | undefined, monto: number): { ok: boolean; motivo: string } {
  if (!cliente) return { ok: false, motivo: 'Para fiar, primero escoja el cliente.' }
  if (!cliente.credito || !cliente.activo) return { ok: false, motivo: `${cliente.nombre} no tiene crédito autorizado.` }
  const disponible = saldo ? saldo.disponible : cliente.credito.cupo
  if (disponible <= 0) return { ok: false, motivo: `${cliente.nombre} ya usó todo el cupo.` }
  if (monto > disponible) return { ok: false, motivo: `Se pasa del cupo: solo le quedan ${pesos(disponible)} disponibles.` }
  return { ok: true, motivo: '' }
}

const pesos = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`

/** Billetes sugeridos para "Recibido": el valor exacto y redondeos hacia arriba. */
export function billetesSugeridos(valor: number): number[] {
  if (valor <= 0) return []
  const s = new Set<number>([valor])
  for (const paso of [10_000, 20_000, 50_000, 100_000]) s.add(Math.ceil(valor / paso) * paso)
  return [...s].filter((x) => x >= valor).sort((a, b) => a - b).slice(0, 5)
}
