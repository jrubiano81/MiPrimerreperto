import { describe, expect, it } from 'vitest'
import { resumenCaja, validarCaja, validarCierre, validarMovimientoCaja } from './caja'
import type { CierreCaja, NuevoCierreCaja } from './types'
import { CAJAS, CLIENTES, crearAbono, crearMovCaja, crearVenta, lineaVenta, pagos } from './fixtures'

const HOY = '2026-12-12'
const DORA = CLIENTES[0]

describe('resumenCaja (cuadre del día)', () => {
  const ventas = [
    // 2 Skinny al detal en efectivo
    crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 2)] }),
    // 5 Skinny a mayor con rebaja de $2.000 c/u: mitad efectivo, mitad Nequi
    crearVenta({
      tipoPrecio: 'MAYOR', lineas: [lineaVenta('PT-SK-12-NG', 5, 'MAYOR', { precio: 40000 })],
      pagos: pagos(['EFECTIVO', 100000], ['NEQUI', 100000]),
    }),
    // devolución en plata (sale efectivo de la caja)
    crearVenta({ lineas: [lineaVenta('PT-SK-14-NG', -1)] }),
    // a crédito para Dora
    crearVenta({ clienteId: DORA.id, tipoPrecio: 'MAYOR', lineas: [lineaVenta('PT-SK-16-NG', 5, 'MAYOR')], pagos: pagos(['CREDITO', 210000]) }),
    // no cuentan: anulada, otra caja, otro día
    crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 1)], anulada: { fecha: `${HOY}T09:00:00-05:00`, motivo: 'Error', por: 'julian' } }),
    crearVenta({ cajaPrefijo: 'M2', lineas: [lineaVenta('PT-SK-10-NG', 1)] }),
    crearVenta({ fecha: '2026-12-11', lineas: [lineaVenta('PT-SK-10-NG', 1)] }),
  ]
  const abonos = [
    crearAbono({ clienteId: DORA.id, fecha: HOY, valor: 80000, cajaPrefijo: 'M1' }),
    crearAbono({ clienteId: DORA.id, fecha: HOY, valor: 50000, medio: 'NEQUI', cajaPrefijo: 'M1' }),
    crearAbono({ clienteId: DORA.id, fecha: HOY, valor: 999000 }), // en la oficina
    crearAbono({ clienteId: DORA.id, fecha: HOY, valor: 999000, cajaPrefijo: 'M2' }),
  ]
  const movs = [
    crearMovCaja({ tipo: 'BASE', valor: 100000, concepto: 'Base' }),
    crearMovCaja({ tipo: 'GASTO', valor: 15000, concepto: 'Almuerzo' }),
    crearMovCaja({ tipo: 'RETIRO', valor: 200000, concepto: 'Se lo llevó Julián' }),
    crearMovCaja({ tipo: 'GASTO', valor: 5000, concepto: 'Bolsas', fecha: '2026-12-11' }),
    crearMovCaja({ tipo: 'BASE', valor: 50000, concepto: 'Base', cajaPrefijo: 'M2' }),
  ]

  it('cuadra: base + efectivo de ventas (menos devoluciones) + abonos en efectivo − gastos − retiros', () => {
    const r = resumenCaja('M1', HOY, ventas, abonos, movs)
    expect(r).toEqual({
      cajaPrefijo: 'M1', fecha: HOY,
      ventas: 4,
      prendasVendidas: 12,
      prendasDevueltas: 1,
      totalMayor: 200000 + 210000,
      totalDetal: 209980 - 104990,
      descuentos: 10000,
      ventasPorMedio: { EFECTIVO: 209980 + 100000 - 104990, NEQUI: 100000, CREDITO: 210000 },
      abonosPorMedio: { EFECTIVO: 80000, NEQUI: 50000 },
      base: 100000,
      gastos: 15000,
      retiros: 200000,
      efectivoEsperado: 169990,
    })
    // 100.000 + 204.990 + 80.000 − 15.000 − 200.000
    expect(r.efectivoEsperado).toBe(100000 + 204990 + 80000 - 15000 - 200000)
  })

  it('caja sin nada: todo en 0', () => {
    expect(resumenCaja('BD', HOY, ventas, abonos, movs)).toMatchObject({ ventas: 0, efectivoEsperado: 0, ventasPorMedio: {}, abonosPorMedio: {} })
  })
})

describe('validarMovimientoCaja', () => {
  it('gasto y base válidos', () => {
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'GASTO', valor: 12000, concepto: 'Transporte' }), CAJAS, [])).toEqual([])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'BASE', valor: 100000 }), CAJAS, [])).toEqual([])
  })
  it('caja, valor y concepto', () => {
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'GASTO', valor: 1, concepto: 'x', cajaPrefijo: 'M9' }), CAJAS, []).map((e) => e.campo)).toEqual(['cajaPrefijo'])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'GASTO', valor: 0, concepto: 'x' }), CAJAS, []).map((e) => e.campo)).toEqual(['valor'])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'RETIRO', valor: -5000, concepto: 'x' }), CAJAS, []).map((e) => e.campo)).toEqual(['valor'])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'GASTO', valor: 1000, concepto: ' ' }), CAJAS, []).map((e) => e.campo)).toEqual(['concepto'])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'RETIRO', valor: 1000 }), CAJAS, []).map((e) => e.campo)).toEqual(['concepto'])
  })
  it('una sola base por caja y día (reenviar la misma no cuenta como otra)', () => {
    const base = crearMovCaja({ tipo: 'BASE', valor: 100000 })
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'BASE', valor: 50000 }), CAJAS, [base])).toEqual([{ campo: 'tipo', mensaje: 'Esta caja ya tiene base para ese día.' }])
    expect(validarMovimientoCaja(base, CAJAS, [base])).toEqual([])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'BASE', valor: 50000, fecha: '2026-12-13' }), CAJAS, [base])).toEqual([])
    expect(validarMovimientoCaja(crearMovCaja({ tipo: 'BASE', valor: 50000, cajaPrefijo: 'M2' }), CAJAS, [base])).toEqual([])
  })
})

describe('validarCierre', () => {
  const resumen = resumenCaja('M1', HOY, [], [], [crearMovCaja({ tipo: 'BASE', valor: 100000 })])
  const cierre = (p: Partial<NuevoCierreCaja> = {}): NuevoCierreCaja => ({
    id: 'cierre-1', cajaPrefijo: 'M1', fecha: HOY, resumen, efectivoContado: 95000, diferencia: -5000, cerradoPor: 'andrea', creadoEn: 'x', ...p,
  })

  it('faltan $5.000: diferencia negativa, válido', () => {
    expect(validarCierre(cierre(), CAJAS, [])).toEqual([])
  })
  it('diferencia mal calculada, contado negativo, resumen de otra caja', () => {
    expect(validarCierre(cierre({ diferencia: 0 }), CAJAS, []).map((e) => e.campo)).toEqual(['diferencia'])
    expect(validarCierre(cierre({ efectivoContado: -1 }), CAJAS, []).map((e) => e.campo)).toEqual(['efectivoContado'])
    expect(validarCierre(cierre({ resumen: { ...resumen, cajaPrefijo: 'M2' } }), CAJAS, []).map((e) => e.campo)).toEqual(['resumen'])
    expect(validarCierre(cierre({ cajaPrefijo: 'XX', resumen: { ...resumen, cajaPrefijo: 'XX' } }), CAJAS, []).map((e) => e.campo)).toEqual(['cajaPrefijo'])
  })
  it('un cierre por caja y día', () => {
    const ya = cierre() as CierreCaja
    expect(validarCierre(cierre({ id: 'cierre-2' }), CAJAS, [ya])).toEqual([{ campo: 'fecha', mensaje: 'Esta caja ya se cerró ese día.' }])
    expect(validarCierre(cierre(), CAJAS, [ya])).toEqual([])
  })
})

describe('validarCaja', () => {
  const otras = CAJAS.filter((c) => c.prefijo !== 'M2')
  it('caja válida', () => {
    expect(validarCaja({ prefijo: 'M1B', bodega: 'MADRUGON-1', nombre: 'Puesto 1 · segundo celular', activo: true }, CAJAS)).toEqual([])
    expect(validarCaja(CAJAS[1], otras)).toEqual([])
  })
  it('prefijo en mayúscula de 1 a 4, único; bodega y nombre', () => {
    const c = { prefijo: 'M3', bodega: 'MADRUGON-1', nombre: 'x', activo: true }
    expect(validarCaja({ ...c, prefijo: 'm3' }, CAJAS).map((e) => e.campo)).toEqual(['prefijo'])
    expect(validarCaja({ ...c, prefijo: 'MADRU' }, CAJAS).map((e) => e.campo)).toEqual(['prefijo'])
    expect(validarCaja({ ...c, prefijo: 'M-3' }, CAJAS).map((e) => e.campo)).toEqual(['prefijo'])
    expect(validarCaja({ ...c, prefijo: 'M1' }, CAJAS)).toEqual([{ campo: 'prefijo', mensaje: 'Ya hay otra caja con el prefijo M1.' }])
    expect(validarCaja({ ...c, bodega: 'CASA' }, CAJAS).map((e) => e.campo)).toEqual(['bodega'])
    expect(validarCaja({ ...c, nombre: '' }, CAJAS).map((e) => e.campo)).toEqual(['nombre'])
  })
})
