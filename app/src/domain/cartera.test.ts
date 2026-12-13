import { describe, expect, it } from 'vitest'
import { creditoDeVenta, normalizarTelefono, saldosCartera, validarAbono, validarCliente } from './cartera'
import type { Cliente, NuevoAbono, SaldoCliente } from './types'
import { CLIENTES, crearAbono, crearVenta, lineaVenta, pagos } from './fixtures'

const DORA = CLIENTES[0]
const PEDRO = CLIENTES[1]
const LUZ: Cliente = { id: 'cli-luz', nombre: 'Luz Peña', tipo: 'MAYORISTA', activo: true, creadoEn: '2026-10-01T08:00:00-05:00' }

/** Venta mayorista con una parte fiada. */
const fiada = (clienteId: string, fecha: string, credito: number, extra = {}) => {
  const lineas = [lineaVenta('PT-SK-10-NG', 10, 'MAYOR')] // $420.000
  return crearVenta({ clienteId, fecha, tipoPrecio: 'MAYOR', lineas, pagos: pagos(['EFECTIVO', 420000 - credito], ['CREDITO', credito]), ...extra })
}

describe('creditoDeVenta', () => {
  it('suma solo los pagos a crédito; anulada = 0', () => {
    const v = fiada(DORA.id, '2026-12-01', 150000)
    expect(creditoDeVenta(v)).toBe(150000)
    expect(creditoDeVenta({ ...v, anulada: { fecha: 'x', motivo: 'm', por: 'j' } })).toBe(0)
    expect(creditoDeVenta(crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 1)] }))).toBe(0)
  })
})

describe('saldosCartera', () => {
  const v1 = fiada(DORA.id, '2026-10-01', 200000) // vence 31 oct
  const v2 = fiada(DORA.id, '2026-11-05', 150000) // vence 5 dic
  const v3 = fiada(DORA.id, '2026-12-01', 100000) // vence 31 dic
  const anulada = fiada(DORA.id, '2026-11-20', 300000, { anulada: { fecha: '2026-11-20T10:00:00-05:00', motivo: 'Error', por: 'julian' } })
  const contado = crearVenta({ clienteId: DORA.id, fecha: '2026-11-10', lineas: [lineaVenta('PT-SK-10-NG', 1)] })
  const abonos = [crearAbono({ clienteId: DORA.id, fecha: '2026-11-15', valor: 120000 }), crearAbono({ clienteId: DORA.id, fecha: '2026-12-01', valor: 100000, medio: 'NEQUI' })]

  it('abonos FIFO a la deuda más vieja, vencido y días de mora', () => {
    const [s] = saldosCartera([DORA, PEDRO], [v3, v1, anulada, contado, v2], abonos, '2026-12-12')
    // deuda 450.000 − abonos 220.000: la venta de octubre queda paga, la de noviembre debe 130.000
    expect(s).toEqual<SaldoCliente>({
      clienteId: DORA.id, cupo: 500000, debe: 230000, disponible: 270000, vencido: 130000, diasMora: 7,
      pendientes: [
        { ventaId: v2.id, codigo: v2.codigo, fecha: '2026-11-05', vence: '2026-12-05', valor: 150000, saldo: 130000 },
        { ventaId: v3.id, codigo: v3.codigo, fecha: '2026-12-01', vence: '2026-12-31', valor: 100000, saldo: 100000 },
      ],
    })
  })

  it('Pedro (sin crédito ni deuda) no aparece', () => {
    expect(saldosCartera([DORA, PEDRO], [], [], '2026-12-12').map((s) => s.clienteId)).toEqual([DORA.id])
  })

  it('el día que vence todavía no está en mora', () => {
    const [s] = saldosCartera([DORA], [v2], [], '2026-12-05')
    expect(s).toMatchObject({ vencido: 0, diasMora: 0, debe: 150000 })
    expect(saldosCartera([DORA], [v2], [], '2026-12-06')[0]).toMatchObject({ vencido: 150000, diasMora: 1 })
  })

  it('sin deudas vencidas: vencido 0; con varias vencidas los días son de la más vieja', () => {
    expect(saldosCartera([DORA], [v3], [], '2026-12-12')[0]).toMatchObject({ vencido: 0, diasMora: 0 })
    expect(saldosCartera([DORA], [v1, v2], [], '2026-12-12')[0]).toMatchObject({ vencido: 350000, diasMora: 42 })
  })

  it('le quitaron el crédito pero debe: aparece con cupo 0 y plazo 0 (vencida desde el día siguiente)', () => {
    const v = fiada(LUZ.id, '2026-12-10', 50000)
    const [s] = saldosCartera([LUZ], [v], [], '2026-12-12')
    expect(s).toMatchObject({ clienteId: LUZ.id, cupo: 0, debe: 50000, disponible: -50000, vencido: 50000, diasMora: 2 })
    expect(s.pendientes[0].vence).toBe('2026-12-10')
  })

  it('abono de más deja saldo a favor (debe negativo) y sin pendientes', () => {
    const [s] = saldosCartera([DORA], [v3], [crearAbono({ clienteId: DORA.id, fecha: '2026-12-05', valor: 130000 })], '2026-12-12')
    expect(s).toMatchObject({ debe: -30000, disponible: 530000, vencido: 0, pendientes: [] })
    // sin crédito y con saldo a favor también aparece
    expect(saldosCartera([LUZ], [], [crearAbono({ clienteId: LUZ.id, fecha: '2026-12-05', valor: 1000 })], '2026-12-12')[0].debe).toBe(-1000)
  })

  it('devolución descontada de la cuenta (crédito negativo) paga como un abono', () => {
    const dev = crearVenta({ clienteId: DORA.id, fecha: '2026-12-02', lineas: [lineaVenta('PT-SK-10-NG', -1, 'MAYOR')], pagos: pagos(['CREDITO', -42000]) })
    const [s] = saldosCartera([DORA], [v1, dev], [], '2026-12-12')
    expect(s).toMatchObject({ debe: 158000, vencido: 158000 })
    expect(s.pendientes[0]).toMatchObject({ valor: 200000, saldo: 158000 })
  })

  it('orden: más plata vencida primero, luego más debe', () => {
    const otra: Cliente = { ...DORA, id: 'cli-otra', nombre: 'Ana', credito: { cupo: 2000000, plazoDias: 30 } }
    const r = saldosCartera(
      [otra, LUZ, DORA],
      [fiada(otra.id, '2026-12-01', 400000), fiada(LUZ.id, '2026-12-10', 50000), v1],
      [],
      '2026-12-12',
    )
    expect(r.map((s) => s.clienteId)).toEqual([DORA.id, LUZ.id, otra.id])
  })
})

describe('validarAbono', () => {
  const abono = (p: Partial<NuevoAbono> = {}): NuevoAbono => crearAbono({ clienteId: DORA.id, fecha: '2026-12-12', valor: 100000, cajaPrefijo: 'M1', ...p })
  const saldo = { clienteId: DORA.id, cupo: 500000, debe: 230000, disponible: 270000, vencido: 0, diasMora: 0, pendientes: [] }

  it('abono normal pasa', () => {
    expect(validarAbono(abono(), CLIENTES, saldo)).toEqual([])
    expect(validarAbono(abono(), CLIENTES)).toEqual([])
  })
  it('cliente, valor, medio y fecha', () => {
    expect(validarAbono(abono({ clienteId: 'nadie' }), CLIENTES).map((e) => e.campo)).toEqual(['clienteId'])
    expect(validarAbono(abono({ valor: 0 }), CLIENTES).map((e) => e.campo)).toEqual(['valor'])
    expect(validarAbono(abono({ valor: 100.5 }), CLIENTES).map((e) => e.campo)).toEqual(['valor'])
    expect(validarAbono(abono({ medio: 'CREDITO' as never }), CLIENTES).map((e) => e.campo)).toEqual(['medio'])
    expect(validarAbono(abono({ fecha: '12/12/2026' }), CLIENTES).map((e) => e.campo)).toEqual(['fecha'])
  })
  it('abona más de lo que debe', () => {
    expect(validarAbono(abono({ valor: 300000 }), CLIENTES, saldo)).toEqual([{ campo: 'valor', mensaje: 'Abona $300.000 pero solo debe $230.000.' }])
    expect(validarAbono(abono(), CLIENTES, { ...saldo, debe: 0 })[0].mensaje).toBe('Este cliente no debe nada.')
  })
})

describe('validarCliente', () => {
  const nuevo = (p: Partial<Cliente> = {}): Cliente => ({ id: 'cli-nuevo', nombre: 'Sandra Mora', telefono: '3201112233', tipo: 'MAYORISTA', activo: true, creadoEn: 'x', ...p })

  it('cliente válido, con o sin teléfono', () => {
    expect(validarCliente(nuevo(), CLIENTES)).toEqual([])
    expect(validarCliente(nuevo({ telefono: undefined }), CLIENTES)).toEqual([])
    expect(validarCliente(nuevo({ credito: { cupo: 800000, plazoDias: 30 } }), CLIENTES)).toEqual([])
  })
  it('nombre y teléfono', () => {
    expect(validarCliente(nuevo({ nombre: '  ' }), CLIENTES).map((e) => e.campo)).toEqual(['nombre'])
    expect(validarCliente(nuevo({ telefono: '6017654321' }), CLIENTES).map((e) => e.campo)).toEqual(['telefono'])
    expect(validarCliente(nuevo({ telefono: '300123' }), CLIENTES).map((e) => e.campo)).toEqual(['telefono'])
  })
  it('teléfono repetido con otro cliente activo (no con uno inactivo ni consigo mismo)', () => {
    expect(validarCliente(nuevo({ telefono: '300 123 4567' }), CLIENTES)).toEqual([{ campo: 'telefono', mensaje: 'Ese celular ya lo tiene Dora Cárdenas.' }])
    expect(validarCliente(nuevo({ telefono: '3155550000' }), CLIENTES)).toEqual([]) // Marta está inactiva
    expect(validarCliente({ ...DORA, nombre: 'Dora C.' }, CLIENTES)).toEqual([])
  })
  it('crédito: cupo > 0 y plazo de 1 a 120 días', () => {
    expect(validarCliente(nuevo({ credito: { cupo: 0, plazoDias: 30 } }), CLIENTES).map((e) => e.campo)).toEqual(['credito.cupo'])
    expect(validarCliente(nuevo({ credito: { cupo: 500000, plazoDias: 0 } }), CLIENTES).map((e) => e.campo)).toEqual(['credito.plazoDias'])
    expect(validarCliente(nuevo({ credito: { cupo: 500000, plazoDias: 121 } }), CLIENTES).map((e) => e.campo)).toEqual(['credito.plazoDias'])
  })
})

describe('normalizarTelefono', () => {
  it('celular colombiano a 57XXXXXXXXXX', () => {
    expect(normalizarTelefono('3001234567')).toBe('573001234567')
    expect(normalizarTelefono('300 123 4567')).toBe('573001234567')
    expect(normalizarTelefono('+57 300-123-4567')).toBe('573001234567')
    expect(normalizarTelefono('573001234567')).toBe('573001234567')
  })
  it('null si no es un celular', () => {
    expect(normalizarTelefono('6017654321')).toBeNull()
    expect(normalizarTelefono('30012345')).toBeNull()
    expect(normalizarTelefono('')).toBeNull()
    expect(normalizarTelefono('5730012345678')).toBeNull()
  })
})
