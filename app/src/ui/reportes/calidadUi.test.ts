import { describe, expect, it } from 'vitest'
import type { BalanceLote, InspeccionCalidad, OrdenCorte, Remision } from '../../domain/types'
import { calidadPorTerceroUi } from './calidadUi'

const orden = (id: string, extra: Partial<OrdenCorte> = {}) => ({ id, estado: 'EN_CALIDAD', ...extra }) as OrdenCorte
const envio = (ordenCorteId: string, terceroId: string, arreglo = false) =>
  ({ id: `${ordenCorteId}-${terceroId}-${arreglo}`, ordenCorteId, terceroId, tipo: 'ENVIO', proceso: 'CONFECCION', fecha: '2026-12-01', lineas: [], arreglo }) as unknown as Remision

describe('calidadPorTerceroUi', () => {
  const ordenes = [orden('o1'), orden('o2', { anulada: { fecha: '2026-12-02', motivo: 'error', por: 'x' }, estado: 'ANULADO' })]
  const remisiones = [envio('o1', 'sat'), envio('o1', 'tin'), envio('o2', 'sat')]
  const inspecciones = [
    {
      id: 'i1', ordenCorteId: 'o1', fecha: '2026-12-05', motivos: {},
      lineas: [{ talla: '10', tono: 'NG', revisado: 100, primera: 90, segunda: 2, arreglo: 5, baja: 3 }],
      destinos: [
        { tipo: 'ARREGLO', terceroId: 'sat', proceso: 'CONFECCION', lineas: [{ talla: '10', tono: 'NG', cantidad: 5 }] },
        { tipo: 'BAJA', terceroId: 'tin', proceso: 'TINTORERIA', lineas: [{ talla: '10', tono: 'NG', cantidad: 3 }] },
      ],
    },
    // Vieja, sin destinos: va al responsable. Fuera del rango en la segunda prueba.
    { id: 'i2', ordenCorteId: 'o1', fecha: '2026-11-01', motivos: {}, responsableId: 'sat',
      lineas: [{ talla: '12', tono: 'NG', revisado: 50, primera: 48, segunda: 0, arreglo: 2, baja: 0 }] },
    // De orden anulada: no cuenta.
    { id: 'i3', ordenCorteId: 'o2', fecha: '2026-12-05', motivos: {}, responsableId: 'sat',
      lineas: [{ talla: '12', tono: 'NG', revisado: 10, primera: 0, segunda: 0, arreglo: 10, baja: 0 }] },
  ] as unknown as InspeccionCalidad[]
  const balances = new Map<string, BalanceLote>([
    ['o1', { arreglos: [{ terceroId: 'sat', proceso: 'CONFECCION', enviado: 5, recibido: 1, faltante: 0, enPoder: 4, atrasado: true }] } as unknown as BalanceLote],
  ])

  it('suma arreglos y bajas por destino, revisadas por lote y en arreglo de hoy', () => {
    const m = calidadPorTerceroUi(ordenes, remisiones, inspecciones, balances)
    const sat = m.get('sat')!
    expect(sat).toMatchObject({ revisadas: 150, arreglos: 7, bajas: 0, enArreglo: 4, arreglosAtrasados: 1 })
    expect(sat.porcentajeArreglo).toBe(4.7)
    expect(m.get('tin')).toMatchObject({ revisadas: 150, arreglos: 0, bajas: 3, porcentajeBaja: 2 })
  })

  it('filtra por la fecha de calidad (lo de hoy no depende de las fechas)', () => {
    const m = calidadPorTerceroUi(ordenes, remisiones, inspecciones, balances, { desde: '2026-12-01', hasta: '2026-12-31' })
    expect(m.get('sat')).toMatchObject({ revisadas: 100, arreglos: 5, porcentajeArreglo: 5, enArreglo: 4 })
  })
})
