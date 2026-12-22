// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { getRepo } from '../../data'
import { LocalRepo } from '../../data/localRepo'
import Caja from '../pages/Caja'
import Clientes from '../pages/Clientes'
import Vender from '../pages/Vender'
import Ventas from '../pages/Ventas'

/** Pantallas del punto de venta con los datos de ejemplo y el LocalRepo de verdad. */

let repo: LocalRepo
const codigoDe = new Map<string, string>()

beforeAll(async () => {
  localStorage.clear()
  localStorage.setItem('df-usuario', 'Prueba')
  repo = (await getRepo()) as LocalRepo
  expect(await repo.cargarEjemplo()).toEqual([])
  localStorage.setItem('df-caja', 'M1')
  for (const c of await repo.listarCodigosBarras()) codigoDe.set(c.sku, c.codigo)
})

afterEach(cleanup)

const en = (ruta: string, patron: string, el: React.ReactNode) =>
  render(<MemoryRouter initialEntries={[ruta]}><Routes><Route path={patron} element={el} /></Routes></MemoryRouter>)

async function escanear(codigo: string) {
  const input = await screen.findByLabelText(/Escanee/)
  fireEvent.change(input, { target: { value: codigo } })
  fireEvent.keyDown(input, { key: 'Enter' })
}

describe('vender', () => {
  it('5 prendas pasan a precio por mayor, cobro mixto y guarda la venta', async () => {
    const antes = (await repo.listarVentas()).length
    en('/vender', '/vender', <Vender />)
    const tallas = ['06', '08', '10', '12', '14']
    for (const t of tallas.slice(0, 4)) await escanear(codigoDe.get(`PT-SK-${t}-NG`)!)
    await waitFor(() => expect(screen.getByLabelText('Tipo de precio').textContent).toMatch(/Detal · falta 1 prenda/))
    expect(screen.getByLabelText('Total').textContent).toMatch(/419\.960/)
    await escanear(codigoDe.get('PT-SK-14-NG')!)
    await waitFor(() => expect(screen.getByLabelText('Tipo de precio').textContent).toMatch(/Precio por mayor: 5 prendas/))
    expect(screen.getByLabelText('Total').textContent).toMatch(/210\.000/)
    // Una más de la misma talla se agrupa (+) y se puede quitar (−).
    await escanear(codigoDe.get('PT-SK-14-NG')!)
    await waitFor(() => expect(screen.getByLabelText('Cantidad Skinny 14 Negro').textContent).toBe('2'))
    fireEvent.click(screen.getByLabelText('Menos Skinny 14 Negro'))
    await waitFor(() => expect(screen.getByLabelText('Total').textContent).toMatch(/210\.000/))

    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))
    await screen.findByText('Total a cobrar')
    // Pago mixto: baja el efectivo a 100.000 y el resto por Nequi.
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '100000' } })
    expect(screen.getByText(/Falta asignar/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Nequi' }))
    const valores = screen.getAllByLabelText('Valor') as HTMLInputElement[]
    expect(valores[1].value).toMatch(/110\.000/)
    fireEvent.change(screen.getByLabelText(/Recibido/), { target: { value: '150000' } })
    expect(screen.getByText('Vueltas').parentElement!.textContent).toMatch(/50\.000/)
    // Crédito deshabilitado sin cliente.
    expect((screen.getByRole('button', { name: 'Crédito' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /^Cobrar/ }))
    expect(await screen.findByText(/Vas a cobrar .*210\.000 · 5 prendas/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'SÍ, COBRAR' }))
    await screen.findByText('Venta guardada')
    expect(screen.getByText(/^M1-\d{4}$/)).toBeTruthy()
    expect(screen.getByText('Mandar recibo por WhatsApp')).toBeTruthy()

    const ventas = await repo.listarVentas()
    expect(ventas).toHaveLength(antes + 1)
    const v = ventas.find((x) => x.vendedor === 'Prueba' && x.total === 210000)!
    expect(v.tipoPrecio).toBe('MAYOR')
    expect(v.pagos).toEqual([{ medio: 'EFECTIVO', valor: 100000 }, { medio: 'NEQUI', valor: 110000 }])
    expect(v.efectivoRecibido).toBe(150000)
    expect(v.lineas).toHaveLength(5)
    expect(Number(localStorage.getItem('df-contador-M1-ventas'))).toBe(v.consecutivo)
  })

  it('cambio de una venta: devuelve una prenda buena y se lleva otra', async () => {
    const v = (await repo.listarVentas()).find((x) => x.vendedor === 'Prueba')!
    en(`/vender?cambio=${v.id}`, '/vender', <Vender />)
    await screen.findByText('Venta original')
    fireEvent.click(screen.getByRole('button', { name: /Skinny 10 Negro/ }))
    await screen.findByText('Lo que devuelve')
    fireEvent.click(screen.getByRole('button', { name: /Escaneo lo que SE LLEVA/ }))
    await escanear(codigoDe.get('PT-SK-12-NG')!)
    // La venta fue por mayor: cambiar la talla no lo pasa a precio detal, así que no paga diferencia.
    await waitFor(() => expect(screen.getByLabelText('Total').textContent).toMatch(/^\$\s*0$/))
    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Guardar cambio/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'SÍ, GUARDAR' }))
    await screen.findByText('Venta guardada')
    const cambio = (await repo.listarVentas()).find((x) => x.ventaOrigenId === v.id)!
    expect(cambio.lineas.map((l) => [l.sku, l.cantidad, l.precio, l.reingresa])).toEqual([
      ['PT-SK-12-NG', 1, 42000, undefined],
      ['PT-SK-10-NG', -1, 42000, true],
    ])
  })
})

describe('otras pantallas', () => {
  it('ventas del día con la venta nueva', async () => {
    en('/ventas', '/ventas', <Ventas />)
    await screen.findByText('Ventas', { selector: 'h1' })
    await waitFor(() => expect(screen.getAllByText(/^M1-\d{4}$/).length).toBeGreaterThan(0))
  })

  it('caja con cuadre', async () => {
    en('/caja', '/caja', <Caja />)
    await screen.findByText('Caja M1')
    expect(await screen.findByText('Efectivo que debe haber')).toBeTruthy()
    expect(screen.getAllByText('Cuadre').length).toBeGreaterThan(0)
    const cierreAntes = (await repo.listarCierresCaja({ cajaPrefijo: 'M1' })).length
    // Gasto con confirmación.
    fireEvent.change(screen.getByLabelText('Concepto'), { target: { value: 'Almuerzo' } })
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '12000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar gasto' }))
    expect(await screen.findByText(/Vas a sacar .*12\.000 de la caja para Almuerzo/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'SÍ, GUARDAR' }))
    await screen.findByText('Almuerzo')
    // Cierre: lo contado contra lo esperado.
    const esperado = Number(screen.getByText('Efectivo que debe haber').nextElementSibling!.textContent!.replace(/\D/g, ''))
    fireEvent.change(screen.getByLabelText('Efectivo contado'), { target: { value: String(esperado + 2000) } })
    expect(screen.getByRole('status').textContent).toMatch(/Sobran \$\s?2\.000/)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    fireEvent.click(await screen.findByRole('button', { name: 'SÍ, CERRAR CAJA' }))
    await screen.findByText('Caja cerrada')
    expect(screen.getByText('Mandar cierre por WhatsApp')).toBeTruthy()
    const cierres = await repo.listarCierresCaja({ cajaPrefijo: 'M1' })
    expect(cierres).toHaveLength(cierreAntes + 1)
    expect(cierres.find((c) => c.cerradoPor === 'Prueba')!.diferencia).toBe(2000)
  })

  it('clientes y cartera', async () => {
    en('/clientes', '/clientes', <Clientes />)
    await screen.findByText(/Variedades Sofía/)
    fireEvent.click(screen.getByRole('tab', { name: 'Cartera' }))
    await screen.findByText('Nos deben')
  })
})
