import { describe, expect, it } from 'vitest'
import { liquidarTercero } from './liquidacion'
import type { OrdenCorte } from './types'
import { ID, INSPECCIONES_WA001, ORDEN_WA001, crearOrden, crearRemision, lineas, maestros, remisionesWA001 } from './fixtures'

const NOV = ['2026-11-01', '2026-11-30'] as const

describe('liquidarTercero — caso WA001', () => {
  it('satélite: recibido físico × tarifa, con descuentos de faltante y segunda', () => {
    const l = liquidarTercero(ID.WA, ...NOV, [ORDEN_WA001], remisionesWA001(), INSPECCIONES_WA001, maestros(), {
      costoReposicion: 30000,
      descontarSegundaPorUnidad: 5000,
    })
    expect(l.lineas).toEqual([
      {
        ordenCorteId: ORDEN_WA001.id, codigoSatelite: 'WA001', referenciaCod: 'SK', proceso: 'CONFECCION',
        fechaRecibo: '2026-11-18', unidades: 137, tarifa: 7000, subtotal: 959000,
      },
    ])
    expect(l).toMatchObject({
      terceroId: ID.WA, desde: NOV[0], hasta: NOV[1], unidades: 137, bruto: 959000,
      descuentoFaltantes: 90000, // 3 faltantes × 30.000
      descuentoSegundas: 10000, // 2 segundas × 5.000
      neto: 859000,
    })
  })

  it('sin opciones: el faltante se cobra a precio por mayor de la referencia, la segunda no', () => {
    const l = liquidarTercero(ID.WA, ...NOV, [ORDEN_WA001], remisionesWA001(), INSPECCIONES_WA001, maestros())
    expect(l.descuentoFaltantes).toBe(126000) // 3 × 42.000 (Skinny por mayor)
    expect(l.descuentoSegundas).toBe(0)
    expect(l.descuentoBajas).toBe(0)
    expect(l.cobros).toEqual([
      {
        ordenCorteId: ORDEN_WA001.id, codigoSatelite: 'WA001', referenciaCod: 'SK', tipo: 'FALTANTE', fecha: '2026-11-18',
        unidades: 3, valorUnitario: 42000, subtotal: 126000,
      },
    ])
    expect(l.neto).toBe(833000)
  })

  it('tintorería y acabados', () => {
    const t = liquidarTercero(ID.CALIFORNIA, ...NOV, [ORDEN_WA001], remisionesWA001(), INSPECCIONES_WA001, maestros(), { costoReposicion: 30000 })
    expect(t).toMatchObject({ unidades: 137, bruto: 575400, descuentoFaltantes: 0, neto: 575400 })
    const a = liquidarTercero(ID.ACABADOS, ...NOV, [ORDEN_WA001], remisionesWA001(), INSPECCIONES_WA001, maestros())
    expect(a).toMatchObject({ unidades: 137, bruto: 40689, neto: 40689 })
  })

  it('solo cuenta recibos (y cierres, y segundas) dentro del rango', () => {
    const l = liquidarTercero(ID.WA, '2026-11-19', '2026-11-29', [ORDEN_WA001], remisionesWA001(), INSPECCIONES_WA001, maestros(), {
      costoReposicion: 30000, descontarSegundaPorUnidad: 5000,
    })
    expect(l.lineas).toHaveLength(0)
    expect(l.bruto).toBe(0)
    expect(l.descuentoFaltantes).toBe(0)
    expect(l.descuentoSegundas).toBe(0)
    expect(liquidarTercero(ID.WA, '2026-11-18', '2026-11-18', [ORDEN_WA001], remisionesWA001(), [], maestros()).unidades).toBe(137)
  })

  it('excluye órdenes anuladas', () => {
    const anulada: OrdenCorte = { ...ORDEN_WA001, anulada: { fecha: '2026-12-01T00:00:00-05:00', motivo: 'x', por: 'y' } }
    const l = liquidarTercero(ID.WA, ...NOV, [anulada], remisionesWA001(), INSPECCIONES_WA001, maestros(), { costoReposicion: 1, descontarSegundaPorUnidad: 1 })
    expect(l).toMatchObject({ unidades: 0, bruto: 0, descuentoFaltantes: 0, descuentoSegundas: 0, neto: 0 })
  })

  it('tercero sin tarifa para el proceso: tarifa 0', () => {
    const m = maestros()
    m.terceros.find((t) => t.id === ID.WA)!.tarifas = {}
    const l = liquidarTercero(ID.WA, ...NOV, [ORDEN_WA001], remisionesWA001(), [], m)
    expect(l.lineas[0].tarifa).toBe(0)
    expect(l.bruto).toBe(0)
  })

  it('varios recibos y lotes, redondeado al peso', () => {
    const m = maestros()
    m.terceros.find((t) => t.id === ID.WIG)!.tarifas = { CONFECCION: 7000.4, GARRA: 333.3 }
    const o1 = crearOrden({ sateliteId: ID.WIG, codigoSatelite: 'WIG001', curva: { '10': 10 }, ruta: ['CONFECCION', 'TINTORERIA', 'GARRA'] })
    const o2 = crearOrden({ sateliteId: ID.WIG, codigoSatelite: 'WIG002', curva: { '12': 5 } })
    const rs = [
      crearRemision({ ordenCorteId: o1.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-11-02', lineas: lineas(['10', 10]) }),
      crearRemision({ ordenCorteId: o1.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-11-10', lineas: lineas(['10', 4]) }),
      crearRemision({ ordenCorteId: o1.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-11-12', lineas: lineas(['10', 5, undefined, 1]) }),
      crearRemision({ ordenCorteId: o2.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-11-03', lineas: lineas(['12', 5]) }),
      crearRemision({ ordenCorteId: o2.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-11-11', lineas: lineas(['12', 3]), cierraEnvio: true }),
    ]
    const l = liquidarTercero(ID.WIG, ...NOV, [o1, o2], rs, [], m, { costoReposicion: 25000 })
    expect(l.lineas.map((x) => [x.codigoSatelite, x.fechaRecibo, x.unidades, x.subtotal])).toEqual([
      ['WIG001', '2026-11-10', 4, 28000],
      ['WIG002', '2026-11-11', 3, 21000],
      ['WIG001', '2026-11-12', 6, 42000],
    ])
    expect(l.unidades).toBe(13)
    expect(l.bruto).toBe(91000)
    expect(l.descuentoFaltantes).toBe(50000)
    expect(l.neto).toBe(41000)
    expect(Number.isInteger(l.neto)).toBe(true)
  })
})
