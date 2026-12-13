import type {
  BalanceLote, Tercero, Curva, IngresoBodega, InspeccionCalidad, MotivoRechazo, OrdenCorte, Proceso, Remision, Fecha,
  Talla,
} from './types'
import {
  calcularBalance, conteoIngresos, conteoInspecciones, cuentasArregloDeOrden, cuentasDeOrden, disponiblePara,
  llaveTercero, num, partesClave, partesLlaveTercero, pendienteCalidadPorClave, porEnviarArreglo, regresoArreglo, sumaCurva,
  totalConteo, type Conteo, type Cuenta,
} from './motor'

/** Total de prendas de una curva por talla. */
export function totalCurva(curva: Curva): number {
  return sumaCurva(curva)
}

/**
 * Calcula en qué va un lote: por cada proceso de su ruta cuánto se envió, recibió,
 * cuánto falta, cuánto tiene el tercero, días que lleva y si está atrasado.
 * `hoy` se pasa para poder probar.
 *
 * Notas: `recibido` de cada proceso es lo FÍSICO (buenas + defecto); `defecto` es la parte de eso
 * que llegó con defecto. Sin maestros, el atraso solo se mide con la fecha estimada de regreso
 * del último envío (los reportes, que sí tienen maestros, usan además `diasEstimados` del tercero).
 */
export function balanceLote(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  hoy: Fecha,
  /** Opcional: si viene, el atraso sin fecha estimada se mide contra diasEstimados del tercero. */
  terceros?: Tercero[],
): BalanceLote {
  const { cuentas, cierres, cuentasArreglo, cierresArreglo, ...balance } = calcularBalance(
    orden, remisiones, inspecciones, ingresos, hoy, terceros,
  )
  void cuentas; void cierres; void cuentasArreglo; void cierresArreglo
  return balance
}

/** Cantidad por talla + tono (para precargar formularios). */
export interface LineaTallaTono {
  talla: Talla
  tono: string
  cantidad: number
}

function aLineas(m: Conteo): LineaTallaTono[] {
  return [...m]
    .filter(([, q]) => q > 0)
    .map(([k, cantidad]) => ({ ...partesClave(k), cantidad }))
    .sort((a, b) => a.talla.localeCompare(b.talla) || a.tono.localeCompare(b.tono))
}

/** Arreglos de un lote con un tercero en un proceso, por talla + tono. */
export interface DetalleArreglo {
  terceroId: string
  proceso: Proceso
  /** Marcado en calidad para arreglo y aún sin remisión de envío (normalmente vacío: el Repo la crea sola). */
  porEnviar: LineaTallaTono[]
  /** Lo que el tercero tiene en arreglo (lo máximo que se le puede RECIBIR de arreglo). */
  enPoder: LineaTallaTono[]
  /** Motivos con que calidad le mandó el arreglo (en el orden en que aparecen en las inspecciones). */
  motivos: MotivoRechazo[]
  /** Cuándo debía volver (igual que en `balanceLote().arreglos`). Sin envíos de arreglo: no viene. */
  fechaEstimadaRegreso?: Fecha
}

/**
 * Detalle por talla + tono de los arreglos de un lote, por (tercero, proceso): lo que falta enviar y lo que
 * el tercero tiene en su poder. Solo los que tienen algo pendiente. Para precargar el RECIBO de arreglo.
 */
export function detalleArreglos(orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[]): DetalleArreglo[] {
  return armarDetalleArreglos(orden, cuentasArregloDeOrden(orden, remisiones).cuentas, inspecciones)
}

function armarDetalleArreglos(orden: OrdenCorte, cuentas: Cuenta[], inspecciones: InspeccionCalidad[]): DetalleArreglo[] {
  const porEnviar = porEnviarArreglo(orden, inspecciones, cuentas)
  const llaves = new Set<string>([...porEnviar.keys(), ...cuentas.map((c) => llaveTercero(c.proceso, c.terceroId))])
  const res: DetalleArreglo[] = []
  for (const llave of llaves) {
    const { proceso, terceroId } = partesLlaveTercero(llave)
    const c = cuentas.find((x) => x.proceso === proceso && x.terceroId === terceroId)
    const d: DetalleArreglo = {
      terceroId,
      proceso,
      porEnviar: aLineas(porEnviar.get(llave) ?? new Map()),
      enPoder: aLineas(c?.saldo ?? new Map()),
      motivos: motivosArreglo(inspecciones, orden.id, proceso, terceroId),
    }
    const regreso = c ? regresoArreglo(c) : undefined
    if (regreso) d.fechaEstimadaRegreso = regreso
    if (d.porEnviar.length || d.enPoder.length) res.push(d)
  }
  return res.sort((a, b) => orden.ruta.indexOf(a.proceso) - orden.ruta.indexOf(b.proceso) || a.terceroId.localeCompare(b.terceroId))
}

/**
 * Pendiente de calidad por talla + tono: lo que llegó del último proceso + lo que volvió de arreglos − lo revisado
 * (primera + segunda + arreglo + baja). Para precargar la inspección.
 */
export function pendienteCalidadLote(orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[]): LineaTallaTono[] {
  const { cuentas } = cuentasDeOrden(orden, remisiones)
  const { cuentas: cuentasArreglo } = cuentasArregloDeOrden(orden, remisiones)
  return aLineas(pendienteCalidadPorClave(orden, cuentas, cuentasArreglo, conteoInspecciones(orden.id, inspecciones).revisado))
}


/**
 * Motivos con que calidad mandó a arreglo prendas de un lote a un tercero en un proceso, sin repetir, en el orden
 * en que aparecen. Con `inspeccionId`, solo los de esa inspección (para el texto de su remisión de arreglo).
 */
export function motivosArreglo(
  inspecciones: InspeccionCalidad[], ordenCorteId: string, proceso: Proceso, terceroId: string, inspeccionId?: string,
): MotivoRechazo[] {
  const r: MotivoRechazo[] = []
  for (const i of inspecciones) {
    if (i.ordenCorteId !== ordenCorteId || (inspeccionId && i.id !== inspeccionId)) continue
    for (const d of i.destinos ?? []) {
      if (d.tipo === 'ARREGLO' && d.proceso === proceso && d.terceroId === terceroId && d.motivo && !r.includes(d.motivo)) {
        r.push(d.motivo)
      }
    }
  }
  return r
}

/** Lo que tiene un tercero de un lote en un proceso, por talla + tono. */
export interface EnPoderTercero {
  terceroId: string
  lineas: LineaTallaTono[]
}

/** Un proceso de la ruta del lote por talla + tono (remisiones normales, sin arreglos). */
export interface DetalleProceso {
  proceso: Proceso
  /** Terceros que han tenido el lote en este proceso, en el orden de su primera remisión. */
  terceros: string[]
  /**
   * Lo disponible para ENVIAR a este proceso: lo que volvió del proceso anterior (o lo cortado) − lo ya enviado.
   * Antes de tintorería y en el envío a tintorería va sin tono (tono ''); de ahí en adelante, por tono.
   */
  disponible: LineaTallaTono[]
  /** Lo que tiene cada tercero (lo máximo que se le puede RECIBIR). Solo los que tienen algo. */
  enPoder: EnPoderTercero[]
}

/** Detalle por talla + tono de cada proceso de la ruta, en el orden de la ruta. Para precargar envíos y recibos. */
export function detalleProcesos(orden: OrdenCorte, remisiones: Remision[]): DetalleProceso[] {
  return armarDetalleProcesos(orden, cuentasDeOrden(orden, remisiones).cuentas)
}

function armarDetalleProcesos(orden: OrdenCorte, cuentas: Cuenta[]): DetalleProceso[] {
  return orden.ruta.map((proceso) => {
    const cs = cuentas.filter((c) => c.proceso === proceso)
    return {
      proceso,
      terceros: cs.map((c) => c.terceroId),
      disponible: aLineas(disponiblePara(orden, cuentas, proceso)),
      enPoder: cs.map((c) => ({ terceroId: c.terceroId, lineas: aLineas(c.saldo) })).filter((x) => x.lineas.length > 0),
    }
  })
}

/** Prendas dañadas (bajas) de un lote que se le cobran a un tercero por un proceso. */
export interface BajaPorTercero {
  terceroId: string
  proceso: Proceso
  cantidad: number
  /** Motivos con que calidad las marcó, sin repetir. */
  motivos: MotivoRechazo[]
}

/**
 * Bajas (dañadas) del lote por responsable (tercero + proceso), sumando los destinos BAJA de las inspecciones,
 * en el orden en que aparecen. Se cobran a precio por mayor.
 */
export function bajasPorTercero(orden: OrdenCorte, inspecciones: InspeccionCalidad[]): BajaPorTercero[] {
  const res: BajaPorTercero[] = []
  for (const i of inspecciones) {
    if (i.ordenCorteId !== orden.id) continue
    for (const d of i.destinos ?? []) {
      if (d.tipo !== 'BAJA') continue
      let b = res.find((x) => x.terceroId === d.terceroId && x.proceso === d.proceso)
      if (!b) res.push((b = { terceroId: d.terceroId, proceso: d.proceso, cantidad: 0, motivos: [] }))
      b.cantidad += (d.lineas ?? []).reduce((s, l) => s + num(l.cantidad), 0)
      if (d.motivo && !b.motivos.includes(d.motivo)) b.motivos.push(d.motivo)
    }
  }
  return res
}

/** Primera y segunda aprobadas en calidad que aún no entran a bodega, por talla + tono. */
export interface PendienteIngreso {
  primera: LineaTallaTono[]
  segunda: LineaTallaTono[]
}

/** Lo aprobado en calidad (primera y segunda) − lo ya ingresado a bodega, por talla + tono. Para precargar el ingreso. */
export function pendienteIngresoLote(orden: OrdenCorte, inspecciones: InspeccionCalidad[], ingresos: IngresoBodega[]): PendienteIngreso {
  const cal = conteoInspecciones(orden.id, inspecciones)
  const ing = conteoIngresos(orden.id, ingresos)
  const resta = (a: Conteo, b: Conteo): Conteo => {
    const m: Conteo = new Map()
    for (const [k, v] of a) m.set(k, v - (b.get(k) ?? 0))
    return m
  }
  return { primera: aLineas(resta(cal.primera, ing.primera)), segunda: aLineas(resta(cal.segunda, ing.segunda)) }
}

/** Todo el detalle por talla + tono de un lote que necesitan las pantallas del flujo (el balance va aparte). */
export interface DetalleLote {
  procesos: DetalleProceso[]
  /** Arreglos con algo pendiente (por enviar o en poder del tercero). */
  arreglos: DetalleArreglo[]
  bajasPorTercero: BajaPorTercero[]
  /** Total marcado para arreglo en todas las inspecciones del lote (incluye lo que ya volvió). */
  marcadoArreglo: number
  pendienteCalidad: LineaTallaTono[]
  pendienteIngreso: PendienteIngreso
}

/** Detalle por talla + tono del lote, con las mismas cuentas que `balanceLote`. */
export function detalleLote(
  orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[], ingresos: IngresoBodega[],
): DetalleLote {
  const { cuentas } = cuentasDeOrden(orden, remisiones)
  const { cuentas: cuentasArreglo } = cuentasArregloDeOrden(orden, remisiones)
  const cal = conteoInspecciones(orden.id, inspecciones)
  return {
    procesos: armarDetalleProcesos(orden, cuentas),
    arreglos: armarDetalleArreglos(orden, cuentasArreglo, inspecciones),
    bajasPorTercero: bajasPorTercero(orden, inspecciones),
    marcadoArreglo: totalConteo(cal.arreglo),
    pendienteCalidad: aLineas(pendienteCalidadPorClave(orden, cuentas, cuentasArreglo, cal.revisado)),
    pendienteIngreso: pendienteIngresoLote(orden, inspecciones, ingresos),
  }
}
