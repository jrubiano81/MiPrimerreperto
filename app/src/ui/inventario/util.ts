/** Utilidades del módulo de inventario (sin React). */
import { RepoError } from '../../data/repo'
import type { Maestros } from '../../domain/types'

/** Texto de error legible (RepoError trae la lista de errores de validación). */
export function textoError(e: unknown): string {
  if (e instanceof RepoError) return e.errores.map((x) => x.mensaje).join('\n')
  if (e instanceof Error) return e.message
  return String(e)
}

/**
 * Ejecuta un cálculo de domain. Si aún no está implementado (o falla) devuelve `respaldo` y el error,
 * así la pantalla no se cae mientras otro agente termina su parte.
 */
export function intentar<T>(fn: () => T, respaldo: T): [T, string | null] {
  try {
    return [fn(), null]
  } catch (e) {
    return [respaldo, e instanceof Error ? e.message : String(e)]
  }
}

/** '312,4' o '312.4' → 312.4. Vacío o inválido → NaN. */
export function decimal(texto: string): number {
  const t = texto.trim().replace(/\s/g, '').replace(',', '.')
  if (!t) return NaN
  return Number(t)
}

/** Número con coma decimal colombiana: 1.5 → '1,50' (dec = 2). */
export function dec(v: number, d = 2): string {
  return (v || 0).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d })
}

/** Cantidad con su unidad: 'und' sin decimales, el resto hasta 2. */
export function cant(v: number, unidad: string): string {
  const entero = unidad === 'und'
  const t = (v || 0).toLocaleString('es-CO', { maximumFractionDigits: entero ? 0 : 2 })
  return `${t} ${unidad}`
}

export function nombreTela(m: Maestros, id: string): string {
  return m.telas.find((t) => t.id === id)?.nombre ?? id
}

export function nombreMaterial(m: Maestros, material: 'TELA' | 'INSUMO', id: string): string {
  if (material === 'TELA') return nombreTela(m, id)
  return m.insumos.find((i) => i.id === id)?.nombre ?? id
}

export function unidadMaterial(m: Maestros, material: 'TELA' | 'INSUMO', id: string): string {
  if (material === 'TELA') return 'm'
  return m.insumos.find((i) => i.id === id)?.unidad ?? 'und'
}
