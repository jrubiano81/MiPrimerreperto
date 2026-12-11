import { describe, expect, it } from 'vitest'
import {
  anchoPromedio, insumosParaEnvio, piezasPorEnviar, saldoRollos, siguienteCodigoRollo, stockMateriales,
  validarMovimientoMaterial,
} from './materiales'
import { insumosDeOrden } from './ficha'
import type { OrdenCorte, Remision } from './types'
import {
  ID, ORDEN_WA001, crearMovimiento, crearOrden, crearRemision, crearRollo, entradaDeRollo, lineas, maestros,
  remisionesWA001,
} from './fixtures'

const CC_AZUL = 'tela-croscros-azul'

/** CrosCros Azul: R0001 (1,48 m) y R0002 (1,52 m) de 50 m; R0003 (1,50 m) de 30 m ya gastado. */
function bodegaTelas() {
  const rollos = [
    crearRollo({ id: 'r1', codigo: 'R0001', telaId: CC_AZUL, metros: 50, anchoM: 1.48, costoMetro: 13600 }),
    crearRollo({ id: 'r2', codigo: 'R0002', telaId: CC_AZUL, metros: 50, anchoM: 1.52 }),
    crearRollo({ id: 'r3', codigo: 'R0003', telaId: CC_AZUL, metros: 30, anchoM: 1.5 }),
  ]
  const movimientos = [
    ...rollos.map(entradaDeRollo),
    crearMovimiento({ tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r1', cantidad: -20, ordenCorteId: 'o-x' }),
    crearMovimiento({ tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r3', cantidad: -30, ordenCorteId: 'o-x' }),
  ]
  return { rollos, movimientos }
}

describe('saldoRollos y anchoPromedio', () => {
  it('saldo de cada rollo = suma de sus movimientos', () => {
    const { rollos, movimientos } = bodegaTelas()
    expect(saldoRollos(rollos, movimientos)).toEqual(new Map([['r1', 30], ['r2', 50], ['r3', 0]]))
  })

  it('rollo sin movimientos queda en 0; sin ruido de coma flotante', () => {
    const r = crearRollo({ id: 'r9', codigo: 'R0009', telaId: CC_AZUL, metros: 50.3, anchoM: 1.5 })
    const ms = [entradaDeRollo(r), crearMovimiento({ tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r9', cantidad: -12.1 })]
    expect(saldoRollos([r], ms).get('r9')).toBe(38.2)
    expect(saldoRollos([r], []).get('r9')).toBe(0)
  })

  it('rollos de 1,48 y 1,52 con los mismos metros: promedio 1,50', () => {
    const rollos = [
      crearRollo({ id: 'a', codigo: 'R0001', telaId: CC_AZUL, metros: 50, anchoM: 1.48 }),
      crearRollo({ id: 'b', codigo: 'R0002', telaId: CC_AZUL, metros: 50, anchoM: 1.52 }),
    ]
    expect(anchoPromedio(CC_AZUL, rollos, rollos.map(entradaDeRollo))).toBe(1.5)
  })

  it('ponderado por saldo y sin los rollos gastados: (30 × 1,48 + 50 × 1,52) / 80 = 1,505', () => {
    const { rollos, movimientos } = bodegaTelas()
    expect(anchoPromedio(CC_AZUL, rollos, movimientos)).toBe(1.505)
  })

  it('un rollo en negativo (se anotó más de lo que traía) no cuenta; sin rollos con saldo: undefined', () => {
    const { rollos, movimientos } = bodegaTelas()
    movimientos.push(crearMovimiento({ tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r2', cantidad: -52 }))
    expect(saldoRollos(rollos, movimientos).get('r2')).toBe(-2)
    expect(anchoPromedio(CC_AZUL, rollos, movimientos)).toBe(1.48)
    expect(anchoPromedio('tela-oslo', rollos, movimientos)).toBeUndefined()
  })
})

describe('stockMateriales', () => {
  function escenario() {
    const { rollos, movimientos } = bodegaTelas()
    const m = maestros()
    m.insumos.push({ id: 'VIEJO', nombre: 'Insumo viejo', tipo: 'OTRO', unidad: 'und', activo: false })
    movimientos.push(
      crearMovimiento({ tipo: 'ENTRADA', material: 'INSUMO', materialId: 'CRE-AZ-12', cantidad: 500 }),
      crearMovimiento({ tipo: 'ENTRADA', material: 'INSUMO', materialId: 'CRE-AZ-15', cantidad: 100 }),
      // WA001 pide 80 de 12 cm (entregadas todas) y 60 de 15 cm (entregadas 40)
      crearMovimiento({ tipo: 'ENTREGA_TALLER', material: 'INSUMO', materialId: 'CRE-AZ-12', cantidad: -80, ordenCorteId: ORDEN_WA001.id }),
      crearMovimiento({ tipo: 'ENTREGA_TALLER', material: 'INSUMO', materialId: 'CRE-AZ-15', cantidad: -40, ordenCorteId: ORDEN_WA001.id }),
    )
    const otra = crearOrden({ insumosRequeridos: [{ insumoId: 'CRE-AZ-12', cantidad: 30, seEntregaEn: 'CONFECCION' }] })
    const anulada = crearOrden({
      insumosRequeridos: [{ insumoId: 'CRE-AZ-12', cantidad: 100, seEntregaEn: 'CONFECCION' }],
      anulada: { fecha: '2026-12-01T00:00:00-05:00', motivo: 'x', por: 'y' },
    })
    return { m, rollos, movimientos, ordenes: [ORDEN_WA001, otra, anulada] }
  }

  it('todas las telas e insumos activos, aunque estén en 0', () => {
    const { m, rollos, movimientos, ordenes } = escenario()
    const s = stockMateriales(m, rollos, movimientos, ordenes)
    expect(s.filter((x) => x.material === 'TELA')).toHaveLength(8)
    expect(s.filter((x) => x.material === 'INSUMO')).toHaveLength(9)
    expect(s.find((x) => x.materialId === 'VIEJO')).toBeUndefined()
    expect(s.find((x) => x.materialId === 'tela-oslo')).toMatchObject({ saldo: 0, valor: 0, rollosConSaldo: 0, anchoPromedioM: undefined })
  })

  it('tela: saldo, ancho promedio, rollos con saldo, valor y mínimo', () => {
    const { m, rollos, movimientos, ordenes } = escenario()
    expect(stockMateriales(m, rollos, movimientos, ordenes).find((x) => x.materialId === CC_AZUL)).toEqual({
      material: 'TELA', materialId: CC_AZUL, nombre: 'CrosCros Azul', unidad: 'm',
      saldo: 80, comprometido: 0, disponible: 80, stockMinimo: 80, bajoMinimo: false,
      anchoPromedioM: 1.505, rollosConSaldo: 2, valor: 80 * 13600,
    })
    movimientos.push(crearMovimiento({ tipo: 'AJUSTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r2', cantidad: -0.5 }))
    expect(stockMateriales(m, rollos, movimientos, ordenes).find((x) => x.materialId === CC_AZUL)!.bajoMinimo).toBe(true)
  })

  it('insumos: comprometido = requerido − entregado de órdenes vigentes; bajo mínimo con lo disponible', () => {
    const { m, rollos, movimientos, ordenes } = escenario()
    const s = stockMateriales(m, rollos, movimientos, ordenes)
    // 12 cm: WA001 ya recibió sus 80; la otra orden pide 30; la anulada no cuenta
    expect(s.find((x) => x.materialId === 'CRE-AZ-12')).toEqual({
      material: 'INSUMO', materialId: 'CRE-AZ-12', nombre: 'Cremallera azul 12 cm', unidad: 'und',
      saldo: 420, comprometido: 30, disponible: 390, stockMinimo: 200, bajoMinimo: false, valor: 420 * 454,
    })
    // 15 cm: quedan 60, faltan 20 por entregar a WA001 → disponible 40 < 200
    expect(s.find((x) => x.materialId === 'CRE-AZ-15')).toMatchObject({ saldo: 60, comprometido: 20, disponible: 40, bajoMinimo: true, valor: 60 * 538 })
    // etiqueta: nada en bodega y 140 comprometidas → disponible negativo, valor 0, sin mínimo
    expect(s.find((x) => x.materialId === 'ETQ-TALLA')).toMatchObject({ saldo: 0, comprometido: 140, disponible: -140, bajoMinimo: false, valor: 0 })
  })

  it('saldo negativo no da valor negativo', () => {
    const { m, rollos, ordenes } = escenario()
    const ms = [crearMovimiento({ tipo: 'AJUSTE', material: 'INSUMO', materialId: 'BOTON', cantidad: -5 })]
    expect(stockMateriales(m, rollos, ms, ordenes).find((x) => x.materialId === 'BOTON')).toMatchObject({ saldo: -5, valor: 0 })
  })
})

describe('siguienteCodigoRollo', () => {
  const r = (codigo: string) => crearRollo({ id: codigo, codigo, telaId: CC_AZUL, metros: 1, anchoM: 1.5 })
  it('R0001, R0002… sigue después del mayor; R10000 después de R9999', () => {
    expect(siguienteCodigoRollo([])).toBe('R0001')
    expect(siguienteCodigoRollo([r('R0001'), r('R0009'), r('R0003')])).toBe('R0010')
    expect(siguienteCodigoRollo([r('R9999')])).toBe('R10000')
    expect(siguienteCodigoRollo([r('X12'), r('R00A1'), r('R0002')])).toBe('R0003')
  })
})

describe('insumosParaEnvio', () => {
  const envioConf = (orden: OrdenCorte, ls: Remision['lineas'], insumos: Remision['insumos'], fecha = '2026-11-03') =>
    crearRemision({ ordenCorteId: orden.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha, lineas: ls, insumos })

  it('envío completo: todo lo que pide la ficha para confección', () => {
    expect(insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 140, [], maestros())).toEqual([
      { insumoId: 'CRE-AZ-12', nombre: 'Cremallera azul 12 cm', cantidad: 80 },
      { insumoId: 'CRE-AZ-15', nombre: 'Cremallera azul 15 cm', cantidad: 60 },
      { insumoId: 'ETQ-TALLA', nombre: 'Etiqueta de talla', cantidad: 140 },
      { insumoId: 'INS-LAVADO', nombre: 'Instrucciones de lavado', cantidad: 140 },
      { insumoId: 'GARRA', nombre: 'Garra', cantidad: 140 },
    ])
  })

  it('envíos parciales: proporcional, redondeado hacia arriba, y el segundo envío completa lo pendiente', () => {
    const p1 = insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 50, [], maestros())
    // 80 × 50/140 = 28,6 → 29; 60 × 50/140 = 21,4 → 22; 140 × 50/140 = 50
    expect(p1.map((x) => [x.insumoId, x.cantidad])).toEqual([
      ['CRE-AZ-12', 29], ['CRE-AZ-15', 22], ['ETQ-TALLA', 50], ['INS-LAVADO', 50], ['GARRA', 50],
    ])
    const r1 = envioConf(ORDEN_WA001, lineas(['08', 20], ['10', 30]), p1.map((x) => ({ insumoId: x.insumoId, insumo: x.nombre, cantidad: x.cantidad })))
    expect(piezasPorEnviar(ORDEN_WA001, 'CONFECCION', [r1])).toBe(90)
    // la mitad de lo que falta: 51 × 45/90 = 25,5 → 26; 38 × 45/90 = 19
    expect(insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 45, [r1], maestros()).map((x) => x.cantidad)).toEqual([26, 19, 45, 45, 45])
    // el resto completo
    expect(insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 90, [r1], maestros()).map((x) => x.cantidad)).toEqual([51, 38, 90, 90, 90])
  })

  it('lo ya entregado completo no se vuelve a proponer', () => {
    const r1 = remisionesWA001(1)
    expect(insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 10, r1, maestros())).toEqual([])
    // remisiones de otra orden no cuentan
    const ajenas = r1.map((r) => ({ ...r, ordenCorteId: 'otra' }))
    expect(insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 140, ajenas, maestros())).toHaveLength(5)
  })

  it('acabados: botón y cartón; descuenta los faltantes de procesos anteriores', () => {
    const rs = remisionesWA001(4) // volvió de tintorería: 137 (faltaron 3 en confección)
    expect(piezasPorEnviar(ORDEN_WA001, 'ACABADO', rs)).toBe(137)
    expect(insumosParaEnvio(ORDEN_WA001, 'ACABADO', 137, rs, maestros())).toEqual([
      { insumoId: 'BOTON', nombre: 'Botón', cantidad: 140 },
      { insumoId: 'CARTON', nombre: 'Cartón', cantidad: 140 },
    ])
    // 140 × 60/137 = 61,3 → 62
    expect(insumosParaEnvio(ORDEN_WA001, 'ACABADO', 60, rs, maestros()).map((x) => x.cantidad)).toEqual([62, 62])
  })

  it('sin insumos requeridos para ese proceso, sin piezas o sin ficha: nada', () => {
    expect(insumosParaEnvio(ORDEN_WA001, 'GARRA', 100, [], maestros())).toEqual([])
    expect(insumosParaEnvio({ ...ORDEN_WA001, insumosRequeridos: undefined }, 'CONFECCION', 100, [], maestros())).toEqual([])
    expect(insumosParaEnvio(ORDEN_WA001, 'CONFECCION', 0, [], maestros())).toEqual([])
  })

  describe('con curvaEnvio: por talla según la ficha', () => {
    // Skinny en Velvet Azul: 06:10, 08:20, 10:20 (12 cm = 50) y 12:30, 14:20 (15 cm = 50)
    const m = maestros()
    const curva = { '06': 10, '08': 20, '10': 20, '12': 30, '14': 20 }
    const orden = crearOrden({
      referenciaCod: 'SK', telaId: 'tela-velvet-azul', curva,
      insumosRequeridos: insumosDeOrden(m.referencias.find((r) => r.cod === 'SK')!, curva, 'tela-velvet-azul', m),
    })

    it('si la talla 06 va en 0 no se proponen sus cremalleras (35 y 45, no 40 y 40)', () => {
      const curvaEnvio = { '06': 0, '08': 20, '10': 15, '12': 30, '14': 15 } // 80 piezas
      const proporcional = insumosParaEnvio(orden, 'CONFECCION', 80, [], m)
      expect(proporcional.slice(0, 2).map((x) => x.cantidad)).toEqual([40, 40])
      expect(insumosParaEnvio(orden, 'CONFECCION', 80, [], m, curvaEnvio)).toEqual([
        { insumoId: 'CRE-AZ-12', nombre: 'Cremallera azul 12 cm', cantidad: 35 },
        { insumoId: 'CRE-AZ-15', nombre: 'Cremallera azul 15 cm', cantidad: 45 },
        { insumoId: 'ETQ-TALLA', nombre: 'Etiqueta de talla', cantidad: 80 },
        { insumoId: 'INS-LAVADO', nombre: 'Instrucciones de lavado', cantidad: 80 },
        { insumoId: 'GARRA', nombre: 'Garra', cantidad: 80 },
      ])
    })

    it('se limita a lo pendiente de la orden (requerido − ya entregado)', () => {
      const r1 = envioConf(orden, lineas(['06', 10], ['08', 20], ['10', 15]), [
        { insumoId: 'CRE-AZ-12', insumo: 'Cremallera 12 cm', cantidad: 48 }, // se entregaron 3 de más
        { insumoId: 'ETQ-TALLA', insumo: 'Etiqueta de talla', cantidad: 45 },
      ])
      const resto = insumosParaEnvio(orden, 'CONFECCION', 55, [r1], m, { '10': 5, '12': 30, '14': 20 })
      expect(resto.map((x) => [x.insumoId, x.cantidad])).toEqual([
        ['CRE-AZ-12', 2], // por talla serían 5, pero solo quedan 50 − 48
        ['CRE-AZ-15', 50],
        ['ETQ-TALLA', 55],
        ['INS-LAVADO', 55],
        ['GARRA', 55],
      ])
    })

    it('solo los insumos que se entregan en ese proceso; curva vacía: nada', () => {
      expect(insumosParaEnvio(orden, 'ACABADO', 0, [], m, { '12': 4 }).map((x) => [x.insumoId, x.cantidad])).toEqual([
        ['BOTON', 4], ['CARTON', 4],
      ])
      expect(insumosParaEnvio(orden, 'CONFECCION', 0, [], m, {})).toEqual([])
    })

    it('con tela negra propone cremallera negra solo si la orden la requiere', () => {
      const negra = { ...orden, telaId: 'tela-magnun-negra-115' } // la foto de la orden pide azul
      expect(insumosParaEnvio(negra, 'CONFECCION', 0, [], m, { '06': 5 }).map((x) => x.insumoId)).toEqual([
        'ETQ-TALLA', 'INS-LAVADO', 'GARRA',
      ])
    })
  })
})

describe('validarMovimientoMaterial', () => {
  const { rollos } = bodegaTelas()
  const v = (p: Partial<Parameters<typeof validarMovimientoMaterial>[0]>) =>
    validarMovimientoMaterial(
      { fecha: '2026-12-05', tipo: 'ENTRADA', material: 'INSUMO', materialId: 'CRE-AZ-12', cantidad: 500, ...p },
      maestros(),
      rollos,
    )
  const campos = (es: { campo: string }[]) => es.map((e) => e.campo)

  it('acepta movimientos válidos', () => {
    expect(v({})).toEqual([])
    expect(v({ tipo: 'DEVOLUCION', cantidad: 3 })).toEqual([])
    expect(v({ tipo: 'AJUSTE', cantidad: -2 })).toEqual([])
    expect(v({ tipo: 'AJUSTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r2', cantidad: -1.3 })).toEqual([])
    expect(v({ tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: CC_AZUL, rolloId: 'r1', cantidad: -20.5 })).toEqual([])
    expect(v({ tipo: 'ENTREGA_TALLER', cantidad: -80 })).toEqual([])
  })

  it('signos: entrada y devolución positivas, ajuste ≠ 0, consumo y entrega negativos', () => {
    expect(campos(v({ cantidad: 0 }))).toEqual(['cantidad'])
    expect(campos(v({ tipo: 'DEVOLUCION', cantidad: -3 }))).toEqual(['cantidad'])
    expect(v({ tipo: 'AJUSTE', cantidad: 0 })[0].mensaje).toContain('un ajuste de 0')
    expect(campos(v({ tipo: 'ENTREGA_TALLER', cantidad: 80 }))).toEqual(['cantidad'])
    expect(campos(v({ cantidad: Number.NaN }))).toEqual(['cantidad'])
  })

  it('insumos por unidades van enteros', () => {
    expect(v({ cantidad: 2.5 })[0].mensaje).toBe('Cremallera azul 12 cm: se cuenta por unidades, la cantidad debe ser un número entero.')
  })

  it('el material debe existir; fecha y tipo válidos', () => {
    expect(campos(v({ materialId: 'NO' }))).toEqual(['materialId'])
    expect(campos(v({ material: 'TELA', materialId: 'NO', rolloId: 'r1' }))).toEqual(['materialId', 'rolloId'])
    expect(campos(v({ fecha: '05/12/2026' }))).toEqual(['fecha'])
    expect(campos(v({ tipo: 'REGALO' as never }))).toEqual(['tipo'])
  })

  it('la tela se mueve por rollo, y el rollo debe ser de esa tela; los insumos no llevan rollo', () => {
    expect(campos(v({ material: 'TELA', materialId: CC_AZUL }))).toEqual(['rolloId'])
    expect(campos(v({ material: 'TELA', materialId: CC_AZUL, rolloId: 'no' }))).toEqual(['rolloId'])
    expect(v({ material: 'TELA', materialId: 'tela-oslo', rolloId: 'r1' })[0].mensaje).toBe('El rollo R0001 no es de Oslo.')
    expect(campos(v({ rolloId: 'r1' }))).toEqual(['rolloId'])
  })
})
