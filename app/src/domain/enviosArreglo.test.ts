import { describe, expect, it } from 'vitest'
import { enviosDeArreglo } from './enviosArreglo'
import { ID, INSPECCIONES_400, REMISIONES_400 } from './fixtures'
import type { InspeccionCalidad } from './types'

/** Inspección de prueba. El MISMO caso está en supabase/pruebas/pruebas_arreglos.sql (registrar_inspeccion). */
const inspeccion = (destinos: InspeccionCalidad['destinos']): InspeccionCalidad => ({
  id: 'insp-1', ordenCorteId: 'orden-1', fecha: '2026-12-29', revisadoPor: '  Julián  ', creadoEn: '2026-12-29T10:00:00Z',
  lineas: [], motivos: {}, destinos,
})

describe('enviosDeArreglo', () => {
  it('el mismo caso que la prueba SQL: un ENVIO por destino ARREGLO, en orden, regreso a 5 días aunque cambie el año', () => {
    const r = enviosDeArreglo(inspeccion([
      { tipo: 'ARREGLO', terceroId: ID.WIG, proceso: 'CONFECCION', motivo: 'BOTON', lineas: [{ talla: '06', tono: 'MO', cantidad: 2 }, { talla: '08', tono: 'MO', cantidad: 0 }] },
      { tipo: 'BAJA', terceroId: ID.WIG, proceso: 'CONFECCION', motivo: 'MANCHA', lineas: [{ talla: '06', tono: 'MO', cantidad: 4 }] },
      { tipo: 'ARREGLO', terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', lineas: [{ talla: '08', tono: 'MO', cantidad: 1 }] },
    ]))
    expect(r).toEqual([
      {
        ordenCorteId: 'orden-1', tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-12-29',
        fechaEstimadaRegreso: '2027-01-03', lineas: [{ talla: '06', tono: 'MO', cantidad: 2 }], arreglo: true, inspeccionId: 'insp-1',
        observaciones: 'Arreglo por botón (2 prendas) devuelto por calidad.', registradoPor: 'Julián',
      },
      {
        ordenCorteId: 'orden-1', tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-12-29',
        fechaEstimadaRegreso: '2027-01-03', lineas: [{ talla: '08', tono: 'MO', cantidad: 1 }], arreglo: true, inspeccionId: 'insp-1',
        observaciones: 'Arreglo (1 prenda) devuelto por calidad.', registradoPor: 'Julián',
      },
    ])
  })

  it('destino sin prendas no crea remisión; tono vacío no se escribe; sin destinos no hay nada', () => {
    const r = enviosDeArreglo(inspeccion([
      { tipo: 'ARREGLO', terceroId: ID.WA, proceso: 'CONFECCION', motivo: 'COSTURA', lineas: [{ talla: '10', tono: 'ME', cantidad: 0 }] },
      { tipo: 'ARREGLO', terceroId: ID.WIG, proceso: 'CONFECCION', motivo: 'OTRO', lineas: [{ talla: '08', tono: '', cantidad: 3 }] },
    ]))
    expect(r.map((x) => [x.terceroId, x.lineas, x.observaciones])).toEqual([
      [ID.WIG, [{ talla: '08', cantidad: 3 }], 'Arreglo por otro motivo (3 prendas) devuelto por calidad.'],
    ])
    expect(enviosDeArreglo(inspeccion(undefined))).toEqual([])
  })

  it('los días de arreglo se pueden pasar', () => {
    const [r] = enviosDeArreglo(inspeccion([{ tipo: 'ARREGLO', terceroId: ID.WA, proceso: 'CONFECCION', lineas: [{ talla: '10', tono: 'ME', cantidad: 1 }] }]), 8)
    expect(r.fechaEstimadaRegreso).toBe('2027-01-06')
  })

  it('arma los mismos envíos que trae el caso de 400 (los que creó el Repo)', () => {
    const r = enviosDeArreglo(INSPECCIONES_400[0])
    const esperadas = REMISIONES_400.filter((x) => x.inspeccionId === 'cal400-1')
    expect(r.map((x) => [x.proceso, x.terceroId, x.fecha, x.fechaEstimadaRegreso, x.lineas])).toEqual(
      esperadas.map((x) => [x.proceso, x.terceroId, x.fecha, x.fechaEstimadaRegreso, x.lineas]),
    )
  })
})
