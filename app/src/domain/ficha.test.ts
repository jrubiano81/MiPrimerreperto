import { describe, expect, it } from 'vitest'
import { insumosDeOrden, techo, telaEstimada } from './ficha'
import type { Referencia } from './types'
import { ORDEN_WA001, maestros } from './fixtures'

const ref = (cod: string, m = maestros()) => m.referencias.find((r) => r.cod === cod)!
const comoMapa = (xs: { insumoId: string; cantidad: number }[]) => Object.fromEntries(xs.map((x) => [x.insumoId, x.cantidad]))

describe('insumosDeOrden', () => {
  it('ejemplo de la ficha: Skinny 06–20, cremallera azul 12 cm (06/08/10) y 15 cm (12–20)', () => {
    const m = maestros()
    const skinny: Referencia = {
      ...ref('SK', m),
      ficha: [
        { insumoId: 'CRE-AZ-12', cantidad: 1, tallas: ['06', '08', '10'] },
        { insumoId: 'CRE-AZ-15', cantidad: 1, tallas: ['12', '14', '16', '18', '20'] },
      ],
    }
    expect(insumosDeOrden(skinny, { '06': 10, '08': 20, '12': 30 }, 'tela-velvet-azul', m)).toEqual([
      { insumoId: 'CRE-AZ-12', cantidad: 30, seEntregaEn: 'CONFECCION' },
      { insumoId: 'CRE-AZ-15', cantidad: 30, seEntregaEn: 'CONFECCION' },
    ])
  })

  it('WA001 en Velvet Azul: lo mismo que quedó en la orden (cremallera azul, etiqueta, botón y cartón a acabados)', () => {
    expect(insumosDeOrden(ref('SK'), ORDEN_WA001.curva, ORDEN_WA001.telaId, maestros())).toEqual(ORDEN_WA001.insumosRequeridos)
  })

  it('la cremallera negra solo sale con telas negras', () => {
    const curva = { '06': 5, '10': 5, '14': 8, '20': 2 }
    const negra = comoMapa(insumosDeOrden(ref('SK'), curva, 'tela-magnun-negra-115', maestros()))
    expect(negra).toEqual({
      'CRE-NG-12': 10, 'CRE-NG-15': 10, 'ETQ-TALLA': 20, 'INS-LAVADO': 20, GARRA: 20, BOTON: 20, CARTON: 20,
    })
    const azul = comoMapa(insumosDeOrden(ref('SK'), curva, 'tela-croscros-azul', maestros()))
    expect(azul['CRE-AZ-12']).toBe(10)
    expect(azul['CRE-AZ-15']).toBe(10)
    expect(azul['CRE-NG-12']).toBeUndefined()
  })

  it('sin tela: las líneas que dependen de la tela no aplican', () => {
    const r = insumosDeOrden(ref('SK'), { '10': 4 }, undefined, maestros())
    expect(r.map((x) => x.insumoId)).toEqual(['ETQ-TALLA', 'INS-LAVADO', 'GARRA', 'BOTON', 'CARTON'])
  })

  it('seEntregaEn sale del insumo (CONFECCION por defecto)', () => {
    const r = insumosDeOrden(ref('SK'), { '10': 4 }, undefined, maestros())
    expect(r.find((x) => x.insumoId === 'GARRA')!.seEntregaEn).toBe('CONFECCION')
    expect(r.find((x) => x.insumoId === 'BOTON')!.seEntregaEn).toBe('ACABADO')
  })

  it('decimales: redondea hacia arriba después de agrupar y sin ruido de coma flotante', () => {
    const m = maestros()
    m.insumos.push({ id: 'HILO-AZ', nombre: 'Hilo azul', tipo: 'HILO', unidad: 'cono', activo: true })
    const r: Referencia = {
      ...ref('SK', m),
      ficha: [
        { insumoId: 'HILO-AZ', cantidad: 0.05 },
        { insumoId: 'CRE-AZ-12', cantidad: 0.5, tallas: ['06'] },
        { insumoId: 'CRE-AZ-12', cantidad: 0.5, tallas: ['06'] },
      ],
    }
    expect(comoMapa(insumosDeOrden(r, { '06': 140 }, undefined, m))).toEqual({ 'HILO-AZ': 7, 'CRE-AZ-12': 140 })
    expect(comoMapa(insumosDeOrden(r, { '06': 141 }, undefined, m))['HILO-AZ']).toBe(8)
    expect(comoMapa(insumosDeOrden(r, { '06': 3 }, undefined, m))).toEqual({ 'HILO-AZ': 1, 'CRE-AZ-12': 3 })
    expect(techo(140 * 0.05)).toBe(7)
  })

  it('ignora insumos inactivos o que no existen, y los que quedan en 0', () => {
    const m = maestros()
    m.insumos.find((i) => i.id === 'GARRA')!.activo = false
    const r: Referencia = { ...ref('SK', m), ficha: [...ref('SK', m).ficha!, { insumoId: 'NO-EXISTE', cantidad: 1 }] }
    const res = comoMapa(insumosDeOrden(r, { '12': 10 }, 'tela-velvet-azul', m))
    expect(res.GARRA).toBeUndefined()
    expect(res['NO-EXISTE']).toBeUndefined()
    expect(res['CRE-AZ-12']).toBeUndefined() // ninguna talla 06/08/10
    expect(res['CRE-AZ-15']).toBe(10)
  })

  it('referencia sin ficha: no pide insumos', () => {
    expect(insumosDeOrden(ref('BG'), { '10': 10 }, 'tela-oslo', maestros())).toEqual([])
  })
})

describe('telaEstimada', () => {
  // Americano Cross: 1,14 m por prenda medido con tela de 1,50 m de ancho.
  const ac = () => ref('AC')

  it('rollos de 1,48 y 1,52 (promedio 1,50): sin ajuste', () => {
    expect(telaEstimada(ac(), 100, 1.5)).toEqual({ porConsumo: 114, porTrazo: null, consumoAjustadoM: 1.14 })
  })

  it('tela más angosta (1,48 m) → más metros; más ancha (1,52 m) → menos', () => {
    // 1,14 × 1,50 / 1,48 = 1,1554…
    expect(telaEstimada(ac(), 100, 1.48)).toEqual({ porConsumo: 115.54, porTrazo: null, consumoAjustadoM: 1.16 })
    // 1,14 × 1,50 / 1,52 = 1,125
    expect(telaEstimada(ac(), 100, 1.52).porConsumo).toBe(112.5)
  })

  it('sin ancho promedio o sin ancho de referencia: consumo estándar', () => {
    expect(telaEstimada(ac(), 140, undefined).porConsumo).toBe(159.6)
    const sinAncho = { ...ac(), anchoConsumoM: undefined }
    expect(telaEstimada(sinAncho, 140, 1.48)).toMatchObject({ porConsumo: 159.6, consumoAjustadoM: 1.14 })
  })

  it('por trazo: largo × capas', () => {
    expect(telaEstimada(ac(), 100, 1.5, { largoM: 5.2, capas: 45 }).porTrazo).toBe(234)
    expect(telaEstimada(ac(), 100, 1.5, { largoM: 5.2 }).porTrazo).toBeNull()
    expect(telaEstimada(ac(), 100, 1.5, {}).porTrazo).toBeNull()
  })

  it('referencia sin consumo: null', () => {
    expect(telaEstimada(ref('BG'), 100, 1.5, { largoM: 4, capas: 40 })).toEqual({ porConsumo: null, porTrazo: 160, consumoAjustadoM: null })
  })
})
