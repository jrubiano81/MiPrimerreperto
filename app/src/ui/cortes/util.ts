import { useState } from 'react'
import { balanceLote } from '../../domain/balance'
import { formatearCodigoSatelite, siguienteConsecutivoSatelite } from '../../domain/consecutivo'
import type {
  BalanceLote, Categoria, Curva, EstadoLote, OrdenCorte, Proceso, Tercero, TipoTercero,
} from '../../domain/types'
import { RepoError } from '../../data/repo'
import type { Datos } from '../hooks'
import { hoy, NOMBRE_PROCESO } from '../format'

/** Procesos que cobra cada tipo de tercero (tarifas en Maestros). */
export const PROCESOS_DE_TIPO: Record<TipoTercero, Proceso[]> = {
  SATELITE: ['CONFECCION', 'GARRA'],
  TINTORERIA: ['TINTORERIA'],
  ACABADOS: ['ACABADO'],
}

export const CATEGORIAS: Record<Categoria, string> = { PT: 'Pantalón', FA: 'Falda', SH: 'Short', CH: 'Chaqueta' }

export const NOMBRE_ESTADO: Record<EstadoLote, string> = {
  CORTADO: 'Cortado',
  EN_PROCESO: 'En proceso',
  EN_CALIDAD: 'En calidad',
  TERMINADO: 'Terminado',
  ANULADO: 'Anulada',
}

export const CHIP_ESTADO: Record<EstadoLote, string> = {
  CORTADO: 'chip',
  EN_PROCESO: 'chip cu',
  EN_CALIDAD: 'chip cu',
  TERMINADO: 'chip ok',
  ANULADO: 'chip bad',
}

export const NOMBRE_ETAPA: Record<BalanceLote['etapaActual'], string> = {
  CORTE: 'En sede (cortado)',
  ...NOMBRE_PROCESO,
  CALIDAD: 'Calidad',
  ARREGLO: 'En arreglo',
  BODEGA: 'Bodega',
}

/** Total de piezas de una curva por talla. */
export function totalDe(curva: Curva): number {
  let s = 0
  for (const q of Object.values(curva ?? {})) s += Number(q) || 0
  return s
}

/** 1.5 → '1,5' (decimal a la colombiana, sin unidad). */
export function decimal(v?: number, digitos = 2): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return ''
  return v.toLocaleString('es-CO', { maximumFractionDigits: digitos })
}

/** Balance de un lote sin tumbar la pantalla si el cálculo falla. */
export function balanceSeguro(datos: Datos, orden: OrdenCorte): BalanceLote | null {
  try {
    return balanceLote(
      orden,
      datos.remisiones.filter((r) => r.ordenCorteId === orden.id),
      datos.inspecciones.filter((i) => i.ordenCorteId === orden.id),
      datos.ingresos.filter((i) => i.ordenCorteId === orden.id),
      hoy(),
      datos.maestros.terceros,
    )
  } catch {
    return null
  }
}

/** Código que le tocará a la próxima orden del satélite (ej. 'WA015'). */
export function siguienteCodigo(ordenes: OrdenCorte[], sat: Tercero): string {
  if (!sat.prefijo) return '—'
  try {
    return formatearCodigoSatelite(sat.prefijo, siguienteConsecutivoSatelite(ordenes, sat.id))
  } catch {
    return '—'
  }
}

/** Último código usado por el satélite (incluye anuladas), o null si nunca ha tenido órdenes. */
export function ultimoCodigo(ordenes: OrdenCorte[], satId: string): string | null {
  let ult: OrdenCorte | null = null
  for (const o of ordenes) if (o.sateliteId === satId && (!ult || o.consecutivoSatelite > ult.consecutivoSatelite)) ult = o
  return ult?.codigoSatelite ?? null
}

/** Mensaje legible de cualquier error (RepoError trae la lista de errores de validación). */
export function textoError(e: unknown): string {
  if (e instanceof RepoError) return e.errores.map((x) => `• ${x.mensaje}`).join('\n')
  return e instanceof Error ? e.message : String(e)
}

/** Lee un número escrito a la colombiana ('1,70' o '1.70'). Vacío → undefined. */
export function leerNumero(v: string): number | undefined {
  const t = v.trim().replace(/\s/g, '').replace(',', '.')
  if (!t) return undefined
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}

/** Lee un entero en pesos (quita puntos de miles). Vacío → undefined. */
export function leerEntero(v: string): number | undefined {
  const t = v.replace(/\D/g, '')
  return t ? Number(t) : undefined
}

/** Número para un campo de texto: 1500 → '1500'. */
export const str = (v: number | undefined) => (v === undefined ? '' : String(v))
/** Decimal para un campo de texto: 1.5 → '1,5'. */
export const dec = (v: number | undefined) => (v === undefined ? '' : String(v).replace('.', ','))

/** Envuelve el guardado: muestra el error del repo o cierra el formulario. */
export function useGuardar(onListo: () => void) {
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const guardar = async (f: () => Promise<unknown>) => {
    setGuardando(true)
    setError(null)
    try {
      await f()
      onListo()
    } catch (e) {
      setError(textoError(e))
    } finally {
      setGuardando(false)
    }
  }
  return { error, setError, guardando, guardar }
}

