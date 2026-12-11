/* Tipos y textos del flujo (sin componentes). */
import type { ReactNode } from 'react'
import type {
  CodigoBarras, Curva, IngresoBodega, InspeccionCalidad, Maestros, MotivoRechazo, NuevaInspeccion, NuevaRemision,
  NuevoIngreso, OrdenCorte, Proceso, Referencia, Remision, Talla,
} from '../../domain/types'
import { fecha, money, NOMBRE_PROCESO } from '../format'
import type { Datos } from '../hooks'
import { clave, curvaTexto, etiquetaClave, nombreTercero, nombreTono, tercero } from './estado'

export type Movimiento =
  | { kind: 'remision'; input: NuevaRemision }
  | { kind: 'inspeccion'; input: NuevaInspeccion }
  | { kind: 'ingreso'; input: NuevoIngreso }

/** Lo que arma cada formulario. El pie común le pone quién registra y las observaciones. */
export interface Borrador {
  movimiento: Movimiento
  total: number
  /** "Vas a ENVIAR 238 piezas de WA014 a Tintorería California" */
  titular: string
  detalle?: ReactNode
  /** Errores que el formulario ya detecta (además de domain). Siempre se muestran. */
  errores: string[]
  /** Errores de respaldo (ej. pasarse de lo disponible): solo se muestran si domain aún no valida. */
  respaldo?: string[]
  /** Se puede guardar sin cantidades (recibo que solo cierra la entrega). */
  permiteCero?: boolean
  /** Líneas extra para el WhatsApp (ej. el cobro de lo que no devolvió de arreglo). */
  notas?: string[]
}

export interface Ctx {
  datos: Datos
  orden: OrdenCorte
  ref?: Referencia
  tallas: Talla[]
}

export interface Resultado {
  movimiento: Movimiento
  titular: string
  numero?: number
  /** Solo ingreso a bodega: el ingreso guardado y los códigos de barras de sus SKUs. */
  ingreso?: IngresoBodega
  codigos?: CodigoBarras[]
  /** Solo calidad: la inspección guardada (para buscar las remisiones de arreglo que creó el Repo). */
  inspeccion?: InspeccionCalidad
  notas?: string[]
}

export const nombreMotivo = (c?: string) => (c ? MOTIVOS.find((z) => z[0] === c)?.[1] ?? c : '')

/** Motivos con que calidad mandó a arreglo a este tercero (de una inspección o de todas las del lote). */
export function motivosArreglo(
  inspecciones: InspeccionCalidad[], ordenCorteId: string, proceso: Proceso, terceroId: string, inspeccionId?: string,
): MotivoRechazo[] {
  const r: MotivoRechazo[] = []
  for (const i of inspecciones) {
    if (i.ordenCorteId !== ordenCorteId || (inspeccionId && i.id !== inspeccionId)) continue
    for (const d of i.destinos ?? []) {
      if (d.tipo === 'ARREGLO' && d.proceso === proceso && d.terceroId === terceroId && d.motivo && !r.includes(d.motivo)) r.push(d.motivo)
    }
  }
  return r
}

/** Texto de WhatsApp de una remisión ya guardada (ej. las de arreglo que crea el Repo al guardar calidad). */
export function textoRemision(rem: Remision, ctx: Ctx): { texto: string; telefono?: string } {
  return textoMovimiento({ movimiento: { kind: 'remision', input: rem }, titular: '', numero: rem.numero }, ctx)
}

/** Agrupa líneas (fila → curva) para mostrar o mandar por WhatsApp. */
export function agrupar<T>(lineas: T[], fila: (l: T) => string, talla: (l: T) => Talla, n: (l: T) => number) {
  const r: Record<string, Curva> = {}
  for (const l of lineas) {
    const c = (r[fila(l)] ??= {})
    c[talla(l)] = (c[talla(l)] ?? 0) + n(l)
  }
  return r
}

const NOMBRE_BODEGA: Record<string, string> = {
  BODEGA: 'Bodega principal', 'MADRUGON-1': 'Madrugón 1', 'MADRUGON-2': 'Madrugón 2',
}
export const BODEGAS = Object.keys(NOMBRE_BODEGA)
export const nombreBodega = (b: string) => NOMBRE_BODEGA[b] ?? b

/** Texto de WhatsApp del movimiento guardado (remisión para el tercero, o resumen interno). */
export function textoMovimiento(r: Resultado, ctx: Ctx): { texto: string; telefono?: string } {
  const { orden, tallas, ref, datos } = ctx
  const m: Maestros = datos.maestros
  const refTxt = ref ? `${ref.nombre} (${ref.cod})` : orden.referenciaCod
  const lineas: string[] = []
  const mov = r.movimiento
  if (mov.kind === 'remision') {
    const x = mov.input
    const t = tercero(m, x.terceroId)
    const envio = x.tipo === 'ENVIO'
    const arreglo = !!x.arreglo
    const doc = arreglo ? (envio ? 'Remisión de ARREGLO' : 'Recibo de ARREGLO') : envio ? 'Remisión de envío' : 'Constancia de recibo'
    lineas.push(`*DF Jeans — ${doc}${r.numero ? ` N° ${r.numero}` : ''}*`)
    lineas.push(`Lote: *${orden.codigoSatelite}* · ${refTxt}`)
    lineas.push(arreglo ? `Arreglo de ${NOMBRE_PROCESO[x.proceso].toLowerCase()}` : `Proceso: ${NOMBRE_PROCESO[x.proceso]}`)
    if (arreglo) {
      const mot = motivosArreglo(datos.inspecciones, orden.id, x.proceso, x.terceroId, envio ? x.inspeccionId : undefined)
      if (mot.length) lineas.push(`Motivo: *${mot.map(nombreMotivo).join(', ')}*`)
    }
    lineas.push(`${envio ? 'Para' : 'De'}: ${t?.nombre ?? '—'}`)
    lineas.push(`Fecha: ${fecha(x.fecha)}`)
    if (x.fechaEstimadaRegreso) lineas.push(`Regreso: *${fecha(x.fechaEstimadaRegreso)}*`)
    lineas.push('', envio ? (arreglo ? 'Prendas para arreglar:' : 'Curva enviada:') : arreglo ? 'Devuelve arregladas:' : 'Curva recibida (buenas):')
    const g = agrupar(x.lineas, (l) => clave(l.tono), (l) => l.talla, (l) => l.cantidad)
    for (const [k, c] of Object.entries(g)) {
      const tot = Object.values(c).reduce((a, b) => a + b, 0)
      if (tot > 0) lineas.push(`${etiquetaClave(m, k)}: ${curvaTexto(tallas, c)} = ${tot}`)
    }
    const total = x.lineas.reduce((a, l) => a + l.cantidad, 0)
    if (!envio) {
      const def = x.lineas.reduce((a, l) => a + (l.defecto ?? 0), 0)
      if (def > 0) {
        const gd = agrupar(x.lineas, (l) => clave(l.tono), (l) => l.talla, (l) => l.defecto ?? 0)
        lineas.push('Con defecto:')
        for (const [k, c] of Object.entries(gd)) {
          const tot = Object.values(c).reduce((a, b) => a + b, 0)
          if (tot > 0) lineas.push(`${etiquetaClave(m, k)}: ${curvaTexto(tallas, c)} = ${tot}`)
        }
      }
      lineas.push(`*Total: ${total} buenas${def ? ` + ${def} con defecto` : ''}*`)
      if (x.cierraEnvio) lineas.push(x.arreglo ? 'El taller cierra el arreglo.' : 'El taller cierra esta entrega: lo que falta queda como FALTANTE.')
    } else {
      lineas.push(`*Total: ${total} piezas*`)
    }
    if (arreglo) {
      lineas.push('', 'Este arreglo NO se paga: corre por cuenta del taller.')
      if (envio) {
        const pm = ref?.precioMayor
        lineas.push(`Lo que no se arregle o no se devuelva se cobra a precio por mayor${pm ? ` (${money(pm)} c/u)` : ''}.`)
      }
    }
    for (const n of r.notas ?? []) lineas.push(n)
    const ins = (x.insumos ?? []).filter((i) => i.cantidad > 0)
    if (ins.length) {
      lineas.push('', '*Insumos entregados:*')
      for (const i of ins) {
        const u = i.insumoId ? m.insumos.find((z) => z.id === i.insumoId)?.unidad : undefined
        const det = i.detalle && !i.insumo.toLowerCase().includes(i.detalle.toLowerCase()) ? ` ${i.detalle}` : ''
        lineas.push(`- ${i.insumo}${det}: ${i.cantidad}${u && u !== 'und' ? ` ${u}` : ''}`)
      }
    }
    if (x.observaciones) lineas.push('', `Obs: ${x.observaciones}`)
    lineas.push('', `Registró: ${x.registradoPor}`)
    return { texto: lineas.join('\n'), telefono: t?.telefono }
  }
  if (mov.kind === 'inspeccion') {
    const x = mov.input
    const p = x.lineas.reduce((a, l) => a + l.primera, 0)
    const sg = x.lineas.reduce((a, l) => a + l.segunda, 0)
    const ar = x.lineas.reduce((a, l) => a + (l.arreglo ?? 0), 0)
    const bj = x.lineas.reduce((a, l) => a + (l.baja ?? 0), 0)
    lineas.push(`*DF Jeans — Calidad lote ${orden.codigoSatelite}*`, `${refTxt} · ${fecha(x.fecha)}`)
    lineas.push(`Revisadas: ${p + sg + ar + bj} · Primera: *${p}* · Segunda: *${sg}*${ar ? ` · Arreglo: *${ar}*` : ''}${bj ? ` · Dañadas: *${bj}*` : ''}`)
    for (const d of x.destinos ?? []) {
      const n = d.lineas.reduce((a, l) => a + l.cantidad, 0)
      if (n <= 0) continue
      const mot = d.motivo ? ` (${nombreMotivo(d.motivo)})` : ''
      lineas.push(d.tipo === 'ARREGLO'
        ? `Arreglo: ${n} a ${nombreTercero(m, d.terceroId)} — ${NOMBRE_PROCESO[d.proceso].toLowerCase()}${mot}`
        : `Dañadas: ${n} cobro a ${nombreTercero(m, d.terceroId)}${ref?.precioMayor ? ` ${money(n * ref.precioMayor)}` : ''}${mot}`)
    }
    const mot = Object.entries(x.motivos).filter(([, n]) => (n ?? 0) > 0)
    if (mot.length) lineas.push(`Motivos: ${mot.map(([k, n]) => `${MOTIVOS.find((z) => z[0] === k)?.[1] ?? k} ${n}`).join(', ')}`)
    if (x.responsableId) lineas.push(`Responsable de la segunda: ${nombreTercero(m, x.responsableId)}`)
    if (x.observaciones) lineas.push(`Obs: ${x.observaciones}`)
    lineas.push(`Revisó: ${x.revisadoPor}`)
    return { texto: lineas.join('\n') }
  }
  const x = mov.input
  lineas.push(`*DF Jeans — Ingreso a ${nombreBodega(x.bodega)}*`, `Lote ${orden.codigoSatelite} · ${refTxt} · ${fecha(x.fecha)}`)
  for (const cal of ['PRIMERA', 'SEGUNDA'] as const) {
    const g = agrupar(x.lineas.filter((l) => l.calidad === cal), (l) => l.tono, (l) => l.talla, (l) => l.cantidad)
    for (const [k, c] of Object.entries(g)) {
      const tot = Object.values(c).reduce((a, b) => a + b, 0)
      if (tot > 0) lineas.push(`${cal === 'PRIMERA' ? '1ra' : '2da'} ${nombreTono(m, k)}: ${curvaTexto(tallas, c)} = ${tot}`)
    }
  }
  lineas.push(`*Total: ${x.lineas.reduce((a, l) => a + l.cantidad, 0)} piezas*`)
  if (r.codigos?.length) {
    lineas.push('', 'Códigos de barras:')
    for (const c of r.codigos) lineas.push(`${c.sku}: ${c.codigo}`)
  }
  lineas.push(`Registró: ${x.registradoPor}`)
  return { texto: lineas.join('\n') }
}

export const MOTIVOS = [
  ['COSTURA', 'Costura'], ['MANCHA', 'Mancha'], ['TONO', 'Tono'], ['TALLA', 'Talla mala'], ['GARRA', 'Garra'],
  ['BOTON', 'Botón'], ['CREMALLERA', 'Cremallera'], ['OTRO', 'Otro'],
] as const

