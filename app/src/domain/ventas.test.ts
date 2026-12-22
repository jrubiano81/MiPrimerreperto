import { describe, expect, it } from 'vitest'
import {
  linkWhatsapp, masVendidos, parseSku, pesos, precioLista, reciboTexto, reglaPrecioMayor, revisarDevolucion, siguienteCodigoTraslado,
  siguienteCodigoVenta, totalVenta, validarVenta, ventasPorDia,
} from './ventas'
import { saldosCartera } from './cartera'
import type { NuevaVenta, SaldoCliente } from './types'
import { CLIENTES, crearVenta, lineaVenta, maestrosPos, pagos } from './fixtures'

const m = maestrosPos()
const ref = (cod: string) => m.referencias.find((r) => r.cod === cod)!
const DORA = CLIENTES[0]
const PEDRO = CLIENTES[1]
const MARTA = CLIENTES[2]
const TALLAS_SK = ['06', '08', '10', '12', '14', '16', '18', '20']

const campos = (v: NuevaVenta) => validarVenta(v, m).map((e) => e.campo)

describe('pesos', () => {
  it('formato colombiano con punto de miles', () => {
    expect(pesos(84000)).toBe('$84.000')
    expect(pesos(104990)).toBe('$104.990')
    expect(pesos(1250000)).toBe('$1.250.000')
    expect(pesos(0)).toBe('$0')
    expect(pesos(-42000)).toBe('-$42.000')
  })
})

describe('parseSku', () => {
  it('primera con tono, segunda y sin tono', () => {
    expect(parseSku('PT-SK-10-NG', m)).toEqual({ sku: 'PT-SK-10-NG', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'PRIMERA' })
    expect(parseSku('PT-SK-10-NG-2DA', m)).toEqual({ sku: 'PT-SK-10-NG-2DA', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'SEGUNDA' })
    expect(parseSku('PT-SK-10', m)).toEqual({ sku: 'PT-SK-10', referenciaCod: 'SK', talla: '10', tono: '', calidad: 'PRIMERA' })
    expect(parseSku('PT-SK-10-2DA', m)).toMatchObject({ tono: '', calidad: 'SEGUNDA' })
    expect(parseSku('CH-CF-XL-FA2', m)).toMatchObject({ referenciaCod: 'CF', talla: 'XL', tono: 'FA2' })
  })
  it('acepta minúsculas y espacios (lector o digitado)', () => {
    expect(parseSku(' pt-sk-10-ng ', m)?.sku).toBe('PT-SK-10-NG')
  })
  it('null si la referencia, la categoría o la talla no cuadran', () => {
    expect(parseSku('PT-ZZ-10-NG', m)).toBeNull()
    expect(parseSku('FA-SK-10-NG', m)).toBeNull() // Skinny es PT
    expect(parseSku('PT-SK-22-NG', m)).toBeNull()
    expect(parseSku('CH-CF-10', m)).toBeNull()
    expect(parseSku('PT-SK', m)).toBeNull()
    expect(parseSku('PT--10', m)).toBeNull()
    expect(parseSku('', m)).toBeNull()
  })
})

describe('precioLista', () => {
  it('Skinny: $42.000 mayor, $104.990 detal, segunda $30.000 para los dos', () => {
    expect(precioLista(ref('SK'), 'PRIMERA', 'MAYOR')).toBe(42000)
    expect(precioLista(ref('SK'), 'PRIMERA', 'DETAL')).toBe(104990)
    expect(precioLista(ref('SK'), 'SEGUNDA', 'MAYOR')).toBe(30000)
    expect(precioLista(ref('SK'), 'SEGUNDA', 'DETAL')).toBe(30000)
  })
  it('sin precio de segunda → precio por mayor', () => {
    expect(precioLista(ref('CF'), 'SEGUNDA', 'DETAL')).toBe(39000)
    expect(precioLista(ref('CF'), 'PRIMERA', 'DETAL')).toBe(109990)
  })
})

describe('reglaPrecioMayor', () => {
  const l = (referenciaCod: string, talla: string, cantidad: number) => ({ referenciaCod, talla, cantidad })

  it('4 prendas sueltas → detal, falta 1', () => {
    expect(reglaPrecioMayor([l('SK', '10', 2), l('SK', '12', 1), l('AC', '08', 1)], m)).toEqual({
      mayor: false, motivo: 'Falta 1 prenda para precio por mayor', faltan: 1,
    })
  })
  it('5 prendas → mayor (cuenta primera y segunda, cualquier referencia)', () => {
    expect(reglaPrecioMayor([l('SK', '10', 3), l('FC', '08', 2)], m)).toEqual({ mayor: true, motivo: '5 prendas', faltan: 0 })
  })
  it('Chaqueta Flecos S-M-L-XL: 4 prendas pero curva completa → mayor', () => {
    const r = reglaPrecioMayor(['S', 'M', 'L', 'XL'].map((t) => l('CF', t, 1)), m)
    expect(r).toEqual({ mayor: true, motivo: 'Curva completa de Chaqueta Flecos (S-M-L-XL)', faltan: 0 })
  })
  it('Chaqueta sin la XL → detal', () => {
    expect(reglaPrecioMayor(['S', 'M', 'L'].map((t) => l('CF', t, 1)), m)).toMatchObject({ mayor: false, faltan: 2, motivo: 'Faltan 2 prendas para precio por mayor' })
  })
  it('la curva no se arma con dos referencias distintas', () => {
    expect(reglaPrecioMayor([l('CF', 'S', 1), l('CF', 'M', 1), l('CP', 'L', 1), l('CP', 'XL', 1)], m).mayor).toBe(false)
  })
  it('lo que devuelve (negativo) no cuenta', () => {
    const r = reglaPrecioMayor([l('SK', '10', 4), l('SK', '12', -3)], m)
    expect(r).toMatchObject({ mayor: false, faltan: 1 })
  })
  it('curva completa de Skinny = 8 prendas → mayor', () => {
    expect(reglaPrecioMayor(TALLAS_SK.map((t) => l('SK', t, 1)), m)).toMatchObject({ mayor: true, motivo: '8 prendas' })
  })
  it('sin nada faltan 5', () => {
    expect(reglaPrecioMayor([], m)).toMatchObject({ mayor: false, faltan: 5 })
  })
})

describe('totalVenta', () => {
  it('suma con signo', () => {
    expect(totalVenta([{ cantidad: 2, precio: 42000 }, { cantidad: -1, precio: 42000 }])).toBe(42000)
    expect(totalVenta([])).toBe(0)
  })
})

describe('validarVenta', () => {
  it('vendedora (sinCambiarPrecio): precio de lista pasa; rebaja y mayor a mano no', () => {
    const op = { sinCambiarPrecio: true }
    const bien = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 2)] })
    expect(validarVenta(bien, m, undefined, undefined, op)).toEqual([])
    const rebajada = crearVenta({ lineas: [{ ...lineaVenta('PT-SK-10-NG', 2), precio: 95000 }] })
    expect(rebajada.total).toBe(190000)
    expect(validarVenta(rebajada, m)).toEqual([])
    expect(validarVenta(rebajada, m, undefined, undefined, op).map((e) => e.mensaje).join()).toMatch(/solo un administrador lo cambia/)
    const manual = crearVenta({ tipoPrecio: 'MAYOR', mayorManual: true, lineas: [lineaVenta('PT-SK-10-NG', 2, 'MAYOR')] })
    expect(validarVenta(manual, m)).toEqual([])
    expect(validarVenta(manual, m, undefined, undefined, op).map((e) => e.campo)).toEqual(['tipoPrecio'])
    // La devolución va al precio que pagó (no se revisa contra la lista).
    const cambio = crearVenta({ lineas: [{ ...lineaVenta('PT-SK-10-NG', -1), precio: 42000, reingresa: true }, lineaVenta('PT-SK-12-NG', 1)] })
    expect(validarVenta(cambio, m, undefined, undefined, op)).toEqual([])
  })

  it('venta al detal de 2 Skinny en efectivo: sin errores', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 2)] })
    expect(v.total).toBe(209980)
    expect(validarVenta(v, m)).toEqual([])
  })

  it('curva de Skinny a precio por mayor: 8 × $42.000 = $336.000', () => {
    const v = crearVenta({ tipoPrecio: 'MAYOR', lineas: TALLAS_SK.map((t) => lineaVenta(`PT-SK-${t}-IN`, 1, 'MAYOR')) })
    expect(v.total).toBe(336000)
    expect(validarVenta(v, m)).toEqual([])
  })

  it('Chaqueta Flecos curva (4 prendas) a mayor: 4 × $39.000 = $156.000', () => {
    const v = crearVenta({ tipoPrecio: 'MAYOR', lineas: ['S', 'M', 'L', 'XL'].map((t) => lineaVenta(`CH-CF-${t}-NG`, 1, 'MAYOR')) })
    expect(v.total).toBe(156000)
    expect(validarVenta(v, m)).toEqual([])
  })

  it('4 prendas sueltas a mayor sin marcar a mano → error; con mayorManual pasa', () => {
    const lineas = [lineaVenta('PT-SK-10-NG', 2, 'MAYOR'), lineaVenta('PT-SK-12-NG', 2, 'MAYOR')]
    const v = crearVenta({ tipoPrecio: 'MAYOR', lineas })
    const e = validarVenta(v, m)
    expect(e.map((x) => x.campo)).toEqual(['tipoPrecio'])
    expect(e[0].mensaje).toContain('falta 1 prenda')
    expect(validarVenta({ ...v, mayorManual: true }, m)).toEqual([])
  })

  it('venta mixta efectivo + Nequi que cuadra; y lo que falta por pagar', () => {
    const lineas = [lineaVenta('PT-SK-10-NG', 2, 'MAYOR', { precio: 42000 })]
    const v = crearVenta({ tipoPrecio: 'MAYOR', mayorManual: true, lineas, pagos: pagos(['EFECTIVO', 50000], ['NEQUI', 34000]) })
    expect(v.total).toBe(84000)
    expect(validarVenta(v, m)).toEqual([])
    const corta = { ...v, pagos: pagos(['EFECTIVO', 50000], ['NEQUI', 22000]) }
    expect(validarVenta(corta, m)).toEqual([{ campo: 'pagos', mensaje: 'Faltan $12.000 por pagar.' }])
    const larga = { ...v, pagos: pagos(['EFECTIVO', 100000]) }
    expect(validarVenta(larga, m)[0].mensaje).toContain('$16.000 de más')
  })

  it('efectivo recibido menor que el pago en efectivo → error', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 1)], efectivoRecibido: 100000 })
    expect(campos(v)).toEqual(['efectivoRecibido'])
    expect(validarVenta({ ...v, efectivoRecibido: 110000 }, m)).toEqual([])
  })

  it('cambio de talla: devuelve una 10 y lleva una 12 → total $0, sin pagos', () => {
    const v = crearVenta({
      lineas: [lineaVenta('PT-SK-10-NG', -1, 'DETAL', { motivoDevolucion: 'Talla' }), lineaVenta('PT-SK-12-NG', 1)],
    })
    expect(v.total).toBe(0)
    expect(v.pagos).toEqual([])
    expect(validarVenta(v, m)).toEqual([])
  })

  it('devolución en plata: total negativo con pago negativo', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', -1, 'DETAL', { reingresa: false, motivoDevolucion: 'Costura', loteCodigo: 'WA001' })] })
    expect(v.total).toBe(-104990)
    expect(v.pagos).toEqual([{ medio: 'EFECTIVO', valor: -104990 }])
    expect(validarVenta(v, m)).toEqual([])
    expect(validarVenta({ ...v, pagos: pagos(['EFECTIVO', -100000]) }, m)[0].mensaje).toBe('Faltan $4.990 por devolverle al cliente.')
  })

  describe('contra la venta original', () => {
    const origen = { ...crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 3, 'MAYOR'), lineaVenta('PT-SK-12-NG', 2, 'MAYOR')], tipoPrecio: 'MAYOR' }), id: 'ori' }
    const dev = (n: number, precio = 42000, sku = 'PT-SK-10-NG') => ({ ...lineaVenta(sku, -n, 'MAYOR'), precio, precioLista: precio, reingresa: true })
    const errs = (lineas: Parameters<typeof crearVenta>[0], ventas: Parameters<typeof revisarDevolucion>[2] = []) =>
      validarVenta(crearVenta({ ventaOrigenId: 'ori', ...lineas }), m, undefined, undefined, { sinCambiarPrecio: true, origen, ventas }).map((e) => e.mensaje).join(' ')

    it('no deja devolver de más, ni dos veces, ni lo que no llevó, ni por más de lo que pagó', () => {
      expect(errs({ lineas: [dev(3)] })).toBe('')
      expect(errs({ lineas: [dev(4)] })).toMatch(/solo se pueden devolver 3/)
      const antes = { ...crearVenta({ lineas: [dev(3)] }), id: 'd1', ventaOrigenId: 'ori' }
      expect(errs({ lineas: [dev(1)] }, [antes])).toMatch(/ya se devolvió/)
      expect(errs({ lineas: [dev(1)] }, [{ ...antes, anulada: { fecha: 'x', motivo: 'x', por: 'x' } }])).toBe('')
      expect(errs({ lineas: [dev(1, 42000, 'PT-SK-14-NG')] })).toMatch(/no venía en la venta/)
      expect(errs({ lineas: [dev(1, 104990)] })).toMatch(/máximo a lo que pagó: \$42\.000/)
      expect(revisarDevolucion([dev(1)], { ...origen, anulada: { fecha: 'x', motivo: 'x', por: 'x' } }, [])[0]).toMatch(/anulada/)
    })

    it('cambiar una talla de una venta por mayor sigue a precio por mayor, sin permiso del admin', () => {
      const cambio = { tipoPrecio: 'MAYOR' as const, lineas: [dev(1), lineaVenta('PT-SK-12-NG', 1, 'MAYOR')] }
      expect(errs(cambio)).toBe('')
      expect(errs({ ...cambio, lineas: [dev(1), lineaVenta('PT-SK-12-NG', 2, 'MAYOR')] })).toMatch(/no llega a precio por mayor/)
      expect(validarVenta(crearVenta(cambio), m).map((e) => e.campo)).toContain('tipoPrecio') // sin la venta original no se sabe
    })
  })

  it('sin la venta original: máximo a precio por mayor, salvo el administrador', () => {
    const v = (precio: number) => crearVenta({ lineas: [{ ...lineaVenta('PT-SK-10-NG', -1, 'DETAL'), precio, precioLista: precio, reingresa: true }] })
    expect(validarVenta(v(42000), m, undefined, undefined, { sinCambiarPrecio: true })).toEqual([])
    expect(validarVenta(v(104990), m, undefined, undefined, { sinCambiarPrecio: true })[0].mensaje).toMatch(/precio por mayor \(\$42\.000\)/)
    expect(validarVenta(v(104990), m)).toEqual([])
  })

  it('devolución sin decir si reingresa → error', () => {
    const l = lineaVenta('PT-SK-10-NG', -1)
    delete l.reingresa
    expect(campos(crearVenta({ lineas: [l] }))).toEqual(['lineas.0'])
  })

  it('caja, bodega, código, fecha, vendedor y líneas', () => {
    const base = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 1)], consecutivo: 7 })
    expect(base.codigo).toBe('M1-0007')
    expect(validarVenta(base, m)).toEqual([])
    expect(campos({ ...base, cajaPrefijo: 'ZZ' })).toContain('cajaPrefijo')
    expect(campos({ ...base, cajaPrefijo: 'M9', codigo: 'M9-0007' })).toEqual(['cajaPrefijo'])
    expect(campos({ ...base, bodega: 'BODEGA' })).toEqual(['bodega'])
    expect(campos({ ...base, codigo: 'M1-7' })).toEqual(['codigo'])
    expect(campos({ ...base, fecha: '2026-13-01' })).toEqual(['fecha'])
    expect(campos({ ...base, vendedor: ' ' })).toEqual(['vendedor'])
    expect(campos({ ...base, lineas: [], total: 0, pagos: [] })).toEqual(['lineas'])
  })

  it('líneas: SKU inexistente, cantidad 0 o decimal, precio negativo; total que no cuadra; pago en 0', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 1)] })
    expect(campos({ ...v, lineas: [{ ...v.lineas[0], sku: 'PT-ZZ-10-NG' }] })).toEqual(['lineas.0'])
    expect(campos({ ...v, lineas: [{ ...v.lineas[0], tono: 'IN' }] })).toEqual(['lineas.0'])
    expect(campos({ ...v, lineas: [{ ...v.lineas[0], cantidad: 0 }], total: 0, pagos: [] })).toEqual(['lineas.0'])
    expect(campos({ ...v, lineas: [{ ...v.lineas[0], cantidad: 1.5 }] })).toContain('lineas.0')
    expect(campos({ ...v, lineas: [{ ...v.lineas[0], precio: -1 }] })).toContain('lineas.0')
    expect(campos({ ...v, total: 100000 })).toEqual(['total'])
    expect(campos({ ...v, pagos: [...v.pagos, { medio: 'NEQUI', valor: 0 }] })).toEqual(['pagos.1'])
    // subir el precio sí se puede
    const caro = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', 1, 'DETAL', { precio: 110000 })] })
    expect(validarVenta(caro, m)).toEqual([])
  })

  describe('crédito', () => {
    const fiar = (valor: number, extra: Partial<NuevaVenta> = {}) =>
      crearVenta({
        clienteId: DORA.id, tipoPrecio: 'MAYOR',
        lineas: [lineaVenta('PT-SK-10-NG', 5, 'MAYOR')], // $210.000
        pagos: pagos(['EFECTIVO', 210000 - valor], ['CREDITO', valor]),
        ...extra,
      })
    const saldo = (debe: number): SaldoCliente => ({ clienteId: DORA.id, cupo: 500000, debe, disponible: 500000 - debe, vencido: 0, diasMora: 0, pendientes: [] })

    it('dentro del cupo pasa', () => {
      expect(validarVenta(fiar(200000), m, DORA, saldo(300000))).toEqual([])
      expect(validarVenta(fiar(210000, { pagos: pagos(['CREDITO', 210000]) }), m, DORA, saldo(0))).toEqual([])
    })
    it('se pasa del cupo', () => {
      expect(validarVenta(fiar(210000, { pagos: pagos(['CREDITO', 210000]) }), m, DORA, saldo(300000))).toEqual([
        { campo: 'pagos', mensaje: 'Se pasa del cupo: debe $300.000 y el cupo es $500.000. Se le pueden fiar hasta $200.000.' },
      ])
      expect(validarVenta(fiar(10000), m, DORA, saldo(520000))[0].mensaje).toContain('No le queda cupo')
    })
    it('cliente sin crédito, inactivo o sin cliente', () => {
      expect(validarVenta(fiar(10000, { clienteId: PEDRO.id }), m, PEDRO)).toEqual([{ campo: 'pagos', mensaje: 'Este cliente no tiene crédito autorizado.' }])
      expect(validarVenta(fiar(10000, { clienteId: MARTA.id }), m, MARTA)[0].campo).toBe('clienteId')
      expect(validarVenta(fiar(10000, { clienteId: undefined }), m)[0].mensaje).toBe('Para fiar hay que escoger el cliente.')
      expect(validarVenta(fiar(10000), m, PEDRO).map((e) => e.campo)).toContain('clienteId')
    })
    it('devolución que se descuenta de la cuenta (crédito negativo) no pide cupo', () => {
      const v = crearVenta({ clienteId: DORA.id, lineas: [lineaVenta('PT-SK-10-NG', -1, 'MAYOR')], pagos: pagos(['CREDITO', -42000]) })
      expect(validarVenta(v, m, { ...DORA, credito: undefined }, saldo(600000))).toEqual([])
    })
  })
})

describe('consecutivos de caja', () => {
  it('ventas: el mayor entre el celular y lo guardado + 1', () => {
    expect(siguienteCodigoVenta({ prefijo: 'M1' }, 0, 0)).toEqual({ consecutivo: 1, codigo: 'M1-0001' })
    expect(siguienteCodigoVenta({ prefijo: 'M1' }, 14, 9)).toEqual({ consecutivo: 15, codigo: 'M1-0015' })
    expect(siguienteCodigoVenta({ prefijo: 'M1' }, 3, 41)).toEqual({ consecutivo: 42, codigo: 'M1-0042' })
    expect(siguienteCodigoVenta({ prefijo: 'M2' }, 9999, 0)).toEqual({ consecutivo: 10000, codigo: 'M2-10000' })
  })
  it('traslados: BD-T001', () => {
    expect(siguienteCodigoTraslado({ prefijo: 'BD' }, 0, 0)).toEqual({ consecutivo: 1, codigo: 'BD-T001' })
    expect(siguienteCodigoTraslado({ prefijo: 'BD' }, 999, 12)).toEqual({ consecutivo: 1000, codigo: 'BD-T1000' })
  })
})

describe('reciboTexto', () => {
  it('venta mixta con vueltas: nombres y tonos de maestros, plata en formato colombiano', () => {
    const v = crearVenta({
      codigo: 'M1-0015', tipoPrecio: 'MAYOR',
      lineas: [lineaVenta('PT-SK-10-NG', 2, 'MAYOR'), lineaVenta('PT-SK-12-NG-2DA', 1, 'MAYOR'), lineaVenta('CH-CF-M-IN', 2, 'MAYOR')],
      pagos: pagos(['EFECTIVO', 100000], ['NEQUI', 92000]), efectivoRecibido: 120000,
    })
    expect(v.total).toBe(84000 + 30000 + 78000)
    const t = reciboTexto(v, m, PEDRO)
    expect(t).toBe([
      '*DF Jeans*',
      'Recibo M1-0015 · 12/12/2026',
      'Cliente: Pedro Ruiz',
      '',
      'Skinny talla 10 Negro x2 — $84.000',
      'Skinny talla 12 Negro (segunda) x1 — $30.000',
      'Chaqueta Flecos talla M Industrial x2 — $78.000',
      '',
      '5 prendas a precio por mayor',
      '*Total: $192.000*',
      'Pagó: Efectivo $100.000, Nequi $92.000',
      'Recibimos $120.000 en efectivo, sus vueltas: $20.000',
      '',
      '¡Gracias por su compra!',
    ].join('\n'))
  })

  it('cambio: lleva y devuelve aparte', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', -1), lineaVenta('PT-SK-12-NG', 1)] })
    const t = reciboTexto(v, m)
    expect(t).toContain('Lleva:\nSkinny talla 12 Negro x1 — $104.990')
    expect(t).toContain('Devuelve:\nSkinny talla 10 Negro x1 — $104.990')
    expect(t).toContain('*Total: $0*')
    expect(t).not.toContain('Cliente:')
  })

  it('devolución en plata', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10-NG', -1)] })
    const t = reciboTexto(v, m)
    expect(t).toContain('*Le devolvimos: $104.990*')
    expect(t).toContain('Se le devolvió $104.990 por Efectivo')
  })

  it('a crédito: lo fiado y lo que debe ahora', () => {
    const v = crearVenta({
      clienteId: DORA.id, tipoPrecio: 'MAYOR', fecha: '2026-12-12',
      lineas: [lineaVenta('PT-SK-10-NG', 5, 'MAYOR')], pagos: pagos(['EFECTIVO', 60000], ['CREDITO', 150000]),
    })
    const [saldo] = saldosCartera([DORA], [v], [], '2026-12-12')
    const t = reciboTexto(v, m, DORA, saldo)
    expect(t).toContain('Pagó: Efectivo $60.000, Fiado $150.000')
    expect(t).toContain('Quedó fiado: $150.000')
    expect(t).toContain('Su saldo pendiente con nosotros: $150.000 (lo más viejo vence el 11/01/2027)')
  })

  it('un solo medio y venta anulada', () => {
    const v = crearVenta({ lineas: [lineaVenta('PT-SK-10', 1)], pagos: pagos(['DAVIPLATA', 104990]), anulada: { fecha: '2026-12-12T09:00:00-05:00', motivo: 'Error', por: 'julian' } })
    const t = reciboTexto(v, m)
    expect(t).toContain('Skinny talla 10 x1 — $104.990')
    expect(t).toContain('Pagó con Daviplata')
    expect(t).toContain('anulada')
  })
})

describe('linkWhatsapp', () => {
  it('con teléfono va directo al chat; sin teléfono deja escoger contacto', () => {
    expect(linkWhatsapp('Hola $1.000', '300 123 4567')).toBe('https://wa.me/573001234567?text=Hola%20%241.000')
    expect(linkWhatsapp('Hola', '573001234567')).toBe('https://wa.me/573001234567?text=Hola')
    expect(linkWhatsapp('Hola')).toBe('https://wa.me/?text=Hola')
    expect(linkWhatsapp('Hola', '12345')).toBe('https://wa.me/?text=Hola')
  })
})

describe('reportes de ventas', () => {
  const ventas = [
    crearVenta({ fecha: '2026-12-11', lineas: [lineaVenta('PT-SK-10-NG', 2)], pagos: pagos(['EFECTIVO', 100000], ['NEQUI', 109980]) }),
    crearVenta({ fecha: '2026-12-12', lineas: [lineaVenta('PT-SK-10-NG', 1), lineaVenta('PT-SK-12-IN', 1)] }),
    crearVenta({ fecha: '2026-12-12', cajaPrefijo: 'M2', lineas: [lineaVenta('CH-CF-S-NG', 3)] }),
    crearVenta({ fecha: '2026-12-12', lineas: [lineaVenta('PT-SK-10-NG', -1), lineaVenta('PT-SK-14-NG', 1)] }),
    crearVenta({ fecha: '2026-12-12', lineas: [lineaVenta('PT-SK-16-NG', 9)], anulada: { fecha: 'x', motivo: 'Error', por: 'julian' } }),
    crearVenta({ fecha: '2026-12-01', lineas: [lineaVenta('PT-SK-18-NG', 1)] }),
  ]

  it('ventasPorDia: por fecha (desc) y sitio, sin anuladas ni fuera de rango', () => {
    const r = ventasPorDia(ventas, '2026-12-10', '2026-12-12')
    expect(r).toEqual([
      { fecha: '2026-12-12', bodega: 'MADRUGON-1', ventas: 2, prendas: 2, valor: 209980, porMedio: { EFECTIVO: 209980 } },
      { fecha: '2026-12-12', bodega: 'MADRUGON-2', ventas: 1, prendas: 3, valor: 329970, porMedio: { EFECTIVO: 329970 } },
      { fecha: '2026-12-11', bodega: 'MADRUGON-1', ventas: 1, prendas: 2, valor: 209980, porMedio: { EFECTIVO: 100000, NEQUI: 109980 } },
    ])
  })

  it('masVendidos por referencia, SKU, talla y tono (netos)', () => {
    expect(masVendidos(ventas, '2026-12-10', '2026-12-12', 'REFERENCIA')).toEqual([
      { clave: 'SK', referenciaCod: 'SK', prendas: 4, valor: 4 * 104990 },
      { clave: 'CF', referenciaCod: 'CF', prendas: 3, valor: 329970 },
    ])
    const porSku = masVendidos(ventas, '2026-12-10', '2026-12-12', 'SKU')
    expect(porSku[0]).toEqual({ clave: 'CH-CF-S-NG', referenciaCod: 'CF', prendas: 3, valor: 329970 })
    expect(porSku.find((f) => f.clave === 'PT-SK-10-NG')!.prendas).toBe(2) // 2 + 1 − 1
    expect(masVendidos(ventas, '2026-12-10', '2026-12-12', 'TALLA').map((f) => [f.clave, f.prendas])).toEqual([
      ['S', 3], ['10', 2], ['12', 1], ['14', 1],
    ])
    expect(masVendidos(ventas, '2026-12-10', '2026-12-12', 'TONO')).toEqual([
      { clave: 'NG', prendas: 6, valor: 3 * 104990 + 329970 },
      { clave: 'IN', prendas: 1, valor: 104990 },
    ])
  })
})
