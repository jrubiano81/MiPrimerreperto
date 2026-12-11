import type {
  BalanceLote, Tercero, Curva, IngresoBodega, InspeccionCalidad, OrdenCorte, Proceso, Remision, Fecha, Talla,
} from './types'
import {
  calcularBalance, conteoInspecciones, cuentasArregloDeOrden, cuentasDeOrden, llaveTercero, partesClave,
  partesLlaveTercero, pendienteCalidadPorClave, porEnviarArreglo, sumaCurva, type Conteo,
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
}

/**
 * Detalle por talla + tono de los arreglos de un lote, por (tercero, proceso): lo que falta enviar y lo que
 * el tercero tiene en su poder. Solo los que tienen algo pendiente. Para precargar el RECIBO de arreglo.
 */
export function detalleArreglos(orden: OrdenCorte, remisiones: Remision[], inspecciones: InspeccionCalidad[]): DetalleArreglo[] {
  const { cuentas } = cuentasArregloDeOrden(orden, remisiones)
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
    }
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
