import { describe, expect, it } from 'vitest'
import { balanceLote, totalCurva } from './balance'
import type { OrdenCorte, Remision } from './types'
import {
  ID, INGRESOS_WA001, INSPECCIONES_WA001, ORDEN_WA001, crearOrden, crearRemision, lineas, remisionesWA001,
} from './fixtures'

const proc = (b: ReturnType<typeof balanceLote>, p: string) => b.procesos.find((x) => x.proceso === p)!

describe('totalCurva', () => {
  it('suma todas las bases y tallas', () => {
    expect(totalCurva(ORDEN_WA001.curva)).toBe(140)
    expect(totalCurva({})).toBe(0)
    expect(totalCurva({ APT: { S: 3, M: 0 } })).toBe(3)
  })
})

describe('balanceLote — caso real WA001 Skinny (índigo y negro)', () => {
  it('recién cortado: CORTADO, en CORTE, todo disponible para confección', () => {
    const b = balanceLote(ORDEN_WA001, [], [], [], '2026-11-02')
    expect(b.ordenCorteId).toBe(ORDEN_WA001.id)
    expect(b.cortado).toBe(140)
    expect(b.estado).toBe('CORTADO')
    expect(b.etapaActual).toBe('CORTE')
    expect(b.procesos.map((p) => p.proceso)).toEqual(['CONFECCION', 'TINTORERIA', 'ACABADO'])
    expect(proc(b, 'CONFECCION').disponibleParaEnviar).toBe(140)
    expect(proc(b, 'TINTORERIA').disponibleParaEnviar).toBe(0)
    expect(proc(b, 'CONFECCION').diasEnTercero).toBeUndefined()
  })

  it('enviado a confección: EN_PROCESO en el satélite, días corriendo', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(1), [], [], '2026-11-10')
    const c = proc(b, 'CONFECCION')
    expect(b.estado).toBe('EN_PROCESO')
    expect(b.etapaActual).toBe('CONFECCION')
    expect(c).toMatchObject({
      terceroId: ID.WA, enviado: 140, recibido: 0, enPoder: 140, faltante: 0, disponibleParaEnviar: 0,
      primeraFechaEnvio: '2026-11-03', fechaEstimadaRegreso: '2026-11-20', diasEnTercero: 7, atrasado: false,
    })
  })

  it('se atrasa cuando pasa la fecha estimada de regreso', () => {
    expect(proc(balanceLote(ORDEN_WA001, remisionesWA001(1), [], [], '2026-11-20'), 'CONFECCION').atrasado).toBe(false)
    const b = balanceLote(ORDEN_WA001, remisionesWA001(1), [], [], '2026-11-21')
    expect(proc(b, 'CONFECCION').atrasado).toBe(true)
    expect(proc(b, 'CONFECCION').diasEnTercero).toBe(18)
  })

  it('recibo de confección con cierre: faltante 3, defecto 1, 137 disponibles para tintorería', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(2), [], [], '2026-11-18')
    const c = proc(b, 'CONFECCION')
    expect(c).toMatchObject({
      enviado: 140, recibido: 137, defecto: 1, faltante: 3, enPoder: 0,
      ultimaFechaRecibo: '2026-11-18', diasEnTercero: 15, atrasado: false,
    })
    expect(proc(b, 'TINTORERIA').disponibleParaEnviar).toBe(137)
    expect(b.faltanteTotal).toBe(3)
    expect(b.estado).toBe('EN_PROCESO')
    // nada en poder de terceros: esperan en sede después de confección
    expect(b.etapaActual).toBe('CONFECCION')
  })

  it('los días de un proceso cerrado no siguen corriendo', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(2), [], [], '2026-12-31')
    expect(proc(b, 'CONFECCION').diasEnTercero).toBe(15)
    expect(proc(b, 'CONFECCION').atrasado).toBe(false)
  })

  it('en tintorería: la tintorería tiene las 137 con sus tonos', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(3), [], [], '2026-11-20')
    const t = proc(b, 'TINTORERIA')
    expect(t).toMatchObject({ terceroId: ID.CALIFORNIA, enviado: 137, enPoder: 137, disponibleParaEnviar: 0, diasEnTercero: 1 })
    expect(b.etapaActual).toBe('TINTORERIA')
    expect(proc(b, 'ACABADO').disponibleParaEnviar).toBe(0)
  })

  it('vuelve de tintorería: 137 disponibles para acabados', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(4), [], [], '2026-11-24')
    expect(proc(b, 'TINTORERIA')).toMatchObject({ recibido: 137, faltante: 0, enPoder: 0, diasEnTercero: 5 })
    expect(proc(b, 'ACABADO').disponibleParaEnviar).toBe(137)
    expect(b.estado).toBe('EN_PROCESO')
  })

  it('vuelve de acabados: EN_CALIDAD con 137 pendientes', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(6), [], [], '2026-11-29')
    expect(proc(b, 'ACABADO')).toMatchObject({ enviado: 137, recibido: 137, enPoder: 0, diasEnTercero: 3 })
    expect(b.pendienteCalidad).toBe(137)
    expect(b.estado).toBe('EN_CALIDAD')
    expect(b.etapaActual).toBe('CALIDAD')
  })

  it('revisado pero sin ingresar: EN_PROCESO y sigue en CALIDAD', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(6), INSPECCIONES_WA001, [], '2026-11-30')
    expect(b.pendienteCalidad).toBe(0)
    expect(b.primera).toBe(135)
    expect(b.segunda).toBe(2)
    expect(b.ingresado).toBe(0)
    expect(b.estado).toBe('EN_PROCESO')
    expect(b.etapaActual).toBe('CALIDAD')
  })

  it('ingresado a bodega: TERMINADO en BODEGA (cortado − faltante = revisado)', () => {
    const b = balanceLote(ORDEN_WA001, remisionesWA001(), INSPECCIONES_WA001, INGRESOS_WA001, '2026-12-10')
    expect(b).toMatchObject({
      cortado: 140, pendienteCalidad: 0, primera: 135, segunda: 2, ingresado: 137, faltanteTotal: 3,
      estado: 'TERMINADO', etapaActual: 'BODEGA',
    })
    expect(b.procesos.every((p) => p.enPoder === 0 && !p.atrasado)).toBe(true)
  })

  it('ingreso parcial: todavía no está terminado', () => {
    const parcial = [{ ...INGRESOS_WA001[0], lineas: INGRESOS_WA001[0].lineas.slice(0, 3) }]
    const b = balanceLote(ORDEN_WA001, remisionesWA001(), INSPECCIONES_WA001, parcial, '2026-12-10')
    expect(b.estado).toBe('EN_PROCESO')
    expect(b.ingresado).toBe(39)
  })

  it('orden anulada: ANULADO', () => {
    const anulada: OrdenCorte = { ...ORDEN_WA001, anulada: { fecha: '2026-11-02T12:00:00-05:00', motivo: 'Error', por: 'julian' } }
    expect(balanceLote(anulada, [], [], [], '2026-11-03').estado).toBe('ANULADO')
  })

  it('ignora remisiones de otras órdenes', () => {
    const otra = remisionesWA001(1).map((r) => ({ ...r, ordenCorteId: 'otra' }))
    expect(balanceLote(ORDEN_WA001, otra, [], [], '2026-11-10').estado).toBe('CORTADO')
  })
})

describe('balanceLote — recibos parciales, cierres y rutas', () => {
  const orden = crearOrden({ curva: { INDIGO: { '10': 30 }, NEGRO: { '10': 10 } }, fecha: '2026-11-01' })
  const envio = crearRemision({
    ordenCorteId: orden.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-02',
    lineas: lineas(['10', 'INDIGO', 30], ['10', 'NEGRO', 10]),
  })

  it('recibo parcial sin cierre: no hay faltante, el resto sigue en poder', () => {
    const r = crearRemision({
      ordenCorteId: orden.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10',
      lineas: lineas(['10', 'INDIGO', 20, undefined, 2]),
    })
    const b = balanceLote(orden, [envio, r], [], [], '2026-11-12')
    const c = proc(b, 'CONFECCION')
    expect(c).toMatchObject({ enviado: 40, recibido: 22, defecto: 2, faltante: 0, enPoder: 18, diasEnTercero: 10 })
    // lo físico (buenas + defecto) sigue al siguiente paso
    expect(proc(b, 'TINTORERIA').disponibleParaEnviar).toBe(22)
  })

  it('sin fecha estimada el balance no marca atraso (no conoce los días del tercero)', () => {
    const b = balanceLote(orden, [envio], [], [], '2027-03-01')
    expect(proc(b, 'CONFECCION').atrasado).toBe(false)
  })

  it('un recibo de cierre pasa todo lo pendiente a faltante, aunque no traiga esa talla', () => {
    const r1 = crearRemision({
      ordenCorteId: orden.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10',
      lineas: lineas(['10', 'INDIGO', 30]),
    })
    const r2 = crearRemision({
      ordenCorteId: orden.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-15',
      lineas: lineas(['10', 'NEGRO', 6]), cierraEnvio: true,
    })
    const b = balanceLote(orden, [r2, envio, r1], [], [], '2026-11-20')
    expect(proc(b, 'CONFECCION')).toMatchObject({ recibido: 36, faltante: 4, enPoder: 0, ultimaFechaRecibo: '2026-11-15' })
    expect(b.faltanteTotal).toBe(4)
  })

  it('tintorería repartida en dos envíos al mismo tercero: el cierre solo afecta lo enviado antes', () => {
    const rc = crearRemision({
      ordenCorteId: orden.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10',
      lineas: lineas(['10', 'INDIGO', 30], ['10', 'NEGRO', 10]), cierraEnvio: true,
    })
    const t1 = crearRemision({
      ordenCorteId: orden.id, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-11',
      lineas: lineas(['10', 'INDIGO', 15, 'IN']),
    })
    const t1r = crearRemision({
      ordenCorteId: orden.id, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-14',
      lineas: lineas(['10', 'INDIGO', 14, 'IN']), cierraEnvio: true,
    })
    const t2 = crearRemision({
      ordenCorteId: orden.id, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-15',
      lineas: lineas(['10', 'INDIGO', 15, 'FM'], ['10', 'NEGRO', 10, 'GF']),
    })
    const b = balanceLote(orden, [envio, rc, t1, t1r, t2], [], [], '2026-11-16')
    expect(proc(b, 'TINTORERIA')).toMatchObject({ enviado: 40, recibido: 14, faltante: 1, enPoder: 25, disponibleParaEnviar: 0 })
    expect(b.etapaActual).toBe('TINTORERIA')
  })

  it('ruta con GARRA: la garra la hace otro satélite y se mide por tono', () => {
    const o = crearOrden({ curva: { NEGRO: { '12': 10 } }, ruta: ['CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO'] })
    const rs: Remision[] = [
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-02', lineas: lineas(['12', 'NEGRO', 10]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10', lineas: lineas(['12', 'NEGRO', 10]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-11', lineas: lineas(['12', 'NEGRO', 6, 'NG'], ['12', 'NEGRO', 4, 'GR']) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-15', lineas: lineas(['12', 'NEGRO', 6, 'NG'], ['12', 'NEGRO', 4, 'GR']) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'GARRA', terceroId: ID.WIG, fecha: '2026-11-16', lineas: lineas(['12', 'NEGRO', 6, 'NG']) }),
    ]
    const b = balanceLote(o, rs, [], [], '2026-11-17')
    expect(proc(b, 'GARRA')).toMatchObject({ terceroId: ID.WIG, enPoder: 6, diasEnTercero: 1 })
    expect(proc(b, 'GARRA').disponibleParaEnviar).toBe(4)
    expect(b.etapaActual).toBe('GARRA')
    expect(b.estado).toBe('EN_PROCESO')
  })

  it('EN_CALIDAD exige que no quede nada por enviar después del primer proceso', () => {
    const o = crearOrden({ curva: { INDIGO: { '10': 10 } }, ruta: ['CONFECCION', 'ACABADO'] })
    const base = [
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-02', lineas: lineas(['10', 'INDIGO', 10]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10', lineas: lineas(['10', 'INDIGO', 10]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS, fecha: '2026-11-11', lineas: lineas(['10', 'INDIGO', 6]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: ID.ACABADOS, fecha: '2026-11-12', lineas: lineas(['10', 'INDIGO', 6]) }),
    ]
    const b = balanceLote(o, base, [], [], '2026-11-12')
    expect(b.pendienteCalidad).toBe(6)
    expect(proc(b, 'ACABADO').disponibleParaEnviar).toBe(4)
    expect(b.estado).toBe('EN_PROCESO')
    // sin tintorería las líneas no llevan tono: calidad trabaja con tono ''
    const b2 = balanceLote(o, base, [{
      id: 'c', ordenCorteId: o.id, fecha: '2026-11-12', revisadoPor: 'x', creadoEn: '', motivos: {},
      lineas: [{ talla: '10', tono: '', revisado: 6, primera: 6, segunda: 0 }],
    }], [], '2026-11-12')
    expect(b2.pendienteCalidad).toBe(0)
  })

  it('todo faltante: TERMINADO sin nada revisado', () => {
    const o = crearOrden({ curva: { INDIGO: { '10': 5 } } })
    const rs = [
      crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-02', lineas: lineas(['10', 'INDIGO', 5]) }),
      crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10', lineas: [], cierraEnvio: true }),
    ]
    const b = balanceLote(o, rs, [], [], '2026-11-12')
    expect(b.faltanteTotal).toBe(5)
    expect(b.estado).toBe('TERMINADO')
  })
})
