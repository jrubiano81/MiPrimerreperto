// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { maestrosPos } from '../../domain/fixtures'
import { CarritoLista } from './CarritoLista'
import type { ItemCarrito } from './carrito'

/** Dic 2026: sin rebajas. La vendedora ve el precio pero no lo puede cambiar; el administrador sí. */
afterEach(cleanup)

const lleva: ItemCarrito = { sku: 'PT-SK-10-NG', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'PRIMERA', cantidad: 2, precioLista: 104990, precio: 104990 }
const devuelve: ItemCarrito = { ...lleva, sku: 'PT-SK-12-NG', talla: '12', cantidad: -1, precio: 42000, reingresa: true }
const nada = () => {}
const pintar = (puede: boolean) => render(
  <CarritoLista items={[lleva, devuelve]} maestros={maestrosPos()} stock={new Map()} bodega="MADRUGON-1"
    puedeCambiarPrecio={puede} onCantidad={nada} onQuitar={nada} onEditar={nada} />,
)

describe('precio en el carrito', () => {
  it('vendedora: lo que lleva tiene precio fijo; la devolución se puede ajustar al precio que pagó', () => {
    pintar(false)
    expect(screen.getByLabelText(/^Precio .*10/).tagName).toBe('DIV')
    expect(screen.getByLabelText(/^Precio .*12/).tagName).toBe('INPUT')
  })
  it('administrador: puede cambiar el precio', () => {
    pintar(true)
    expect(screen.getByLabelText(/^Precio .*10/).tagName).toBe('INPUT')
  })
})
