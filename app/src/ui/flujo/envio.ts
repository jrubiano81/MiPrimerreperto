/* Reglas de apoyo del envío: a quién se le puede mandar y qué insumos se le entregan al taller. */
import { TERCERO_DE_PROCESO } from '../../domain/types'
import type { InsumoEntregado, Proceso, Referencia, Tercero } from '../../domain/types'
import { deClave, type Mapa } from './estado'
import type { Ctx } from './textos'

export const DIAS_DEFECTO: Record<Proceso, number> = { CONFECCION: 15, TINTORERIA: 8, GARRA: 5, ACABADO: 5 }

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

/** Insumos del formulario ENT: cremalleras por largo y color, etiquetas, instrucciones de lavado y garras. */
export function insumosConfeccion(valores: Mapa, ref?: Referencia): InsumoEntregado[] {
  let total = 0
  const crem = new Map<string, number>()
  const tallasCh = ['S', 'M', 'L', 'XL']
  for (const [k, c] of Object.entries(valores)) {
    const { base } = deClave(k)
    for (const [t, n] of Object.entries(c)) {
      if (!n) continue
      total += n
      const chaqueta = ref?.categoria === 'CH' || tallasCh.includes(t.toUpperCase())
      if (chaqueta) continue
      const cm = Number(t) <= 10 ? 12 : 15
      const color = base === 'INDIGO' ? 'Azul' : base === 'NEGRO' ? 'Negra' : 'Color por definir (APT)'
      const key = `Cremallera ${cm} cm|${color}`
      crem.set(key, (crem.get(key) ?? 0) + n)
    }
  }
  const r: InsumoEntregado[] = [...crem.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, cantidad]) => { const [insumo, detalle] = k.split('|'); return { insumo, detalle, cantidad } })
  if (total > 0) {
    r.push({ insumo: 'Etiqueta de talla', cantidad: total })
    r.push({ insumo: 'Instrucciones de lavado', cantidad: total })
    r.push({ insumo: 'Garra', cantidad: total })
  }
  return r
}
