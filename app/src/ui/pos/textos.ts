/** Textos para WhatsApp de la caja y la cartera (naturales y respetuosos). Sin React. */
import type { Caja, CierreCaja, Cliente, MedioPago, ResumenCaja, SaldoCliente } from '../../domain/types'
import { fecha, money, nombreBodega, NOMBRE_MEDIO_PAGO } from '../format'

const MEDIOS: MedioPago[] = ['EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE', 'CREDITO']

/** 'Sobran $2.000' / 'Faltan $15.000' / 'Cuadra exacto'. */
export function textoDiferencia(dif: number): string {
  if (dif > 0) return `Sobran ${money(dif)}`
  if (dif < 0) return `Faltan ${money(-dif)}`
  return 'Cuadra exacto'
}

/** Resumen del cierre para mandarle al dueño. */
export function cierreTexto(c: Pick<CierreCaja, 'cajaPrefijo' | 'fecha' | 'efectivoContado' | 'diferencia' | 'cerradoPor' | 'observaciones'> & { resumen: ResumenCaja }, caja?: Caja): string {
  const r = c.resumen
  const lin: string[] = []
  lin.push(`*Cierre de caja ${c.cajaPrefijo}*${caja ? ` · ${nombreBodega(caja.bodega)}` : ''}`)
  lin.push(fecha(c.fecha))
  lin.push('')
  const totalVentas = MEDIOS.reduce((a, m) => a + (r.ventasPorMedio[m] ?? 0), 0)
  lin.push(`Ventas: ${r.ventas} (${r.prendasVendidas} prendas) por ${money(totalVentas)}`)
  if (r.prendasDevueltas) lin.push(`Devoluciones: ${r.prendasDevueltas} prendas`)
  if (r.totalMayor || r.totalDetal) lin.push(`Por mayor ${money(r.totalMayor)} · Detal ${money(r.totalDetal)}`)
  if (r.descuentos) lin.push(`Rebajas: ${money(r.descuentos)}`)
  for (const m of MEDIOS) {
    const v = r.ventasPorMedio[m]
    if (v) lin.push(`- ${NOMBRE_MEDIO_PAGO[m]}: ${money(v)}`)
  }
  const abonos = MEDIOS.filter((m) => r.abonosPorMedio[m])
  if (abonos.length) {
    lin.push('Abonos de cartera:')
    for (const m of abonos) lin.push(`- ${NOMBRE_MEDIO_PAGO[m]}: ${money(r.abonosPorMedio[m] ?? 0)}`)
  }
  lin.push('')
  lin.push(`Base: ${money(r.base)}`)
  if (r.gastos) lin.push(`Gastos: ${money(r.gastos)}`)
  if (r.retiros) lin.push(`Retiros: ${money(r.retiros)}`)
  lin.push(`Efectivo que debe haber: ${money(r.efectivoEsperado)}`)
  lin.push(`Efectivo contado: ${money(c.efectivoContado)}`)
  lin.push(`*${textoDiferencia(c.diferencia)}*`)
  if (c.observaciones?.trim()) lin.push(`Nota: ${c.observaciones.trim()}`)
  lin.push('')
  lin.push(`Cerró: ${c.cerradoPor}`)
  return lin.join('\n')
}

/** Primer nombre con mayúscula inicial. */
const primerNombre = (n: string) => {
  const p = n.trim().split(/\s+/)[0] ?? ''
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ''
}

/** Recordatorio de pago amable para un cliente con saldo. */
export function recordatorioTexto(cliente: Cliente, s: SaldoCliente): string {
  const nombre = primerNombre(cliente.nombre)
  const lin: string[] = []
  lin.push(`Hola${nombre ? ` ${nombre}` : ''}, buen día. Le saludamos de DF Jeans.`)
  if (s.vencido > 0) {
    const masVieja = s.pendientes.find((p) => p.saldo > 0)
    lin.push(
      `Le recordamos con mucho respeto que tiene un saldo de ${money(s.debe)}, de los cuales ${money(s.vencido)} ya están vencidos` +
      (masVieja ? ` (desde el ${fecha(masVieja.vence)})` : '') + '.',
    )
  } else {
    const prox = s.pendientes.find((p) => p.saldo > 0)
    lin.push(`Le compartimos el estado de su cuenta: tiene un saldo de ${money(s.debe)}` +
      (prox ? `, con el próximo vencimiento el ${fecha(prox.vence)}` : '') + '.')
  }
  const detalle = s.pendientes.filter((p) => p.saldo > 0).slice(0, 6)
  if (detalle.length) {
    lin.push('')
    for (const p of detalle) lin.push(`- ${p.codigo} del ${fecha(p.fecha)}: ${money(p.saldo)}`)
  }
  lin.push('')
  lin.push('Cuando pueda, nos ayuda con el abono por Nequi, Daviplata, llave o en el puesto del Madrugón.')
  lin.push('Si ya pagó, por favor no tenga en cuenta este mensaje. ¡Muchas gracias por su confianza!')
  return lin.join('\n')
}
