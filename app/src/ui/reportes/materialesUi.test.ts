import { describe, expect, it } from 'vitest'
import type { Maestros, MovimientoMaterial, OrdenCorte, StockMaterial } from '../../domain/types'
import { costoEstandarPorPrenda, eficienciaCorte, ordenesSinInsumos } from './materialesUi'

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
})

describe('costoEstandarPorPrenda', () => {
  it('suma tela, insumos y tarifas de la ruta', () => {
    const o = orden({ telaId: 'vel', tercerosPlaneados: { TINTORERIA: 'cal' },
      insumosRequeridos: [{ insumoId: 'CRE', cantidad: 100, seEntregaEn: 'CONFECCION' }] })
    const c = costoEstandarPorPrenda(o, maestros, [], () => undefined)
    expect(c).toMatchObject({ tela: 13400, insumos: 450, procesos: 11200, porPrenda: 25050, faltan: [] })
  })
})
