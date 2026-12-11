import type { COP, Fecha, InspeccionCalidad, Maestros, OrdenCorte, Proceso, Remision } from './types'
import { cuentasArregloDeOrden, cuentasDeOrden, enRango, fisico, num, ordenarRemisiones } from './motor'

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

/** Lo que se le cobra a un tercero (v3): faltantes (normales y de arreglo) y bajas, a precio por mayor. */
export interface CobroTercero {
  ordenCorteId: string
  codigoSatelite: string
  referenciaCod: string
  tipo: 'FALTANTE' | 'BAJA'
  /** FALTANTE: fecha del recibo que cerró el envío. BAJA: fecha de la inspección. */
  fecha: Fecha
  unidades: number
  valorUnitario: COP
  subtotal: COP
}

export interface Liquidacion {
  terceroId: string
  desde: Fecha
  hasta: Fecha
  lineas: LineaLiquidacion[]
  unidades: number
  bruto: COP
  /** Descuento por faltantes, normales y de arreglo (unidades × precio por mayor, o `costoReposicion` si viene). */
  descuentoFaltantes: COP
  /** Descuento por segundas atribuibles al tercero (configurable, por defecto 0). */
  descuentoSegundas: COP
  /** Descuento por bajas (dañadas) de las que el tercero es responsable × precio por mayor (v3). */
  descuentoBajas: COP
  /** Detalle de los cobros por faltante y baja (v3). */
  cobros: CobroTercero[]
  /** bruto − descuentos. Puede quedar negativo (el tercero debe). */
  neto: COP
}

export interface OpcionesLiquidacion {
  /** Valor por prenda faltante. Si no viene, el precio por mayor de la referencia de la orden. */
  costoReposicion?: COP
  descontarSegundaPorUnidad?: COP
}

/**
 * Cobros a un tercero en un rango de fechas (sin rango = todo):
 * - FALTANTE: por cada recibo con `cierraEnvio` del tercero (normal o de arreglo) que dejó faltante,
 *   × `costoReposicion` si viene, si no el precio por mayor de la referencia de la orden.
 * - BAJA: por cada inspección en el rango, lo repartido en destinos BAJA con ese tercero × precio por mayor.
 * Órdenes anuladas no cuentan. Ordenado por fecha.
 */
export function cobrosTercero(
  terceroId: string,
  desde: Fecha | undefined,
  hasta: Fecha | undefined,
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  maestros: Maestros,
  opciones?: Pick<OpcionesLiquidacion, 'costoReposicion'>,
): CobroTercero[] {
  const vigentes = ordenes.filter((o) => !o.anulada)
  const porId = new Map(vigentes.map((o) => [o.id, o]))
  const precioMayor = (o: OrdenCorte) => Math.round(num(maestros.referencias.find((r) => r.cod === o.referenciaCod)?.precioMayor))
  const costoFaltante = (o: OrdenCorte) =>
    opciones?.costoReposicion !== undefined && opciones.costoReposicion !== null
      ? Math.round(num(opciones.costoReposicion))
      : precioMayor(o)
  const cobro = (o: OrdenCorte, tipo: CobroTercero['tipo'], fecha: Fecha, unidades: number, valorUnitario: COP): CobroTercero => ({
    ordenCorteId: o.id,
    codigoSatelite: o.codigoSatelite,
    referenciaCod: o.referenciaCod,
    tipo,
    fecha,
    unidades,
    valorUnitario,
    subtotal: Math.round(unidades * valorUnitario),
  })

  const cobros: CobroTercero[] = []
  for (const o of vigentes) {
    const cierres = [...cuentasDeOrden(o, remisiones).cierres, ...cuentasArregloDeOrden(o, remisiones).cierres]
    for (const c of cierres) {
      if (c.faltante <= 0 || c.remision.terceroId !== terceroId || !enRango(c.remision.fecha, desde, hasta)) continue
      cobros.push(cobro(o, 'FALTANTE', c.remision.fecha, c.faltante, costoFaltante(o)))
    }
  }
  for (const ins of inspecciones) {
    const o = porId.get(ins.ordenCorteId)
    if (!o || !enRango(ins.fecha, desde, hasta)) continue
    let unidades = 0
    for (const d of ins.destinos ?? []) {
      if (d.tipo !== 'BAJA' || d.terceroId !== terceroId) continue
      for (const l of d.lineas ?? []) unidades += num(l.cantidad)
    }
    if (unidades > 0) cobros.push(cobro(o, 'BAJA', ins.fecha, unidades, precioMayor(o)))
  }
  // Orden estable por fecha (a igual fecha: faltantes antes que bajas, y en el orden de las órdenes).
  return cobros.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
}

/**
 * Cuánto se le debe a un tercero en un rango de fechas: unidades RECIBIDAS (buenas + defecto)
 * en ese rango × la tarifa del tercero para ese proceso. Todo en COP enteros, redondeado al peso.
 *
 * Una línea por cada RECIBO normal del tercero. Los RECIBOS de arreglo NO se pagan (el arreglo corre por su cuenta).
 * Descuentos (ver `cobrosTercero`): faltantes normales y de arreglo (en la fecha del RECIBO que cerró el envío)
 * a precio por mayor o `costoReposicion`; bajas de las inspecciones del rango a precio por mayor; segundas con
 * `responsableId` del tercero × `descontarSegundaPorUnidad`. neto = bruto − descuentos (puede quedar negativo).
 */
export function liquidarTercero(
  terceroId: string,
  desde: Fecha,
  hasta: Fecha,
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  maestros: Maestros,
  opciones?: OpcionesLiquidacion,
): Liquidacion {
  const tercero = maestros.terceros.find((t) => t.id === terceroId)
  const vigentes = ordenes.filter((o) => !o.anulada)
  const vigentesIds = new Set(vigentes.map((o) => o.id))
  const porId = new Map(vigentes.map((o) => [o.id, o]))

  const lineas: LineaLiquidacion[] = []
  const recibos = ordenarRemisiones(
    remisiones.filter(
      (r) =>
        r.tipo === 'RECIBO' && !r.arreglo && r.terceroId === terceroId && vigentesIds.has(r.ordenCorteId) && enRango(r.fecha, desde, hasta),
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

  const cobros = cobrosTercero(terceroId, desde, hasta, vigentes, remisiones, inspecciones, maestros, opciones)

  let unidadesSegunda = 0
  for (const ins of inspecciones) {
    if (ins.responsableId !== terceroId || !vigentesIds.has(ins.ordenCorteId) || !enRango(ins.fecha, desde, hasta)) continue
    for (const l of ins.lineas ?? []) unidadesSegunda += num(l.segunda)
  }

  const unidades = lineas.reduce((s, l) => s + l.unidades, 0)
  const bruto = lineas.reduce((s, l) => s + l.subtotal, 0)
  const descuentoFaltantes = cobros.filter((c) => c.tipo === 'FALTANTE').reduce((s, c) => s + c.subtotal, 0)
  const descuentoBajas = cobros.filter((c) => c.tipo === 'BAJA').reduce((s, c) => s + c.subtotal, 0)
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
    descuentoBajas,
    cobros,
    neto: bruto - descuentoFaltantes - descuentoSegundas - descuentoBajas,
  }
}
