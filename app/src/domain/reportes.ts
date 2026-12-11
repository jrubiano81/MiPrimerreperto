import type {
  COP, Fecha, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Remision,
} from './types'
import type { TipoTercero } from './types'
import {
  calcularBalance, conteoInspecciones, cuentasArregloDeOrden, cuentasDeOrden, enPoderCuenta, enRango, fisico, num, partesClave,
  sumaCurva, sumar, totalConteo, type Conteo,
} from './motor'
import { cobrosTercero } from './liquidacion'

export interface FilaCortesPorSatelite {
  sateliteId: string
  nombre: string
  prefijo: string
  ordenes: number
  unidadesCortadas: number
  enPoder: number // lo que tiene hoy (confección + garra)
  recibidas: number
  faltantes: number
  segundas: number
  /** % de segundas sobre revisadas de sus lotes. */
  porcentajeSegunda: number
  /** v3: prendas que calidad le devolvió para arreglo (destinos ARREGLO con este satélite, confección o garra). */
  arreglos: number
  /** v3: prendas que tiene hoy en arreglo. */
  enArreglo: number
  /** v3: prendas dañadas (destinos BAJA) de las que es responsable. */
  bajas: number
  /** Promedio de días entre envío y recibo de confección. */
  diasPromedio: number | null
  atrasadas: number
}

const redondear1 = (n: number) => Math.round(n * 10) / 10

/**
 * Reporte de cortes por satélite (filtrable por fechas de la orden).
 * - Una fila por satélite ACTIVO, aunque no tenga cortes. Las órdenes anuladas no cuentan.
 * - ordenes / unidadesCortadas / segundas / % / días / atrasadas: de las órdenes de ese satélite.
 * - recibidas: físico (buenas + defecto) que devolvió de confección.
 * - enPoder y faltantes: confección + garra de ese satélite (la garra puede ser de lotes de otro satélite).
 * - diasPromedio: promedio (1 decimal) de días en confección de los lotes que ya no tiene en su poder.
 * - atrasadas: lotes con la confección atrasada (fecha de regreso vencida o más días que `diasEstimados`).
 * - arreglos / bajas: lo que calidad le atribuyó (destinos con este satélite) en los lotes del filtro, de
 *   cualquier satélite (la garra puede ser de lotes de otro). enArreglo: lo que tiene hoy en arreglo.
 * - revisadas (para el %): primera + segunda de sus lotes (el arreglo no es un resultado final: se vuelve a revisar).
 */
export function cortesPorSatelite(
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  maestros: Maestros,
  hoy: Fecha,
  filtro?: { desde?: Fecha; hasta?: Fecha },
): FilaCortesPorSatelite[] {
  const vigentes = ordenes.filter((o) => !o.anulada && enRango(o.fecha, filtro?.desde, filtro?.hasta))
  const datos = vigentes.map((o) => ({
    orden: o,
    balance: calcularBalance(o, remisiones, inspecciones, ingresos, hoy, maestros.terceros),
    calidad: conteoInspecciones(o.id, inspecciones),
    inspecciones: inspecciones.filter((i) => i.ordenCorteId === o.id),
  }))

  return maestros.terceros
    .filter((t) => t.tipo === 'SATELITE' && t.activo)
    .map((sat) => {
      const propias = datos.filter((d) => d.orden.sateliteId === sat.id)
      let enPoder = 0
      let recibidas = 0
      let faltantes = 0
      let arreglos = 0
      let enArreglo = 0
      let bajas = 0
      for (const d of datos) {
        for (const c of d.balance.cuentas) {
          if (c.terceroId !== sat.id || (c.proceso !== 'CONFECCION' && c.proceso !== 'GARRA')) continue
          enPoder += enPoderCuenta(c)
          faltantes += totalConteo(c.faltante)
          if (c.proceso === 'CONFECCION') recibidas += totalConteo(c.recibido)
        }
        for (const a of d.balance.arreglos) if (a.terceroId === sat.id) enArreglo += a.enPoder
        const destinos = d.inspecciones.flatMap((i) => i.destinos ?? []).filter((x) => x.terceroId === sat.id)
        for (const x of destinos) {
          const q = (x.lineas ?? []).reduce((s, l) => s + num(l.cantidad), 0)
          if (x.tipo === 'ARREGLO') arreglos += q
          else if (x.tipo === 'BAJA') bajas += q
        }
      }
      let primera = 0
      let segundas = 0
      const dias: number[] = []
      let atrasadas = 0
      for (const d of propias) {
        primera += totalConteo(d.calidad.primera)
        segundas += totalConteo(d.calidad.segunda)
        const conf = d.balance.procesos.find((p) => p.proceso === 'CONFECCION')
        if (conf) {
          if (conf.enviado > 0 && conf.enPoder === 0 && conf.diasEnTercero !== undefined) dias.push(conf.diasEnTercero)
          if (conf.atrasado) atrasadas++
        }
      }
      const revisadas = primera + segundas
      return {
        sateliteId: sat.id,
        nombre: sat.nombre,
        prefijo: sat.prefijo ?? '',
        ordenes: propias.length,
        unidadesCortadas: propias.reduce((s, d) => s + sumaCurva(d.orden.curva), 0),
        enPoder,
        recibidas,
        faltantes,
        segundas,
        porcentajeSegunda: revisadas > 0 ? redondear1((segundas / revisadas) * 100) : 0,
        diasPromedio: dias.length ? redondear1(dias.reduce((s, x) => s + x, 0) / dias.length) : null,
        atrasadas,
        arreglos,
        enArreglo,
        bajas,
      }
    })
}

/** Calidad por tercero (v3): cuánto le devolvió calidad para arreglo, cuánto dañó y cuánto se le cobra. */
export interface FilaCalidadTercero {
  terceroId: string
  nombre: string
  tipo: TipoTercero
  /**
   * Prendas revisadas en calidad que se le atribuyen: lo revisado (sin contar la re-revisión de lo que volvió de
   * arreglo) de los lotes que pasaron por él, en proporción a lo que él procesó en el lote.
   */
  revisado: number
  /** Prendas que calidad le devolvió para arreglo (destinos ARREGLO). */
  arreglos: number
  /** Prendas dañadas de las que es responsable (destinos BAJA). */
  bajas: number
  /** Faltantes (normales y de arreglo) de envíos cerrados en el rango. */
  faltantes: number
  /** Prendas que tiene HOY en arreglo (no depende de las fechas). */
  enArreglo: number
  /** arreglos / revisado × 100 (1 decimal). */
  porcentajeArreglo: number
  /** bajas / revisado × 100 (1 decimal). */
  porcentajeBaja: number
  /** Cobros en COP: faltantes + bajas a precio por mayor de la referencia (ver `cobrosTercero`). */
  cobros: COP
}

/**
 * Calidad por tercero (satélites, tintorerías y acabados).
 * - Las fechas del filtro se aplican a la fecha de la inspección (revisado, arreglos, bajas) y a la del recibo
 *   que cerró el envío (faltantes). Órdenes anuladas no cuentan.
 * - revisado: por lote, Σ revisado de sus inspecciones del rango − lo recibido de arreglos en el rango (eso es
 *   re-revisión), repartido entre los terceros de cada proceso según lo que cada uno devolvió (si un tercero hizo
 *   varios procesos del lote se toma su mayor participación). Redondeado a unidades.
 * - Una fila por tercero activo, más los inactivos que tengan algo. `terceroId` filtra uno.
 */
export function calidadPorTercero(
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  maestros: Maestros,
  filtro?: { desde?: Fecha; hasta?: Fecha; terceroId?: string },
): FilaCalidadTercero[] {
  const vigentes = ordenes.filter((o) => !o.anulada)
  const vigentesIds = new Set(vigentes.map((o) => o.id))
  const enFiltro = (f: Fecha) => enRango(f, filtro?.desde, filtro?.hasta)

  const revisado = new Map<string, number>()
  const enArreglo = new Map<string, number>()
  for (const o of vigentes) {
    const { cuentas } = cuentasDeOrden(o, remisiones)
    const { cuentas: cuentasArreglo } = cuentasArregloDeOrden(o, remisiones)
    for (const c of cuentasArreglo) enArreglo.set(c.terceroId, (enArreglo.get(c.terceroId) ?? 0) + enPoderCuenta(c))

    let rev = 0
    for (const ins of inspecciones) {
      if (ins.ordenCorteId !== o.id || !enFiltro(ins.fecha)) continue
      for (const l of ins.lineas ?? []) rev += num(l.primera) + num(l.segunda) + num(l.arreglo) + num(l.baja)
    }
    for (const r of remisiones) {
      if (r.ordenCorteId === o.id && r.arreglo && r.tipo === 'RECIBO' && enFiltro(r.fecha)) {
        for (const l of r.lineas ?? []) rev -= fisico(l)
      }
    }
    if (rev <= 0) continue
    const parte = new Map<string, number>()
    for (const p of o.ruta) {
      const cs = cuentas.filter((c) => c.proceso === p)
      const total = cs.reduce((s, c) => s + totalConteo(c.recibido), 0)
      if (total <= 0) continue
      for (const c of cs) parte.set(c.terceroId, Math.max(parte.get(c.terceroId) ?? 0, totalConteo(c.recibido) / total))
    }
    for (const [t, f] of parte) revisado.set(t, (revisado.get(t) ?? 0) + rev * f)
  }

  const arreglos = new Map<string, number>()
  const bajas = new Map<string, number>()
  for (const ins of inspecciones) {
    if (!vigentesIds.has(ins.ordenCorteId) || !enFiltro(ins.fecha)) continue
    for (const d of ins.destinos ?? []) {
      const m = d.tipo === 'ARREGLO' ? arreglos : d.tipo === 'BAJA' ? bajas : null
      if (!m) continue
      m.set(d.terceroId, (m.get(d.terceroId) ?? 0) + (d.lineas ?? []).reduce((s, l) => s + num(l.cantidad), 0))
    }
  }

  const pct = (a: number, b: number) => (b > 0 ? redondear1((a / b) * 100) : 0)
  return maestros.terceros
    .filter((t) => !filtro?.terceroId || t.id === filtro.terceroId)
    .map((t) => {
      const cobros = cobrosTercero(t.id, filtro?.desde, filtro?.hasta, vigentes, remisiones, inspecciones, maestros)
      const rev = Math.round(revisado.get(t.id) ?? 0)
      const arr = arreglos.get(t.id) ?? 0
      const baj = bajas.get(t.id) ?? 0
      return {
        terceroId: t.id,
        nombre: t.nombre,
        tipo: t.tipo,
        revisado: rev,
        arreglos: arr,
        bajas: baj,
        faltantes: cobros.filter((c) => c.tipo === 'FALTANTE').reduce((s, c) => s + c.unidades, 0),
        enArreglo: enArreglo.get(t.id) ?? 0,
        porcentajeArreglo: pct(arr, rev),
        porcentajeBaja: pct(baj, rev),
        cobros: cobros.reduce((s, c) => s + c.subtotal, 0),
        activo: t.activo,
      }
    })
    .filter((f) => f.activo || f.revisado > 0 || f.arreglos > 0 || f.bajas > 0 || f.faltantes > 0 || f.enArreglo > 0 || f.cobros > 0)
    .map(({ activo, ...f }) => {
      void activo
      return f
    })
}

export interface ReporteTintoreria {
  /**
   * Tabla 1 — colores primarios enviados a tintorería por referencia: el color de partida lo da la tela de la
   * orden ('Sin tela' si la orden no tiene tela).
   */
  primarios: { referenciaCod: string; telaId?: string; telaNombre: string; unidades: number }[]
  /** Tabla 2 — colores secundarios (tono) por referencia. Solo tonos con cantidad > 0 (lista dinámica). */
  secundarios: { referenciaCod: string; tono: string; enviadas: number; recibidas: number; enPoder: number }[]
  costoEstimado: COP
}

/**
 * Reporte de tintorería en dos tablas: primarios (tela de la orden) y secundarios (tono).
 * - Primarios y `enviadas`: líneas de ENVIOS a tintorería cuya fecha está en el filtro.
 * - `recibidas`: físico (buenas + defecto) de RECIBOS de tintorería cuya fecha está en el filtro.
 * - `enPoder`: lo que la tintorería tiene HOY por referencia y tono (no depende de las fechas).
 * - costoEstimado: enviadas × tarifa de TINTORERIA del tercero al que se envió.
 * Las órdenes anuladas no cuentan. `terceroId` filtra por tintorería. Las remisiones de arreglo no cuentan.
 */
export function reporteTintoreria(
  ordenes: OrdenCorte[],
  remisiones: Remision[],
  maestros: Maestros,
  filtro?: { desde?: Fecha; hasta?: Fecha; terceroId?: string },
): ReporteTintoreria {
  const vigentes = new Map(ordenes.filter((o) => !o.anulada).map((o) => [o.id, o]))
  const deTercero = (id: string) => !filtro?.terceroId || filtro.terceroId === id

  const primarios: Conteo = new Map() // ref|telaId
  const enviadas: Conteo = new Map() // ref|tono
  const recibidas: Conteo = new Map()
  const enPoder: Conteo = new Map()
  let costo = 0

  for (const r of remisiones) {
    const o = vigentes.get(r.ordenCorteId)
    if (!o || r.arreglo || r.proceso !== 'TINTORERIA' || !deTercero(r.terceroId)) continue
    if (!enRango(r.fecha, filtro?.desde, filtro?.hasta)) continue
    if (r.tipo === 'ENVIO') {
      const tarifa = num(maestros.terceros.find((t) => t.id === r.terceroId)?.tarifas?.TINTORERIA)
      for (const l of r.lineas ?? []) {
        const q = num(l.cantidad)
        sumar(primarios, `${o.referenciaCod}|${o.telaId ?? ''}`, q)
        sumar(enviadas, `${o.referenciaCod}|${l.tono ?? ''}`, q)
        costo += q * tarifa
      }
    } else {
      for (const l of r.lineas ?? []) sumar(recibidas, `${o.referenciaCod}|${l.tono ?? ''}`, fisico(l))
    }
  }

  for (const o of vigentes.values()) {
    const { cuentas } = cuentasDeOrden(o, remisiones)
    for (const c of cuentas) {
      if (c.proceso !== 'TINTORERIA' || !deTercero(c.terceroId) || enPoderCuenta(c) === 0) continue
      for (const [k, v] of c.saldo) if (v > 0) sumar(enPoder, `${o.referenciaCod}|${partesClave(k).tono}`, v)
    }
  }

  const filasPrimarios: ReporteTintoreria['primarios'] = [...primarios]
    .filter(([, q]) => q > 0)
    .map(([k, unidades]) => {
      const [referenciaCod, telaId] = k.split('|')
      if (!telaId) return { referenciaCod, telaNombre: 'Sin tela', unidades }
      const telaNombre = maestros.telas.find((t) => t.id === telaId)?.nombre ?? telaId
      return { referenciaCod, telaId, telaNombre, unidades }
    })
    .sort(
      (a, b) =>
        a.referenciaCod.localeCompare(b.referenciaCod) ||
        Number(!a.telaId) - Number(!b.telaId) ||
        a.telaNombre.localeCompare(b.telaNombre),
    )

  const ordenTono = (cod: string) => {
    const i = maestros.tonos.findIndex((t) => t.cod === cod)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  const llaves = new Set([...enviadas.keys(), ...recibidas.keys(), ...enPoder.keys()])
  const filasSecundarios = [...llaves]
    .map((k) => {
      const [referenciaCod, tono] = k.split('|')
      return {
        referenciaCod,
        tono,
        enviadas: enviadas.get(k) ?? 0,
        recibidas: recibidas.get(k) ?? 0,
        enPoder: enPoder.get(k) ?? 0,
      }
    })
    .filter((f) => f.enviadas > 0 || f.recibidas > 0 || f.enPoder > 0)
    .sort(
      (a, b) =>
        a.referenciaCod.localeCompare(b.referenciaCod) || ordenTono(a.tono) - ordenTono(b.tono) || a.tono.localeCompare(b.tono),
    )

  return { primarios: filasPrimarios, secundarios: filasSecundarios, costoEstimado: Math.round(costo) }
}
