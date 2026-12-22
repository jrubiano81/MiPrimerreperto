import { describe, expect, it } from 'vitest'
import { maestros } from '../../domain/fixtures'
import type { Maestros, Venta } from '../../domain/types'
import {
  agregar, cambiarCantidad, carritoVacio, claveItem, conOrigen, cuenta, editar, lineasVenta, regla, segundasSinPrecio,
  setMayorManual, total, type Prenda,
} from './carrito'
import { billetesSugeridos, faltaPorPagar, pagosIniciales, pagosVenta, puedeFiar, vueltas } from './pagos'
import { recordatorioTexto, textoDiferencia } from './textos'

const m: Maestros = maestros()
const sk = (talla: string, tono = 'NG', calidad: 'PRIMERA' | 'SEGUNDA' = 'PRIMERA'): Prenda => ({
  sku: `PT-SK-${talla}-${tono}${calidad === 'SEGUNDA' ? '-2DA' : ''}`, referenciaCod: 'SK', talla, tono, calidad,
})
const cf = (talla: string): Prenda => ({ sku: `CH-CF-${talla}-NG`, referenciaCod: 'CF', talla, tono: 'NG', calidad: 'PRIMERA' })

describe('carrito', () => {
  it('agrupa por SKU y cobra detal hasta 4 prendas', () => {
    let c = carritoVacio()
    c = agregar(c, sk('10'), m)
    c = agregar(c, sk('10'), m)
    c = agregar(c, sk('12'), m)
    expect(c.items).toHaveLength(2)
    expect(c.items[0].cantidad).toBe(2)
    expect(c.tipo).toBe('DETAL')
    expect(c.items[0].precio).toBe(104990)
    expect(regla(c.items, m).faltan).toBe(2)
  })

  it('al llegar a 5 prendas pasa a mayor y recalcula; las rebajas se pierden con aviso', () => {
    let c = carritoVacio()
    for (const t of ['06', '08', '10', '12']) c = agregar(c, sk(t), m)
    c = editar(c, claveItem(c.items[0]), { precio: 90000 })
    c = agregar(c, sk('14'), m)
    expect(c.tipo).toBe('MAYOR')
    expect(c.items.every((i) => i.precio === 42000 && i.precioLista === 42000)).toBe(true)
    expect(c.aviso).toMatch(/rebajas/)
    expect(total(c.items)).toBe(5 * 42000)
    // Si quita una, vuelve a detal.
    c = cambiarCantidad(c, claveItem(c.items[4]), -1, m)
    expect(c.tipo).toBe('DETAL')
    expect(c.items[0].precio).toBe(104990)
  })

  it('una curva completa (S-M-L-XL) es precio por mayor aunque sean 4', () => {
    let c = carritoVacio()
    for (const t of ['S', 'M', 'L', 'XL']) c = agregar(c, cf(t), m)
    expect(c.tipo).toBe('MAYOR')
    expect(regla(c.items, m).motivo).toMatch(/Curva completa/)
  })

  it('cambio de talla de una venta por mayor: queda a $0, no a precio detal', () => {
    const origen = { tipoPrecio: 'MAYOR', lineas: [{ ...sk('10'), cantidad: 5, precioLista: 42000, precio: 42000 }] } as unknown as Venta
    let c = conOrigen(carritoVacio(), origen, m)
    c = agregar(c, sk('10'), m, -1, 42000)
    c = agregar(c, sk('12'), m)
    expect(total(c.items)).toBe(0)
    c = agregar(c, sk('12'), m) // se lleva más de lo que devuelve: ya es una venta normal
    expect(c.tipo).toBe('DETAL')
  })

  it('devolución sin recibo: entra a precio por mayor aunque la venta vaya al detal', () => {
    const c = agregar(carritoVacio(), sk('10'), m, -1)
    expect(c.items[0]).toMatchObject({ cantidad: -1, precioLista: 42000, precio: 42000 })
    expect(total(agregar(c, sk('12'), m).items)).toBe(104990 - 42000)
  })

  it('devolución de quien debe: primero se descuenta de la cuenta', () => {
    expect(pagosVenta(pagosIniciales(-100000, 60000), -100000)).toEqual([{ medio: 'CREDITO', valor: -60000 }, { medio: 'EFECTIVO', valor: -40000 }])
    expect(pagosVenta(pagosIniciales(-100000, 0), -100000)).toEqual([{ medio: 'EFECTIVO', valor: -100000 }])
    expect(pagosVenta(pagosIniciales(100000, 60000), 100000)).toEqual([{ medio: 'EFECTIVO', valor: 100000 }])
  })

  it('mayor a mano', () => {
    let c = agregar(carritoVacio(), sk('10'), m)
    c = setMayorManual(c, true, m)
    expect(c.tipo).toBe('MAYOR')
    expect(c.items[0].precio).toBe(42000)
    c = setMayorManual(c, false, m)
    expect(c.items[0].precio).toBe(104990)
  })

  it('segunda sin precio de segunda se cobra a precio por mayor y avisa', () => {
    const c = agregar(carritoVacio(), sk('10', 'NG', 'SEGUNDA'), m)
    expect(c.items[0].precio).toBe(42000)
    expect(segundasSinPrecio(c.items, m)).toEqual(['Skinny'])
  })

  it('devolución con el precio que pagó, en negativo y aparte', () => {
    let c = agregar(carritoVacio(), sk('10'), m, -1, 42000)
    c = agregar(c, sk('12'), m)
    expect(c.items).toHaveLength(2)
    expect(total(c.items)).toBe(104990 - 42000)
    expect(cuenta(c.items)).toMatchObject({ lleva: 1, devuelve: 1 })
    c = editar(c, claveItem(c.items[0]), { reingresa: false, loteCodigo: 'wa001', motivoDevolucion: 'Costura' })
    const lineas = lineasVenta(c.items)
    expect(lineas[0].cantidad).toBe(1)
    expect(lineas[1]).toMatchObject({ cantidad: -1, reingresa: false, loteCodigo: 'WA001', motivoDevolucion: 'Costura' })
  })
})

describe('pagos', () => {
  it('mixto, vueltas y signo en devolución', () => {
    const p = [{ medio: 'EFECTIVO' as const, valor: 100000, referencia: '' }, { medio: 'NEQUI' as const, valor: 110000, referencia: ' 4521 ' }]
    expect(faltaPorPagar(210000, p)).toBe(0)
    expect(vueltas(150000, p)).toBe(50000)
    expect(pagosVenta(p, 210000)).toEqual([{ medio: 'EFECTIVO', valor: 100000 }, { medio: 'NEQUI', valor: 110000, referencia: '4521' }])
    expect(pagosVenta([{ medio: 'EFECTIVO', valor: 20000, referencia: '' }], -20000)).toEqual([{ medio: 'EFECTIVO', valor: -20000 }])
    expect(billetesSugeridos(84000)).toEqual([84000, 90000, 100000])
  })

  it('crédito solo con cliente autorizado y dentro del cupo', () => {
    const cli = { id: 'c', nombre: 'Andrea', tipo: 'MAYORISTA' as const, activo: true, creadoEn: '', credito: { cupo: 500000, plazoDias: 15 } }
    expect(puedeFiar(undefined, undefined, 1000).ok).toBe(false)
    expect(puedeFiar({ ...cli, credito: undefined }, undefined, 1000).motivo).toMatch(/no tiene crédito/)
    expect(puedeFiar(cli, undefined, 400000).ok).toBe(true)
    const saldo = { clienteId: 'c', cupo: 500000, debe: 300000, disponible: 200000, vencido: 0, diasMora: 0, pendientes: [] }
    expect(puedeFiar(cli, saldo, 250000).motivo).toMatch(/Se pasa del cupo/)
  })
})

describe('textos', () => {
  it('diferencia del cierre y recordatorio', () => {
    expect(textoDiferencia(2000)).toMatch(/^Sobran \$\s?2\.000$/)
    expect(textoDiferencia(-15000)).toMatch(/^Faltan \$\s?15\.000$/)
    const cli = { id: 'c', nombre: 'ANDREA pérez', tipo: 'MAYORISTA' as const, activo: true, creadoEn: '' }
    const t = recordatorioTexto(cli, {
      clienteId: 'c', cupo: 1, debe: 120000, disponible: 0, vencido: 50000, diasMora: 4,
      pendientes: [{ ventaId: 'v', codigo: 'M1-0003', fecha: '2026-11-20', vence: '2026-12-05', valor: 120000, saldo: 120000 }],
    })
    expect(t).toMatch(/^Hola Andrea/)
    expect(t).toMatch(/M1-0003/)
    expect(t).toMatch(/vencidos/)
  })
})
