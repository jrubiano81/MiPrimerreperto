import { describe, expect, it } from 'vitest'
import type { IngresoBodega, LineaSku, Maestros, MovimientoProducto, OrdenCorte, StockProducto, Traslado, Venta } from '../../domain/types'
import {
  armarLineasConteo, codigoTraslado, compararRecepcion, fijarLinea, kardexSku, ordenarDiferencias, prendaDesdeSku,
  recibidoParaGuardar, resolverCodigo, resumenAjuste, stockDe, sumarLinea, textoRemisionTraslado, totalesPorSitio,
} from './stock'

const maestros = {
  terceros: [], telas: [], insumos: [],
  referencias: [{ cod: 'SK', nombre: 'Skinny', categoria: 'PT', tallas: ['06', '08', '10'], activo: true }],
  tonos: [{ cod: 'NG', nombre: 'Negro' }],
} as unknown as Maestros

const linea = (sku: string, talla: string, cantidad: number, calidad: 'PRIMERA' | 'SEGUNDA' = 'PRIMERA'): LineaSku =>
  ({ sku, referenciaCod: 'SK', talla, tono: 'NG', calidad, cantidad })

const fila = (sku: string, talla: string, bodega: string, cantidad: number): StockProducto =>
  ({ sku, referenciaCod: 'SK', talla, tono: 'NG', calidad: 'PRIMERA', bodega, cantidad })

describe('lectura de códigos', () => {
  it('arma la prenda desde el SKU (con y sin tono, segunda)', () => {
    expect(prendaDesdeSku('pt-sk-10-ng-2da', maestros)).toEqual({ sku: 'PT-SK-10-NG-2DA', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'SEGUNDA' })
    expect(prendaDesdeSku('PT-SK-08', maestros)?.tono).toBe('')
    expect(prendaDesdeSku('PT-SK-12-NG', maestros)).toBeNull() // talla que no es de la referencia
    expect(prendaDesdeSku('PT-XX-10', maestros)).toBeNull()
  })
  it('resuelve el número del código de barras al SKU', () => {
    const codigos = [{ sku: 'PT-SK-10-NG', codigo: '77000000005', creadoEn: '' }]
    expect(resolverCodigo(' 77000000005 ', codigos, maestros, [])?.sku).toBe('PT-SK-10-NG')
    expect(resolverCodigo('nada', codigos, maestros, [])).toBeNull()
  })
})

describe('líneas con + y −', () => {
  it('suma, crea y quita', () => {
    const p = linea('PT-SK-10-NG', '10', 0)
    let l = sumarLinea([], p, 1)
    l = sumarLinea(l, p, 1)
    expect(l[0].cantidad).toBe(2)
    expect(sumarLinea(l, p, -2)).toEqual([])
    expect(fijarLinea(l, p, 7)[0].cantidad).toBe(7)
    expect(fijarLinea(l, p, 0)).toEqual([])
  })
})

describe('stock por sitio', () => {
  it('agrupa por sitio y calidad', () => {
    const st = [fila('A', '06', 'BODEGA', 5), fila('B', '08', 'BODEGA', 3), fila('A', '06', 'MADRUGON-1', 2)]
    expect(stockDe(st, 'BODEGA').get('A')).toBe(5)
    expect(totalesPorSitio(st).get('BODEGA')).toEqual({ primera: 8, segunda: 0 })
  })
})

describe('recepción de traslados', () => {
  const enviado = [linea('PT-SK-06-NG', '06', 3), linea('PT-SK-08-NG', '08', 2)]
  it('compara contra lo enviado: falta, sobra y lo que no venía', () => {
    const filas = compararRecepcion(enviado, [linea('PT-SK-06-NG', '06', 3), linea('PT-SK-08-NG', '08', 1), linea('PT-SK-10-NG', '10', 1)])
    expect(filas.map((f) => [f.sku, f.estado])).toEqual([
      ['PT-SK-08-NG', 'FALTA'], ['PT-SK-10-NG', 'SOBRA'], ['PT-SK-06-NG', 'COMPLETO'],
    ])
  })
  it('lo que se guarda nunca pasa de lo enviado ni trae SKUs ajenos', () => {
    const r = recibidoParaGuardar(enviado, [linea('PT-SK-06-NG', '06', 5), linea('PT-SK-10-NG', '10', 1)])
    expect(r.map((l) => [l.sku, l.cantidad])).toEqual([['PT-SK-06-NG', 3], ['PT-SK-08-NG', 0]])
  })
  it('código del traslado con el prefijo de la caja', () => {
    expect(codigoTraslado('BD', 4, 7)).toEqual({ consecutivo: 8, codigo: 'BD-T008' })
  })
  it('remisión en palabras con lo que no llegó', () => {
    const t: Traslado = {
      id: 't1', codigo: 'BD-T001', cajaPrefijo: 'BD', consecutivo: 1, fecha: '2026-12-11', origen: 'BODEGA',
      destino: 'MADRUGON-1', lineas: enviado, estado: 'RECIBIDO', recibido: [linea('PT-SK-06-NG', '06', 3), linea('PT-SK-08-NG', '08', 1)],
      enviadoPor: 'Ana', recibidoPor: 'Luis', recibidoEn: '2026-12-11T10:00:00Z', creadoEn: '2026-12-11T08:00:00Z',
    }
    const txt = textoRemisionTraslado(t, maestros)
    expect(txt).toContain('BD-T001')
    expect(txt).toContain('Skinny T06 · Negro x3')
    expect(txt).toContain('Total: 5 prendas')
    expect(txt).toMatch(/No llegaron:\n• Skinny T08 · Negro x1/)
  })
})

describe('kardex de un SKU', () => {
  it('junta ingresos, ventas, devoluciones y traslados con signo', () => {
    const orden = { id: 'o1', referenciaCod: 'SK', codigoSatelite: 'WA001' } as OrdenCorte
    const ingreso = { id: 'i1', ordenCorteId: 'o1', fecha: '2026-12-01', bodega: 'BODEGA', creadoEn: '1',
      lineas: [{ talla: '10', tono: 'NG', cantidad: 10, calidad: 'PRIMERA' }] } as IngresoBodega
    const venta = { id: 'v1', codigo: 'BD-0001', fecha: '2026-12-02', bodega: 'BODEGA', creadoEn: '2',
      lineas: [{ ...linea('PT-SK-10-NG', '10', 2), precio: 0, precioLista: 0 }, { ...linea('PT-SK-10-NG', '10', -1), precio: 0, precioLista: 0, reingresa: true }] } as unknown as Venta
    const anulada = { ...venta, id: 'v2', anulada: { fecha: '', motivo: '', por: '' } } as Venta
    const mov = { ...linea('PT-SK-10-NG', '10', -3), id: 'm1', fecha: '2026-12-03', tipo: 'TRASLADO_SALIDA', bodega: 'BODEGA',
      trasladoId: 't1', registradoPor: '', creadoEn: '3' } as MovimientoProducto
    const t = { id: 't1', codigo: 'BD-T001', destino: 'MADRUGON-1', origen: 'BODEGA' } as Traslado
    const k = kardexSku('PT-SK-10-NG', { ingresos: [ingreso], ordenes: [orden], maestros, ventas: [venta, anulada], movProducto: [mov], traslados: [t] }, 'BODEGA')
    expect(k.map((f) => [f.concepto, f.cantidad])).toEqual([
      ['Ingreso a bodega', 10], ['Venta', -2], ['Devolución', 1], ['Traslado (sale)', -3],
    ])
    expect(k[3].documento).toContain('BD-T001')
  })
})

describe('conteo', () => {
  it('lo no contado queda en 0 y se resumen los ajustes', () => {
    const st = [fila('PT-SK-06-NG', '06', 'BODEGA', 5), fila('PT-SK-08-NG', '08', 'BODEGA', 3), fila('PT-SK-06-NG', '06', 'MADRUGON-1', 9)]
    const lineas = armarLineasConteo('BODEGA', [linea('PT-SK-06-NG', '06', 6), linea('PT-SK-10-NG', '10', 2)], st)
    const por = new Map(lineas.map((l) => [l.sku, [l.sistema, l.contado]]))
    expect(por.get('PT-SK-06-NG')).toEqual([5, 6])
    expect(por.get('PT-SK-08-NG')).toEqual([3, 0])
    expect(por.get('PT-SK-10-NG')).toEqual([0, 2])
    expect(resumenAjuste(lineas)).toEqual({ skus: 3, mas: 3, menos: 3 })
    expect(ordenarDiferencias([...lineas, { ...lineas[0], sku: 'Z', sistema: 1, contado: 1 }]).at(-1)?.sku).toBe('Z')
  })
})
