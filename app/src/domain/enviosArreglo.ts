import type { InspeccionCalidad, LineaRemision, MotivoRechazo, NuevaRemision } from './types'
import { DIAS_ARREGLO } from './types'
import { num, sumarDiasFecha } from './motor'

/** Motivo en minúscula para la observación de la remisión de arreglo ("Arreglo por costura …"). */
export const MOTIVO_EN_TEXTO: Record<MotivoRechazo, string> = {
  COSTURA: 'costura', MANCHA: 'mancha', TONO: 'tono', TALLA: 'talla', GARRA: 'garra', BOTON: 'botón',
  CREMALLERA: 'cremallera', OTRO: 'otro motivo',
}

/**
 * Remisiones de ENVIO de arreglo que salen de una inspección de calidad (regla 9): una por cada destino ARREGLO que
 * tenga prendas, en el orden de la lista, al tercero y proceso del destino, con sus líneas talla + tono (las líneas en 0
 * no van; el tono vacío se omite), con la fecha de la inspección y regreso estimado = fecha + `diasArreglo`.
 * Observación: "Arreglo por costura (3 prendas) devuelto por calidad.".
 *
 * La usan los dos repos: el local para crearlas y el de Supabase para validarlas antes de llamar a la base.
 * La función SQL `registrar_inspeccion` (supabase/migrations/0005_arreglos.sql) arma exactamente lo mismo: si se
 * cambia algo aquí, hay que cambiarlo allá (y en supabase/pruebas/pruebas_arreglos.sql).
 */
export function enviosDeArreglo(
  x: Pick<InspeccionCalidad, 'id' | 'ordenCorteId' | 'fecha' | 'destinos' | 'revisadoPor'>,
  diasArreglo: number = DIAS_ARREGLO,
): NuevaRemision[] {
  const out: NuevaRemision[] = []
  for (const d of x.destinos ?? []) {
    if (d.tipo !== 'ARREGLO') continue
    const lineas: LineaRemision[] = (d.lineas ?? [])
      .filter((l) => num(l.cantidad) > 0)
      .map((l) => ({ talla: l.talla, ...(l.tono ? { tono: l.tono } : {}), cantidad: num(l.cantidad) }))
    if (!lineas.length) continue
    const total = lineas.reduce((t, l) => t + l.cantidad, 0)
    const motivo = d.motivo ? ` por ${MOTIVO_EN_TEXTO[d.motivo] ?? d.motivo}` : ''
    out.push({
      ordenCorteId: x.ordenCorteId,
      tipo: 'ENVIO',
      proceso: d.proceso,
      terceroId: d.terceroId,
      fecha: x.fecha,
      fechaEstimadaRegreso: sumarDiasFecha(x.fecha, diasArreglo),
      lineas,
      arreglo: true,
      inspeccionId: x.id,
      observaciones: `Arreglo${motivo} (${total} ${total === 1 ? 'prenda' : 'prendas'}) devuelto por calidad.`,
      registradoPor: (x.revisadoPor ?? '').trim(),
    })
  }
  return out
}
