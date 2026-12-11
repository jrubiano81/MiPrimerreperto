/**
 * Lógica de la pantalla de etiquetas (sin React): qué etiquetas imprimir, qué lleva cada una y la configuración
 * guardada en el navegador.
 */
import { CONFIG_ETIQUETA_DEFECTO, type ConfigEtiqueta, type DatosEtiqueta } from '../../domain/barras'
import { skuInventario } from '../../domain/inventario'
import type { IngresoBodega, Maestros, OrdenCorte, RolloTela, Sku } from '../../domain/types'
import { fecha, money } from '../format'
import { dec } from './util'

// ---------------------------------------------------------------- Configuración

const CLAVE_CONFIG = 'df-etiqueta-config'

const entre = (v: unknown, min: number, max: number, def: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

/** Deja la configuración dentro de rangos que la impresora entiende. */
export function sanear(c: Partial<ConfigEtiqueta>): ConfigEtiqueta {
  const d = CONFIG_ETIQUETA_DEFECTO
  return {
    anchoMm: entre(c.anchoMm, 10, 110, d.anchoMm),
    altoMm: entre(c.altoMm, 10, 150, d.altoMm),
    columnas: Math.round(entre(c.columnas, 1, 3, d.columnas)),
    gapMm: entre(c.gapMm, 0, 10, d.gapMm),
    gapColumnasMm: entre(c.gapColumnasMm, 0, 10, d.gapColumnasMm),
    dpi: c.dpi === 300 ? 300 : 203,
    mostrarPrecio: c.mostrarPrecio === 'MAYOR' || c.mostrarPrecio === 'NINGUNO' ? c.mostrarPrecio : 'DETAL',
    mostrarLote: typeof c.mostrarLote === 'boolean' ? c.mostrarLote : d.mostrarLote,
    velocidad: Math.round(entre(c.velocidad, 1, 6, d.velocidad)),
    densidad: Math.round(entre(c.densidad, 0, 15, d.densidad)),
  }
}

export function cargarConfig(): ConfigEtiqueta {
  try {
    const t = localStorage.getItem(CLAVE_CONFIG)
    return sanear(t ? (JSON.parse(t) as Partial<ConfigEtiqueta>) : {})
  } catch {
    return { ...CONFIG_ETIQUETA_DEFECTO }
  }
}

export function guardarConfig(c: ConfigEtiqueta) {
  localStorage.setItem(CLAVE_CONFIG, JSON.stringify(c))
}

/** Ancho de una fila completa del rollo de etiquetas (todas las columnas + espacios). */
export const anchoFilaMm = (c: ConfigEtiqueta) => c.anchoMm * c.columnas + c.gapColumnasMm * (c.columnas - 1)

// ---------------------------------------------------------------- Parámetros de la URL

/** Map SKU → cantidad → 'PT-SK-10-NG:5,PT-SK-12-NG:3' (formato de ?skus=). */
export function skusParam(m: Map<Sku, number>): string {
  return [...m].map(([sku, n]) => `${encodeURIComponent(sku)}:${n}`).join(',')
}

/** 'PT-SK-10-NG:5,PT-SK-12-NG' → [['PT-SK-10-NG',5],['PT-SK-12-NG',1]]. */
export function leerSkusParam(t: string): [Sku, number][] {
  return t.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const i = x.lastIndexOf(':')
    const sku = (i > 0 ? x.slice(0, i) : x).trim().toUpperCase()
    const n = i > 0 ? Math.floor(Number(x.slice(i + 1))) : 1
    return [sku, Number.isFinite(n) && n > 0 ? n : 1] as [Sku, number]
  }).filter(([s]) => s.length > 0)
}

/** 'PT-SK-10-NG-2DA' → partes. null si no tiene la forma CAT-REF-TALLA-TONO. */
export function partesSku(sku: Sku): { categoria: string; ref: string; talla: string; tono: string; segunda: boolean } | null {
  const p = sku.split('-')
  const segunda = p[p.length - 1] === '2DA'
  if (segunda) p.pop()
  if (p.length < 4) return null
  return { categoria: p[0], ref: p[1], talla: p[2], tono: p.slice(3).join('-'), segunda }
}

/** SKU de inventario (usa domain; si aún no está, la misma regla: primera sin sufijo, segunda con '-2DA'). */
export function sku(categoria: string, ref: string, talla: string, tono: string, calidad: 'PRIMERA' | 'SEGUNDA'): Sku {
  try {
    return skuInventario(categoria, ref, talla, tono, calidad)
  } catch {
    return `${categoria}-${ref}-${talla}-${tono}${calidad === 'SEGUNDA' ? '-2DA' : ''}`
  }
}

// ---------------------------------------------------------------- Lista de etiquetas

export type ItemEtiqueta =
  | { clave: string; tipo: 'PRENDA'; sku: Sku; lote?: string; copias: number }
  | { clave: string; tipo: 'ROLLO'; rolloId: string; copias: number }

export function itemPrenda(s: Sku, copias: number, lote?: string): ItemEtiqueta {
  return { clave: `P|${s}|${lote ?? ''}`, tipo: 'PRENDA', sku: s, lote, copias }
}
export function itemRollo(id: string, copias = 1): ItemEtiqueta {
  return { clave: `R|${id}`, tipo: 'ROLLO', rolloId: id, copias }
}

/** Suma items con la misma clave (mismo SKU y lote). */
export function juntar(items: ItemEtiqueta[]): ItemEtiqueta[] {
  const m = new Map<string, ItemEtiqueta>()
  for (const it of items) {
    const ya = m.get(it.clave)
    if (ya) ya.copias += it.copias
    else m.set(it.clave, { ...it })
  }
  return [...m.values()]
}

/** Una etiqueta por prenda ingresada: por SKU (talla+tono+calidad), con el código del lote. */
export function itemsDeIngresos(ingresos: IngresoBodega[], ordenes: OrdenCorte[], maestros: Maestros): ItemEtiqueta[] {
  const items: ItemEtiqueta[] = []
  for (const ing of ingresos) {
    const orden = ordenes.find((o) => o.id === ing.ordenCorteId)
    const ref = orden && maestros.referencias.find((r) => r.cod === orden.referenciaCod)
    if (!orden || !ref) continue
    for (const l of ing.lineas) {
      if (l.cantidad <= 0) continue
      items.push(itemPrenda(sku(ref.categoria, ref.cod, l.talla, l.tono, l.calidad), l.cantidad, orden.codigoSatelite))
    }
  }
  return juntar(items).sort((a, b) => (a.tipo === 'PRENDA' && b.tipo === 'PRENDA' ? a.sku.localeCompare(b.sku) : 0))
}

/** Lo que se dibuja en una etiqueta (igual para prenda y rollo). */
export interface Contenido {
  supIzq: string
  supDer?: string
  titulo: string
  sub?: string
  /** Texto del código de barras (77000000001… o R0001). Vacío si aún no tiene. */
  codigo: string
  pieIzq?: string
  pieDer?: string
}

export interface Armado {
  contenido: Contenido
  tsc: Omit<DatosEtiqueta, 'copias'>
  copias: number
  /** Para avisos. */
  refSinPrecio?: string
  desconocido?: boolean
}

export function armar(
  it: ItemEtiqueta,
  ctx: { maestros: Maestros; rollos: RolloTela[]; codigos: Map<Sku, string>; config: ConfigEtiqueta },
): Armado {
  const { maestros, config } = ctx
  if (it.tipo === 'ROLLO') {
    const r = ctx.rollos.find((x) => x.id === it.rolloId)
    if (!r) {
      return {
        contenido: { supIzq: 'DF · ROLLO', titulo: 'Rollo no encontrado', codigo: '' },
        tsc: { codigo: '', titulo: 'Rollo no encontrado' }, copias: it.copias, desconocido: true,
      }
    }
    const tela = maestros.telas.find((t) => t.id === r.telaId)?.nombre ?? r.telaId
    const sub = [r.partida ? `Partida ${r.partida}` : '', r.factura ? `Fact. ${r.factura}` : '', r.proveedor ?? ''].filter(Boolean).join(' · ')
    return {
      contenido: {
        supIzq: 'DF · ROLLO', supDer: fecha(r.fechaEntrada), titulo: tela, sub: sub || undefined, codigo: r.codigo,
        pieIzq: `${dec(r.metros)} m`, pieDer: `ancho ${dec(r.anchoM)} m`,
      },
      tsc: { codigo: r.codigo, titulo: tela, subtitulo: `${dec(r.metros)} m · ancho ${dec(r.anchoM)} m${r.partida ? ` · P ${r.partida}` : ''}` },
      copias: it.copias,
    }
  }
  const p = partesSku(it.sku)
  const ref = p ? maestros.referencias.find((r) => r.cod === p.ref) : undefined
  const tono = p ? maestros.tonos.find((t) => t.cod === p.tono)?.nombre ?? p.tono : ''
  const codigo = ctx.codigos.get(it.sku) ?? ''
  const precio = !ref || config.mostrarPrecio === 'NINGUNO' ? undefined
    : config.mostrarPrecio === 'DETAL' ? ref.precioDetal : ref.precioMayor
  const titulo = p ? `${(ref?.nombre ?? p.ref).toUpperCase()} T${p.talla}` : it.sku
  const lote = config.mostrarLote ? it.lote : undefined
  return {
    contenido: {
      supIzq: 'DF', supDer: lote, titulo, sub: [tono, it.sku].filter(Boolean).join(' · '), codigo,
      pieIzq: p?.segunda ? '2DA' : undefined, pieDer: precio ? money(precio) : undefined,
    },
    tsc: {
      codigo, titulo: p?.segunda ? `${titulo} 2DA` : titulo, subtitulo: [tono, it.sku].filter(Boolean).join(' · '),
      precio: precio || undefined, lote,
    },
    copias: it.copias,
    refSinPrecio: config.mostrarPrecio !== 'NINGUNO' && ref && !precio ? ref.nombre : undefined,
    desconocido: !p || !ref,
  }
}

// ---------------------------------------------------------------- Código de barras

/** Ancho de módulo (mm) para que cada barra caiga en puntos enteros de la impresora (si no, el lector falla). */
export function moduloMm(modulos: number, anchoMaxMm: number, dpi: number): number {
  const puntos = Math.floor((anchoMaxMm / 25.4) * dpi)
  // Con zona blanca completa si da para módulos de 2+ puntos; si no, el margen de la etiqueta hace de zona blanca
  // y se prefieren módulos de 2 puntos (1 punto = 0,125 mm es muy fino para muchos lectores).
  const conZona = Math.floor(puntos / (modulos + 20))
  const sinZona = Math.floor(puntos / modulos)
  const porModulo = Math.min(4, conZona >= 2 ? conZona : Math.max(1, Math.min(2, sinZona)))
  return (porModulo * 25.4) / dpi
}
