import { describe, expect, it } from 'vitest'
import type { CierreCaja, LineaVenta, OrdenCorte, StockProducto, Venta } from '../../domain/types'
import { cierresConDiferencia, devoluciones, diasDePromedio, filtrarVentas, rangoPreset, resumenVentas, rotacion, sumarPorMedio } from './ventasUi'

const linea = (p: Partial<LineaVenta>): LineaVenta => ({
  sku: 'PT-SK-10-NG', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'PRIMERA', cantidad: 1,
  precioLista: 42000, precio: 42000, ...p,
})

let n = 0
const venta = (p: Partial<Venta>): Venta => {
  n++
  return {
    id: `v${n}`, codigo: `M1-${String(n).padStart(4, '0')}`, cajaPrefijo: 'M1', consecutivo: n, bodega: 'MADRUGON-1',
    fecha: '2026-12-10', tipoPrecio: 'DETAL', lineas: [linea({})], pagos: [{ medio: 'EFECTIVO', valor: 42000 }],
    total: 42000, vendedor: 'Andrea', creadoEn: '2026-12-10T08:00:00Z', ...p,
  }
}

const orden = (p: Partial<OrdenCorte>): OrdenCorte => ({
  id: 'o1', numero: 1, sateliteId: 'wa', consecutivoSatelite: 1, codigoSatelite: 'WA001', fecha: '2026-11-01',
  referenciaCod: 'SK', curva: { '10': 40 }, unidadTela: 'm', trazo: {}, ruta: ['CONFECCION'],
  estado: 'TERMINADO', creadoEn: '2026-11-01T10:00:00Z', creadoPor: 'x', ...p,
})

describe('rangoPreset y filtrarVentas', () => {
  it('arma los rangos', () => {
    expect(rangoPreset('HOY', '2026-12-11')).toEqual({ desde: '2026-12-11', hasta: '2026-12-11' })
    expect(rangoPreset('7D', '2026-12-11')).toEqual({ desde: '2026-12-05', hasta: '2026-12-11' })
    expect(rangoPreset('MES', '2026-12-11')).toEqual({ desde: '2026-12-01', hasta: '2026-12-11' })
  })
  it('deja fuera anuladas, fuera de rango y de otro sitio', () => {
    const vs = [
      venta({ fecha: '2026-12-10' }),
      venta({ fecha: '2026-12-09' }),
      venta({ fecha: '2026-12-10', anulada: { fecha: '2026-12-10T09:00:00Z', motivo: 'x', por: 'y' } }),
      venta({ fecha: '2026-12-10', bodega: 'BODEGA' }),
    ]
    expect(filtrarVentas(vs, '2026-12-10', '2026-12-10').length).toBe(2)
    expect(filtrarVentas(vs, '2026-12-10', '2026-12-10', 'MADRUGON-1').length).toBe(1)
  })
})

describe('resumenVentas', () => {
  it('separa mayor y detal, cuenta rebajas y devoluciones', () => {
    const r = resumenVentas([
      venta({ tipoPrecio: 'MAYOR', lineas: [linea({ cantidad: 5, precioLista: 42000, precio: 40000 })], total: 200000 }),
      venta({ lineas: [linea({ cantidad: 1, precioLista: 104990, precio: 104990 }), linea({ cantidad: -1, precio: 104990, reingresa: true })], total: 0 }),
      venta({ lineas: [linea({ cantidad: 1, precioLista: 50000, precio: 60000 })], total: 60000 }), // subió: no es rebaja
    ])
    expect(r.ventas).toBe(3)
    expect(r.vendidas).toBe(7)
    expect(r.devueltas).toBe(1)
    expect(r.valor).toBe(260000)
    expect(r.valorMayor).toBe(200000)
    expect(r.prendasMayor).toBe(5)
    expect(r.prendasDetal).toBe(2)
    expect(r.rebajas).toBe(10000)
    expect(r.ventasConRebaja).toBe(1)
  })
})

describe('devoluciones', () => {
  it('agrupa por motivo y lleva las de defecto al satélite del lote', () => {
    const ordenes = [orden({}), orden({ id: 'o2', sateliteId: 'wig', codigoSatelite: 'WIG003' })]
    const r = devoluciones([
      venta({ lineas: [linea({ cantidad: -2, reingresa: false, motivoDevolucion: 'Costura', loteCodigo: 'wa001' })] }),
      venta({ lineas: [linea({ cantidad: -1, reingresa: false, motivoDevolucion: 'Costura', loteCodigo: 'WIG003' })] }),
      venta({ lineas: [linea({ cantidad: -1, reingresa: true, motivoDevolucion: 'Talla' })] }),
      venta({ lineas: [linea({ cantidad: -1, reingresa: false })] }), // sin lote
    ], ordenes)
    expect(r.prendas).toBe(5)
    expect(r.conDefecto).toBe(4)
    expect(r.porMotivo[0]).toEqual({ motivo: 'Costura', prendas: 3, conDefecto: 3 })
    expect(r.porSatelite.map((s) => [s.sateliteId, s.prendas])).toEqual([['wa', 2], ['wig', 1], ['', 1]])
    expect(r.porSatelite[0].lotes[0]).toMatchObject({ codigo: 'WA001', ordenId: 'o1', prendas: 2 })
    expect(r.porSatelite[2].lotes[0].codigo).toBe('Sin lote')
  })
})

describe('rotacion', () => {
  const st = (p: Partial<StockProducto>): StockProducto => ({
    sku: 'PT-SK-10-NG', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'PRIMERA', bodega: 'BODEGA', cantidad: 10, ...p,
  })
  it('calcula días de inventario y marca lo que se agota y lo quieto', () => {
    const vs = [
      venta({ fecha: '2026-12-01', lineas: [linea({ cantidad: 30 })] }), // SK: 30 en 30 días = 1/día
      venta({ fecha: '2026-11-01', lineas: [linea({ referenciaCod: 'BG', cantidad: 50 })] }), // fuera de los 30 días
      venta({ fecha: '2026-12-05', lineas: [linea({ referenciaCod: 'PL', cantidad: 3 })] }),
    ]
    const stock = [
      st({ cantidad: 10 }), st({ bodega: 'MADRUGON-1', cantidad: 2 }), st({ referenciaCod: 'BG', cantidad: 40 }),
      st({ referenciaCod: 'XX', cantidad: -3 }),
    ]
    const r = rotacion(vs, stock, '2026-12-11')
    expect(r.map((f) => [f.clave, f.vendidas, f.stock, f.diasInventario, f.estado])).toEqual([
      ['PL', 3, 0, 0, 'SIN_STOCK'],
      ['SK', 30, 12, 12, 'AGOTA'],
      ['BG', 0, 40, null, 'QUIETO'],
    ])
    // Si el punto de venta arrancó hace 6 días, se promedia con 6: SK vende 5 al día → 12 / 5 ≈ 2 días.
    expect(diasDePromedio(vs.slice(0, 1).concat(vs.slice(2)), '2026-12-06')).toBe(6)
    expect(diasDePromedio([], '2026-12-06')).toBe(30)
    expect(diasDePromedio(vs, '2026-12-11')).toBe(30)
    expect(rotacion(vs, stock, '2026-12-11', { diasPromedio: 6 }).find((f) => f.clave === 'SK')?.diasInventario).toBe(2)
    const porTalla = rotacion(vs, stock, '2026-12-11', { por: 'TALLA', bodega: 'BODEGA' })
    expect(porTalla.find((f) => f.referenciaCod === 'SK')).toMatchObject({ clave: 'SK 10', talla: '10', stock: 10 })
  })
})

describe('caja', () => {
  it('cierres con diferencia de los últimos días', () => {
    const c = (fecha: string, diferencia: number, cajaPrefijo = 'M1') => ({ id: fecha + cajaPrefijo, cajaPrefijo, fecha, diferencia }) as CierreCaja
    const r = cierresConDiferencia([c('2026-12-10', -5000), c('2026-12-11', 0), c('2026-12-01', 2000), c('2026-12-11', 1000, 'M2')], '2026-12-11')
    expect(r.map((x) => x.id)).toEqual(['2026-12-11M2', '2026-12-10M1'])
  })
  it('suma por medio', () => {
    expect(sumarPorMedio([{ porMedio: { EFECTIVO: 10, NEQUI: 5 } }, { porMedio: { EFECTIVO: 1 } }])).toEqual({ EFECTIVO: 11, NEQUI: 5 })
  })
})
