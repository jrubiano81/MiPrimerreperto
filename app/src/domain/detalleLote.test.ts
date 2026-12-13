/**
 * Detalle por talla + tono del lote (lo que precargan los formularios del flujo) y su cuadre con `balanceLote`.
 */
import { describe, expect, it } from 'vitest'
import {
  balanceLote, bajasPorTercero, detalleLote, detalleProcesos, motivosArreglo, pendienteIngresoLote,
  type LineaTallaTono,
} from './balance'
import { crearOrden, crearRemision, ID, lineas, lote400, REMISIONES_400 } from './fixtures'
import type { InspeccionCalidad } from './types'

const suma = (ls: LineaTallaTono[]) => ls.reduce((s, l) => s + l.cantidad, 0)
const L = (talla: string, tono: string, cantidad: number): LineaTallaTono => ({ talla, tono, cantidad })

describe('detalleProcesos', () => {
  it('antes de tintorería: lo cortado va sin tono y el satélite lo tiene por talla', () => {
    const l = lote400('2026-11-10')
    const [conf, tin, acab] = detalleProcesos(l.orden, l.remisiones)
    expect(conf).toEqual({ proceso: 'CONFECCION', terceros: [ID.WA], disponible: [], enPoder: [{ terceroId: ID.WA, lineas: [L('10', '', 200), L('12', '', 200)] }] })
    expect(tin).toEqual({ proceso: 'TINTORERIA', terceros: [], disponible: [], enPoder: [] })
    expect(acab).toEqual({ proceso: 'ACABADO', terceros: [], disponible: [], enPoder: [] })
  })

  it('lo que vuelve de confección queda disponible para tintorería SIN tono (allá se reparte en tonos)', () => {
    const l = lote400('2026-11-18')
    expect(detalleProcesos(l.orden, l.remisiones)[1].disponible).toEqual([L('10', '', 200), L('12', '', 200)])
  })

  it('de tintorería en adelante todo va por tono', () => {
    const l = lote400('2026-11-19')
    expect(detalleProcesos(l.orden, l.remisiones)[1]).toMatchObject({
      terceros: [ID.CALIFORNIA], disponible: [], enPoder: [{ terceroId: ID.CALIFORNIA, lineas: [L('10', 'ME', 200), L('12', 'MO', 200)] }],
    })
    const l2 = lote400('2026-11-24')
    expect(detalleProcesos(l2.orden, l2.remisiones)[2].disponible).toEqual([L('10', 'ME', 200), L('12', 'MO', 200)])
  })

  it('las remisiones de arreglo no cuentan en el proceso', () => {
    const l = lote400('2026-12-01')
    const d = detalleProcesos(l.orden, l.remisiones)
    expect(d.map((p) => [p.terceros, p.disponible, p.enPoder])).toEqual([[[ID.WA], [], []], [[ID.CALIFORNIA], [], []], [[ID.ACABADOS], [], []]])
  })

  it('varios terceros en un proceso: en el orden de su primera remisión, cada uno con lo suyo; el cierre pasa el saldo a faltante', () => {
    const orden = crearOrden({ id: 'o-dos', curva: { '10': 30, '12': 20 }, ruta: ['CONFECCION'] })
    const base = { ordenCorteId: orden.id, proceso: 'CONFECCION' as const }
    const rem = [
      crearRemision({ ...base, id: 'a', numero: 1, tipo: 'ENVIO', terceroId: ID.WIG, fecha: '2026-12-02', lineas: lineas(['10', 10]) }),
      crearRemision({ ...base, id: 'b', numero: 2, tipo: 'ENVIO', terceroId: ID.WA, fecha: '2026-12-01', lineas: lineas(['10', 15], ['12', 20]) }),
      crearRemision({ ...base, id: 'c', numero: 3, tipo: 'RECIBO', terceroId: ID.WA, fecha: '2026-12-05', cierraEnvio: true, lineas: lineas(['10', 15], ['12', 18]) }),
    ]
    expect(detalleProcesos(orden, rem)).toEqual([{
      proceso: 'CONFECCION', terceros: [ID.WA, ID.WIG], disponible: [L('10', '', 5)],
      enPoder: [{ terceroId: ID.WIG, lineas: [L('10', '', 10)] }],
    }])
  })
})

describe('bajas, motivos e ingreso pendiente', () => {
  it('bajas por responsable con sus motivos, sumando todas las inspecciones', () => {
    const l = lote400()
    expect(bajasPorTercero(l.orden, l.inspecciones)).toEqual([
      { terceroId: ID.WA, proceso: 'CONFECCION', cantidad: 6, motivos: ['COSTURA'] },
      { terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', cantidad: 3, motivos: [] },
    ])
    // Las de otro lote no cuentan.
    const otra: InspeccionCalidad = { ...structuredClone(l.inspecciones[0]), id: 'x', ordenCorteId: 'otra' }
    expect(bajasPorTercero(l.orden, [otra])).toEqual([])
  })

  it('motivos de arreglo por tercero y proceso; con inspeccionId solo los de esa inspección', () => {
    const l = lote400()
    expect(motivosArreglo(l.inspecciones, l.orden.id, 'CONFECCION', ID.WA)).toEqual(['COSTURA'])
    expect(motivosArreglo(l.inspecciones, l.orden.id, 'TINTORERIA', ID.CALIFORNIA, 'cal400-1')).toEqual(['TONO'])
    expect(motivosArreglo(l.inspecciones, l.orden.id, 'TINTORERIA', ID.CALIFORNIA, 'cal400-2')).toEqual([])
  })

  it('pendiente de ingreso = aprobado − ingresado, por talla + tono', () => {
    const l = lote400('2026-12-01')
    expect(pendienteIngresoLote(l.orden, l.inspecciones, l.ingresos)).toEqual({
      primera: [L('10', 'ME', 170), L('12', 'MO', 170)], segunda: [L('10', 'ME', 6), L('12', 'MO', 6)],
    })
    const fin = lote400()
    expect(pendienteIngresoLote(fin.orden, fin.inspecciones, fin.ingresos)).toEqual({ primera: [], segunda: [] })
  })
})

describe('detalleLote', () => {
  it('después de la calidad 1: arreglos con motivos, bajas y lo marcado para arreglo', () => {
    const l = lote400('2026-12-01')
    const d = detalleLote(l.orden, l.remisiones, l.inspecciones, l.ingresos)
    expect(d.marcadoArreglo).toBe(40)
    expect(d.pendienteCalidad).toEqual([])
    expect(d.arreglos).toEqual([
      { terceroId: ID.WA, proceso: 'CONFECCION', porEnviar: [], enPoder: [L('10', 'ME', 12), L('12', 'MO', 13)], motivos: ['COSTURA'], fechaEstimadaRegreso: '2026-12-06' },
      { terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', porEnviar: [], enPoder: [L('10', 'ME', 8), L('12', 'MO', 7)], motivos: ['TONO'], fechaEstimadaRegreso: '2026-12-06' },
    ])
    expect(d.bajasPorTercero.map((b) => [b.terceroId, b.cantidad])).toEqual([[ID.WA, 5], [ID.CALIFORNIA, 3]])
  })

  it('en cada paso del lote de 400 cuadra con balanceLote', () => {
    const fechas = [...new Set(REMISIONES_400.map((r) => r.fecha)), '2026-12-05', '2026-12-09', '2026-12-10']
    for (const f of fechas) {
      const l = lote400(f)
      const b = balanceLote(l.orden, l.remisiones, l.inspecciones, l.ingresos, f)
      const d = detalleLote(l.orden, l.remisiones, l.inspecciones, l.ingresos)
      expect(d.procesos.map((p) => suma(p.disponible)), f).toEqual(b.procesos.map((p) => p.disponibleParaEnviar))
      expect(d.procesos.map((p) => p.enPoder.reduce((s, x) => s + suma(x.lineas), 0)), f).toEqual(b.procesos.map((p) => p.enPoder))
      expect(suma(d.pendienteCalidad), f).toBe(b.pendienteCalidad)
      expect(d.arreglos.reduce((s, a) => s + suma(a.enPoder), 0), f).toBe(b.enArreglo)
      expect(d.arreglos.reduce((s, a) => s + suma(a.porEnviar), 0), f).toBe(b.arregloPorEnviar)
      expect(d.bajasPorTercero.reduce((s, x) => s + x.cantidad, 0), f).toBe(b.bajas)
      expect(suma(d.pendienteIngreso.primera) + suma(d.pendienteIngreso.segunda), f).toBe(b.primera + b.segunda - b.ingresado)
    }
  })
})
