import type { BalanceLote } from '../../domain/types'

/** Lotes con un arreglo atrasado HOY, por tercero (del balance de cada lote). */
export function arreglosAtrasadosPorTercero(balances: Map<string, BalanceLote>): Map<string, number> {
  const m = new Map<string, number>()
  for (const b of balances.values()) {
    for (const a of b.arreglos ?? []) {
      if (a.enPoder > 0 && a.atrasado) m.set(a.terceroId, (m.get(a.terceroId) ?? 0) + 1)
    }
  }
  return m
}
