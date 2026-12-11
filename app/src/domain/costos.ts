import type { COP, IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Proceso, Remision, RolloTela } from './types'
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
 * - Tela: si la orden descontó de rollos (`consumoTela`), Σ metros × costoMetro del rollo (si el rollo no tiene
 *   costo o no viene en `rollos`, el precioMetro de la tela). Si no, telaUsada × precioMetro de la tela de la
 *   orden (si se anotó en kilos, 0).
 * - Procesos: recibido físico (buenas + defecto) × tarifa del tercero que recibió. Los recibos de arreglo no cuestan.
 * - Insumos: lo entregado en los ENVIOS; con `insumoId` × costoUnitario del insumo del inventario, si no
 *   (o si el insumo no tiene costo) × `preciosInsumos[insumo]` (0 si no tiene precio).
 */
export function costoLote(
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
  maestros: Maestros,
  preciosInsumos?: Record<string, COP>,
  /** Rollos de tela (para el costo por metro de cada rollo). Opcional. */
  rollos?: RolloTela[],
): CostoLote {
  void ingresos
  const precioTela = (telaId?: string) => num(maestros.telas.find((t) => t.id === telaId)?.precioMetro)
  let tela = 0
  if (orden.consumoTela && orden.consumoTela.length > 0) {
    for (const c of orden.consumoTela) {
      const rollo = rollos?.find((r) => r.id === c.rolloId)
      const costo = num(rollo?.costoMetro) > 0 ? num(rollo?.costoMetro) : precioTela(rollo?.telaId ?? orden.telaId)
      tela += num(c.metros) * costo
    }
  } else if (orden.unidadTela === 'm' && orden.telaId) {
    tela = num(orden.telaUsada) * precioTela(orden.telaId)
  }

  const porProceso: Record<Proceso, number> = { CONFECCION: 0, TINTORERIA: 0, GARRA: 0, ACABADO: 0 }
  let insumos = 0
  for (const r of remisiones) {
    if (r.ordenCorteId !== orden.id) continue
    if (r.tipo === 'RECIBO') {
      if (r.arreglo) continue // el arreglo no se paga: corre por cuenta del tercero
      const tarifa = num(maestros.terceros.find((t) => t.id === r.terceroId)?.tarifas?.[r.proceso])
      const unidades = (r.lineas ?? []).reduce((s, l) => s + fisico(l), 0)
      porProceso[r.proceso] += unidades * tarifa
    } else {
      for (const ins of r.insumos ?? []) {
        const delInventario = ins.insumoId ? maestros.insumos?.find((x) => x.id === ins.insumoId) : undefined
        const precio = delInventario?.costoUnitario !== undefined ? num(delInventario.costoUnitario) : num(preciosInsumos?.[ins.insumo])
        insumos += num(ins.cantidad) * precio
      }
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
