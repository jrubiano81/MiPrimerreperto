import type { Referencia, Sku, Talla } from './types'

/** 'PT-SK-10-NG' */
export function skuDe(ref: Referencia, talla: Talla, tono: string): Sku {
  return `${ref.categoria}-${ref.cod}-${talla}-${tono}`
}

/** EAN-13 válido a partir de un prefijo de 12 dígitos (calcula dígito de control). */
export function ean13(base12: string): string {
  if (typeof base12 !== 'string' || !/^\d{12}$/.test(base12)) {
    throw new Error(`Para el EAN-13 se necesitan exactamente 12 dígitos; llegó "${String(base12)}".`)
  }
  let suma = 0
  for (let i = 0; i < 12; i++) {
    const d = base12.charCodeAt(i) - 48
    suma += i % 2 === 0 ? d : d * 3
  }
  const control = (10 - (suma % 10)) % 10
  return `${base12}${control}`
}
