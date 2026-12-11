import { describe, expect, it } from 'vitest'
import { nuevosCodigosBarras, skuInventario, skusDeIngreso, stockProducto } from './inventario'
import type { CodigoBarras, IngresoBodega } from './types'
import { INGRESOS_WA001, ORDEN_WA001, crearOrden, maestros } from './fixtures'

const AHORA = '2026-12-11T10:00:00-05:00'
const cb = (sku: string, codigo: string): CodigoBarras => ({ sku, codigo, creadoEn: '2026-07-01T00:00:00-05:00' })

describe('skuInventario', () => {
  it('primera sin sufijo, segunda con -2DA', () => {
    expect(skuInventario('PT', 'SK', '10', 'NG', 'PRIMERA')).toBe('PT-SK-10-NG')
    expect(skuInventario('PT', 'SK', '10', 'NG', 'SEGUNDA')).toBe('PT-SK-10-NG-2DA')
    expect(skuInventario('CH', 'CF', 'XL', 'FA2', 'PRIMERA')).toBe('CH-CF-XL-FA2')
  })
  it('sin tono (lote que no pasó por tintorería) no deja guion colgando', () => {
    expect(skuInventario('PT', 'SK', '10', '', 'PRIMERA')).toBe('PT-SK-10')
    expect(skuInventario('PT', 'SK', '10', '', 'SEGUNDA')).toBe('PT-SK-10-2DA')
  })
})

describe('skusDeIngreso', () => {
  it('WA001: un SKU por talla + tono + calidad, sin repetir, en el orden del ingreso', () => {
    const ing: IngresoBodega = {
      ...INGRESOS_WA001[0],
      lineas: [...INGRESOS_WA001[0].lineas, { talla: '08', tono: 'IN', cantidad: 2, calidad: 'PRIMERA' }, { talla: '14', tono: 'IN', cantidad: 0, calidad: 'PRIMERA' }],
    }
    expect(skusDeIngreso(ing, ORDEN_WA001, maestros())).toEqual([
      'PT-SK-08-IN', 'PT-SK-08-MO', 'PT-SK-10-IN', 'PT-SK-10-IN-2DA', 'PT-SK-10-MO', 'PT-SK-12-IN', 'PT-SK-12-MO',
      'PT-SK-10-ME', 'PT-SK-10-MC', 'PT-SK-12-ME', 'PT-SK-12-ME-2DA', 'PT-SK-12-MC',
    ])
  })
  it('usa la categoría de la referencia (falda → FA)', () => {
    const o = crearOrden({ referenciaCod: 'FL' })
    const ing: IngresoBodega = { ...INGRESOS_WA001[0], ordenCorteId: o.id, lineas: [{ talla: '06', tono: 'IN', cantidad: 1, calidad: 'PRIMERA' }] }
    expect(skusDeIngreso(ing, o, maestros())).toEqual(['FA-FL-06-IN'])
  })
})

describe('nuevosCodigosBarras', () => {
  const catalogo = [cb('PT-BC-06-NG', '77000000001'), cb('PT-SK-10-NG', '77000001056'), cb('PT-SK-08-NG', '77000000500')]

  it('los nuevos siguen después del mayor del catálogo: 77000001056 → 77000001057', () => {
    expect(nuevosCodigosBarras(['PT-SK-10-NG-2DA', 'PT-SK-10-HI'], catalogo, AHORA)).toEqual([
      { sku: 'PT-SK-10-NG-2DA', codigo: '77000001057', creadoEn: AHORA },
      { sku: 'PT-SK-10-HI', codigo: '77000001058', creadoEn: AHORA },
    ])
  })

  it('no repite SKUs ni toca los que ya tienen código; la segunda lleva su propio código', () => {
    const r = nuevosCodigosBarras(['PT-SK-10-NG', 'PT-SK-12-NG', 'PT-SK-12-NG', 'PT-SK-10-NG-2DA'], catalogo, AHORA)
    expect(r.map((c) => [c.sku, c.codigo])).toEqual([
      ['PT-SK-12-NG', '77000001057'],
      ['PT-SK-10-NG-2DA', '77000001058'],
    ])
    expect(nuevosCodigosBarras(['PT-SK-10-NG'], catalogo, AHORA)).toEqual([])
  })

  it('sin catálogo empieza en 77000000001; ignora códigos no numéricos', () => {
    expect(nuevosCodigosBarras(['PT-SK-10-NG'], [], AHORA)[0].codigo).toBe('77000000001')
    expect(nuevosCodigosBarras(['PT-SK-10-NG'], [cb('X', 'ABC99999999999')], AHORA)[0].codigo).toBe('77000000001')
  })
})

describe('stockProducto', () => {
  it('WA001: una fila por SKU y bodega, con su código de barras', () => {
    const codigos = [cb('PT-SK-10-IN', '77000000777'), cb('PT-SK-10-IN-2DA', '77000001057')]
    const s = stockProducto(INGRESOS_WA001, [ORDEN_WA001], maestros(), codigos)
    expect(s).toHaveLength(12)
    expect(s.reduce((t, f) => t + f.cantidad, 0)).toBe(137)
    expect(s.slice(0, 2).map((f) => f.sku)).toEqual(['PT-SK-08-IN', 'PT-SK-08-MO'])
    expect(s.find((f) => f.sku === 'PT-SK-10-IN')).toEqual({
      sku: 'PT-SK-10-IN', referenciaCod: 'SK', talla: '10', tono: 'IN', calidad: 'PRIMERA', bodega: 'BODEGA', cantidad: 19,
      codigoBarras: '77000000777',
    })
    expect(s.find((f) => f.sku === 'PT-SK-10-IN-2DA')).toMatchObject({ calidad: 'SEGUNDA', cantidad: 1, codigoBarras: '77000001057' })
    expect(s.find((f) => f.sku === 'PT-SK-12-MC')!.codigoBarras).toBeUndefined()
  })

  it('suma varios ingresos y separa por bodega; sin filas en 0; ignora órdenes desconocidas', () => {
    const extra: IngresoBodega[] = [
      { ...INGRESOS_WA001[0], id: 'ing-2', bodega: 'MADRUGON-1', lineas: [{ talla: '08', tono: 'IN', cantidad: 4, calidad: 'PRIMERA' }, { talla: '14', tono: 'IN', cantidad: 0, calidad: 'PRIMERA' }] },
      { ...INGRESOS_WA001[0], id: 'ing-3', lineas: [{ talla: '08', tono: 'IN', cantidad: 5, calidad: 'PRIMERA' }] },
      { ...INGRESOS_WA001[0], id: 'ing-4', ordenCorteId: 'no-existe', lineas: [{ talla: '08', tono: 'IN', cantidad: 99, calidad: 'PRIMERA' }] },
    ]
    const s = stockProducto([...INGRESOS_WA001, ...extra], [ORDEN_WA001], maestros(), [])
    expect(s.filter((f) => f.sku === 'PT-SK-08-IN').map((f) => [f.bodega, f.cantidad])).toEqual([
      ['BODEGA', 15],
      ['MADRUGON-1', 4],
    ])
    expect(s.some((f) => f.talla === '14')).toBe(false)
    expect(s.reduce((t, f) => t + f.cantidad, 0)).toBe(137 + 9)
  })

  it('ordena por referencia y talla del catálogo (08 antes que 10, 10 antes que 12)', () => {
    const s = stockProducto(INGRESOS_WA001, [ORDEN_WA001], maestros(), [])
    const tallas = s.map((f) => f.talla)
    expect(tallas).toEqual([...tallas].sort())
    // dentro de la talla, la primera antes que la segunda del mismo tono
    const t10 = s.filter((f) => f.talla === '10' && f.tono === 'IN').map((f) => f.calidad)
    expect(t10).toEqual(['PRIMERA', 'SEGUNDA'])
  })
})
