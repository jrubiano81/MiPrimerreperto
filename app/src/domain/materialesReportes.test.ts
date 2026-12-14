import { describe, expect, it } from 'vitest'
import type { Maestros, MovimientoMaterial, OrdenCorte, StockMaterial } from './types'
import { costoEstandarPorPrenda, eficienciaCorte, ordenesSinInsumos, precioMetroOrden, telaRealM } from './materialesReportes'

const maestros: Maestros = {
  terceros: [
    { id: 'wa', tipo: 'SATELITE', nombre: 'Wilkin', prefijo: 'WA', tarifas: { CONFECCION: 7000 }, activo: true },
    { id: 'cal', tipo: 'TINTORERIA', nombre: 'California', tarifas: { TINTORERIA: 4200 }, activo: true },
  ],
  referencias: [
    { cod: 'SK', nombre: 'Skinny', categoria: 'PT', tallas: ['06', '08'], consumoTelaM: 1, precioMayor: 42000, precioDetal: 104990, activo: true },
    { cod: 'BG', nombre: 'Baggy', categoria: 'PT', tallas: ['06'], precioMayor: 0, precioDetal: 0, activo: true },
  ],
  tonos: [],
  telas: [{ id: 'vel', nombre: 'Velvet Azul', precioMetro: 13400, activo: true }],
  insumos: [{ id: 'CRE', nombre: 'Cremallera 12', tipo: 'CREMALLERA', unidad: 'und', costoUnitario: 450, activo: true }],
}

const orden = (p: Partial<OrdenCorte>): OrdenCorte => ({
  id: 'o1', numero: 1, sateliteId: 'wa', consecutivoSatelite: 1, codigoSatelite: 'WA001', fecha: '2026-12-01',
  referenciaCod: 'SK', curva: { '06': 40, '08': 60 }, unidadTela: 'm', trazo: {}, ruta: ['CONFECCION', 'TINTORERIA'],
  estado: 'CORTADO', creadoEn: '2026-12-01T10:00:00Z', creadoPor: 'x', ...p,
})

describe('eficienciaCorte', () => {
  it('compara estándar contra real y valora la diferencia', () => {
    const r = eficienciaCorte([
      orden({ telaId: 'vel', telaUsada: 105 }),
      orden({ id: 'o2', numero: 2, telaId: 'vel' }), // sin tela: no entra
      orden({ id: 'o3', numero: 3, referenciaCod: 'BG', telaId: 'vel', telaUsada: 50 }), // sin consumo
    ], maestros, [], {})
    expect(r.filas).toHaveLength(2)
    const f = r.filas.find((x) => x.orden.id === 'o1')!
    expect(f.estandarM).toBe(100)
    expect(f.difM).toBe(5)
    expect(f.difPct).toBe(5)
    expect(f.valorDif).toBe(67000)
    expect(r.total.sinConsumo).toBe(1)
    expect(r.total.realM).toBe(105)
  })

  it('usa los rollos (y su costo) cuando la tela se descontó por rollo', () => {
    const r = eficienciaCorte([orden({ telaId: 'vel', consumoTela: [{ rolloId: 'r1', metros: 90 }] })], maestros,
      [{ id: 'r1', codigo: 'R0001', telaId: 'vel', fechaEntrada: '2026-11-01', metros: 100, anchoM: 1.5, costoMetro: 10000, creadoEn: '', registradoPor: '' }], {})
    expect(r.filas[0].realM).toBe(90)
    expect(r.filas[0].valorDif).toBe(-100000)
  })
})

describe('tela real y precio por metro', () => {
  const rollo = (id: string, costoMetro?: number) =>
    ({ id, codigo: id, telaId: 'vel', fechaEntrada: '2026-11-01', metros: 100, anchoM: 1.5, costoMetro, creadoEn: '', registradoPor: '' })
  it('telaUsada manda; si no, la suma de los rollos', () => {
    expect(telaRealM(orden({ telaUsada: 80, consumoTela: [{ rolloId: 'r1', metros: 90 }] }))).toBe(80)
    expect(telaRealM(orden({ consumoTela: [{ rolloId: 'r1', metros: 60 }, { rolloId: 'r2', metros: 30.5 }] }))).toBe(90.5)
    expect(telaRealM(orden({}))).toBe(0)
  })
  it('promedio ponderado de los rollos con costo; sin costo, el precio de la tela', () => {
    const o = orden({ telaId: 'vel', consumoTela: [{ rolloId: 'r1', metros: 30 }, { rolloId: 'r2', metros: 10 }, { rolloId: 'r3', metros: 50 }] })
    // r3 no tiene costo: no entra en el promedio. (30 × 10000 + 10 × 14000) / 40 = 11000.
    expect(precioMetroOrden(o, maestros, [rollo('r1', 10000), rollo('r2', 14000), rollo('r3')])).toBe(11000)
    expect(precioMetroOrden(o, maestros, [rollo('r3')])).toBe(13400)
    expect(precioMetroOrden(orden({}), maestros, [])).toBe(0)
  })
})

describe('eficienciaCorte — filtros', () => {
  it('saca anuladas, kilos y lo que no cumple los filtros; totales por referencia', () => {
    const r = eficienciaCorte([
      orden({ id: 'a', numero: 1, telaId: 'vel', telaUsada: 98, fecha: '2026-12-05' }),
      orden({ id: 'b', numero: 2, telaId: 'vel', telaUsada: 102, fecha: '2026-12-06' }),
      orden({ id: 'c', numero: 3, telaId: 'vel', telaUsada: 100, fecha: '2026-11-20' }), // antes de "desde"
      orden({ id: 'd', numero: 4, telaId: 'vel', telaUsada: 100, fecha: '2026-12-05', estado: 'ANULADO' }),
      orden({ id: 'e', numero: 5, telaId: 'vel', telaUsada: 40, fecha: '2026-12-05', unidadTela: 'kg' }),
    ], maestros, [], { desde: '2026-12-01', referenciaCod: 'SK' })
    expect(r.filas.map((f) => f.orden.id)).toEqual(['b', 'a'])
    expect(r.enKilos).toBe(1)
    expect(r.porReferencia).toEqual([{ ...r.total, referenciaCod: 'SK' }])
    expect(r.total).toMatchObject({ ordenes: 2, piezas: 200, estandarM: 200, realM: 200, difM: 0, difPct: 0, valorDif: 0, sinConsumo: 0 })
  })
})

describe('ordenesSinInsumos', () => {
  const stock = (saldo: number): StockMaterial[] => [{
    material: 'INSUMO', materialId: 'CRE', nombre: 'Cremallera 12', unidad: 'und', saldo, comprometido: 0, disponible: saldo,
    bajoMinimo: false, valor: 0,
  }]
  it('reparte primero a lo que ya está en proceso y luego a las cortadas más antiguas', () => {
    const ordenes = [
      orden({ id: 'p', numero: 1, insumosRequeridos: [{ insumoId: 'CRE', cantidad: 100, seEntregaEn: 'CONFECCION' }], estado: 'EN_PROCESO' }),
      orden({ id: 'a', numero: 2, fecha: '2026-12-02', insumosRequeridos: [{ insumoId: 'CRE', cantidad: 50, seEntregaEn: 'CONFECCION' }] }),
      orden({ id: 'b', numero: 3, fecha: '2026-12-03', insumosRequeridos: [{ insumoId: 'CRE', cantidad: 50, seEntregaEn: 'CONFECCION' }] }),
    ]
    // La de proceso ya recibió 60: le faltan 40. Hay 120 → quedan 80 → 'a' completa, 'b' solo 30.
    const movs: MovimientoMaterial[] = [{
      id: 'm', numero: 1, fecha: '2026-12-02', tipo: 'ENTREGA_TALLER', material: 'INSUMO', materialId: 'CRE', cantidad: -60,
      ordenCorteId: 'p', registradoPor: '', creadoEn: '',
    }]
    const r = ordenesSinInsumos(ordenes, stock(120), movs, (o) => o.estado)
    expect(r.map((x) => x.orden.id)).toEqual(['b'])
    expect(r[0].faltas[0]).toMatchObject({ necesita: 50, alcanza: 30, falta: 20 })
  })

  it('las devoluciones vuelven a contar como pendiente; terminadas y anuladas no reservan', () => {
    const req = (cantidad: number) => [{ insumoId: 'CRE', cantidad, seEntregaEn: 'CONFECCION' as const }]
    const ordenes = [
      orden({ id: 't', numero: 1, insumosRequeridos: req(500), estado: 'TERMINADO' }),
      orden({ id: 'x', numero: 2, insumosRequeridos: req(500), anulada: { fecha: '2026-12-02', motivo: 'error', por: 'julian' } }),
      orden({ id: 'a', numero: 3, insumosRequeridos: req(50) }),
    ]
    const mv = (id: string, tipo: MovimientoMaterial['tipo'], cantidad: number): MovimientoMaterial =>
      ({ id, numero: 1, fecha: '2026-12-02', tipo, material: 'INSUMO', materialId: 'CRE', cantidad, ordenCorteId: 'a', registradoPor: '', creadoEn: '' })
    // A 'a' se le entregaron 50 y devolvió 20: le faltan 20 y solo hay 15.
    const r = ordenesSinInsumos(ordenes, stock(15), [mv('m1', 'ENTREGA_TALLER', -50), mv('m2', 'DEVOLUCION', 20)], (o) => o.estado)
    expect(r.map((x) => [x.orden.id, x.faltas[0].necesita, x.faltas[0].alcanza, x.faltas[0].falta])).toEqual([['a', 20, 15, 5]])
    expect(ordenesSinInsumos(ordenes, stock(20), [mv('m1', 'ENTREGA_TALLER', -50), mv('m2', 'DEVOLUCION', 20)], (o) => o.estado)).toEqual([])
  })
})

describe('costoEstandarPorPrenda', () => {
  it('suma tela, insumos y tarifas de la ruta', () => {
    const o = orden({ telaId: 'vel', tercerosPlaneados: { TINTORERIA: 'cal' },
      insumosRequeridos: [{ insumoId: 'CRE', cantidad: 100, seEntregaEn: 'CONFECCION' }] })
    const c = costoEstandarPorPrenda(o, maestros, [], () => undefined)
    expect(c).toMatchObject({ tela: 13400, insumos: 450, procesos: 11200, porPrenda: 25050, faltan: [] })
  })

  it('dice qué falta para valorar; sin insumos en la orden usa la ficha; el tercero real cubre lo no planeado', () => {
    const o = orden({ referenciaCod: 'BG' })
    const c = costoEstandarPorPrenda(o, maestros, [], () => undefined)
    expect(c.faltan).toEqual(['consumo de tela', 'ficha técnica', 'tarifa de tintoreria'])
    const c2 = costoEstandarPorPrenda(orden({}), maestros, [], (p) => (p === 'TINTORERIA' ? 'cal' : undefined),
      () => [{ insumoId: 'CRE', cantidad: 200 }])
    // Sin tela elegida no hay precio; insumos de la ficha: 200 × 450 / 100 piezas = 900.
    expect(c2).toMatchObject({ tela: 0, insumos: 900, procesos: 11200, porPrenda: 12100, faltan: ['precio de la tela'] })
  })
})
