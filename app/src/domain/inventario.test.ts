import { describe, expect, it } from 'vitest'
import {
  diferenciasTraslado, enTransito, esAviso, lineasConteo, movimientosDeConteo, nuevosCodigosBarras, skuInventario,
  skusDeIngreso, stockProducto, validarConteo, validarRecepcion, validarTraslado,
} from './inventario'
import type { CodigoBarras, IngresoBodega, LineaSku, MovimientoProducto, NuevoConteo, NuevoTraslado, Traslado } from './types'
import { INGRESOS_WA001, ORDEN_WA001, crearOrden, crearVenta, lineaSku, lineaVenta, maestros, maestrosPos } from './fixtures'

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

// ---------- v4: ventas, traslados y conteos ----------

let nMov = 0
const mov = (l: LineaSku, bodega: string, tipo: MovimientoProducto['tipo'], extra: Partial<MovimientoProducto> = {}): MovimientoProducto => ({
  ...l, id: `mov-${++nMov}`, fecha: '2026-12-12', tipo, bodega, registradoPor: 'julian', creadoEn: '2026-12-12T05:00:00-05:00', ...extra,
})
const cantidadDe = (s: ReturnType<typeof stockProducto>, sku: string, bodega: string) =>
  s.find((f) => f.sku === sku && f.bodega === bodega)?.cantidad

describe('stockProducto con ventas y movimientos (v4)', () => {
  const m = maestrosPos()
  const movimientos = [
    mov(lineaSku('PT-SK-10-IN', -10), 'BODEGA', 'TRASLADO_SALIDA', { trasladoId: 'tr-1' }),
    mov(lineaSku('PT-SK-10-IN', 10), 'MADRUGON-1', 'TRASLADO_ENTRADA', { trasladoId: 'tr-1' }),
    mov(lineaSku('CH-CF-S-NG', 4), 'MADRUGON-2', 'INVENTARIO_INICIAL', { conteoId: 'c-1' }),
  ]
  const ventas = [
    crearVenta({ lineas: [lineaVenta('PT-SK-10-IN', 3)] }),
    crearVenta({
      lineas: [
        lineaVenta('PT-SK-10-IN', -1), // vuelve buena
        lineaVenta('PT-SK-08-IN', -1, 'DETAL', { reingresa: false, motivoDevolucion: 'Costura', loteCodigo: 'WA001' }), // con defecto
        lineaVenta('PT-SK-20-NG', 1), // vendida sin stock
      ],
    }),
    crearVenta({ lineas: [lineaVenta('PT-SK-10-IN', 5)], anulada: { fecha: 'x', motivo: 'Error', por: 'julian' } }),
  ]
  const codigos = [cb('CH-CF-S-NG', '77000000123'), cb('PT-SK-10-IN', '77000000777')]

  it('ingresos + traslados − ventas + devoluciones que reingresan; las anuladas no cuentan', () => {
    const s = stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, codigos, ventas, movimientos)
    expect(cantidadDe(s, 'PT-SK-10-IN', 'BODEGA')).toBe(9) // 19 − 10 enviadas
    expect(cantidadDe(s, 'PT-SK-10-IN', 'MADRUGON-1')).toBe(8) // 10 − 3 + 1
    expect(cantidadDe(s, 'PT-SK-08-IN', 'MADRUGON-1')).toBeUndefined() // con defecto: no suma
    expect(cantidadDe(s, 'PT-SK-20-NG', 'MADRUGON-1')).toBe(-1) // se ve en rojo para revisar
    expect(s.find((f) => f.sku === 'CH-CF-S-NG')).toEqual({
      sku: 'CH-CF-S-NG', referenciaCod: 'CF', talla: 'S', tono: 'NG', calidad: 'PRIMERA', bodega: 'MADRUGON-2', cantidad: 4,
      codigoBarras: '77000000123',
    })
    expect(s.find((f) => f.sku === 'PT-SK-10-IN' && f.bodega === 'MADRUGON-1')!.codigoBarras).toBe('77000000777')
    // total: 137 + 4 (conteo) − 3 + 1 − 1 = 138
    expect(s.reduce((t, f) => t + f.cantidad, 0)).toBe(138)
    // orden: referencia (CF antes que SK), y en el mismo SKU la bodega antes que el puesto
    expect(s[0].referenciaCod).toBe('CF')
    expect(s.filter((f) => f.sku === 'PT-SK-10-IN').map((f) => f.bodega)).toEqual(['BODEGA', 'MADRUGON-1'])
  })

  it('sin ventas ni movimientos da lo mismo que antes', () => {
    expect(stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, [], [], [])).toEqual(stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, []))
  })
})

describe('traslados (v4)', () => {
  const m = maestrosPos()
  const stock = stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, [])
  const nuevo = (p: Partial<NuevoTraslado> = {}): NuevoTraslado => ({
    id: 'tr-1', codigo: 'BD-T001', cajaPrefijo: 'BD', consecutivo: 1, fecha: '2026-12-12', origen: 'BODEGA', destino: 'MADRUGON-1',
    lineas: [lineaSku('PT-SK-10-IN', 10), lineaSku('PT-SK-12-MO', 12)], enviadoPor: 'julian', creadoEn: '2026-12-12T04:00:00-05:00', ...p,
  })

  it('traslado normal: sin errores', () => {
    expect(validarTraslado(nuevo(), m, stock)).toEqual([])
  })

  it('más de lo que hay en el origen: solo aviso (no bloquea)', () => {
    const e = validarTraslado(nuevo({ lineas: [lineaSku('PT-SK-12-MC', 15), lineaSku('CH-CF-S-NG', 2)] }), m, stock)
    expect(e).toEqual([
      { campo: 'aviso:PT-SK-12-MC', mensaje: 'En Bodega principal el sistema ve 9 de PT-SK-12-MC y se mandan 15.' },
      { campo: 'aviso:CH-CF-S-NG', mensaje: 'En Bodega principal el sistema ve 0 de CH-CF-S-NG y se mandan 2.' },
    ])
    expect(e.every(esAviso)).toBe(true)
  })

  it('errores: caja, mismo sitio, sitio raro, SKU malo, cantidad, repetido, código', () => {
    const campos = (p: Partial<NuevoTraslado>) => validarTraslado(nuevo(p), m, stock).filter((e) => !esAviso(e)).map((e) => e.campo)
    expect(campos({ cajaPrefijo: 'M9', codigo: 'M9-T001' })).toEqual(['cajaPrefijo'])
    expect(campos({ destino: 'BODEGA' })).toEqual(['destino'])
    expect(campos({ destino: 'CASA' })).toEqual(['destino'])
    expect(campos({ lineas: [{ ...lineaSku('PT-SK-10-IN', 1), sku: 'PT-XX-10-IN' }] })).toEqual(['lineas.0'])
    expect(campos({ lineas: [lineaSku('PT-SK-10-IN', 0)] })).toEqual(['lineas.0'])
    expect(campos({ lineas: [lineaSku('PT-SK-10-IN', 2), lineaSku('PT-SK-10-IN', 3)] })).toEqual(['lineas.1'])
    expect(campos({ lineas: [] })).toEqual(['lineas'])
    expect(campos({ codigo: 'BD-1' })).toEqual(['codigo'])
  })

  const enCamino: Traslado = { ...nuevo(), estado: 'EN_CAMINO' }

  it('enTransito: solo los que van en camino, con sus prendas', () => {
    const recibido: Traslado = { ...enCamino, id: 'tr-0', codigo: 'BD-T000', estado: 'RECIBIDO', recibido: [] }
    expect(enTransito([recibido, enCamino])).toEqual([
      { trasladoId: 'tr-1', codigo: 'BD-T001', origen: 'BODEGA', destino: 'MADRUGON-1', prendas: 22 },
    ])
  })

  it('recepción: no más de lo enviado, solo lo que venía, y no dos veces', () => {
    expect(validarRecepcion(enCamino, [lineaSku('PT-SK-10-IN', 9), lineaSku('PT-SK-12-MO', 12)])).toEqual([])
    expect(validarRecepcion(enCamino, [lineaSku('PT-SK-10-IN', 11)])).toEqual([
      { campo: 'recibido.PT-SK-10-IN', mensaje: 'De PT-SK-10-IN se enviaron 10 y se están recibiendo 11.' },
    ])
    expect(validarRecepcion(enCamino, [lineaSku('PT-SK-10-IN', 6), lineaSku('PT-SK-10-IN', 6)]).map((e) => e.campo)).toEqual(['recibido.PT-SK-10-IN'])
    expect(validarRecepcion(enCamino, [lineaSku('PT-SK-14-IN', 1)]).map((e) => e.campo)).toEqual(['recibido.0'])
    expect(validarRecepcion(enCamino, [lineaSku('PT-SK-10-IN', -1)]).map((e) => e.campo)).toEqual(['recibido.0'])
    expect(validarRecepcion({ ...enCamino, estado: 'RECIBIDO' }, []).map((e) => e.campo)).toEqual(['estado'])
  })

  it('traslado con diferencia: llegan 9 de 10 de la 10 y no llega la 12', () => {
    const t: Traslado = { ...enCamino, estado: 'RECIBIDO', recibido: [lineaSku('PT-SK-10-IN', 9)] }
    expect(diferenciasTraslado(t)).toEqual([lineaSku('PT-SK-10-IN', 1), lineaSku('PT-SK-12-MO', 12)])
    expect(diferenciasTraslado({ ...t, recibido: [lineaSku('PT-SK-10-IN', 10), lineaSku('PT-SK-12-MO', 12)] })).toEqual([])
    expect(diferenciasTraslado(enCamino)).toEqual([])
    // en el stock: sale 22 de bodega, entran 9 al puesto → 13 menos en total (la diferencia no vuelve sola)
    const movs = [
      ...t.lineas.map((l) => mov({ ...l, cantidad: -l.cantidad }, 'BODEGA', 'TRASLADO_SALIDA')),
      ...t.recibido!.map((l) => mov(l, 'MADRUGON-1', 'TRASLADO_ENTRADA')),
    ]
    const s = stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, [], [], movs)
    expect(cantidadDe(s, 'PT-SK-10-IN', 'BODEGA')).toBe(9)
    expect(cantidadDe(s, 'PT-SK-10-IN', 'MADRUGON-1')).toBe(9)
    expect(cantidadDe(s, 'PT-SK-12-MO', 'BODEGA')).toBe(8)
    expect(s.reduce((x, f) => x + f.cantidad, 0)).toBe(137 - 13)
  })
})

describe('conteo físico (v4)', () => {
  const m = maestrosPos()
  const conteo = (bodega: string, lineas: NuevoConteo['lineas'], inicial = false): NuevoConteo => ({
    id: 'conteo-1', bodega, fecha: '2026-12-12', lineas, inicial, registradoPor: 'julian', creadoEn: '2026-12-12T18:00:00-05:00',
  })

  it('conteo inicial de un puesto vacío: carga lo que hay (escaneos repetidos se suman)', () => {
    const contado = [lineaSku('CH-CF-M-NG', 2), lineaSku('CH-CF-S-NG', 3), lineaSku('CH-CF-S-NG', 1), lineaSku('PT-SK-10-NG-2DA', 1)]
    const lineas = lineasConteo('MADRUGON-2', contado, [])
    expect(lineas.map((l) => [l.sku, l.sistema, l.contado])).toEqual([
      ['CH-CF-S-NG', 0, 4], ['CH-CF-M-NG', 0, 2], ['PT-SK-10-NG-2DA', 0, 1],
    ])
    const c = conteo('MADRUGON-2', lineas, true)
    expect(validarConteo(c, m)).toEqual([])
    const movs = movimientosDeConteo(c)
    expect(movs).toHaveLength(3)
    expect(movs[0]).toEqual({
      sku: 'CH-CF-S-NG', referenciaCod: 'CF', talla: 'S', tono: 'NG', calidad: 'PRIMERA', cantidad: 4, fecha: '2026-12-12',
      tipo: 'INVENTARIO_INICIAL', bodega: 'MADRUGON-2', conteoId: 'conteo-1', registradoPor: 'julian',
    })
    const s = stockProducto([], [], m, [], [], movs.map((x, i) => ({ ...x, id: `m${i}`, creadoEn: 'x' })))
    expect(s.reduce((t, f) => t + f.cantidad, 0)).toBe(7)
  })

  it('conteo de la bodega solo del Skinny: lo no contado queda en 0 y los ajustes dejan el stock igual a lo contado', () => {
    const stock = stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, [])
    const otroPuesto = { ...stock[0], bodega: 'MADRUGON-1', cantidad: 99 } // no entra: es de otro sitio
    const contado = [lineaSku('PT-SK-10-IN', 17), lineaSku('PT-SK-08-IN', 10), lineaSku('PT-SK-14-IN', 2)]
    const lineas = lineasConteo('BODEGA', contado, [...stock, otroPuesto], ['SK'])
    expect(lineas).toHaveLength(13) // 12 SKUs del sistema + la 14 que apareció
    expect(lineas.find((l) => l.sku === 'PT-SK-10-IN')).toMatchObject({ sistema: 19, contado: 17 })
    expect(lineas.find((l) => l.sku === 'PT-SK-14-IN')).toMatchObject({ sistema: 0, contado: 2 })
    expect(lineas.find((l) => l.sku === 'PT-SK-12-MC')).toMatchObject({ sistema: 9, contado: 0 })
    expect(lineas.map((l) => l.talla)).toEqual([...lineas.map((l) => l.talla)].sort())

    const c = conteo('BODEGA', lineas)
    const movs = movimientosDeConteo(c)
    expect(movs.every((x) => x.tipo === 'AJUSTE')).toBe(true)
    expect(movs.find((x) => x.sku === 'PT-SK-08-IN')).toBeUndefined() // cuadró
    expect(movs.find((x) => x.sku === 'PT-SK-10-IN')!.cantidad).toBe(-2)
    expect(movs.find((x) => x.sku === 'PT-SK-14-IN')!.cantidad).toBe(2)
    const despues = stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, [], [], movs.map((x, i) => ({ ...x, id: `m${i}`, creadoEn: 'x' })))
    expect(despues.filter((f) => f.bodega === 'BODEGA').map((f) => [f.sku, f.cantidad])).toEqual([
      ['PT-SK-08-IN', 10], ['PT-SK-10-IN', 17], ['PT-SK-14-IN', 2],
    ])
  })

  it('con filtro de referencias, lo de otras referencias del sistema no entra (salvo que se haya contado)', () => {
    const stock = stockProducto(INGRESOS_WA001, [ORDEN_WA001], m, [], [], [mov(lineaSku('CH-CF-S-NG', 3), 'BODEGA', 'AJUSTE')])
    expect(lineasConteo('BODEGA', [], stock, ['CF']).map((l) => l.sku)).toEqual(['CH-CF-S-NG'])
    expect(lineasConteo('BODEGA', [], stock, []).length).toBe(13)
    expect(lineasConteo('BODEGA', [lineaSku('PT-SK-10-IN', 1)], stock, ['CF']).map((l) => [l.sku, l.sistema])).toEqual([
      ['CH-CF-S-NG', 3], ['PT-SK-10-IN', 19],
    ])
  })

  it('validarConteo: sitio, SKU, cantidades y repetidos', () => {
    const l = { ...lineaSku('PT-SK-10-IN', 0), sistema: 19, contado: 17 }
    const campos = (c: NuevoConteo) => validarConteo(c, m).map((e) => e.campo)
    expect(campos(conteo('CASA', [l]))).toEqual(['bodega'])
    expect(campos(conteo('BODEGA', [{ ...l, contado: -1 }]))).toEqual(['lineas.0'])
    expect(campos(conteo('BODEGA', [{ ...l, sku: 'PT-SK-99-IN' }]))).toEqual(['lineas.0'])
    expect(campos(conteo('BODEGA', [l, l]))).toEqual(['lineas.1'])
    expect(campos(conteo('BODEGA', []))).toEqual(['lineas'])
    expect(campos({ ...conteo('BODEGA', [l]), referencias: ['ZZ'] })).toEqual(['referencias'])
  })
})
