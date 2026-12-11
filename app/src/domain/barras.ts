/**
 * Código de barras Code 128 (subconjuntos B y C, con cambio automático para números largos)
 * y etiquetas en TSPL para impresoras TSC.
 */

/**
 * Patrones de Code 128 (valores 0–106): anchos barra/espacio/barra/espacio/barra/espacio en módulos.
 * 103 = inicio A, 104 = inicio B, 105 = inicio C, 106 = parada (7 elementos, termina en barra de 2).
 */
export const PATRONES_CODE128: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

const INICIO_B = 104
const INICIO_C = 105
const A_CODIGO_C = 99
const A_CODIGO_B = 100
const PARADA = 106

/**
 * Valores de símbolo de Code 128 para `texto` (inicio, datos y cambios de subconjunto; SIN control ni parada).
 * Lanza Error si el texto está vacío o tiene caracteres fuera de ASCII 32–126.
 */
export function valoresCode128(texto: string): number[] {
  if (typeof texto !== 'string' || texto.length === 0) throw new Error('El código de barras no puede estar vacío.')
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i)
    if (c < 32 || c > 126) {
      throw new Error(`El carácter "${texto[i]}" (posición ${i + 1}) no se puede poner en un código de barras: usa letras sin tilde, números y signos básicos.`)
    }
  }
  const n = texto.length
  const esDigito = (i: number) => i < n && texto.charCodeAt(i) >= 48 && texto.charCodeAt(i) <= 57
  const corrida = (i: number) => {
    let j = i
    while (esDigito(j)) j++
    return j - i
  }

  const valores: number[] = []
  const r0 = corrida(0)
  let set: 'B' | 'C' = (r0 === n && n % 2 === 0) || r0 >= 4 ? 'C' : 'B'
  valores.push(set === 'C' ? INICIO_C : INICIO_B)
  let i = 0
  while (i < n) {
    if (set === 'C') {
      if (corrida(i) >= 2) {
        valores.push(Number(texto.slice(i, i + 2)))
        i += 2
      } else {
        valores.push(A_CODIGO_B)
        set = 'B'
      }
      continue
    }
    const r = corrida(i)
    if (r >= 4) {
      // Tramo largo de dígitos: si es impar, el primero va en B y el resto en pares con C.
      if (r % 2 === 1) {
        valores.push(texto.charCodeAt(i) - 32)
        i++
      }
      valores.push(A_CODIGO_C)
      set = 'C'
      continue
    }
    valores.push(texto.charCodeAt(i) - 32)
    i++
  }
  return valores
}

/** Dígito de control de Code 128: (inicio + Σ valor × posición) mod 103. */
export function controlCode128(valores: number[]): number {
  let suma = valores[0] ?? 0
  for (let k = 1; k < valores.length; k++) suma += valores[k] * k
  return suma % 103
}

/**
 * Codifica `texto` en Code 128. Devuelve los anchos de barras/espacios en módulos, empezando por barra,
 * incluyendo inicio, dígito de control y parada (la parada termina con la barra de 2 módulos).
 * Usa C para tramos de ≥4 dígitos pares (o todo el texto si es numérico de longitud par), B para lo demás.
 * Lanza Error si hay caracteres fuera de ASCII 32–126.
 */
export function code128(texto: string): number[] {
  const valores = valoresCode128(texto)
  const todos = [...valores, controlCode128(valores), PARADA]
  const anchos: number[] = []
  for (const v of todos) for (const ch of PATRONES_CODE128[v]) anchos.push(ch.charCodeAt(0) - 48)
  return anchos
}

/** Ancho total en módulos (sin zonas en blanco). */
export function anchoModulos(anchos: number[]): number {
  return anchos.reduce((a, b) => a + b, 0)
}

export interface ConfigEtiqueta {
  /** Medidas de UNA etiqueta en mm. */
  anchoMm: number
  altoMm: number
  /** Etiquetas por fila del rollo (1, 2 o 3). */
  columnas: number
  /** Espacio entre etiquetas (vertical) en mm. */
  gapMm: number
  /** Espacio entre columnas en mm. */
  gapColumnasMm: number
  /** Resolución de la impresora: 203 (la mayoría de TSC) o 300 dpi. */
  dpi: 203 | 300
  mostrarPrecio: 'DETAL' | 'MAYOR' | 'NINGUNO'
  /** Mostrar el código del lote (WA001) en la etiqueta: si devuelven, se sabe qué satélite la hizo. */
  mostrarLote: boolean
  /** Velocidad 1–6 y oscuridad 0–15 (TSPL SPEED / DENSITY). */
  velocidad: number
  densidad: number
}

export const CONFIG_ETIQUETA_DEFECTO: ConfigEtiqueta = {
  anchoMm: 50, altoMm: 25, columnas: 1, gapMm: 2, gapColumnasMm: 2, dpi: 203,
  mostrarPrecio: 'DETAL', mostrarLote: true, velocidad: 4, densidad: 8,
}

export interface DatosEtiqueta {
  /** Lo que va en el código de barras (el número 77000000001…). */
  codigo: string
  /** Línea grande: 'SKINNY T10'. */
  titulo: string
  /** Línea pequeña: 'Negro · PT-SK-10-NG'. */
  subtitulo?: string
  precio?: number
  lote?: string
  /** Cuántas etiquetas iguales. */
  copias: number
}

/** Texto apto para las fuentes internas de la TSC: sin tildes ni ñ, solo ASCII imprimible, comillas simples. */
export function textoTspl(s: string): string {
  return (s ?? '')
    .replace(/·/g, '-')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ñ/g, 'n')
    .replace(/Ñ/g, 'N')
    .replace(/"/g, "'")
    .replace(/[^\x20-\x7e]/g, '')
}

/** $104.990 */
function precioTexto(n: number): string {
  const v = Math.round(n)
  const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${v < 0 ? '-' : ''}$${s}`
}

function limitar(n: number, min: number, max: number, defecto: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return defecto
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** Número para TSPL: hasta 2 decimales, sin ceros sobrantes. */
const mm = (n: number) => String(Math.round(n * 100) / 100)

/**
 * Programa TSPL listo para mandar a una TSC (SIZE, GAP, SPEED, DENSITY, DIRECTION, CLS, TEXT, BARCODE "128", PRINT).
 * Respeta columnas: llena cada fila con etiquetas seguidas (una misma etiqueta puede quedar en varias columnas).
 * Líneas separadas por \r\n. Textos sin tildes ni ñ (las fuentes internas de la TSC no las tienen: á→a, ñ→n).
 *
 * SIZE es el ancho de la fila completa (columnas × ancho + espacios entre columnas). Filas seguidas idénticas se
 * imprimen con un solo bloque y PRINT n. Lanza Error si algún código no se puede poner en Code 128.
 */
export function tsplEtiquetas(etiquetas: DatosEtiqueta[], config: ConfigEtiqueta): string {
  const cfg = { ...CONFIG_ETIQUETA_DEFECTO, ...config }
  const columnas = limitar(cfg.columnas, 1, 3, 1)
  const ppmm = (cfg.dpi === 300 ? 300 : 203) / 25.4 // puntos por mm
  const anchoTotalMm = columnas * cfg.anchoMm + (columnas - 1) * cfg.gapColumnasMm
  const d = (milimetros: number) => Math.round(milimetros * ppmm)

  // Fuentes internas de la TSC (en puntos: ancho × alto). En 300 dpi se usa la siguiente para que se vea igual.
  const f = cfg.dpi === 300
    ? { grande: { id: '4', w: 24, h: 32 }, chica: { id: '2', w: 12, h: 20 }, media: { id: '3', w: 16, h: 24 } }
    : { grande: { id: '3', w: 16, h: 24 }, chica: { id: '1', w: 8, h: 12 }, media: { id: '2', w: 12, h: 20 } }

  // Expandir copias y armar filas.
  const cola: DatosEtiqueta[] = []
  for (const e of etiquetas) {
    const copias = Math.max(0, Math.floor(num0(e.copias)))
    for (let k = 0; k < copias; k++) cola.push(e)
  }
  const filas: DatosEtiqueta[][] = []
  for (let k = 0; k < cola.length; k += columnas) filas.push(cola.slice(k, k + columnas))

  const out: string[] = [
    `SIZE ${mm(anchoTotalMm)} mm,${mm(cfg.altoMm)} mm`,
    `GAP ${mm(cfg.gapMm)} mm,0 mm`,
    `SPEED ${limitar(cfg.velocidad, 1, 6, 4)}`,
    `DENSITY ${limitar(cfg.densidad, 0, 15, 8)}`,
    'DIRECTION 1,0',
    'REFERENCE 0,0',
  ]

  const margen = d(1.5)
  const anchoEtq = d(cfg.anchoMm)
  const altoEtq = d(cfg.altoMm)
  const util = anchoEtq - 2 * margen

  const dibujar = (e: DatosEtiqueta, col: number): string[] => {
    const x0 = d(col * (cfg.anchoMm + cfg.gapColumnasMm))
    const ls: string[] = []
    const cabe = (texto: string, w: number) => texto.slice(0, Math.max(1, Math.floor(util / w)))
    let y = margen
    const titulo = cabe(textoTspl(e.titulo), f.grande.w)
    ls.push(`TEXT ${x0 + margen},${y},"${f.grande.id}",0,1,1,"${titulo}"`)
    y += f.grande.h + d(0.5)
    if (e.subtitulo) {
      ls.push(`TEXT ${x0 + margen},${y},"${f.chica.id}",0,1,1,"${cabe(textoTspl(e.subtitulo), f.chica.w)}"`)
      y += f.chica.h + d(0.5)
    }
    // Línea de abajo: precio a la izquierda y lote a la derecha.
    const precio = cfg.mostrarPrecio !== 'NINGUNO' && typeof e.precio === 'number' && Number.isFinite(e.precio) ? precioTexto(e.precio) : ''
    const lote = cfg.mostrarLote && e.lote ? textoTspl(e.lote) : ''
    const hayPie = Boolean(precio || lote)
    const yPie = altoEtq - margen - f.media.h
    // Código de barras: centrado, módulo lo más ancho que quepa (mínimo 1 punto), con zona blanca de 10 módulos.
    const modulos = anchoModulos(code128(e.codigo)) + 20
    const angosta = Math.max(1, Math.floor(util / modulos))
    const anchoBarras = (modulos - 20) * angosta
    const legible = f.chica.h + d(1) // espacio del número que imprime la TSC debajo de las barras
    const fondo = hayPie ? yPie - d(0.5) : altoEtq - margen
    const alto = Math.max(d(4), fondo - y - legible)
    const xb = x0 + Math.max(margen, Math.floor((anchoEtq - anchoBarras) / 2))
    const contenido = e.codigo.replace(/"/g, '\\["]')
    ls.push(`BARCODE ${xb},${y},"128",${alto},1,0,${angosta},${angosta},"${contenido}"`)
    if (precio) ls.push(`TEXT ${x0 + margen},${yPie},"${f.media.id}",0,1,1,"${precio}"`)
    if (lote) {
      const xl = x0 + anchoEtq - margen - lote.length * f.media.w
      ls.push(`TEXT ${Math.max(x0 + margen, xl)},${yPie},"${f.media.id}",0,1,1,"${lote}"`)
    }
    return ls
  }

  let k = 0
  while (k < filas.length) {
    const fila = filas[k]
    let n = 1
    while (k + n < filas.length && mismaFila(filas[k + n], fila)) n++
    out.push('CLS')
    fila.forEach((e, col) => out.push(...dibujar(e, col)))
    out.push(`PRINT ${n},1`)
    k += n
  }
  return out.join('\r\n') + '\r\n'
}

function num0(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

function mismaFila(a: DatosEtiqueta[], b: DatosEtiqueta[]): boolean {
  return a.length === b.length && a.every((e, i) => e === b[i])
}
