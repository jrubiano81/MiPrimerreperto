import { describe, expect, it } from 'vitest'
import { costoLote } from './costos'
import type { Remision } from './types'
import {
  ID, INGRESOS_WA001, INSPECCIONES_WA001, ORDEN_WA001, PRECIOS_INSUMOS, crearRemision, crearRollo, lineas, maestros,
  remisionesWA001,
} from './fixtures'

describe('costoLote — WA001', () => {
  it('costo real completo', () => {
    const c = costoLote(ORDEN_WA001, remisionesWA001(), INSPECCIONES_WA001, INGRESOS_WA001, maestros(), PRECIOS_INSUMOS)
    // tela: 140 m × 13.400 (Velvet)
    // insumos (costo del inventario): cremallera azul 12 cm 80 × 454 + 15 cm 60 × 538 + etiqueta 140 × 45
    //   (instrucciones de lavado y garra sin costo)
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

  it('sin primera aún', () => {
    const c = costoLote(ORDEN_WA001, remisionesWA001(2), [], [], maestros())
    expect(c.insumos).toBe(74900) // los insumos con insumoId toman el costo del inventario
    expect(c.confeccion).toBe(959000)
    expect(c.tintoreria).toBe(0)
    expect(c.unidadesPrimera).toBe(0)
    expect(c.costoPorPrendaBuena).toBeNull()
  })

  it('tela en kilos no se valora (0); sin tela tampoco', () => {
    expect(costoLote({ ...ORDEN_WA001, unidadTela: 'kg' }, [], [], [], maestros()).tela).toBe(0)
    expect(costoLote({ ...ORDEN_WA001, telaId: undefined }, [], [], [], maestros()).tela).toBe(0)
    expect(costoLote({ ...ORDEN_WA001, telaUsada: undefined }, [], [], [], maestros()).tela).toBe(0)
  })

  it('ignora remisiones de otras órdenes', () => {
    const otras = remisionesWA001().map((r) => ({ ...r, ordenCorteId: 'otra' }))
    const c = costoLote(ORDEN_WA001, otras, [], [], maestros(), PRECIOS_INSUMOS)
    expect(c.total).toBe(1876000)
  })
})

describe('costoLote — tela por rollos', () => {
  const rollos = [
    crearRollo({ id: 'r1', codigo: 'R0001', telaId: 'tela-velvet-azul', metros: 80, anchoM: 1.48, costoMetro: 13000 }),
    crearRollo({ id: 'r2', codigo: 'R0002', telaId: 'tela-velvet-azul', metros: 80, anchoM: 1.52 }),
  ]
  const orden = { ...ORDEN_WA001, consumoTela: [{ rolloId: 'r1', metros: 70.5 }, { rolloId: 'r2', metros: 69.5 }], telaUsada: 140 }

  it('Σ metros × costo del rollo; si el rollo no tiene costo, el precio por metro de la tela', () => {
    // 70,5 × 13.000 + 69,5 × 13.400 = 916.500 + 931.300
    expect(costoLote(orden, [], [], [], maestros(), undefined, rollos).tela).toBe(1847800)
  })

  it('sin la lista de rollos usa el precio de la tela de la orden para todo', () => {
    expect(costoLote(orden, [], [], [], maestros()).tela).toBe(140 * 13400)
  })

  it('el rollo de otra tela se valora con el precio de su tela', () => {
    const otro = crearRollo({ id: 'r3', codigo: 'R0003', telaId: 'tela-oslo', metros: 50, anchoM: 1.5 })
    const o = { ...ORDEN_WA001, consumoTela: [{ rolloId: 'r3', metros: 10 }] }
    expect(costoLote(o, [], [], [], maestros(), undefined, [otro]).tela).toBe(146000)
  })
})

describe('costoLote — insumos', () => {
  const envio = (insumos: Remision['insumos']) =>
    crearRemision({
      ordenCorteId: ORDEN_WA001.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-03',
      lineas: lineas(['10', 10]), insumos,
    })

  it('con insumoId usa el costo del insumo; sin insumoId, preciosInsumos por nombre', () => {
    const r = envio([
      { insumoId: 'CRE-NG-15', insumo: 'Cremallera 15 cm', detalle: 'Negra', cantidad: 10 }, // 10 × 538
      { insumo: 'Botón', cantidad: 10 }, // 10 × 200 (preciosInsumos)
      { insumo: 'Algo sin precio', cantidad: 10 },
    ])
    expect(costoLote(ORDEN_WA001, [r], [], [], maestros(), PRECIOS_INSUMOS).insumos).toBe(5380 + 2000)
  })

  it('si el insumo del inventario no tiene costo, cae a preciosInsumos', () => {
    const r = envio([{ insumoId: 'GARRA', insumo: 'Garra', cantidad: 10 }])
    expect(costoLote(ORDEN_WA001, [r], [], [], maestros(), { Garra: 150 }).insumos).toBe(1500)
    expect(costoLote(ORDEN_WA001, [r], [], [], maestros()).insumos).toBe(0)
  })
})
