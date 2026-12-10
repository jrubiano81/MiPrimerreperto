import type { BalanceLote, OrdenCorte, Proceso } from '../../domain/types'
import { terceroDeProceso } from './util'

/** Una prenda en poder de un tercero, por lote y proceso. */
export interface EnPoder {
  orden: OrdenCorte
  balance: BalanceLote
  proceso: Proceso
  terceroId: string | undefined
  unidades: number
  dias: number | undefined
  atrasado: boolean
}

/** Todo lo que está hoy en manos de terceros, lote por lote y proceso por proceso. */
export function prendasEnPoder(ordenes: OrdenCorte[], balances: Map<string, BalanceLote>): EnPoder[] {
  const out: EnPoder[] = []
  for (const o of ordenes) {
    const b = balances.get(o.id)
    if (!b) continue
    for (const p of b.procesos) {
      if (p.enPoder <= 0 && !p.atrasado) continue
      out.push({
        orden: o, balance: b, proceso: p.proceso, terceroId: terceroDeProceso(o, p.proceso, p.terceroId),
        unidades: p.enPoder, dias: p.diasEnTercero, atrasado: p.atrasado,
      })
    }
  }
  return out
}

/** Unidades en poder por tercero. */
export function cargaPorTercero(enPoder: EnPoder[]): Map<string, { unidades: number; lotes: Set<string>; atrasados: Set<string> }> {
  const m = new Map<string, { unidades: number; lotes: Set<string>; atrasados: Set<string> }>()
  for (const e of enPoder) {
    if (!e.terceroId) continue
    let c = m.get(e.terceroId)
    if (!c) m.set(e.terceroId, (c = { unidades: 0, lotes: new Set(), atrasados: new Set() }))
    c.unidades += e.unidades
    if (e.unidades > 0) c.lotes.add(e.orden.id)
    if (e.atrasado) c.atrasados.add(e.orden.id)
  }
  return m
}
