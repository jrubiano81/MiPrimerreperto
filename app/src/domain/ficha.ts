import type { Curva, InsumoRequerido, Maestros, Proceso, Referencia } from './types'
import { num } from './motor'

/** Redondea hacia arriba sin que el ruido de coma flotante sume una unidad (140 × 0,05 = 7, no 8). */
export function techo(n: number): number {
  return Math.ceil(Math.round(n * 1e6) / 1e6)
}

const redondear2 = (n: number) => Math.round(n * 100) / 100

/**
 * Insumos que necesita una orden según la ficha técnica de la referencia.
 * Por cada línea de la ficha: suma las piezas de la curva en las tallas de la línea (o todas si no tiene),
 * solo si la tela de la orden está en `telaIds` de la línea (o la línea no tiene telas),
 * × cantidad por prenda; redondea hacia ARRIBA (no se entrega media cremallera).
 * Agrupa por insumoId. `seEntregaEn` sale del insumo (CONFECCION si no está definido).
 * Ignora líneas cuyo insumo no existe o está inactivo. Orden: como aparecen en la ficha.
 * Ej: Skinny 06–20, ficha [cremallera azul 12 cm tallas 06/08/10, cremallera azul 15 cm tallas 12–20],
 *     curva {06:10, 08:20, 12:30} → [{CRE-AZ-12: 30}, {CRE-AZ-15: 30}].
 *
 * El redondeo hacia arriba se hace después de agrupar (dos líneas de 0,5 del mismo insumo suman 1, no 2).
 * Insumos que quedan en 0 (ninguna talla de la curva aplica) no aparecen.
 */
export function insumosDeOrden(ref: Referencia, curva: Curva, telaId: string | undefined, maestros: Maestros): InsumoRequerido[] {
  const porInsumo = new Map<string, { cantidad: number; seEntregaEn: Proceso }>()
  for (const linea of ref.ficha ?? []) {
    const insumo = (maestros.insumos ?? []).find((i) => i.id === linea.insumoId)
    if (!insumo || !insumo.activo) continue
    if (linea.telaIds && linea.telaIds.length > 0 && !(telaId && linea.telaIds.includes(telaId))) continue
    const aplica = linea.tallas && linea.tallas.length > 0 ? new Set(linea.tallas) : null
    let piezas = 0
    for (const [talla, q] of Object.entries(curva ?? {})) {
      if (!aplica || aplica.has(talla)) piezas += Math.max(0, num(q))
    }
    const cantidad = piezas * Math.max(0, num(linea.cantidad))
    const previo = porInsumo.get(insumo.id)
    if (previo) previo.cantidad += cantidad
    else porInsumo.set(insumo.id, { cantidad, seEntregaEn: insumo.seEntregaEn ?? 'CONFECCION' })
  }
  const res: InsumoRequerido[] = []
  for (const [insumoId, { cantidad, seEntregaEn }] of porInsumo) {
    const q = techo(cantidad)
    if (q > 0) res.push({ insumoId, cantidad: q, seEntregaEn })
  }
  return res
}

/**
 * Tela estimada para una orden.
 * - porConsumo = piezas × consumoTelaM, ajustado por ancho si se conoce el ancho promedio de la tela y el
 *   anchoConsumoM de la referencia: consumo × anchoConsumoM / anchoPromedioM (tela más angosta → más metros).
 * - porTrazo = largoM × capas (si el trazo los trae).
 * Devuelve null en lo que no se pueda calcular. Redondea a 2 decimales.
 * (porConsumo se calcula con el consumo ajustado sin redondear y se redondea al final.)
 */
export function telaEstimada(
  ref: Referencia,
  piezas: number,
  anchoPromedioM: number | undefined,
  trazo?: { largoM?: number; capas?: number },
): { porConsumo: number | null; porTrazo: number | null; consumoAjustadoM: number | null } {
  const consumo = num(ref.consumoTelaM)
  let consumoAjustado: number | null = null
  if (consumo > 0) {
    const anchoRef = num(ref.anchoConsumoM)
    const anchoReal = num(anchoPromedioM)
    consumoAjustado = anchoRef > 0 && anchoReal > 0 ? (consumo * anchoRef) / anchoReal : consumo
  }
  const p = Math.max(0, num(piezas))
  const largo = num(trazo?.largoM)
  const capas = num(trazo?.capas)
  return {
    porConsumo: consumoAjustado === null ? null : redondear2(p * consumoAjustado),
    porTrazo: largo > 0 && capas > 0 ? redondear2(largo * capas) : null,
    consumoAjustadoM: consumoAjustado === null ? null : redondear2(consumoAjustado),
  }
}
