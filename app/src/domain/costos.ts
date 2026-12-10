import type { COP, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Proceso, Remision } from './types'
import { conteoInspecciones, fisico, num, totalConteo } from './motor'

export interface CostoLote {
  ordenCorteId: string
  tela: COP
  confeccion: COP
  tintoreria: COP
  garra: COP
  acabado: COP
  insumos: COP
  total: COP
  unidadesPrimera: number
  /** Costo real por prenda buena (total / primera). null si aún no hay primera. */
  costoPorPrendaBuena: COP | null
}

/**
 * Costo real del lote con lo que de verdad pasó: tela usada × precio, tarifas × unidades recibidas, insumos.
 * - Tela: Σ tela usada por base × precio por metro de la tela de la orden (si se anotó en kilos, 0).
 * - Procesos: recibido físico (buenas + defecto) × tarifa del tercero que recibió.
 * - Insumos: lo entregado en los ENVIOS × `preciosInsumos[insumo]` (0 si no tiene precio).
 */
export function costoLote(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  maestros: Maestros,
  preciosInsumos?: Record<string, COP>,
): CostoLote {
  void ingresos
  let tela = 0
  if (orden.unidadTela === 'm' && orden.telaId) {
    const precio = num(maestros.telas.find((t) => t.id === orden.telaId)?.precioMetro)
    for (const m of Object.values(orden.telaUsada ?? {})) tela += num(m) * precio
  }

  const porProceso: Record<Proceso, number> = { CONFECCION: 0, TINTORERIA: 0, GARRA: 0, ACABADO: 0 }
  let insumos = 0
  for (const r of remisiones) {
    if (r.ordenCorteId !== orden.id) continue
    if (r.tipo === 'RECIBO') {
      const tarifa = num(maestros.terceros.find((t) => t.id === r.terceroId)?.tarifas?.[r.proceso])
      const unidades = (r.lineas ?? []).reduce((s, l) => s + fisico(l), 0)
      porProceso[r.proceso] += unidades * tarifa
    } else {
      for (const ins of r.insumos ?? []) insumos += num(ins.cantidad) * num(preciosInsumos?.[ins.insumo])
    }
  }

  const c = {
    tela: Math.round(tela),
    confeccion: Math.round(porProceso.CONFECCION),
    tintoreria: Math.round(porProceso.TINTORERIA),
    garra: Math.round(porProceso.GARRA),
    acabado: Math.round(porProceso.ACABADO),
    insumos: Math.round(insumos),
  }
  const total = c.tela + c.confeccion + c.tintoreria + c.garra + c.acabado + c.insumos
  const unidadesPrimera = totalConteo(conteoInspecciones(orden.id, inspecciones).primera)
  return {
    ordenCorteId: orden.id,
    ...c,
    total,
    unidadesPrimera,
    costoPorPrendaBuena: unidadesPrimera > 0 ? Math.round(total / unidadesPrimera) : null,
  }
}
