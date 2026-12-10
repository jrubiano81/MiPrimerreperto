import { describe, expect, it } from 'vitest'
import { costoLote } from './costos'
import {
  INGRESOS_WA001, INSPECCIONES_WA001, ORDEN_WA001, PRECIOS_INSUMOS, maestros, remisionesWA001,
} from './fixtures'

describe('costoLote — WA001', () => {
  it('costo real completo', () => {
    const c = costoLote(ORDEN_WA001, remisionesWA001(), INSPECCIONES_WA001, INGRESOS_WA001, maestros(), PRECIOS_INSUMOS)
    // tela: (100 + 40) m × 13.400 (Velvet)
    // insumos: cremallera 12 cm 80 × 454 + 15 cm 60 × 538 + etiqueta 140 × 45 (lavado y garra sin precio)
    expect(c).toEqual({
      ordenCorteId: ORDEN_WA001.id,
      tela: 1876000,
      confeccion: 959000,
      tintoreria: 575400,
      garra: 0,
      acabado: 40689,
      insumos: 74900,
      total: 3525989,
      unidadesPrimera: 135,
      costoPorPrendaBuena: 26118,
    })
  })

  it('sin precios de insumos, sin primera aún', () => {
    const c = costoLote(ORDEN_WA001, remisionesWA001(2), [], [], maestros())
    expect(c.insumos).toBe(0)
    expect(c.confeccion).toBe(959000)
    expect(c.tintoreria).toBe(0)
    expect(c.unidadesPrimera).toBe(0)
    expect(c.costoPorPrendaBuena).toBeNull()
  })

  it('tela en kilos no se valora (0); sin tela tampoco', () => {
    expect(costoLote({ ...ORDEN_WA001, unidadTela: 'kg' }, [], [], [], maestros()).tela).toBe(0)
    expect(costoLote({ ...ORDEN_WA001, telaId: undefined }, [], [], [], maestros()).tela).toBe(0)
  })

  it('ignora remisiones de otras órdenes', () => {
    const otras = remisionesWA001().map((r) => ({ ...r, ordenCorteId: 'otra' }))
    const c = costoLote(ORDEN_WA001, otras, [], [], maestros(), PRECIOS_INSUMOS)
    expect(c.total).toBe(1876000)
  })
})
