import type { BalanceLote, Fecha, OrdenCorte, Proceso, Remision } from '../../domain/types'
import { diasEntre, terceroDeProceso } from './util'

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

/** Prendas de un lote que están en arreglo con un tercero (v3). */
export interface EnArreglo {
  orden: OrdenCorte
  proceso: Proceso
  terceroId: string
  unidades: number
  /** Días desde el primer envío de arreglo a ese tercero en este lote. */
  dias: number | undefined
  fechaEstimadaRegreso?: Fecha
  /** Días que lleva vencido el regreso estimado (0 si no va tarde). */
  diasTarde: number
  atrasado: boolean
}

/** Todo lo que está hoy en arreglo con terceros, lote por lote. Los atrasados primero. */
export function prendasEnArreglo(
  ordenes: OrdenCorte[], balances: Map<string, BalanceLote>, remisiones: Remision[], hoyStr: Fecha,
): EnArreglo[] {
  const primerEnvio = new Map<string, Fecha>()
  for (const r of remisiones) {
    if (!r.arreglo || r.tipo !== 'ENVIO') continue
    const k = `${r.ordenCorteId}|${r.terceroId}|${r.proceso}`
    const f = primerEnvio.get(k)
    if (!f || r.fecha < f) primerEnvio.set(k, r.fecha)
  }
  const out: EnArreglo[] = []
  for (const o of ordenes) {
    const b = balances.get(o.id)
    for (const a of b?.arreglos ?? []) {
      if (a.enPoder <= 0) continue
      const desde = primerEnvio.get(`${o.id}|${a.terceroId}|${a.proceso}`)
      const diasTarde = a.fechaEstimadaRegreso ? Math.max(0, diasEntre(a.fechaEstimadaRegreso, hoyStr)) : 0
      out.push({
        orden: o, proceso: a.proceso, terceroId: a.terceroId, unidades: a.enPoder,
        dias: desde ? diasEntre(desde, hoyStr) : undefined,
        fechaEstimadaRegreso: a.fechaEstimadaRegreso, diasTarde, atrasado: a.atrasado || diasTarde > 0,
      })
    }
  }
  return out.sort((x, y) => Number(y.atrasado) - Number(x.atrasado) || y.diasTarde - x.diasTarde || (y.dias ?? 0) - (x.dias ?? 0))
}
