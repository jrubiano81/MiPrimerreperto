import { insumosDeOrden, telaEstimada } from '../../domain/ficha'
import { anchoPromedio, saldoRollos, stockMateriales } from '../../domain/materiales'
import type { Curva, InsumoRequerido, Referencia, RolloTela, StockMaterial } from '../../domain/types'
import type { Datos } from '../hooks'

/** Lo que la orden de corte necesita saber de una tela: ancho real, metros y rollos con saldo. */
export interface InfoTela {
  anchoPromedioM?: number
  metros: number
  rollos: number
}

/** Saldo por rollo (map rolloId → metros). Vacío si el cálculo falla. */
export function saldosSeguro(datos: Datos): Map<string, number> {
  try {
    return saldoRollos(datos.rollos, datos.movimientos)
  } catch {
    return new Map()
  }
}

/** Ancho promedio, metros y rollos con saldo de cada tela. */
export function infoTelas(datos: Datos): Map<string, InfoTela> {
  const saldos = saldosSeguro(datos)
  const out = new Map<string, InfoTela>()
  for (const t of datos.maestros.telas) {
    const rollos = datos.rollos.filter((r) => r.telaId === t.id)
    let metros = 0
    let n = 0
    for (const r of rollos) {
      const s = saldos.get(r.id) ?? 0
      if (s > 0) { metros += s; n++ }
    }
    let ancho: number | undefined
    try {
      ancho = anchoPromedio(t.id, datos.rollos, datos.movimientos)
    } catch {
      ancho = undefined
    }
    out.set(t.id, { anchoPromedioM: ancho, metros: Math.round(metros * 100) / 100, rollos: n })
  }
  return out
}

/** Stock de cada material por id (telaId o insumoId). Vacío si el cálculo falla. */
export function stockPorId(datos: Datos): Map<string, StockMaterial> {
  try {
    return new Map(
      stockMateriales(datos.maestros, datos.rollos, datos.movimientos, datos.ordenes).map((x) => [x.materialId, x]),
    )
  } catch {
    return new Map()
  }
}

/** Insumos de la ficha para una curva y tela (null si el cálculo falla). */
export function insumosSeguro(ref: Referencia | undefined, curva: Curva, telaId: string | undefined, datos: Datos): InsumoRequerido[] | null {
  if (!ref) return []
  try {
    return insumosDeOrden(ref, curva, telaId, datos.maestros)
  } catch {
    return null
  }
}

/** Tela estimada sin tumbar la pantalla. */
export function telaEstimadaSegura(
  ref: Referencia | undefined, piezas: number, anchoPromedioM: number | undefined, trazo?: { largoM?: number; capas?: number },
): ReturnType<typeof telaEstimada> | null {
  if (!ref) return null
  try {
    return telaEstimada(ref, piezas, anchoPromedioM, trazo)
  } catch {
    return null
  }
}

/** Rollos de una tela ordenados por código. */
export function rollosDeTela(datos: Datos, telaId: string | undefined): RolloTela[] {
  return datos.rollos
    .filter((r) => r.telaId === telaId)
    .sort((a, b) => a.codigo.length - b.codigo.length || a.codigo.localeCompare(b.codigo))
}
