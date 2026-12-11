import { describe, expect, it } from 'vitest'
import {
  puedeReasignarSatelite, validarIngreso, validarInspeccion, validarOrdenCorte, validarRemision,
} from './validaciones'
import type { ErrorValidacion, NuevoIngreso, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision, OrdenCorte } from './types'
import {
  ID, INGRESOS_WA001, INSPECCIONES_WA001, ORDEN_WA001, REMISIONES_WA001, crearOrden, crearRemision, lineas, maestros,
  remisionesWA001,
} from './fixtures'


const textos = (es: ErrorValidacion[]) => es.map((e) => e.mensaje).join('\n')

function remision(p: Partial<NuevaRemision> & Pick<NuevaRemision, 'tipo' | 'proceso' | 'terceroId' | 'lineas'>): NuevaRemision {
  return { ordenCorteId: ORDEN_WA001.id, fecha: '2026-11-20', registradoPor: 'julian', ...p }
}

const anulada: OrdenCorte = { ...ORDEN_WA001, anulada: { fecha: '2026-11-02T12:00:00-05:00', motivo: 'Error de curva', por: 'julian' } }

// ---------------- Orden de corte ----------------

describe('validarOrdenCorte', () => {
  const nueva = (p: Partial<NuevaOrdenCorte> = {}): NuevaOrdenCorte => {
    const { id, numero, consecutivoSatelite, codigoSatelite, estado, anulada: _a, creadoEn, ...resto } = ORDEN_WA001
    void id; void numero; void consecutivoSatelite; void codigoSatelite; void estado; void _a; void creadoEn
    return { ...structuredClone(resto), ...p }
  }

  it('acepta la orden real WA001', () => {
    expect(validarOrdenCorte(nueva(), maestros())).toEqual([])
  })

  it('exige satélite existente, de tipo SATELITE y activo', () => {
    const m = maestros()
    expect(textos(validarOrdenCorte(nueva({ sateliteId: '' }), m))).toContain('Elige el satélite')
    expect(textos(validarOrdenCorte(nueva({ sateliteId: 'no-existe' }), m))).toContain('no existe')
    expect(textos(validarOrdenCorte(nueva({ sateliteId: ID.CALIFORNIA }), m))).toContain('no es un satélite')
    m.terceros.find((t) => t.id === ID.WIM)!.activo = false
    const es = validarOrdenCorte(nueva({ sateliteId: ID.WIM }), m)
    expect(es[0].campo).toBe('sateliteId')
    expect(es[0].mensaje).toContain('inactivo')
  })

  it('exige referencia existente y activa', () => {
    const m = maestros()
    expect(textos(validarOrdenCorte(nueva({ referenciaCod: 'ZZ' }), m))).toContain('no existe')
    m.referencias.find((r) => r.cod === 'SK')!.activo = false
    expect(textos(validarOrdenCorte(nueva(), m))).toContain('inactiva')
  })

  it('las tallas deben existir en la referencia', () => {
    const es = validarOrdenCorte(nueva({ curva: { '10': 10, XL: 5 } }), maestros())
    expect(es).toHaveLength(1)
    expect(es[0].campo).toBe('curva.XL')
    expect(es[0].mensaje).toContain('La talla XL no existe en Skinny')
  })

  it('cantidades enteras ≥ 0 y al menos una > 0', () => {
    expect(textos(validarOrdenCorte(nueva({ curva: { '10': 2.5 } }), maestros()))).toContain('número entero')
    expect(textos(validarOrdenCorte(nueva({ curva: { '10': -1 } }), maestros()))).toContain('número entero')
    expect(textos(validarOrdenCorte(nueva({ curva: { '10': 0 } }), maestros()))).toContain('no tiene prendas')
    expect(textos(validarOrdenCorte(nueva({ curva: {} }), maestros()))).toContain('no tiene prendas')
  })

  it('la curva es solo por talla: una talla en 0 que no existe no molesta', () => {
    expect(validarOrdenCorte(nueva({ curva: { '10': 5, XL: 0 } }), maestros())).toEqual([])
    const curvaVieja = { INDIGO: { '10': 5 } } as unknown as NuevaOrdenCorte['curva']
    expect(textos(validarOrdenCorte(nueva({ curva: curvaVieja }), maestros()))).toContain('Talla INDIGO: la cantidad debe ser un número entero')
  })

  it('la tela es opcional, pero si viene debe existir y estar activa', () => {
    expect(validarOrdenCorte(nueva({ telaId: undefined, telaUsada: undefined }), maestros())).toEqual([])
    expect(textos(validarOrdenCorte(nueva({ telaId: 'tela-no-existe' }), maestros()))).toContain('La tela elegida no existe')
    const m = maestros()
    m.telas.find((t) => t.id === 'tela-velvet-azul')!.activo = false
    expect(textos(validarOrdenCorte(nueva(), m))).toContain('Velvet Azul está inactiva')
  })

  it('consumo por rollos: metros > 0, rollo elegido y tela de la orden', () => {
    expect(validarOrdenCorte(nueva({ consumoTela: [{ rolloId: 'r1', metros: 70.5 }, { rolloId: 'r2', metros: 69.5 }] }), maestros())).toEqual([])
    const es = validarOrdenCorte(nueva({ consumoTela: [{ rolloId: '', metros: 0 }] }), maestros())
    expect(es.map((e) => e.campo)).toEqual(['consumoTela[0].rolloId', 'consumoTela[0].metros'])
    expect(textos(validarOrdenCorte(nueva({ telaId: undefined, consumoTela: [{ rolloId: 'r1', metros: 3 }] }), maestros()))).toContain(
      'elige también la tela',
    )
  })

  it('ruta no vacía y sin repetidos; terceros planeados del tipo correcto', () => {
    expect(textos(validarOrdenCorte(nueva({ ruta: [] }), maestros()))).toContain('ruta')
    expect(textos(validarOrdenCorte(nueva({ ruta: ['CONFECCION', 'TINTORERIA', 'TINTORERIA'] }), maestros()))).toContain('repetido')
    expect(textos(validarOrdenCorte(nueva({ tercerosPlaneados: { TINTORERIA: ID.WIG } }), maestros()))).toContain('no puede hacer tintorería')
  })

  it('fecha, unidad y tela usada válidas', () => {
    expect(textos(validarOrdenCorte(nueva({ fecha: '02/11/2026' }), maestros()))).toContain('fecha')
    expect(textos(validarOrdenCorte(nueva({ telaUsada: -3 }), maestros()))).toContain('Tela usada')
    expect(textos(validarOrdenCorte(nueva({ telaId: 'x' }), maestros()))).toContain('tela')
  })
})

// ---------------- Remisiones ----------------

describe('validarRemision — el caso real completo pasa paso a paso', () => {
  it('cada remisión de WA001 es válida contra las anteriores', () => {
    REMISIONES_WA001.forEach((r, i) => {
      const { id, numero, creadoEn, ...nueva } = r
      void id; void numero; void creadoEn
      expect(validarRemision(nueva, ORDEN_WA001, remisionesWA001(i), maestros()), `remisión ${i + 1}`).toEqual([])
    })
  })
})

describe('validarRemision — envíos', () => {
  it('no se envía a confección más de lo cortado (mensaje claro)', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['10', 50], ['10', 20], ['12', 60]) }),
      ORDEN_WA001, [], maestros(),
    )
    expect(es).toHaveLength(1)
    expect(es[0].mensaje).toBe('Talla 10: quieres enviar 70 pero solo hay 60 disponibles (cortadas sin enviar).')
  })

  it('lo ya enviado descuenta lo disponible', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['08', 1]) }),
      ORDEN_WA001, remisionesWA001(1), maestros(),
    )
    expect(textos(es)).toContain('Talla 08: quieres enviar 1 pero no hay prendas disponibles')
  })

  it('talla que no se cortó: nada disponible', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['14', 5]) }),
      ORDEN_WA001, [], maestros(),
    )
    expect(textos(es)).toBe('Talla 14: quieres enviar 5 pero no hay prendas disponibles (cortadas sin enviar).')
  })

  it('a tintorería se mide por talla sumando todos los tonos', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 30, 'IN'], ['10', 29, 'MO']) }),
      ORDEN_WA001, remisionesWA001(2), maestros(),
    )
    expect(es).toHaveLength(1)
    expect(es[0].mensaje).toBe('Talla 10: quieres enviar 59 pero solo hay 58 disponibles (que volvieron de confección sin enviar).')
  })

  it('lo que tiene el satélite todavía no está disponible para tintorería', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 1, 'IN']) }),
      ORDEN_WA001, remisionesWA001(1), maestros(),
    )
    expect(textos(es)).toContain('no hay prendas disponibles')
  })

  it('a tintorería cada línea debe traer tono', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 10]) }),
      ORDEN_WA001, remisionesWA001(2), maestros(),
    )
    expect(es.some((e) => e.campo === 'lineas[0].tono' && e.mensaje.includes('falta el tono'))).toBe(true)
  })

  it('cualquier tono activo sale de cualquier tela (Negro y Gris desde Velvet Azul)', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 5, 'NG'], ['10', 5, 'GR'], ['12', 3, 'IN']) }),
      ORDEN_WA001, remisionesWA001(2), maestros(),
    )
    expect(es).toEqual([])
  })

  it('un tono inactivo no se puede mandar a tintorería, pero lo que ya está allá sí se recibe', () => {
    const m = maestros()
    m.tonos.find((t) => t.cod === 'GF')!.activo = false
    const envio = remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 5, 'GF']) })
    const es = validarRemision(envio, ORDEN_WA001, remisionesWA001(2), m)
    expect(es).toHaveLength(1)
    expect(es[0].campo).toBe('lineas[0].tono')
    expect(es[0].mensaje).toBe('Talla 10: el tono Gris Frosteado (GF) está inactivo: elige otro tono.')
    // se envió cuando estaba activo y luego se desactivó: el recibo pasa
    const enviado = crearRemision({ ...envio, ordenCorteId: ORDEN_WA001.id })
    const recibo = remision({ tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 5, 'GF']) })
    expect(validarRemision(recibo, ORDEN_WA001, [...remisionesWA001(2), enviado], m)).toEqual([])
  })

  it('tono que no existe', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 5, 'HI']) }),
      ORDEN_WA001, remisionesWA001(2), maestros(),
    )
    expect(textos(es)).toContain('Talla 10: el tono "HI" no existe en los maestros.')
  })

  it('después de tintorería se mide por tono', () => {
    const base = remisionesWA001(4)
    const ok = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS, lineas: lineas(['12', 9, 'MC']) }),
      ORDEN_WA001, base, maestros(),
    )
    expect(ok).toEqual([])
    const mal = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS, lineas: lineas(['12', 10, 'MC']) }),
      ORDEN_WA001, base, maestros(),
    )
    expect(textos(mal)).toBe('Talla 12 Medio Claro (MC): quieres enviar 10 pero solo hay 9 disponibles (que volvieron de tintorería sin enviar).')
    const otroTono = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS, lineas: lineas(['12', 1, 'GF']) }),
      ORDEN_WA001, base, maestros(),
    )
    expect(textos(otroTono)).toContain('no hay prendas disponibles')
  })

  it('la confección solo con el satélite de la orden', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WIG, lineas: lineas(['10', 10]) }),
      ORDEN_WA001, [], maestros(),
    )
    expect(es).toHaveLength(1)
    expect(es[0].campo).toBe('terceroId')
    expect(es[0].mensaje).toContain('es del satélite Wilkin Abuanza')
    expect(es[0].mensaje).toContain('Wilintong Gamez')
  })

  it('el tercero debe ser del tipo del proceso', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.WA, lineas: lineas(['10', 10, 'IN']) }),
      ORDEN_WA001, remisionesWA001(2), maestros(),
    )
    expect(textos(es)).toContain('Wilkin Abuanza no hace tintorería')
  })

  it('el proceso debe estar en la ruta de la orden', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'GARRA', terceroId: ID.WA, lineas: lineas(['10', 10, 'IN']) }),
      ORDEN_WA001, remisionesWA001(4), maestros(),
    )
    expect(es).toHaveLength(1)
    expect(es[0].campo).toBe('proceso')
    expect(es[0].mensaje).toContain('no pasa por garra')
  })

  it('GARRA: cualquier satélite activo', () => {
    const o = { ...ORDEN_WA001, ruta: ['CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO'] } as OrdenCorte
    const r = remision({ tipo: 'ENVIO', proceso: 'GARRA', terceroId: ID.WIG, lineas: lineas(['10', 10, 'IN']) })
    expect(validarRemision(r, o, remisionesWA001(4), maestros())).toEqual([])
    const m = maestros()
    m.terceros.find((t) => t.id === ID.WIG)!.activo = false
    expect(textos(validarRemision(r, o, remisionesWA001(4), m))).toContain('inactivo')
  })

  it('orden anulada: no se registran movimientos', () => {
    const es = validarRemision(
      remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['10', 10]) }),
      anulada, [], maestros(),
    )
    expect(es.map((e) => e.campo)).toEqual(['ordenCorteId'])
    expect(es[0].mensaje).toContain('anulada')
  })

  it('cantidades enteras ≥ 0, al menos una > 0, tallas de la referencia, sin defecto al enviar', () => {
    const m = maestros()
    const env = (ls: NuevaRemision['lineas']) =>
      textos(validarRemision(remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: ls }), ORDEN_WA001, [], m))
    expect(env(lineas(['10', 2.5]))).toContain('número entero')
    expect(env(lineas(['10', -2]))).toContain('número entero')
    expect(env(lineas(['10', 0]))).toContain('al menos una cantidad mayor que 0')
    expect(env([])).toContain('al menos una cantidad mayor que 0')
    expect(env(lineas(['22', 1]))).toContain('La talla 22 no existe en Skinny')
    expect(env(lineas(['10', 5, undefined, 1]))).toContain('el defecto solo se anota al recibir')
  })

  it('fecha de regreso no puede ser antes del envío; insumos enteros', () => {
    const es = validarRemision(
      remision({
        tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-03', fechaEstimadaRegreso: '2026-11-01',
        lineas: lineas(['10', 10]), insumos: [{ insumo: 'Garra', cantidad: 1.5 }],
      }),
      ORDEN_WA001, [], maestros(),
    )
    expect(es.map((e) => e.campo).sort()).toEqual(['fechaEstimadaRegreso', 'insumos[0].cantidad'])
  })

  it('insumos del inventario: el insumo debe existir; los que no van por unidades aceptan decimales', () => {
    const m = maestros()
    m.insumos.push({ id: 'HILO-AZ', nombre: 'Hilo azul', tipo: 'HILO', unidad: 'cono', activo: true })
    const env = (insumos: NuevaRemision['insumos']) =>
      validarRemision(remision({ tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['10', 10]), insumos }), ORDEN_WA001, [], m)
    expect(env([{ insumoId: 'CRE-AZ-12', insumo: 'Cremallera azul 12 cm', cantidad: 10 }, { insumoId: 'HILO-AZ', insumo: '', cantidad: 0.5 }])).toEqual([])
    expect(env([{ insumoId: 'NO-EXISTE', insumo: 'Algo', cantidad: 1 }]).map((e) => e.campo)).toEqual(['insumos[0].insumoId'])
    expect(textos(env([{ insumoId: 'CRE-AZ-12', insumo: '', cantidad: 2.5 }]))).toBe(
      'Cremallera azul 12 cm: la cantidad debe ser un número entero de 0 o más.',
    )
  })
})

describe('validarRemision — recibos', () => {
  it('no se recibe más de lo que el tercero tiene en su poder (por tono)', () => {
    const es = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 21, 'IN']) }),
      ORDEN_WA001, remisionesWA001(3), maestros(),
    )
    expect(es).toHaveLength(1)
    expect(es[0].mensaje).toBe('Talla 10 Industrial (IN): quieres recibir 21 pero Tintorería California solo tiene 20 en su poder.')
  })

  it('el defecto cuenta como recibido físico', () => {
    const es = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 20, 'IN', 1]) }),
      ORDEN_WA001, remisionesWA001(3), maestros(),
    )
    expect(textos(es)).toContain('quieres recibir 21')
  })

  it('recibo de confección se mide por talla', () => {
    const ok = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['10', 58, undefined, 2]) }),
      ORDEN_WA001, remisionesWA001(1), maestros(),
    )
    expect(ok).toEqual([])
    const mal = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['12', 40], ['12', 21]) }),
      ORDEN_WA001, remisionesWA001(1), maestros(),
    )
    expect(textos(mal)).toBe('Talla 12: quieres recibir 61 pero Wilkin Abuanza solo tiene 60 en su poder.')
  })

  it('después del cierre ya no tiene nada en su poder', () => {
    const es = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['10', 2]) }),
      ORDEN_WA001, remisionesWA001(2), maestros(),
    )
    expect(textos(es)).toContain('no tiene prendas de esas en su poder')
  })

  it('no se recibe de otro satélite ni de otra tintorería', () => {
    const m = maestros()
    m.terceros.push({ id: 'tin-otra', tipo: 'TINTORERIA', nombre: 'Tintorería Otra', tarifas: { TINTORERIA: 4000 }, activo: true })
    const conf = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WIG, lineas: lineas(['10', 2]) }),
      ORDEN_WA001, remisionesWA001(1), m,
    )
    expect(conf.map((e) => e.campo)).toEqual(['terceroId'])
    const tin = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: 'tin-otra', lineas: lineas(['10', 2, 'IN']) }),
      ORDEN_WA001, remisionesWA001(3), m,
    )
    expect(textos(tin)).toContain('Tintorería Otra no tiene prendas de esas en su poder')
  })

  it('un recibo de tintorería exige tono', () => {
    const es = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, lineas: lineas(['10', 2]) }),
      ORDEN_WA001, remisionesWA001(3), maestros(),
    )
    expect(textos(es)).toContain('falta el tono')
  })

  it('se puede cerrar sin cantidades si el tercero tiene algo (todo queda como faltante)', () => {
    const cierre = remision({ tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: [], cierraEnvio: true })
    expect(validarRemision(cierre, ORDEN_WA001, remisionesWA001(1), maestros())).toEqual([])
    expect(textos(validarRemision(cierre, ORDEN_WA001, remisionesWA001(2), maestros()))).toContain('no hay nada que cerrar')
  })

  it('un recibo de un tercero inactivo se permite (puede estar devolviendo)', () => {
    const m = maestros()
    m.terceros.find((t) => t.id === ID.WA)!.activo = false
    const es = validarRemision(
      remision({ tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, lineas: lineas(['10', 2]) }),
      ORDEN_WA001, remisionesWA001(1), m,
    )
    expect(es).toEqual([])
  })
})

describe('validarRemision — ruta sin tintorería', () => {
  const o = crearOrden({ curva: { '10': 10 }, ruta: ['CONFECCION', 'ACABADO'] })
  const rs = [
    crearRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-02', lineas: lineas(['10', 10]) }),
    crearRemision({ ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-10', lineas: lineas(['10', 10]) }),
  ]
  it('no exige tono y se mide por talla', () => {
    const env = (ls: NuevaRemision['lineas']) =>
      validarRemision({ ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS, fecha: '2026-11-11', registradoPor: 'x', lineas: ls }, o, rs, maestros())
    expect(env(lineas(['10', 10]))).toEqual([])
    expect(textos(env(lineas(['10', 11])))).toContain('quieres enviar 11 pero solo hay 10 disponibles')
  })
})

// ---------------- Calidad ----------------

describe('validarInspeccion', () => {
  const nueva = (p: Partial<NuevaInspeccion> = {}): NuevaInspeccion => {
    const { id, creadoEn, ...resto } = structuredClone(INSPECCIONES_WA001[0])
    void id; void creadoEn
    return { ...resto, ...p }
  }

  it('acepta la revisión real cuando todo volvió de acabados', () => {
    expect(validarInspeccion(nueva(), ORDEN_WA001, remisionesWA001(6), [])).toEqual([])
  })

  it('no se revisa lo que no ha vuelto del último proceso', () => {
    const es = validarInspeccion(nueva(), ORDEN_WA001, remisionesWA001(5), [])
    expect(textos(es)).toContain('Talla 10 tono IN: quieres revisar 20 pero no hay prendas pendientes por revisar (lo que volvió de acabados')
  })

  it('no se revisa dos veces lo mismo', () => {
    const es = validarInspeccion(
      nueva({ lineas: [{ talla: '10', tono: 'IN', revisado: 1, primera: 1, segunda: 0 }], motivos: {} }),
      ORDEN_WA001, remisionesWA001(6), INSPECCIONES_WA001,
    )
    expect(textos(es)).toContain('no hay prendas pendientes')
  })

  it('revisión parcial y más de lo pendiente', () => {
    const parcial = nueva({ lineas: [{ talla: '12', tono: 'MC', revisado: 5, primera: 5, segunda: 0 }], motivos: {} })
    const previas = [{ ...INSPECCIONES_WA001[0], lineas: [{ talla: '12', tono: 'MC', revisado: 5, primera: 5, segunda: 0 }] }]
    expect(textos(validarInspeccion(parcial, ORDEN_WA001, remisionesWA001(6), previas))).toContain(
      'Talla 12 tono MC: quieres revisar 5 pero solo hay 4 pendientes',
    )
  })

  it('revisado debe ser primera + segunda', () => {
    const es = validarInspeccion(
      nueva({ lineas: [{ talla: '10', tono: 'IN', revisado: 20, primera: 18, segunda: 1 }], motivos: {} }),
      ORDEN_WA001, remisionesWA001(6), [],
    )
    expect(textos(es)).toContain('revisadas (20) debe ser igual a primera (18) + segunda (1)')
  })

  it('motivos no pueden sumar más que la segunda; cantidades enteras; al menos una línea', () => {
    expect(textos(validarInspeccion(nueva({ motivos: { COSTURA: 3 } }), ORDEN_WA001, remisionesWA001(6), []))).toContain(
      'suman 3 pero solo hay 2 en segunda',
    )
    expect(textos(validarInspeccion(
      nueva({ lineas: [{ talla: '10', tono: 'IN', revisado: 1.5, primera: 1.5, segunda: 0 }], motivos: {} }),
      ORDEN_WA001, remisionesWA001(6), [],
    ))).toContain('número entero')
    expect(textos(validarInspeccion(nueva({ lineas: [], motivos: {} }), ORDEN_WA001, remisionesWA001(6), []))).toContain('al menos una talla')
  })

  it('orden anulada', () => {
    expect(textos(validarInspeccion(nueva(), anulada, remisionesWA001(6), []))).toContain('anulada')
  })
})

// ---------------- Ingreso ----------------

describe('validarIngreso', () => {
  const nuevo = (p: Partial<NuevoIngreso> = {}): NuevoIngreso => {
    const { id, creadoEn, ...resto } = structuredClone(INGRESOS_WA001[0])
    void id; void creadoEn
    return { ...resto, ...p }
  }

  it('acepta el ingreso real (primera y segunda)', () => {
    expect(validarIngreso(nuevo(), ORDEN_WA001, INSPECCIONES_WA001, [])).toEqual([])
  })

  it('no ingresa más primera de la aprobada', () => {
    const es = validarIngreso(
      nuevo({ lineas: [{ talla: '10', tono: 'IN', cantidad: 20, calidad: 'PRIMERA' }] }),
      ORDEN_WA001, INSPECCIONES_WA001, [],
    )
    expect(es).toHaveLength(1)
    expect(es[0].mensaje).toBe('Talla 10 tono IN: quieres ingresar 20 en primera pero solo hay 19 revisadas en primera sin ingresar.')
  })

  it('no ingresa segunda que no se rechazó', () => {
    const es = validarIngreso(
      nuevo({ lineas: [{ talla: '08', tono: 'IN', cantidad: 1, calidad: 'SEGUNDA' }] }),
      ORDEN_WA001, INSPECCIONES_WA001, [],
    )
    expect(textos(es)).toContain('no hay prendas en segunda revisadas sin ingresar')
  })

  it('lo ya ingresado no se vuelve a ingresar', () => {
    const es = validarIngreso(
      nuevo({ lineas: [{ talla: '12', tono: 'MO', cantidad: 1, calidad: 'PRIMERA' }] }),
      ORDEN_WA001, INSPECCIONES_WA001, INGRESOS_WA001,
    )
    expect(textos(es)).toContain('quieres ingresar 1 en primera pero no hay')
  })

  it('sin inspección no se ingresa nada; bodega y cantidades obligatorias', () => {
    expect(textos(validarIngreso(nuevo(), ORDEN_WA001, [], []))).toContain('no hay prendas en primera')
    expect(textos(validarIngreso(nuevo({ bodega: '' }), ORDEN_WA001, INSPECCIONES_WA001, []))).toContain('bodega')
    expect(textos(validarIngreso(nuevo({ lineas: [] }), ORDEN_WA001, INSPECCIONES_WA001, []))).toContain('al menos una cantidad')
    expect(textos(validarIngreso(
      nuevo({ lineas: [{ talla: '10', tono: 'IN', cantidad: -1, calidad: 'PRIMERA' }] }), ORDEN_WA001, INSPECCIONES_WA001, [],
    ))).toContain('número entero')
  })

  it('orden anulada', () => {
    expect(textos(validarIngreso(nuevo(), anulada, INSPECCIONES_WA001, []))).toContain('anulada')
  })
})

// ---------------- Reasignar ----------------

describe('puedeReasignarSatelite', () => {
  it('solo mientras no haya envío a confección', () => {
    expect(puedeReasignarSatelite(ORDEN_WA001, [])).toBe(true)
    expect(puedeReasignarSatelite(ORDEN_WA001, remisionesWA001(1))).toBe(false)
    const otra = remisionesWA001(1).map((r) => ({ ...r, ordenCorteId: 'otra' }))
    expect(puedeReasignarSatelite(ORDEN_WA001, otra)).toBe(true)
  })
  it('una orden anulada no se reasigna', () => {
    expect(puedeReasignarSatelite(anulada, [])).toBe(false)
  })
})
