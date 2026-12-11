/* Reglas de apoyo del envío: a quién se le puede mandar y qué insumos se le entregan al taller. */
import { insumosParaEnvio, stockMateriales } from '../../domain/materiales'
import { TERCERO_DE_PROCESO } from '../../domain/types'
import type { Curva, InsumoEntregado, Maestros, OrdenCorte, Proceso, Remision, StockMaterial, Tercero } from '../../domain/types'
import type { Datos } from '../hooks'
import type { Mapa } from './estado'
import type { Ctx } from './textos'

export const DIAS_DEFECTO: Record<Proceso, number> = { CONFECCION: 15, TINTORERIA: 8, GARRA: 5, ACABADO: 5 }

/** Procesos a los que se les entregan insumos con el envío. */
export type ProcesoInsumos = 'CONFECCION' | 'GARRA' | 'ACABADO'
export const llevaInsumos = (p: Proceso): p is ProcesoInsumos => p === 'CONFECCION' || p === 'GARRA' || p === 'ACABADO'

/** Terceros activos que pueden hacer un proceso, con el planeado primero. */
export function tercerosPara(ctx: Ctx, proceso: Proceso): { lista: Tercero[]; sugerido?: string } {
  const { orden, datos } = ctx
  const tipo = TERCERO_DE_PROCESO[proceso]
  const lista = datos.maestros.terceros.filter((t) => t.tipo === tipo && (t.activo || t.id === orden.sateliteId))
  const planeado = proceso === 'CONFECCION' ? orden.sateliteId : orden.tercerosPlaneados?.[proceso]
  const sugerido = (planeado && lista.some((t) => t.id === planeado) ? planeado : undefined)
    ?? (proceso === 'GARRA' ? orden.sateliteId : undefined) ?? lista[0]?.id
  return { lista, sugerido }
}

/** ¿La orden trae la foto de la ficha técnica? Las órdenes viejas no: ahí los insumos se escriben a mano. */
export const tieneFicha = (orden: OrdenCorte) => (orden.insumosRequeridos?.length ?? 0) > 0

/**
 * Órdenes viejas (sin ficha): insumos sugeridos para confección como antes (cremallera por largo, etiquetas,
 * instrucciones, garra), sin descontar inventario. El color sale de la tela de la orden.
 */
export function insumosConfeccionManual(valores: Mapa, ctx: Ctx): InsumoEntregado[] {
  const { ref, orden, datos } = ctx
  const color = datos.maestros.telas.find((t) => t.id === orden.telaId)?.color
  let total = 0
  const crem = new Map<number, number>()
  const tallasCh = ['S', 'M', 'L', 'XL']
  for (const c of Object.values(valores)) {
    for (const [t, n] of Object.entries(c)) {
      if (!n) continue
      total += n
      if (ref?.categoria === 'CH' || tallasCh.includes(t.toUpperCase())) continue
      const cm = Number(t) <= 10 ? 12 : 15
      crem.set(cm, (crem.get(cm) ?? 0) + n)
    }
  }
  const r: InsumoEntregado[] = [...crem.entries()]
    .sort(([a], [b]) => a - b)
    .map(([cm, cantidad]) => ({ insumo: `Cremallera ${cm} cm`, ...(color ? { detalle: color } : {}), cantidad }))
  if (total > 0) {
    r.push({ insumo: 'Etiqueta de talla', cantidad: total })
    r.push({ insumo: 'Instrucciones de lavado', cantidad: total })
    r.push({ insumo: 'Garra', cantidad: total })
  }
  return r
}

/** Propuesta del dominio; si el dominio aún no está listo devuelve null. */
export function propuestaInsumos(
  orden: OrdenCorte, proceso: ProcesoInsumos, piezas: number, remisiones: Remision[], maestros: Maestros,
  curvaEnvio?: Curva,
): { insumoId: string; nombre: string; cantidad: number }[] | null {
  try {
    // Con la curva del envío, el dominio calcula por talla (cremallera 12 cm solo por las tallas 06/08/10 que van).
    return insumosParaEnvio(orden, proceso, piezas, remisiones, maestros, curvaEnvio)
  } catch {
    return null
  }
}

/** Stock de insumos por id (null si el dominio aún no está listo). */
export function stockInsumos(datos: Datos): Map<string, StockMaterial> | null {
  try {
    const st = stockMateriales(datos.maestros, datos.rollos, datos.movimientos, datos.ordenes)
    return new Map(st.filter((x) => x.material === 'INSUMO').map((x) => [x.materialId, x]))
  } catch {
    return null
  }
}

/** Insumo del inventario como línea de remisión (nombre y color para el papel y el WhatsApp). */
export function insumoEntregado(maestros: Maestros, insumoId: string, cantidad: number, nombre?: string): InsumoEntregado {
  const i = maestros.insumos.find((x) => x.id === insumoId)
  return { insumoId, insumo: i?.nombre ?? nombre ?? insumoId, ...(i?.color ? { detalle: i.color } : {}), cantidad }
}

export interface FilaInsumoLote {
  insumoId: string
  nombre: string
  unidad: string
  seEntregaEn?: Proceso
  requerido: number
  entregado: number
  pendiente: number
}

/** Requeridos por la ficha vs entregados en los envíos de la orden, por insumo. */
export function insumosDelLote(orden: OrdenCorte, remisiones: Remision[], maestros: Maestros): {
  filas: FilaInsumoLote[]
  /** Entregas sin insumoId (órdenes viejas o escritas a mano). */
  manuales: { insumo: string; detalle?: string; cantidad: number }[]
} {
  const filas = new Map<string, FilaInsumoLote>()
  const fila = (id: string): FilaInsumoLote => {
    let f = filas.get(id)
    if (!f) {
      const i = maestros.insumos.find((x) => x.id === id)
      f = { insumoId: id, nombre: i?.nombre ?? id, unidad: i?.unidad ?? 'und', requerido: 0, entregado: 0, pendiente: 0 }
      filas.set(id, f)
    }
    return f
  }
  for (const r of orden.insumosRequeridos ?? []) {
    const f = fila(r.insumoId)
    f.requerido += r.cantidad
    f.seEntregaEn ??= r.seEntregaEn
  }
  const man = new Map<string, { insumo: string; detalle?: string; cantidad: number }>()
  for (const r of remisiones) {
    if (r.ordenCorteId !== orden.id || r.tipo !== 'ENVIO') continue
    for (const i of r.insumos ?? []) {
      if (!(i.cantidad > 0)) continue
      if (i.insumoId) fila(i.insumoId).entregado += i.cantidad
      else {
        const k = `${i.insumo}|${i.detalle ?? ''}`
        const x = man.get(k) ?? { insumo: i.insumo, detalle: i.detalle, cantidad: 0 }
        x.cantidad += i.cantidad
        man.set(k, x)
      }
    }
  }
  for (const f of filas.values()) f.pendiente = Math.max(0, f.requerido - f.entregado)
  return { filas: [...filas.values()], manuales: [...man.values()] }
}
