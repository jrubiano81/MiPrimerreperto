/**
 * Código de barras Code 128 (subconjuntos B y C, con cambio automático para números largos)
 * y etiquetas en TSPL para impresoras TSC.
 */

/**
 * Codifica `texto` en Code 128. Devuelve los anchos de barras/espacios en módulos, empezando por barra,
 * incluyendo inicio, dígito de control y parada (la parada termina con la barra de 2 módulos).
 * Usa C para tramos de ≥4 dígitos pares (o todo el texto si es numérico de longitud par), B para lo demás.
 * Lanza Error si hay caracteres fuera de ASCII 32–126.
 */
export function code128(texto: string): number[] {
  void texto
  throw new Error('pendiente: agente dominio')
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

/**
 * Programa TSPL listo para mandar a una TSC (SIZE, GAP, SPEED, DENSITY, DIRECTION, CLS, TEXT, BARCODE "128", PRINT).
 * Respeta columnas: llena cada fila con etiquetas seguidas (una misma etiqueta puede quedar en varias columnas).
 * Líneas separadas por \r\n. Textos sin tildes ni ñ (las fuentes internas de la TSC no las tienen: á→a, ñ→n).
 */
export function tsplEtiquetas(etiquetas: DatosEtiqueta[], config: ConfigEtiqueta): string {
  void etiquetas; void config
  throw new Error('pendiente: agente dominio')
}
