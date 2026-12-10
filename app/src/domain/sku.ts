import type { Referencia, Sku, Talla } from './types'

/** 'PT-SK-10-NG' */
export function skuDe(ref: Referencia, talla: Talla, tono: string): Sku {
  void ref; void talla; void tono
  throw new Error('TODO')
}

/** EAN-13 válido a partir de un prefijo de 12 dígitos (calcula dígito de control). */
export function ean13(base12: string): string {
  void base12
  throw new Error('TODO')
}
