import type { BalanceLote, Fecha, InspeccionCalidad, OrdenCorte, Remision } from '../../domain/types'
import { enRango } from './util'

/** Arreglos y bajas de un tercero (v3). */
export interface CalidadTercero {
  terceroId: string
  /** Prendas revisadas en calidad de los lotes en que el tercero trabajó (en el periodo). */
  revisadas: number
  /** Prendas que calidad le devolvió para arreglo (en el periodo). */
  arreglos: number
  /** Prendas dañadas que se le atribuyen (en el periodo). */
  bajas: number
  /** % de arreglos sobre lo revisado (escala 0–100, 1 decimal). */
  porcentajeArreglo: number
  /** % de bajas sobre lo revisado (escala 0–100, 1 decimal). */
  porcentajeBaja: number
  /** Prendas que tiene HOY en arreglo (no depende de las fechas). */
  enArreglo: number
  /** Lotes con arreglo atrasado HOY. */
  arreglosAtrasados: number
}

const r1 = (n: number) => Math.round(n * 10) / 10
const n0 = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/**
 * Arreglos y bajas por tercero.
 * - Arreglos y bajas salen de los `destinos` de cada inspección (a quién se le manda / a quién se le cobra).
 *   Inspecciones viejas sin destinos: lo de `arreglo`/`baja` de sus líneas va al `responsableId`.
 * - Revisadas: lo revisado en las inspecciones de los lotes donde el tercero recibió algún envío (sin contar arreglos).
 * - enArreglo y atrasados: del balance de cada lote (hoy).
 * Solo devuelve terceros con algo que mostrar. Las órdenes anuladas no cuentan.
 */
export function calidadPorTerceroUi(
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  balances: Map<string, BalanceLote>,
  filtro?: { desde?: Fecha; hasta?: Fecha },
): Map<string, CalidadTercero> {
  const vigentes = new Set(ordenes.filter((o) => !o.anulada && o.estado !== 'ANULADO').map((o) => o.id))
  const m = new Map<string, CalidadTercero>()
  const de = (id: string) => {
    let x = m.get(id)
    if (!x) {
      m.set(id, (x = {
        terceroId: id, revisadas: 0, arreglos: 0, bajas: 0, porcentajeArreglo: 0, porcentajeBaja: 0, enArreglo: 0, arreglosAtrasados: 0,
      }))
    }
    return x
  }

  // Quién trabajó en cada lote.
  const tercerosDeLote = new Map<string, Set<string>>()
  for (const r of remisiones) {
    if (r.tipo !== 'ENVIO' || r.arreglo || !vigentes.has(r.ordenCorteId)) continue
    let s = tercerosDeLote.get(r.ordenCorteId)
    if (!s) tercerosDeLote.set(r.ordenCorteId, (s = new Set()))
    s.add(r.terceroId)
  }

  for (const ins of inspecciones) {
    if (!vigentes.has(ins.ordenCorteId) || !enRango(ins.fecha, filtro?.desde, filtro?.hasta)) continue
    const revisado = (ins.lineas ?? []).reduce((a, l) => a + n0(l.revisado), 0)
    for (const t of tercerosDeLote.get(ins.ordenCorteId) ?? []) de(t).revisadas += revisado
    if (ins.destinos?.length) {
      for (const d of ins.destinos) {
        const q = (d.lineas ?? []).reduce((a, l) => a + n0(l.cantidad), 0)
        if (d.tipo === 'ARREGLO') de(d.terceroId).arreglos += q
        else de(d.terceroId).bajas += q
      }
    } else if (ins.responsableId) {
      const x = de(ins.responsableId)
      for (const l of ins.lineas ?? []) {
        x.arreglos += n0(l.arreglo)
        x.bajas += n0(l.baja)
      }
    }
  }

  for (const [id, b] of balances) {
    if (!vigentes.has(id)) continue
    for (const a of b.arreglos ?? []) {
      if (a.enPoder <= 0) continue
      const x = de(a.terceroId)
      x.enArreglo += a.enPoder
      if (a.atrasado) x.arreglosAtrasados++
    }
  }

  for (const x of m.values()) {
    x.porcentajeArreglo = x.revisadas > 0 ? r1((x.arreglos / x.revisadas) * 100) : 0
    x.porcentajeBaja = x.revisadas > 0 ? r1((x.bajas / x.revisadas) * 100) : 0
  }
  return m
}
