import { describe, expect, it } from 'vitest'
import {
  CONFIG_ETIQUETA_DEFECTO, PATRONES_CODE128, anchoModulos, code128, controlCode128, textoTspl, tsplEtiquetas, valoresCode128,
  type ConfigEtiqueta, type DatosEtiqueta,
} from './barras'

/**
 * Tabla de referencia INDEPENDIENTE (de la librería python-barcode), en bits: 1 = barra, 0 = espacio.
 * Valores 0–105 de 11 módulos y la parada (106) de 13. El decodificador de la prueba usa esta tabla, no la del código.
 */
const REFERENCIA: readonly string[] = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100', '10001001100',
  '10011001000', '10011000100', '10001100100', '11001001000', '11001000100', '11000100100',
  '10110011100', '10011011100', '10011001110', '10111001100', '10011101100', '10011100110',
  '11001110010', '11001011100', '11001001110', '11011100100', '11001110100', '11101101110',
  '11101001100', '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000', '10001000110',
  '10110001000', '10001101000', '10001100010', '11010001000', '11000101000', '11000100010',
  '10110111000', '10110001110', '10001101110', '10111011000', '10111000110', '10001110110',
  '11101110110', '11010001110', '11000101110', '11011101000', '11011100010', '11011101110',
  '11101011000', '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100', '10010110000',
  '10010000110', '10000101100', '10000100110', '10110010000', '10110000100', '10011010000',
  '10011000010', '10000110100', '10000110010', '11000010010', '11001010000', '11110111010',
  '11000010100', '10001111010', '10100111100', '10010111100', '10010011110', '10111100100',
  '10011110100', '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110', '10111101000',
  '10111100010', '11110101000', '11110100010', '10111011110', '10111101110', '11101011110',
  '11110101110', '11010000100', '11010010000', '11010011100', '1100011101011',
]

/** Decodifica los anchos de code128(): verifica inicio, dígito de control y parada, y devuelve el texto. */
function decodificar(anchos: number[]): { texto: string; valores: number[] } {
  let bits = ''
  anchos.forEach((w, i) => {
    expect(Number.isInteger(w) && w >= 1 && w <= 4).toBe(true)
    bits += (i % 2 === 0 ? '1' : '0').repeat(w)
  })
  expect(bits.endsWith(REFERENCIA[106])).toBe(true)
  const cuerpo = bits.slice(0, -13)
  expect(cuerpo.length % 11).toBe(0)
  const valores: number[] = []
  for (let i = 0; i < cuerpo.length; i += 11) {
    const v = REFERENCIA.indexOf(cuerpo.slice(i, i + 11))
    expect(v, `símbolo en el módulo ${i}`).toBeGreaterThanOrEqual(0)
    valores.push(v)
  }
  const control = valores.pop()!
  let suma = valores[0]
  for (let k = 1; k < valores.length; k++) suma += valores[k] * k
  expect(control, 'dígito de control').toBe(suma % 103)

  let set: 'B' | 'C'
  if (valores[0] === 104) set = 'B'
  else if (valores[0] === 105) set = 'C'
  else throw new Error(`inicio inesperado ${valores[0]}`)
  let texto = ''
  for (const v of valores.slice(1)) {
    if (set === 'C') {
      if (v === 100) set = 'B'
      else if (v < 100) texto += String(v).padStart(2, '0')
      else throw new Error(`valor ${v} no esperado en C`)
    } else {
      if (v === 99) set = 'C'
      else if (v < 95) texto += String.fromCharCode(v + 32)
      else throw new Error(`valor ${v} no esperado en B`)
    }
  }
  return { texto, valores }
}

describe('code128', () => {
  const casos = ['77000000001', '77000001057', 'PT-SK-10-NG', 'PT-SK-10-NG-2DA', 'R0001', '12345678', 'A1', 'WA001', 'AB12345', '1', '~ !"#']

  it.each(casos)('al decodificar "%s" sale el mismo texto y el control cuadra', (texto) => {
    expect(decodificar(code128(texto)).texto).toBe(texto)
  })

  it.each(casos)('"%s": cada símbolo mide 11 módulos y la parada 13', (texto) => {
    const anchos = code128(texto)
    const simbolos = (anchos.length - 7) / 6 // inicio + datos + control
    expect(Number.isInteger(simbolos)).toBe(true)
    expect(anchoModulos(anchos)).toBe(simbolos * 11 + 13)
    expect(anchos[0]).toBeGreaterThan(0) // empieza con barra
    expect(anchos.length % 2).toBe(1) // termina con barra
    expect(anchos.slice(-7)).toEqual([2, 3, 3, 1, 1, 1, 2])
  })

  it('números largos van en C (pares), con B solo para el dígito suelto', () => {
    // 77 00 00 00 00 | B "1"
    expect(valoresCode128('77000000001')).toEqual([105, 77, 0, 0, 0, 0, 100, 17])
    expect(anchoModulos(code128('77000000001'))).toBe(9 * 11 + 13)
    // numérico de longitud par: todo en C
    expect(valoresCode128('12345678')).toEqual([105, 12, 34, 56, 78])
    expect(anchoModulos(code128('12345678'))).toBe(6 * 11 + 13)
    // texto con 4 dígitos al final: R en B, luego C 00 01
    expect(valoresCode128('R0001')).toEqual([104, 50, 99, 0, 1])
    // tramos cortos se quedan en B
    expect(valoresCode128('A1')).toEqual([104, 33, 17])
    expect(valoresCode128('PT-SK-10-NG').every((v, i) => i === 0 || v < 95)).toBe(true)
    // tramo impar en medio: el primer dígito en B y el resto en pares
    expect(valoresCode128('AB12345')).toEqual([104, 33, 34, 17, 99, 23, 45])
  })

  it('dígito de control conocido', () => {
    // Inicio B (104) + "A1" → (104 + 33×1 + 17×2) mod 103 = 68
    expect(controlCode128([104, 33, 17])).toBe(68)
  })

  it('rechaza texto vacío y caracteres fuera de ASCII 32–126', () => {
    expect(() => code128('')).toThrow()
    expect(() => code128('NIÑA')).toThrow(/Ñ/)
    expect(() => code128('A\n1')).toThrow()
    expect(() => code128('café')).toThrow()
  })

  it('la tabla del código coincide con la de referencia y cumple las reglas de Code 128', () => {
    expect(PATRONES_CODE128).toHaveLength(107)
    PATRONES_CODE128.forEach((p, v) => {
      const anchos = [...p].map(Number)
      const bits = anchos.map((w, i) => (i % 2 === 0 ? '1' : '0').repeat(w)).join('')
      expect(bits, `valor ${v}`).toBe(REFERENCIA[v])
      if (v < 106) {
        expect(anchos).toHaveLength(6)
        expect(anchos[0] + anchos[2] + anchos[4]).toSatisfy((n: number) => n % 2 === 0) // barras: par
      }
    })
    expect(new Set(PATRONES_CODE128).size).toBe(107)
  })
})

// ---------------- TSPL ----------------

const lineasDe = (tspl: string) => tspl.split('\r\n').filter((l) => l !== '')
const etq = (p: Partial<DatosEtiqueta> = {}): DatosEtiqueta => ({
  codigo: '77000001057', titulo: 'SKINNY T10', subtitulo: 'Negro · PT-SK-10-NG', precio: 104990, lote: 'WA001', copias: 1, ...p,
})

describe('tsplEtiquetas', () => {
  it('programa completo para la TSC con la configuración por defecto', () => {
    const t = tsplEtiquetas([etq({ copias: 3 })], CONFIG_ETIQUETA_DEFECTO)
    expect(t.endsWith('\r\n')).toBe(true)
    expect(t.includes('\n') && !/[^\r]\n/.test(t)).toBe(true) // todas las líneas con \r\n
    const ls = lineasDe(t)
    expect(ls.slice(0, 5)).toEqual(['SIZE 50 mm,25 mm', 'GAP 2 mm,0 mm', 'SPEED 4', 'DENSITY 8', 'DIRECTION 1,0'])
    expect(ls.filter((l) => l === 'CLS')).toHaveLength(1)
    expect(ls[ls.length - 1]).toBe('PRINT 3,1') // tres copias iguales en un solo PRINT
    const barcode = ls.find((l) => l.startsWith('BARCODE '))!
    expect(barcode).toMatch(/^BARCODE \d+,\d+,"128",\d+,1,0,\d+,\d+,"77000001057"$/)
    expect(t).toContain('"SKINNY T10"')
    expect(t).toContain('"Negro - PT-SK-10-NG"')
    expect(t).toContain('"$104.990"')
    expect(t).toContain('"WA001"')
  })

  it('el código de barras cabe dentro de la etiqueta', () => {
    for (const dpi of [203, 300] as const) {
      const ls = lineasDe(tsplEtiquetas([etq()], { ...CONFIG_ETIQUETA_DEFECTO, dpi }))
      const [x, , , , , , angosta] = ls.find((l) => l.startsWith('BARCODE '))!.slice(8).split(',').map((v) => Number(v.replace(/"/g, '')))
      const ancho = anchoModulos(code128('77000001057')) * angosta
      expect(angosta).toBeGreaterThanOrEqual(1)
      expect(x + ancho).toBeLessThanOrEqual(Math.round((50 * dpi) / 25.4))
    }
  })

  it('quita tildes y eñes (las fuentes de la TSC no las tienen) y las comillas dobles', () => {
    const t = tsplEtiquetas([etq({ titulo: 'PANTALÓN NIÑA', subtitulo: 'Frosteado Matizado Bebé "FB"' })], CONFIG_ETIQUETA_DEFECTO)
    expect(t).toContain('"PANTALON NINA"')
    expect(t).toContain("Frosteado Matizado Bebe 'FB'")
    expect([...t].every((c) => c.charCodeAt(0) < 128)).toBe(true)
    expect(textoTspl('Ñandú · áéíóú ÁÉÍÓÚ ü')).toBe('Nandu - aeiou AEIOU u')
  })

  it('precio y lote según la configuración', () => {
    const sin = tsplEtiquetas([etq()], { ...CONFIG_ETIQUETA_DEFECTO, mostrarPrecio: 'NINGUNO', mostrarLote: false })
    expect(sin).not.toContain('$')
    expect(sin).not.toContain('WA001')
    const mayor = tsplEtiquetas([etq({ precio: 42000 })], { ...CONFIG_ETIQUETA_DEFECTO, mostrarPrecio: 'MAYOR' })
    expect(mayor).toContain('"$42.000"')
  })

  it('dos columnas: SIZE de la fila completa y las etiquetas seguidas llenan cada fila', () => {
    const cfg: ConfigEtiqueta = { ...CONFIG_ETIQUETA_DEFECTO, columnas: 2 }
    const a = etq({ codigo: '77000000001', titulo: 'SKINNY T08', copias: 3 })
    const b = etq({ codigo: '77000000002', titulo: 'SKINNY T10', copias: 1 })
    const ls = lineasDe(tsplEtiquetas([a, b], cfg))
    expect(ls[0]).toBe('SIZE 102 mm,25 mm') // 2 × 50 + 2 de separación
    // A A | A B
    expect(ls.filter((l) => l === 'CLS')).toHaveLength(2)
    expect(ls.filter((l) => l.startsWith('PRINT'))).toEqual(['PRINT 1,1', 'PRINT 1,1'])
    const segunda = ls.slice(ls.lastIndexOf('CLS'))
    const codigos = segunda.filter((l) => l.startsWith('BARCODE ')).map((l) => [Number(l.split(' ')[1].split(',')[0]), l.split('"').at(-2)])
    expect(codigos).toHaveLength(2)
    expect(codigos[0][1]).toBe('77000000001')
    expect(codigos[1][1]).toBe('77000000002')
    expect(codigos[0][0]).toBeLessThan(400) // columna 1: 0–400 puntos
    expect(codigos[1][0]).toBeGreaterThanOrEqual(416) // columna 2 empieza en 52 mm = 416 puntos (203 dpi)
  })

  it('tres columnas: filas iguales seguidas se imprimen con un solo PRINT', () => {
    const ls = lineasDe(tsplEtiquetas([etq({ copias: 7 })], { ...CONFIG_ETIQUETA_DEFECTO, columnas: 3, anchoMm: 32, altoMm: 19 }))
    expect(ls[0]).toBe('SIZE 100 mm,19 mm')
    expect(ls.filter((l) => l.startsWith('PRINT'))).toEqual(['PRINT 2,1', 'PRINT 1,1'])
    // la última fila solo lleva 1 etiqueta
    const ultima = ls.slice(ls.lastIndexOf('CLS'))
    expect(ultima.filter((l) => l.startsWith('BARCODE '))).toHaveLength(1)
    expect(ls.filter((l) => l.startsWith('BARCODE '))).toHaveLength(3 + 1)
  })

  it('300 dpi usa puntos de 300 dpi', () => {
    const ls = lineasDe(tsplEtiquetas([etq({ copias: 2 })], { ...CONFIG_ETIQUETA_DEFECTO, dpi: 300, columnas: 2 }))
    const xs = ls.filter((l) => l.startsWith('BARCODE ')).map((l) => Number(l.split(' ')[1].split(',')[0]))
    expect(xs[1]).toBeGreaterThanOrEqual(Math.round((52 * 300) / 25.4))
  })

  it('sin etiquetas (o copias 0) no imprime nada; un código inválido lanza error', () => {
    expect(lineasDe(tsplEtiquetas([etq({ copias: 0 })], CONFIG_ETIQUETA_DEFECTO)).some((l) => l.startsWith('PRINT'))).toBe(false)
    expect(() => tsplEtiquetas([etq({ codigo: 'NIÑA' })], CONFIG_ETIQUETA_DEFECTO)).toThrow()
  })
})
