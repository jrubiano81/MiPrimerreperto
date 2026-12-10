import { describe, expect, it } from 'vitest'
import { cortesPorSatelite, reporteTintoreria } from './reportes'
import type { OrdenCorte, Remision } from './types'
import {
  ID, INGRESOS_WA001, INSPECCIONES_WA001, ORDEN_WA001, crearOrden, crearRemision, lineas, maestros, remisionesWA001,
} from './fixtures'

const HOY = '2026-12-10'

/** Escenario: WA001 terminado, WIG001 en confección (atrasado) y WA002 anulada. */
function escenario() {
  const m = maestros()
  m.terceros.push({ id: 'sat-viejo', tipo: 'SATELITE', nombre: 'Satélite viejo', prefijo: 'SV', tarifas: {}, activo: false })
  const wig001 = crearOrden({
    id: 'orden-wig001', sateliteId: ID.WIG, consecutivoSatelite: 1, codigoSatelite: 'WIG001', fecha: '2026-11-04',
    referenciaCod: 'AC', curva: { INDIGO: { '10': 30 }, NEGRO: { '12': 20 } },
  })
  const wa002 = crearOrden({
    id: 'orden-wa002', sateliteId: ID.WA, consecutivoSatelite: 2, codigoSatelite: 'WA002', fecha: '2026-11-05',
    curva: { INDIGO: { '10': 99 } }, anulada: { fecha: '2026-11-05T10:00:00-05:00', motivo: 'Reasignada', por: 'julian' },
  })
  const ordenes: OrdenCorte[] = [ORDEN_WA001, wig001, wa002]
  const remisiones: Remision[] = [
    ...remisionesWA001(),
    crearRemision({
      ordenCorteId: wig001.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WIG, fecha: '2026-11-05',
      lineas: lineas(['10', 'INDIGO', 30], ['12', 'NEGRO', 20]),
    }),
    crearRemision({
      ordenCorteId: wa002.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-05',
      lineas: lineas(['10', 'INDIGO', 99]),
    }),
  ]
  return { m, ordenes, remisiones }
}

describe('cortesPorSatelite', () => {
  it('una fila por satélite activo, con los números de cada uno', () => {
    const { m, ordenes, remisiones } = escenario()
    const filas = cortesPorSatelite(ordenes, remisiones, INSPECCIONES_WA001, INGRESOS_WA001, m, HOY)
    expect(filas.map((f) => f.prefijo)).toEqual(['WA', 'WIG', 'WIM', 'JSQ'])
    expect(filas[0]).toEqual({
      sateliteId: ID.WA, nombre: 'Wilkin Abuanza', prefijo: 'WA', ordenes: 1, unidadesCortadas: 140, enPoder: 0,
      recibidas: 137, faltantes: 3, segundas: 2, porcentajeSegunda: 1.5, diasPromedio: 15, atrasadas: 0,
    })
    // WIG: enviado el 5 nov sin fecha de regreso: 35 días > 30 estimados → atrasada
    expect(filas[1]).toMatchObject({
      sateliteId: ID.WIG, ordenes: 1, unidadesCortadas: 50, enPoder: 50, recibidas: 0, faltantes: 0,
      segundas: 0, porcentajeSegunda: 0, diasPromedio: null, atrasadas: 1,
    })
    expect(filas[2]).toMatchObject({ prefijo: 'WIM', ordenes: 0, unidadesCortadas: 0, enPoder: 0, diasPromedio: null, atrasadas: 0 })
  })

  it('a los 30 días todavía no está atrasada', () => {
    const { m, ordenes, remisiones } = escenario()
    const filas = cortesPorSatelite(ordenes, remisiones, [], [], m, '2026-12-05')
    expect(filas.find((f) => f.prefijo === 'WIG')!.atrasadas).toBe(0)
  })

  it('filtra por fecha de la orden', () => {
    const { m, ordenes, remisiones } = escenario()
    const filas = cortesPorSatelite(ordenes, remisiones, INSPECCIONES_WA001, INGRESOS_WA001, m, HOY, { desde: '2026-11-03' })
    expect(filas.find((f) => f.prefijo === 'WA')).toMatchObject({ ordenes: 0, unidadesCortadas: 0, recibidas: 0, segundas: 0 })
    expect(filas.find((f) => f.prefijo === 'WIG')!.ordenes).toBe(1)
    const hasta = cortesPorSatelite(ordenes, remisiones, [], [], m, HOY, { hasta: '2026-11-03' })
    expect(hasta.find((f) => f.prefijo === 'WIG')!.ordenes).toBe(0)
    expect(hasta.find((f) => f.prefijo === 'WA')!.ordenes).toBe(1)
  })

  it('la garra que hace un satélite en un lote ajeno cuenta en su poder', () => {
    const m = maestros()
    const o = crearOrden({ sateliteId: ID.WA, curva: { NEGRO: { '12': 10 } }, ruta: ['CONFECCION', 'TINTORERIA', 'GARRA'] })
    const rs = [
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-02', lineas: lineas(['12', 'NEGRO', 10]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10', lineas: lineas(['12', 'NEGRO', 10]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-11', lineas: lineas(['12', 'NEGRO', 10, 'NG']) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-15', lineas: lineas(['12', 'NEGRO', 10, 'NG']) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'GARRA', terceroId: ID.WIM, fecha: '2026-11-16', lineas: lineas(['12', 'NEGRO', 10, 'NG']) }),
    ]
    const filas = cortesPorSatelite([o], rs, [], [], m, '2026-11-17')
    expect(filas.find((f) => f.prefijo === 'WIM')).toMatchObject({ ordenes: 0, enPoder: 10 })
    expect(filas.find((f) => f.prefijo === 'WA')).toMatchObject({ ordenes: 1, enPoder: 0, recibidas: 10, diasPromedio: 8 })
  })
})

describe('reporteTintoreria', () => {
  it('primarios por base y secundarios por tono (lista dinámica)', () => {
    const { m, ordenes, remisiones } = escenario()
    const r = reporteTintoreria(ordenes, remisiones, m)
    expect(r.primarios).toEqual([
      { referenciaCod: 'SK', base: 'INDIGO', unidades: 98 },
      { referenciaCod: 'SK', base: 'NEGRO', unidades: 39 },
    ])
    expect(r.secundarios).toEqual([
      { referenciaCod: 'SK', tono: 'NG', enviadas: 20, recibidas: 20, enPoder: 0 },
      { referenciaCod: 'SK', tono: 'GR', enviadas: 19, recibidas: 19, enPoder: 0 },
      { referenciaCod: 'SK', tono: 'IN', enviadas: 50, recibidas: 50, enPoder: 0 },
      { referenciaCod: 'SK', tono: 'MO', enviadas: 48, recibidas: 48, enPoder: 0 },
    ])
    expect(r.costoEstimado).toBe(575400)
  })

  it('mientras está en tintorería, lo enviado aparece en poder', () => {
    const r = reporteTintoreria([ORDEN_WA001], remisionesWA001(3), maestros())
    expect(r.secundarios.find((f) => f.tono === 'MO')).toEqual({ referenciaCod: 'SK', tono: 'MO', enviadas: 48, recibidas: 0, enPoder: 48 })
    expect(r.secundarios.reduce((s, f) => s + f.enPoder, 0)).toBe(137)
  })

  it('filtra por fecha del movimiento y por tintorería', () => {
    const { m, ordenes, remisiones } = escenario()
    const soloRecibo = reporteTintoreria(ordenes, remisiones, m, { desde: '2026-11-20', hasta: '2026-11-30' })
    expect(soloRecibo.primarios).toEqual([])
    expect(soloRecibo.costoEstimado).toBe(0)
    expect(soloRecibo.secundarios.map((f) => [f.tono, f.enviadas, f.recibidas])).toEqual([
      ['NG', 0, 20], ['GR', 0, 19], ['IN', 0, 50], ['MO', 0, 48],
    ])
    const otra = reporteTintoreria(ordenes, remisiones, m, { terceroId: 'tin-otra' })
    expect(otra).toEqual({ primarios: [], secundarios: [], costoEstimado: 0 })
    expect(reporteTintoreria(ordenes, remisiones, m, { terceroId: ID.CALIFORNIA }).primarios).toHaveLength(2)
  })

  it('excluye órdenes anuladas', () => {
    const anulada: OrdenCorte = { ...ORDEN_WA001, anulada: { fecha: '2026-12-01T00:00:00-05:00', motivo: 'x', por: 'y' } }
    expect(reporteTintoreria([anulada], remisionesWA001(), maestros())).toEqual({ primarios: [], secundarios: [], costoEstimado: 0 })
  })
})
