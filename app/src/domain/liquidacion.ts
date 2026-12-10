import type { COP, Fecha, InspeccionCalidad, Maestros, OrdenCorte, Proceso, Remision } from './types'
import { cuentasDeOrden, enRango, fisico, num, ordenarRemisiones } from './motor'

export interface LineaLiquidacion {
  ordenCorteId: string
  codigoSatelite: string
  referenciaCod: string
  proceso: Proceso
  fechaRecibo: Fecha
  unidades: number
  tarifa: COP
  subtotal: COP
}

export interface Liquidacion {
  terceroId: string
  desde: Fecha
  hasta: Fecha
  lineas: LineaLiquidacion[]
  unidades: number
  bruto: COP
  /** Descuento por faltantes (unidades faltantes × costo de reposición por prenda). */
  descuentoFaltantes: COP
  /** Descuento por segundas atribuibles al tercero (configurable, por defecto 0). */
  descuentoSegundas: COP
  neto: COP
}

/**
 * Cuánto se le debe a un tercero en un rango de fechas: unidades RECIBIDAS (buenas + defecto)
 * en ese rango × la tarifa del tercero para ese proceso. Faltantes de envíos cerrados se descuentan
 * a `costoReposicion` por prenda (si se pasa). Todo en COP enteros, redondeado al peso.
 *
 * Una línea por cada RECIBO del tercero. El faltante se cuenta en la fecha del RECIBO que cerró el envío.
 */
export function liquidarTercero(
  terceroId: string,
  desde: Fecha,
  hasta: Fecha,
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  maestros: Maestros,
  opciones?: { costoReposicion?: COP; descontarSegundaPorUnidad?: COP },
): Liquidacion {
  const tercero = maestros.terceros.find((t) => t.id === terceroId)
  const vigentes = ordenes.filter((o) => !o.anulada)
  const vigentesIds = new Set(vigentes.map((o) => o.id))
  const porId = new Map(vigentes.map((o) => [o.id, o]))

  const lineas: LineaLiquidacion[] = []
  const recibos = ordenarRemisiones(
    remisiones.filter(
      (r) => r.tipo === 'RECIBO' && r.terceroId === terceroId && vigentesIds.has(r.ordenCorteId) && enRango(r.fecha, desde, hasta),
    ),
  )
  for (const r of recibos) {
    const orden = porId.get(r.ordenCorteId)!
    const unidades = (r.lineas ?? []).reduce((s, l) => s + fisico(l), 0)
    const tarifa = Math.round(num(tercero?.tarifas?.[r.proceso]))
    lineas.push({
      ordenCorteId: orden.id,
      codigoSatelite: orden.codigoSatelite,
      referenciaCod: orden.referenciaCod,
      proceso: r.proceso,
      fechaRecibo: r.fecha,
      unidades,
      tarifa,
      subtotal: Math.round(unidades * tarifa),
    })
  }

  let unidadesFaltantes = 0
  for (const o of vigentes) {
    const { cierres } = cuentasDeOrden(o, remisiones)
    for (const c of cierres) {
      if (c.remision.terceroId === terceroId && enRango(c.remision.fecha, desde, hasta)) unidadesFaltantes += c.faltante
    }
  }

  let unidadesSegunda = 0
  for (const ins of inspecciones) {
    if (ins.responsableId !== terceroId || !vigentesIds.has(ins.ordenCorteId) || !enRango(ins.fecha, desde, hasta)) continue
    for (const l of ins.lineas ?? []) unidadesSegunda += num(l.segunda)
  }

  const unidades = lineas.reduce((s, l) => s + l.unidades, 0)
  const bruto = lineas.reduce((s, l) => s + l.subtotal, 0)
  const descuentoFaltantes = Math.round(unidadesFaltantes * num(opciones?.costoReposicion))
  const descuentoSegundas = Math.round(unidadesSegunda * num(opciones?.descontarSegundaPorUnidad))
  return {
    terceroId,
    desde,
    hasta,
    lineas,
    unidades,
    bruto,
    descuentoFaltantes,
    descuentoSegundas,
    neto: bruto - descuentoFaltantes - descuentoSegundas,
  }
}
