/**
 * Caja del punto de venta (v4): cuadre del día y cierre.
 */
import type {
  AbonoCartera, Caja, CierreCaja, ErrorValidacion, Fecha, MedioPago, MovimientoCaja, NuevoCierreCaja,
  NuevoMovimientoCaja, ResumenCaja, Venta,
} from './types'
import { BODEGAS } from './types'
import { esFecha, num } from './motor'

const TIPOS_MOV = ['BASE', 'GASTO', 'RETIRO'] as const
const esEntero = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)

/**
 * Resumen del día de una caja con sus ventas vigentes, abonos (cajaPrefijo = la caja) y movimientos de caja.
 * efectivoEsperado = base + ventasPorMedio.EFECTIVO + abonosPorMedio.EFECTIVO − gastos − retiros.
 * Las devoluciones en efectivo (pagos negativos) restan del efectivo. `descuentos` solo cuenta lo que lleva.
 */
export function resumenCaja(cajaPrefijo: string, fecha: Fecha, ventas: Venta[], abonos: AbonoCartera[], movimientos: MovimientoCaja[]): ResumenCaja {
  const r: ResumenCaja = {
    cajaPrefijo, fecha, ventas: 0, prendasVendidas: 0, prendasDevueltas: 0, totalMayor: 0, totalDetal: 0, descuentos: 0,
    ventasPorMedio: {}, abonosPorMedio: {}, base: 0, gastos: 0, retiros: 0, efectivoEsperado: 0,
  }
  const sumar = (m: Partial<Record<MedioPago, number>>, medio: MedioPago, v: number) => { m[medio] = (m[medio] ?? 0) + v }
  for (const v of ventas) {
    if (v.anulada || v.cajaPrefijo !== cajaPrefijo || v.fecha !== fecha) continue
    r.ventas++
    for (const l of v.lineas) {
      const q = num(l.cantidad)
      if (q > 0) {
        r.prendasVendidas += q
        r.descuentos += Math.max(0, num(l.precioLista) - num(l.precio)) * q
      } else r.prendasDevueltas += -q
    }
    if (v.tipoPrecio === 'MAYOR') r.totalMayor += num(v.total)
    else r.totalDetal += num(v.total)
    for (const p of v.pagos) sumar(r.ventasPorMedio, p.medio, num(p.valor))
  }
  for (const a of abonos) {
    if (a.cajaPrefijo !== cajaPrefijo || a.fecha !== fecha) continue
    sumar(r.abonosPorMedio, a.medio, num(a.valor))
  }
  for (const m of movimientos) {
    if (m.cajaPrefijo !== cajaPrefijo || m.fecha !== fecha) continue
    if (m.tipo === 'BASE') r.base += num(m.valor)
    else if (m.tipo === 'GASTO') r.gastos += num(m.valor)
    else if (m.tipo === 'RETIRO') r.retiros += num(m.valor)
  }
  r.efectivoEsperado = r.base + (r.ventasPorMedio.EFECTIVO ?? 0) + (r.abonosPorMedio.EFECTIVO ?? 0) - r.gastos - r.retiros
  return r
}

function revisarCaja(prefijo: string, cajas: Caja[], err: (c: string, m: string) => void) {
  const caja = cajas.find((c) => c.prefijo === prefijo)
  if (!prefijo) err('cajaPrefijo', 'Este celular no está registrado como caja.')
  else if (!caja) err('cajaPrefijo', `La caja ${prefijo} no está registrada.`)
  else if (!caja.activo) err('cajaPrefijo', `La caja ${prefijo} está desactivada.`)
}

/** Movimiento de caja: caja activa, valor entero > 0, concepto (GASTO y RETIRO), una sola BASE por caja y día. */
export function validarMovimientoCaja(m: NuevoMovimientoCaja, cajas: Caja[], existentes: MovimientoCaja[]): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!m.id) err('id', 'El movimiento no tiene identificador: vuelve a intentarlo.')
  revisarCaja(m.cajaPrefijo, cajas, err)
  if (!esFecha(m.fecha)) err('fecha', 'La fecha no es válida (AAAA-MM-DD).')
  if (!TIPOS_MOV.includes(m.tipo)) err('tipo', 'Escoge si es base, gasto o retiro.')
  if (!esEntero(m.valor) || m.valor <= 0) err('valor', 'El valor debe ser en pesos sin decimales y mayor que 0.')
  if ((m.tipo === 'GASTO' || m.tipo === 'RETIRO') && !m.concepto?.trim()) {
    err('concepto', m.tipo === 'GASTO' ? 'Escribe en qué se gastó (almuerzo, transporte, bolsas…).' : 'Escribe quién se llevó la plata y para qué.')
  }
  if (m.tipo === 'BASE' && existentes.some((e) => e.id !== m.id && e.tipo === 'BASE' && e.cajaPrefijo === m.cajaPrefijo && e.fecha === m.fecha)) {
    err('tipo', 'Esta caja ya tiene base para ese día.')
  }
  if (!m.registradoPor?.trim()) err('registradoPor', 'Falta quién registró el movimiento.')
  return errores
}

/** Cierre: caja activa, contado entero ≥ 0, diferencia = contado − resumen.efectivoEsperado, un cierre por caja y día. */
export function validarCierre(c: NuevoCierreCaja, cajas: Caja[], existentes: CierreCaja[]): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!c.id) err('id', 'El cierre no tiene identificador: vuelve a intentarlo.')
  revisarCaja(c.cajaPrefijo, cajas, err)
  if (!esFecha(c.fecha)) err('fecha', 'La fecha del cierre no es válida (AAAA-MM-DD).')
  if (!c.resumen || c.resumen.cajaPrefijo !== c.cajaPrefijo || c.resumen.fecha !== c.fecha) {
    err('resumen', 'El cuadre no corresponde a esta caja y fecha: vuelve a calcularlo.')
  }
  if (!esEntero(c.efectivoContado) || c.efectivoContado < 0) err('efectivoContado', 'Escribe el efectivo contado en pesos, sin decimales.')
  else if (c.resumen && c.diferencia !== c.efectivoContado - num(c.resumen.efectivoEsperado)) {
    err('diferencia', 'La diferencia no cuadra con lo contado: vuelve a calcular el cierre.')
  }
  if (existentes.some((e) => e.id !== c.id && e.cajaPrefijo === c.cajaPrefijo && e.fecha === c.fecha)) {
    err('fecha', 'Esta caja ya se cerró ese día.')
  }
  if (!c.cerradoPor?.trim()) err('cerradoPor', 'Falta quién cerró la caja.')
  return errores
}

/**
 * Caja: prefijo 1–4 letras/números en mayúscula, único; bodega de BODEGAS; nombre.
 * `otras` = las demás cajas (sin la que se está editando).
 */
export function validarCaja(c: Caja, otras: Caja[]): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }
  if (!/^[A-Z0-9]{1,4}$/.test(c.prefijo ?? '')) err('prefijo', 'El prefijo lleva de 1 a 4 letras o números en mayúscula (ej. M1, BD).')
  else if (otras.some((o) => o.prefijo === c.prefijo)) err('prefijo', `Ya hay otra caja con el prefijo ${c.prefijo}.`)
  if (!BODEGAS.some((b) => b.id === c.bodega)) err('bodega', 'Escoge el sitio donde vende esta caja.')
  if (!c.nombre?.trim()) err('nombre', 'Escribe un nombre para la caja (ej. Puesto 1 · celular de Andrea).')
  return errores
}
