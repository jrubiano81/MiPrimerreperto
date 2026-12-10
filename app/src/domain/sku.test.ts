import { describe, expect, it } from 'vitest'
import { ean13, skuDe } from './sku'
import { REFERENCIAS } from './fixtures'

const ref = (cod: string) => REFERENCIAS.find((r) => r.cod === cod)!

describe('skuDe', () => {
  it('arma CATEGORIA-REF-TALLA-TONO', () => {
    expect(skuDe(ref('SK'), '10', 'NG')).toBe('PT-SK-10-NG')
    expect(skuDe(ref('FL'), '06', 'MO')).toBe('FA-FL-06-MO')
    expect(skuDe(ref('CF'), 'XL', 'FA2')).toBe('CH-CF-XL-FA2')
  })
})

describe('ean13', () => {
  it('calcula el dígito de control estándar', () => {
    expect(ean13('400638133393')).toBe('4006381333931')
    expect(ean13('590123412345')).toBe('5901234123457')
    expect(ean13('770000000000')).toBe('7700000000002')
    expect(ean13('000000000000')).toBe('0000000000000')
  })
  it('el resultado pasa la verificación EAN-13', () => {
    const codigo = ean13('770123400001')
    const suma = [...codigo].reduce((s, c, i) => s + Number(c) * (i % 2 === 0 ? 1 : 3), 0)
    expect(suma % 10).toBe(0)
  })
  it('lanza error si no son exactamente 12 dígitos', () => {
    expect(() => ean13('12345')).toThrow()
    expect(() => ean13('4006381333931')).toThrow()
    expect(() => ean13('40063813339A')).toThrow()
    expect(() => ean13('')).toThrow()
  })
})
