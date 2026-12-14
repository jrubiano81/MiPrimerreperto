/**
 * Caso v3 completo: lote de 400 con arreglos (satélite y tintorería), segundas, bajas, re-inspección
 * de lo que vuelve de arreglo, faltante de arreglo y su cobro a precio por mayor.
 */
import { describe, expect, it } from 'vitest'
import { balanceLote, detalleArreglos, pendienteCalidadLote } from './balance'
import { costoLote } from './costos'
import { liquidarTercero } from './liquidacion'
import { calidadPorTercero, cortesPorSatelite, reporteTintoreria } from './reportes'
import { validarInspeccion, validarRemision } from './validaciones'
import type { ErrorValidacion, NuevaInspeccion, NuevaRemision } from './types'
import { ID, INSPECCIONES_400, ORDEN_400, REMISIONES_400, lote400, maestros } from './fixtures'

const textos = (es: ErrorValidacion[]) => es.map((e) => e.mensaje).join(' | ')

/** Balance del lote con los datos registrados hasta `fecha` (y hoy = `hoy` o esa misma fecha). */
const balanceAl = (fecha: string, hoy = fecha) => {
  const l = lote400(fecha)
  return balanceLote(l.orden, l.remisiones, l.inspecciones, l.ingresos, hoy)
}

const sinId = <T extends { id: string; creadoEn: string }>(x: T) => {
  const { id, creadoEn, ...resto } = structuredClone(x)
  void id; void creadoEn
  return resto
}

describe('lote de 400 — balance paso a paso', () => {
  it('cuadra el ejemplo del dueño: 340 + 25 + 15 + 12 + 8 = 400', () => {
    const ins = INSPECCIONES_400[0]
    const suma = (c: 'primera' | 'segunda' | 'arreglo' | 'baja') => ins.lineas.reduce((s, l) => s + (l[c] ?? 0), 0)
    expect([suma('primera'), suma('segunda'), suma('arreglo'), suma('baja')]).toEqual([340, 12, 40, 8])
    const arreglo = (t: string) =>
      ins.destinos!.filter((d) => d.tipo === 'ARREGLO' && d.terceroId === t).flatMap((d) => d.lineas).reduce((s, l) => s + l.cantidad, 0)
    expect(arreglo(ID.WA)).toBe(25)
    expect(arreglo(ID.CALIFORNIA)).toBe(15)
  })

  it('vuelven las 400 de acabados: EN_CALIDAD', () => {
    const b = balanceAl('2026-11-30')
    expect(b).toMatchObject({
      cortado: 400, pendienteCalidad: 400, arreglos: [], enArreglo: 0, arregloPorEnviar: 0, bajas: 0,
      estado: 'EN_CALIDAD', etapaActual: 'CALIDAD',
    })
  })

  it('calidad 1 con los envíos de arreglo: 40 en arreglo, EN_PROCESO en ARREGLO; los procesos no cambian', () => {
    const b = balanceAl('2026-12-01')
    expect(b).toMatchObject({
      primera: 340, segunda: 12, bajas: 8, pendienteCalidad: 0, enArreglo: 40, arregloPorEnviar: 0, faltanteTotal: 0,
      estado: 'EN_PROCESO', etapaActual: 'ARREGLO',
    })
    expect(b.arreglos).toEqual([
      { terceroId: ID.WA, proceso: 'CONFECCION', enviado: 25, recibido: 0, faltante: 0, enPoder: 25, fechaEstimadaRegreso: '2026-12-06', atrasado: false },
      { terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', enviado: 15, recibido: 0, faltante: 0, enPoder: 15, fechaEstimadaRegreso: '2026-12-06', atrasado: false },
    ])
    // El arreglo no toca el avance normal: confección sigue 400/400 y no hay nada disponible para tintorería.
    expect(b.procesos.find((p) => p.proceso === 'CONFECCION')).toMatchObject({ enviado: 400, recibido: 400, enPoder: 0, faltante: 0 })
    expect(b.procesos.find((p) => p.proceso === 'TINTORERIA')).toMatchObject({ enviado: 400, enPoder: 0, disponibleParaEnviar: 0 })
  })

  it('marcado para arreglo sin remisión todavía: arregloPorEnviar por tercero/proceso/talla/tono', () => {
    const l = lote400('2026-12-01')
    const sinEnvios = l.remisiones.filter((r) => !r.arreglo)
    const b = balanceLote(l.orden, sinEnvios, l.inspecciones, [], '2026-12-01')
    expect(b).toMatchObject({ arregloPorEnviar: 40, enArreglo: 0, estado: 'EN_PROCESO', etapaActual: 'ARREGLO' })
    // Si solo se envió el de WA, falta el de la tintorería.
    const soloWA = [...sinEnvios, l.remisiones.find((r) => r.id === 'r400-7')!]
    expect(balanceLote(l.orden, soloWA, l.inspecciones, [], '2026-12-01')).toMatchObject({ arregloPorEnviar: 15, enArreglo: 25 })
    expect(detalleArreglos(l.orden, soloWA, l.inspecciones)).toEqual([
      { terceroId: ID.WA, proceso: 'CONFECCION', porEnviar: [], enPoder: [{ talla: '10', tono: 'ME', cantidad: 12 }, { talla: '12', tono: 'MO', cantidad: 13 }], motivos: ['COSTURA'], fechaEstimadaRegreso: '2026-12-06' },
      { terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', porEnviar: [{ talla: '10', tono: 'ME', cantidad: 8 }, { talla: '12', tono: 'MO', cantidad: 7 }], enPoder: [], motivos: ['TONO'] },
    ])
  })

  it('todo lo de primera y segunda ingresó pero hay arreglos afuera: no está terminado', () => {
    const b = balanceAl('2026-12-02')
    expect(b).toMatchObject({ ingresado: 352, enArreglo: 40, estado: 'EN_PROCESO', etapaActual: 'ARREGLO' })
  })

  it('vuelve el arreglo de tintorería: queda otra vez pendiente de calidad', () => {
    const b = balanceAl('2026-12-04')
    expect(b).toMatchObject({ pendienteCalidad: 15, enArreglo: 25, estado: 'EN_PROCESO', etapaActual: 'ARREGLO' })
    const l = lote400('2026-12-04')
    expect(pendienteCalidadLote(l.orden, l.remisiones, l.inspecciones)).toEqual([
      { talla: '10', tono: 'ME', cantidad: 8 },
      { talla: '12', tono: 'MO', cantidad: 7 },
    ])
    expect(b.arreglos.find((a) => a.terceroId === ID.CALIFORNIA)).toMatchObject({ enviado: 15, recibido: 15, enPoder: 0, faltante: 0 })
  })

  it('re-inspección del arreglo de tintorería; el del satélite se atrasa después del regreso estimado', () => {
    const b = balanceAl('2026-12-05')
    expect(b).toMatchObject({ pendienteCalidad: 0, primera: 354, segunda: 13, enArreglo: 25 })
    expect(balanceAl('2026-12-05', '2026-12-07').arreglos.find((a) => a.terceroId === ID.WA)!.atrasado).toBe(true)
    expect(balanceAl('2026-12-05', '2026-12-06').arreglos.find((a) => a.terceroId === ID.WA)!.atrasado).toBe(false)
  })

  it('el satélite devuelve 22 de 25 y cierra: faltante de arreglo 3, EN_CALIDAD', () => {
    const b = balanceAl('2026-12-08')
    expect(b).toMatchObject({ pendienteCalidad: 22, enArreglo: 0, faltanteTotal: 3, estado: 'EN_CALIDAD', etapaActual: 'CALIDAD' })
    expect(b.arreglos.find((a) => a.terceroId === ID.WA)).toMatchObject({ enviado: 25, recibido: 22, faltante: 3, enPoder: 0, atrasado: false })
    // El faltante de arreglo no es faltante de confección.
    expect(b.procesos.find((p) => p.proceso === 'CONFECCION')!.faltante).toBe(0)
  })

  it('revisado todo pero sin ingresar lo último: EN_PROCESO en CALIDAD', () => {
    const b = balanceAl('2026-12-09')
    expect(b).toMatchObject({ pendienteCalidad: 0, primera: 375, segunda: 13, bajas: 9, faltanteTotal: 3, estado: 'EN_PROCESO', etapaActual: 'CALIDAD' })
  })

  it('TERMINADO solo al final: 375 primera + 13 segunda + 9 bajas + 3 faltantes = 400', () => {
    const b = balanceAl('2026-12-10')
    expect(b).toMatchObject({
      cortado: 400, primera: 375, segunda: 13, bajas: 9, faltanteTotal: 3, ingresado: 388, pendienteCalidad: 0,
      enArreglo: 0, arregloPorEnviar: 0, estado: 'TERMINADO', etapaActual: 'BODEGA',
    })
    expect(b.primera + b.segunda + b.bajas + b.faltanteTotal).toBe(b.cortado)
  })
})

describe('validarInspeccion — v3 arreglo y baja', () => {
  const m = maestros()
  const normales = REMISIONES_400.slice(0, 6)
  const nueva = (cambios: Partial<NuevaInspeccion> = {}): NuevaInspeccion => ({ ...sinId(INSPECCIONES_400[0]), ...cambios })

  it('la calidad 1 del ejemplo es válida (con y sin maestros)', () => {
    expect(validarInspeccion(nueva(), ORDEN_400, normales, [], m)).toEqual([])
    expect(validarInspeccion(nueva(), ORDEN_400, normales, [])).toEqual([])
  })

  it('revisado = primera + segunda + arreglo + baja', () => {
    const es = validarInspeccion(
      nueva({ lineas: [{ talla: '10', tono: 'ME', revisado: 200, primera: 170, segunda: 6, arreglo: 20, baja: 3 }], destinos: [], motivos: {} }),
      ORDEN_400, normales, [], m,
    )
    expect(textos(es)).toContain('Talla 10 Medio (ME): revisadas (200) debe ser igual a primera (170) + segunda (6) + arreglo (20) + baja (3)')
    const neg = validarInspeccion(
      nueva({ lineas: [{ talla: '10', tono: 'ME', revisado: 1, primera: 2, segunda: 0, arreglo: -1 }], destinos: [], motivos: {} }),
      ORDEN_400, normales, [], m,
    )
    expect(textos(neg)).toContain('"arreglo" debe ser un número entero de 0 o más')
  })

  it('los destinos deben cuadrar exacto por talla + tono', () => {
    const ins = nueva()
    ins.destinos![0].lineas[0].cantidad = 10 // WA 10 ME: 10 en vez de 12
    expect(textos(validarInspeccion(ins, ORDEN_400, normales, [], m))).toContain('Talla 10 Medio (ME): marcaste 20 para arreglo pero repartiste 18')
    // sin maestros el tono sale con su código
    expect(textos(validarInspeccion(ins, ORDEN_400, normales, []))).toContain('Talla 10 tono ME: marcaste 20 para arreglo pero repartiste 18')

    const sinBajas = nueva({ destinos: INSPECCIONES_400[0].destinos!.filter((d) => d.tipo === 'ARREGLO') })
    const t = textos(validarInspeccion(sinBajas, ORDEN_400, normales, [], m))
    expect(t).toContain('Talla 10 Medio (ME): marcaste 4 como baja pero repartiste 0')
    expect(t).toContain('Talla 12 Medio Oscuro (MO): marcaste 4 como baja pero repartiste 0')

    const deMas = nueva()
    deMas.destinos![2].lineas.push({ talla: '08', tono: 'ME', cantidad: 1 })
    expect(textos(validarInspeccion(deMas, ORDEN_400, normales, [], m))).toContain('Talla 08 Medio (ME): marcaste 0 como baja pero repartiste 1')
  })

  it('el responsable existe y hace ese proceso; el proceso está en la ruta', () => {
    const conTercero = (terceroId: string, proceso: 'CONFECCION' | 'TINTORERIA' | 'GARRA') => {
      const ins = nueva()
      ins.destinos![0] = { ...ins.destinos![0], terceroId, proceso }
      return textos(validarInspeccion(ins, ORDEN_400, normales, [], m))
    }
    expect(conTercero(ID.CALIFORNIA, 'CONFECCION')).toContain('Tintorería California no hace confección')
    expect(conTercero('no-existe', 'CONFECCION')).toContain('El responsable de el arreglo no existe')
    expect(conTercero(ID.WIG, 'CONFECCION')).toContain('La confección de WA020 la hizo Wilkin Abuanza, no Wilintong Gamez')
    expect(conTercero(ID.WA, 'GARRA')).toContain('no pasa por garra')
  })

  it('los motivos no pasan de segunda + arreglo + baja', () => {
    expect(textos(validarInspeccion(nueva({ motivos: { COSTURA: 61 } }), ORDEN_400, normales, [], m))).toContain(
      'suman 61 pero solo hay 60 en segunda, arreglo y baja',
    )
  })

  it('re-inspección: solo lo que volvió de arreglo y no se ha revisado', () => {
    const l = lote400('2026-12-04') // volvió el arreglo de tintorería (8 + 7)
    const otra = (q: number) =>
      nueva({ lineas: [{ talla: '10', tono: 'ME', revisado: q, primera: q, segunda: 0, arreglo: 0, baja: 0 }], destinos: [], motivos: {} })
    expect(validarInspeccion(otra(8), ORDEN_400, l.remisiones, l.inspecciones, m)).toEqual([])
    expect(textos(validarInspeccion(otra(9), ORDEN_400, l.remisiones, l.inspecciones, m))).toContain(
      'Talla 10 Medio (ME): quieres revisar 9 pero solo hay 8 pendientes',
    )
    // Antes de que vuelva no hay nada pendiente.
    const antes = lote400('2026-12-01')
    expect(textos(validarInspeccion(otra(1), ORDEN_400, antes.remisiones, antes.inspecciones, m))).toContain('no hay prendas pendientes')
  })

  it('un arreglo re-inspeccionado puede volver a arreglo', () => {
    const l = lote400('2026-12-04')
    const ins = nueva({
      lineas: [{ talla: '10', tono: 'ME', revisado: 8, primera: 6, segunda: 0, arreglo: 2, baja: 0 }],
      destinos: [{ tipo: 'ARREGLO', terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', lineas: [{ talla: '10', tono: 'ME', cantidad: 2 }] }],
      motivos: { TONO: 2 },
    })
    expect(validarInspeccion(ins, ORDEN_400, l.remisiones, l.inspecciones, m)).toEqual([])
  })
})

describe('validarRemision — arreglo', () => {
  const m = maestros()
  const normales = REMISIONES_400.slice(0, 6)
  const rem = (p: Partial<NuevaRemision>): NuevaRemision => ({
    ordenCorteId: ORDEN_400.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-12-01',
    arreglo: true, registradoPor: 'julian', lineas: [{ talla: '10', tono: 'ME', cantidad: 12 }], ...p,
  })

  it('ENVIO de arreglo: hasta lo marcado para ese tercero y proceso, sin pasar por el disponible normal', () => {
    expect(validarRemision(rem({}), ORDEN_400, normales, m, [INSPECCIONES_400[0]])).toEqual([])
    expect(textos(validarRemision(rem({ lineas: [{ talla: '10', tono: 'ME', cantidad: 13 }] }), ORDEN_400, normales, m, [INSPECCIONES_400[0]]))).toContain(
      'Talla 10 Medio (ME): quieres enviar 13 a arreglo pero solo quedan 12 marcadas en calidad para Wilkin Abuanza en confección',
    )
    // A la tintorería le marcaron 8 de la 10 ME, no 9.
    expect(textos(validarRemision(
      rem({ proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: [{ talla: '10', tono: 'ME', cantidad: 9 }] }),
      ORDEN_400, normales, m, [INSPECCIONES_400[0]],
    ))).toContain('solo quedan 8 marcadas')
    // Sin inspección no hay nada marcado.
    expect(textos(validarRemision(rem({}), ORDEN_400, normales, m, []))).toContain('calidad no marcó prendas de esas')
  })

  it('ENVIO de arreglo ya enviado: no se puede mandar otra vez', () => {
    const conEnvio = REMISIONES_400.slice(0, 7)
    expect(textos(validarRemision(rem({ lineas: [{ talla: '10', tono: 'ME', cantidad: 1 }] }), ORDEN_400, conEnvio, m, [INSPECCIONES_400[0]]))).toContain(
      'o ya se le enviaron',
    )
  })

  it('el tercero del arreglo sigue las reglas del proceso', () => {
    expect(textos(validarRemision(rem({ terceroId: ID.WIG }), ORDEN_400, normales, m, [INSPECCIONES_400[0]]))).toContain(
      'La confección de WA020 es del satélite Wilkin Abuanza',
    )
    expect(textos(validarRemision(rem({ terceroId: ID.CALIFORNIA }), ORDEN_400, normales, m, [INSPECCIONES_400[0]]))).toContain('no hace confección')
  })

  it('RECIBO de arreglo: no más de lo que el tercero tiene en arreglo', () => {
    const conEnvios = REMISIONES_400.slice(0, 8)
    const recibo = (p: Partial<NuevaRemision>) => rem({ tipo: 'RECIBO', fecha: '2026-12-04', ...p })
    expect(validarRemision(recibo({}), ORDEN_400, conEnvios, m)).toEqual([])
    expect(textos(validarRemision(recibo({ lineas: [{ talla: '10', tono: 'ME', cantidad: 13 }] }), ORDEN_400, conEnvios, m))).toContain(
      'Talla 10 Medio (ME): quieres recibir 13 de arreglo pero Wilkin Abuanza solo tiene 12 en arreglo',
    )
    expect(textos(validarRemision(recibo({}), ORDEN_400, normales, m))).toContain('Wilkin Abuanza no tiene prendas de esas en arreglo')
    expect(textos(validarRemision(recibo({ lineas: [], cierraEnvio: true }), ORDEN_400, normales, m))).toContain('no hay nada que cerrar')
  })

  it('las remisiones de arreglo no se mezclan con la cuenta normal', () => {
    const conEnvios = REMISIONES_400.slice(0, 8)
    // Un RECIBO normal de confección no puede tomar lo que WA tiene en arreglo.
    expect(textos(validarRemision(rem({ tipo: 'RECIBO', arreglo: undefined }), ORDEN_400, conEnvios, m))).toContain('no tiene prendas de esas en su poder')
    // Lo que vuelve de arreglo no queda disponible para enviar a acabados.
    const todo = REMISIONES_400
    expect(textos(validarRemision(
      rem({ arreglo: undefined, proceso: 'ACABADO', terceroId: ID.ACABADOS, fecha: '2026-12-09', lineas: [{ talla: '10', tono: 'ME', cantidad: 1 }] }),
      ORDEN_400, todo, m,
    ))).toContain('no hay prendas disponibles')
  })
})

describe('liquidación con arreglos y bajas', () => {
  const m = maestros()
  const NOV_DIC = ['2026-11-01', '2026-12-31'] as const

  it('satélite: el recibo de arreglo no se paga; bajas y faltante de arreglo a precio por mayor', () => {
    const l = liquidarTercero(ID.WA, ...NOV_DIC, [ORDEN_400], REMISIONES_400, INSPECCIONES_400, m)
    expect(l.lineas.map((x) => [x.fechaRecibo, x.unidades, x.subtotal])).toEqual([['2026-11-18', 400, 2800000]])
    expect(l.cobros.map((c) => [c.tipo, c.fecha, c.unidades, c.valorUnitario, c.subtotal])).toEqual([
      ['BAJA', '2026-12-01', 5, 42000, 210000],
      ['FALTANTE', '2026-12-08', 3, 42000, 126000],
      ['BAJA', '2026-12-09', 1, 42000, 42000],
    ])
    expect(l).toMatchObject({ bruto: 2800000, descuentoFaltantes: 126000, descuentoBajas: 252000, descuentoSegundas: 0, neto: 2422000 })
    expect(l.cobros[0]).toMatchObject({ ordenCorteId: ORDEN_400.id, codigoSatelite: 'WA020', referenciaCod: 'SK' })
  })

  it('costoReposicion reemplaza el precio del faltante (la baja sigue a precio por mayor)', () => {
    const l = liquidarTercero(ID.WA, ...NOV_DIC, [ORDEN_400], REMISIONES_400, INSPECCIONES_400, m, { costoReposicion: 30000 })
    expect(l).toMatchObject({ descuentoFaltantes: 90000, descuentoBajas: 252000, neto: 2458000 })
  })

  it('tintorería: se cobra su baja; en diciembre el neto queda negativo', () => {
    const t = liquidarTercero(ID.CALIFORNIA, ...NOV_DIC, [ORDEN_400], REMISIONES_400, INSPECCIONES_400, m)
    expect(t).toMatchObject({ unidades: 400, bruto: 1680000, descuentoBajas: 126000, descuentoFaltantes: 0, neto: 1554000 })
    const dic = liquidarTercero(ID.CALIFORNIA, '2026-12-01', '2026-12-31', [ORDEN_400], REMISIONES_400, INSPECCIONES_400, m)
    expect(dic).toMatchObject({ lineas: [], bruto: 0, descuentoBajas: 126000, neto: -126000 })
  })

  it('costo del lote: el arreglo no cuesta', () => {
    const c = costoLote(ORDEN_400, REMISIONES_400, INSPECCIONES_400, [], m)
    expect(c).toMatchObject({ confeccion: 2800000, tintoreria: 1680000, unidadesPrimera: 375 })
  })
})

describe('reportes con arreglos y bajas', () => {
  const m = maestros()

  it('cortesPorSatelite: arreglos, bajas y lo que tiene en arreglo', () => {
    const fila = (hasta: string) => {
      const l = lote400(hasta)
      return cortesPorSatelite([ORDEN_400], l.remisiones, l.inspecciones, l.ingresos, m, hasta).find((f) => f.sateliteId === ID.WA)!
    }
    expect(fila('2026-12-02')).toMatchObject({ arreglos: 25, enArreglo: 25, bajas: 5, recibidas: 400, faltantes: 0 })
    expect(fila('2026-12-10')).toMatchObject({ arreglos: 25, enArreglo: 0, bajas: 6, segundas: 13 })
  })

  it('reporteTintoreria no cuenta las remisiones de arreglo', () => {
    const r = reporteTintoreria([ORDEN_400], REMISIONES_400, m)
    expect(r.secundarios).toEqual([
      { referenciaCod: 'SK', tono: 'MO', enviadas: 200, recibidas: 200, enPoder: 0 },
      { referenciaCod: 'SK', tono: 'ME', enviadas: 200, recibidas: 200, enPoder: 0 },
    ])
    expect(r.costoEstimado).toBe(1680000)
  })

  it('calidadPorTercero: revisado atribuible, arreglos, bajas, % y cobros', () => {
    const filas = calidadPorTercero([ORDEN_400], REMISIONES_400, INSPECCIONES_400, m)
    const de = (id: string) => filas.find((f) => f.terceroId === id)!
    expect(de(ID.WA)).toEqual({
      terceroId: ID.WA, nombre: 'Wilkin Abuanza', tipo: 'SATELITE', revisado: 400, arreglos: 25, bajas: 6, faltantes: 3,
      enArreglo: 0, porcentajeArreglo: 6.3, porcentajeBaja: 1.5, cobros: 378000,
    })
    expect(de(ID.CALIFORNIA)).toMatchObject({ revisado: 400, arreglos: 15, bajas: 3, faltantes: 0, porcentajeArreglo: 3.8, porcentajeBaja: 0.8, cobros: 126000 })
    expect(de(ID.ACABADOS)).toMatchObject({ revisado: 400, arreglos: 0, bajas: 0, cobros: 0 })
    expect(de(ID.WIG)).toMatchObject({ revisado: 0, arreglos: 0, porcentajeArreglo: 0 })
  })

  it('calidadPorTercero: filtro por fechas y por tercero', () => {
    const solo = calidadPorTercero([ORDEN_400], REMISIONES_400, INSPECCIONES_400, m, { desde: '2026-12-09', hasta: '2026-12-31', terceroId: ID.WA })
    expect(solo).toHaveLength(1)
    // Solo la calidad 3 (22 revisadas; el recibo de arreglo del 8 dic queda fuera del rango) y su baja.
    expect(solo[0]).toMatchObject({ revisado: 22, arreglos: 0, bajas: 1, faltantes: 0, cobros: 42000 })
    const anulada = { ...ORDEN_400, anulada: { fecha: '2026-12-10T00:00:00-05:00', motivo: 'x', por: 'y' } }
    expect(calidadPorTercero([anulada], REMISIONES_400, INSPECCIONES_400, m, { terceroId: ID.WA })[0]).toMatchObject({
      revisado: 0, arreglos: 0, bajas: 0, cobros: 0,
    })
  })
})
