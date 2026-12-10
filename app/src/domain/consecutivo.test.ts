import { describe, expect, it } from 'vitest'
import {
  formatearCodigoSatelite, siguienteConsecutivoSatelite, siguienteNumeroOrden, validarPrefijo,
} from './consecutivo'
import { ID, crearOrden, maestros } from './fixtures'

describe('formatearCodigoSatelite', () => {
  it('rellena a 3 dígitos', () => {
    expect(formatearCodigoSatelite('WA', 1)).toBe('WA001')
    expect(formatearCodigoSatelite('WIG', 27)).toBe('WIG027')
    expect(formatearCodigoSatelite('JSQ', 999)).toBe('JSQ999')
  })
  it('después de 999 sigue con 4 dígitos (no se reinicia)', () => {
    expect(formatearCodigoSatelite('WA', 1000)).toBe('WA1000')
    expect(formatearCodigoSatelite('WA', 12345)).toBe('WA12345')
  })
})

describe('siguienteConsecutivoSatelite', () => {
  it('empieza en 1 si el satélite no tiene órdenes', () => {
    expect(siguienteConsecutivoSatelite([], ID.WA)).toBe(1)
  })
  it('cada satélite lleva su consecutivo independiente (WA y WIG)', () => {
    const ordenes = [
      crearOrden({ sateliteId: ID.WA, consecutivoSatelite: 1 }),
      crearOrden({ sateliteId: ID.WA, consecutivoSatelite: 2 }),
      crearOrden({ sateliteId: ID.WIG, consecutivoSatelite: 1 }),
      crearOrden({ sateliteId: ID.WA, consecutivoSatelite: 3 }),
    ]
    expect(siguienteConsecutivoSatelite(ordenes, ID.WA)).toBe(4)
    expect(siguienteConsecutivoSatelite(ordenes, ID.WIG)).toBe(2)
    expect(siguienteConsecutivoSatelite(ordenes, ID.WIM)).toBe(1)
  })
  it('cuenta también las anuladas: el código nunca se reutiliza', () => {
    const ordenes = [
      crearOrden({ sateliteId: ID.WA, consecutivoSatelite: 1 }),
      crearOrden({
        sateliteId: ID.WA, consecutivoSatelite: 2,
        anulada: { fecha: '2026-11-05T10:00:00-05:00', motivo: 'Se reasignó a WIG', por: 'julian' },
      }),
    ]
    expect(siguienteConsecutivoSatelite(ordenes, ID.WA)).toBe(3)
  })
  it('usa el máximo aunque haya huecos o vengan desordenadas', () => {
    const ordenes = [
      crearOrden({ sateliteId: ID.WA, consecutivoSatelite: 999 }),
      crearOrden({ sateliteId: ID.WA, consecutivoSatelite: 5 }),
    ]
    const sig = siguienteConsecutivoSatelite(ordenes, ID.WA)
    expect(sig).toBe(1000)
    expect(formatearCodigoSatelite('WA', sig)).toBe('WA1000')
  })
})

describe('siguienteNumeroOrden', () => {
  it('es el máximo global + 1, sin importar el satélite', () => {
    expect(siguienteNumeroOrden([])).toBe(1)
    const ordenes = [crearOrden({ numero: 7 }), crearOrden({ numero: 3, sateliteId: ID.WIG })]
    expect(siguienteNumeroOrden(ordenes)).toBe(8)
  })
})

describe('validarPrefijo', () => {
  const sats = maestros().terceros
  it('acepta 2 a 4 letras mayúsculas nuevas', () => {
    expect(validarPrefijo('AB', sats)).toBeNull()
    expect(validarPrefijo('ABCD', sats)).toBeNull()
  })
  it('rechaza formato inválido', () => {
    for (const p of ['', 'A', 'ABCDE', 'wa', 'W1', 'W A', 'ÑA']) {
      expect(validarPrefijo(p, sats), p).toMatch(/prefijo/i)
    }
  })
  it('rechaza un prefijo repetido entre satélites, diciendo quién lo usa', () => {
    const msg = validarPrefijo('WA', sats)
    expect(msg).toContain('Wilkin Abuanza')
    expect(validarPrefijo('WIG', sats)).toContain('Wilintong Gamez')
  })
  it('ignora el propio satélite al editar', () => {
    expect(validarPrefijo('WA', sats, ID.WA)).toBeNull()
    expect(validarPrefijo('WIG', sats, ID.WA)).not.toBeNull()
  })
  it('solo compara contra terceros tipo SATELITE', () => {
    const terceros = [...sats, { id: 'x', tipo: 'TINTORERIA' as const, nombre: 'Otra', prefijo: 'TC', tarifas: {}, activo: true }]
    expect(validarPrefijo('TC', terceros)).toBeNull()
  })
})
