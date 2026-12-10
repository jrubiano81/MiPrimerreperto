import type { OrdenCorte, Tercero } from './types'

/**
 * Código visible del satélite: prefijo + consecutivo con 3 dígitos mínimo.
 * formatearCodigoSatelite('WA', 1) === 'WA001'; ('WIG', 27) === 'WIG027'; ('WA', 1000) === 'WA1000'.
 * Pasado 999 NO se reinicia (el código nunca se repite): sigue con 4 dígitos.
 */
export function formatearCodigoSatelite(prefijo: string, consecutivo: number): string {
  void prefijo; void consecutivo
  throw new Error('TODO')
}

/** Siguiente consecutivo del satélite = máximo usado + 1 (cuenta también las anuladas). */
export function siguienteConsecutivoSatelite(ordenes: OrdenCorte[], sateliteId: string): number {
  void ordenes; void sateliteId
  throw new Error('TODO')
}

/** Siguiente número global de orden de corte = máximo + 1. */
export function siguienteNumeroOrden(ordenes: OrdenCorte[]): number {
  void ordenes
  throw new Error('TODO')
}

/** Valida prefijo: 2–4 letras mayúsculas, único entre satélites (ignora el propio id). */
export function validarPrefijo(prefijo: string, satelites: Tercero[], idPropio?: string): string | null {
  void prefijo; void satelites; void idPropio
  throw new Error('TODO')
}
