import type { OrdenCorte } from '../../domain/types'
import type { Datos } from '../hooks'

/**
 * Registrar de qué rollos salió la tela de una orden (dueño: cortes).
 * Lo usa ui/pages/Lote.tsx (flujo) en la sección "Tela usada". Contrato fijo: default export, props { orden, datos }.
 */
export default function ConsumoTela({ orden, datos }: { orden: OrdenCorte; datos: Datos }) {
  void datos
  return <p className="muted">Tela de {orden.codigoSatelite}: pendiente.</p>
}
