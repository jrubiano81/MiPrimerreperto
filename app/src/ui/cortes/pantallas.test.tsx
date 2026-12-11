// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { getRepo } from '../../data'
import { LocalRepo } from '../../data/localRepo'
import { useDatos } from '../hooks'
import ConsumoTela from './ConsumoTela'
import Cortes from '../pages/Cortes'
import ImprimirOrden from '../pages/ImprimirOrden'
import Maestros from '../pages/Maestros'
import NuevaOrden from '../pages/NuevaOrden'
import Referencias from '../pages/Referencias'

/** Pantallas de cortes con los datos de ejemplo: que carguen sin errores y muestren lo nuevo. */

let ordenId = ''

beforeAll(async () => {
  localStorage.clear()
  localStorage.setItem('df-usuario', 'Prueba')
  const repo = (await getRepo()) as LocalRepo
  expect(await repo.cargarEjemplo()).toEqual([])
  const ordenes = await repo.listarOrdenesCorte()
  ordenId = ordenes.find((o) => o.consumoTela?.length && o.estado !== 'ANULADO')!.id
})

afterEach(cleanup)

const en = (ruta: string, patron: string, el: React.ReactNode) =>
  render(<MemoryRouter initialEntries={[ruta]}><Routes><Route path={patron} element={el} /></Routes></MemoryRouter>)

function Envoltura() {
  const { datos } = useDatos()
  const o = datos?.ordenes.find((x) => x.id === ordenId)
  return datos && o ? <ConsumoTela orden={o} datos={datos} /> : <p>Cargando…</p>
}

describe('pantallas de cortes', () => {
  it('lista de órdenes', async () => {
    en('/cortes', '/cortes', <Cortes />)
    await waitFor(() => expect(screen.getAllByText(/WA00\d/).length).toBeGreaterThan(0))
  })

  it('nueva orden', async () => {
    en('/cortes/nueva', '/cortes/nueva', <NuevaOrden />)
    await waitFor(() => expect(screen.getByText('Nueva orden de corte')).toBeTruthy())
    expect(screen.getByText(/Curva: piezas por talla/)).toBeTruthy()
    const [selRef] = screen.getAllByRole('combobox')
    fireEvent.change(selRef, { target: { value: 'SK' } })
    // Skinny sugiere una sola tela (Velvet): queda elegida y se ven sus datos de bodega.
    await waitFor(() => expect(screen.getByText('Ancho promedio real')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Piezas talla 06'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('Piezas talla 12'), { target: { value: '30' } })
    await waitFor(() => expect(screen.getByText('Cremallera azul 12 cm')).toBeTruthy())
    expect(screen.getByText('Cremallera azul 15 cm')).toBeTruthy()
    expect(screen.getByText(/Tela estimada para 40 piezas/)).toBeTruthy()
    // Mucho más de lo que hay: avisa en rojo pero deja seguir.
    fireEvent.change(screen.getByLabelText('Piezas talla 14'), { target: { value: '5000' } })
    await waitFor(() => expect(screen.getByText(/Falta stock de/)).toBeTruthy())
  })

  it('editor de referencia con vista previa', async () => {
    en('/referencias', '/referencias', <Referencias />)
    await waitFor(() => expect(screen.getByText('Skinny')).toBeTruthy())
    fireEvent.click(screen.getAllByText('Editar')[0])
    await waitFor(() => expect(screen.getByText(/Para una orden de/)).toBeTruthy())
    expect(screen.getByText(/cremalleras azul 12 cm/)).toBeTruthy()
  })

  it('imprimir orden con rollos e insumos', async () => {
    en(`/cortes/${ordenId}/imprimir`, '/cortes/:id/imprimir', <ImprimirOrden />)
    await waitFor(() => expect(screen.getByText('Rollos usados')).toBeTruthy())
    expect(screen.getByText(/Insumos que se entregan al satélite/)).toBeTruthy()
    expect(screen.getAllByText(/Cremallera azul/).length).toBeGreaterThan(0)
  })

  it('referencias con ficha', async () => {
    en('/referencias', '/referencias', <Referencias />)
    await waitFor(() => expect(screen.getByText('Skinny')).toBeTruthy())
    expect(screen.getAllByText(/Cremallera azul 12 cm × 1 · tallas 06, 08, 10 · telas azules/).length).toBeGreaterThan(0)
  })

  it('maestros', async () => {
    en('/maestros', '/maestros', <Maestros />)
    await waitFor(() => expect(screen.getByText('Insumos')).toBeTruthy())
  })

  it('tela usada del lote', async () => {
    en('/', '/', <Envoltura />)
    await waitFor(() => expect(screen.getByText('Cambiar rollos usados')).toBeTruthy())
    expect(screen.getAllByText(/^R\d{4}$/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('Cambiar rollos usados'))
    const campos = await screen.findAllByLabelText(/Metros del rollo/)
    fireEvent.change(campos[0], { target: { value: '999' } })
    await waitFor(() => expect(screen.getAllByText(/El rollo R\d{4} quedaría con -/).length).toBeGreaterThan(0))
    fireEvent.click(screen.getByText('Revisar y guardar'))
    await waitFor(() => expect(screen.getByText(/Vas a DESCONTAR/)).toBeTruthy())
  })
})
