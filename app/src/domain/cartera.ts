/**
 * Cartera (crédito a mayoristas, v4). Los abonos se aplican a las ventas a crédito más viejas primero (FIFO).
 */
import type { AbonoCartera, Cliente, ErrorValidacion, Fecha, NuevoAbono, SaldoCliente, Venta } from './types'
import { MEDIOS_PAGO } from './types'
import { diasEntre, esFecha, num, sumarDiasFecha } from './motor'

/** '$84.000' (copia local para no importar ventas.ts y evitar un ciclo). */
function pesos(v: number): string {
  const n = Math.round(num(v))
  return `${n < 0 ? '-' : ''}$${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

/** Valor a crédito de una venta = Σ pagos CREDITO (vigente). */
export function creditoDeVenta(v: Venta): number {
  if (v.anulada) return 0
  return (v.pagos ?? []).filter((p) => p.medio === 'CREDITO').reduce((t, p) => t + num(p.valor), 0)
}

/**
 * Saldo de cada cliente CON crédito o con deuda (aunque le hayan quitado el crédito), a la fecha `hoy`.
 * vence = fecha de la venta + plazoDias (sin crédito: plazo 0). Ventas anuladas no cuentan.
 * Abonos de más dejan `debe` negativo (saldo a favor). Orden: más vencido primero, luego más debe.
 *
 * Detalles: una venta con crédito NEGATIVO (devolución que se descuenta de la cuenta) funciona como un abono.
 * Lo pagado (abonos + esas devoluciones) se aplica a la deuda más vieja primero, sin importar la fecha del abono.
 * Vencida = la que tiene `vence` antes de `hoy` (el día del vencimiento todavía no está en mora).
 * "Más vencido" = más plata vencida; empate → más días de mora → más debe → nombre.
 */
export function saldosCartera(clientes: Cliente[], ventas: Venta[], abonos: AbonoCartera[], hoy: Fecha): SaldoCliente[] {
  const res: { s: SaldoCliente; nombre: string }[] = []
  for (const c of clientes) {
    const plazo = c.credito ? Math.max(0, num(c.credito.plazoDias)) : 0
    const deudas: Venta[] = []
    let pagado = 0
    for (const v of ventas) {
      if (v.clienteId !== c.id || v.anulada) continue
      const cr = creditoDeVenta(v)
      if (cr > 0) deudas.push(v)
      else if (cr < 0) pagado += -cr
    }
    for (const a of abonos) if (a.clienteId === c.id) pagado += num(a.valor)
    deudas.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.creadoEn ?? '').localeCompare(b.creadoEn ?? '') || a.codigo.localeCompare(b.codigo))

    const totalDeuda = deudas.reduce((t, v) => t + creditoDeVenta(v), 0)
    const debe = totalDeuda - pagado
    if (!c.credito && debe === 0) continue

    let porAplicar = pagado
    const pendientes: SaldoCliente['pendientes'] = []
    for (const v of deudas) {
      const valor = creditoDeVenta(v)
      const aplicado = Math.min(valor, porAplicar)
      porAplicar -= aplicado
      const saldo = valor - aplicado
      if (saldo > 0) {
        pendientes.push({ ventaId: v.id, codigo: v.codigo, fecha: v.fecha, vence: sumarDiasFecha(v.fecha, plazo), valor, saldo })
      }
    }
    const vencidas = pendientes.filter((p) => p.vence < hoy)
    const vencido = vencidas.reduce((t, p) => t + p.saldo, 0)
    const diasMora = vencidas.length ? Math.max(...vencidas.map((p) => diasEntre(p.vence, hoy))) : 0
    const cupo = c.credito ? num(c.credito.cupo) : 0
    res.push({
      nombre: c.nombre ?? '',
      s: { clienteId: c.id, cupo, debe, disponible: cupo - debe, vencido, diasMora, pendientes },
    })
  }
  return res
    .sort((a, b) => b.s.vencido - a.s.vencido || b.s.diasMora - a.s.diasMora || b.s.debe - a.s.debe || a.nombre.localeCompare(b.nombre))
    .map((r) => r.s)
}

/** Abono: cliente existe, valor entero > 0, medio no CREDITO, fecha. Avisa si abona más de lo que debe (campo 'valor'). */
export function validarAbono(a: NuevoAbono, clientes: Cliente[], saldo?: SaldoCliente): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!a.id) err('id', 'El abono no tiene identificador: vuelve a intentarlo.')
  const cliente = clientes.find((c) => c.id === a.clienteId)
  if (!a.clienteId) err('clienteId', 'Escoge el cliente que abona.')
  else if (!cliente) err('clienteId', 'Ese cliente no existe.')
  if (!(typeof a.valor === 'number' && Number.isInteger(a.valor) && a.valor > 0)) {
    err('valor', 'El abono debe ser un valor en pesos sin decimales, mayor que 0.')
  } else if (saldo) {
    if (saldo.debe <= 0) err('valor', 'Este cliente no debe nada.')
    else if (a.valor > saldo.debe) err('valor', `Abona ${pesos(a.valor)} pero solo debe ${pesos(saldo.debe)}.`)
  }
  if ((a.medio as string) === 'CREDITO') err('medio', 'Un abono no puede ser a crédito: escoge efectivo, Nequi, Daviplata o llave.')
  else if (!MEDIOS_PAGO.includes(a.medio)) err('medio', 'Escoge cómo pagó el abono.')
  if (!esFecha(a.fecha)) err('fecha', 'La fecha del abono no es válida (AAAA-MM-DD).')
  if (!a.registradoPor?.trim()) err('registradoPor', 'Falta quién recibió el abono.')
  return errores
}

/** Cliente: nombre, teléfono de 10 dígitos (3xx…) o con 57 adelante (se guarda con 57), sin repetir teléfono con otro cliente activo; crédito cupo > 0 y plazo 1–120. */
export function validarCliente(c: Cliente, otros: Cliente[]): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!c.id) err('id', 'El cliente no tiene identificador.')
  if (!c.nombre?.trim()) err('nombre', 'Escribe el nombre del cliente.')
  if (c.tipo !== 'MAYORISTA' && c.tipo !== 'DETAL') err('tipo', 'Escoge si el cliente es mayorista o de detal.')
  if (c.telefono) {
    const tel = normalizarTelefono(c.telefono)
    if (!tel) err('telefono', 'El celular debe tener 10 dígitos y empezar por 3 (ej. 300 123 4567).')
    else {
      const otro = otros.find((o) => o.id !== c.id && o.activo && o.telefono && normalizarTelefono(o.telefono) === tel)
      if (otro) err('telefono', `Ese celular ya lo tiene ${otro.nombre}.`)
    }
  }
  if (c.credito) {
    const { cupo, plazoDias } = c.credito
    if (!(typeof cupo === 'number' && Number.isInteger(cupo) && cupo > 0)) err('credito.cupo', 'El cupo de crédito debe ser un valor en pesos mayor que 0.')
    if (!(typeof plazoDias === 'number' && Number.isInteger(plazoDias) && plazoDias >= 1 && plazoDias <= 120)) {
      err('credito.plazoDias', 'El plazo debe ser de 1 a 120 días.')
    }
  }
  return errores
}

/** Normaliza un celular colombiano a '57XXXXXXXXXX' (null si no es válido). */
export function normalizarTelefono(t: string): string | null {
  if (typeof t !== 'string') return null
  const d = t.replace(/\D/g, '')
  if (/^3\d{9}$/.test(d)) return `57${d}`
  if (/^573\d{9}$/.test(d)) return d
  return null
}
