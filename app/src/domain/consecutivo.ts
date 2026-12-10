import type { OrdenCorte, Tercero } from './types'

/**
 * Código visible del satélite: prefijo + consecutivo con 3 dígitos mínimo.
 * formatearCodigoSatelite('WA', 1) === 'WA001'; ('WIG', 27) === 'WIG027'; ('WA', 1000) === 'WA1000'.
 * Pasado 999 NO se reinicia (el código nunca se repite): sigue con 4 dígitos.
 */
export function formatearCodigoSatelite(prefijo: string, consecutivo: number): string {
  return `${prefijo}${String(consecutivo).padStart(3, '0')}`
}

/** Siguiente consecutivo del satélite = máximo usado + 1 (cuenta también las anuladas). */
export function siguienteConsecutivoSatelite(ordenes: OrdenCorte[], sateliteId: string): number {
  let max = 0
  for (const o of ordenes) {
    if (o.sateliteId === sateliteId && o.consecutivoSatelite > max) max = o.consecutivoSatelite
  }
  return max + 1
}

/** Siguiente número global de orden de corte = máximo + 1. */
export function siguienteNumeroOrden(ordenes: OrdenCorte[]): number {
  let max = 0
  for (const o of ordenes) if (o.numero > max) max = o.numero
  return max + 1
}

/** Valida prefijo: 2–4 letras mayúsculas, único entre satélites (ignora el propio id). */
export function validarPrefijo(prefijo: string, satelites: Tercero[], idPropio?: string): string | null {
  if (typeof prefijo !== 'string' || prefijo.trim() === '') return 'Escribe el prefijo del satélite (ej. WA, WIG).'
  if (!/^[A-Z]{2,4}$/.test(prefijo)) {
    return `El prefijo "${prefijo}" no sirve: deben ser de 2 a 4 letras MAYÚSCULAS, sin números, tildes ni espacios (ej. WA, WIG).`
  }
  const otro = satelites.find((t) => t.tipo === 'SATELITE' && t.id !== idPropio && t.prefijo === prefijo)
  if (otro) return `El prefijo ${prefijo} ya lo usa el satélite ${otro.nombre}. Elige otro.`
  return null
}
