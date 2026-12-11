import type { CodigoBarras, IngresoBodega, Maestros, OrdenCorte, Sku, StockProducto } from './types'
import { BODEGAS, PRIMER_CODIGO_BARRAS } from './types'
import { num } from './motor'

/**
 * SKU de inventario según calidad: primera 'PT-SK-10-NG', segunda 'PT-SK-10-NG-2DA'.
 * Si el lote no pasó por tintorería (tono vacío) el SKU queda sin tono: 'PT-SK-10' / 'PT-SK-10-2DA'.
 */
export function skuInventario(categoria: string, refCod: string, talla: string, tono: string, calidad: 'PRIMERA' | 'SEGUNDA'): Sku {
  const partes = [categoria, refCod, talla]
  if (tono) partes.push(tono)
  if (calidad === 'SEGUNDA') partes.push('2DA')
  return partes.join('-')
}

function categoriaDe(orden: OrdenCorte, maestros: Maestros): string {
  return maestros.referencias.find((r) => r.cod === orden.referenciaCod)?.categoria ?? 'PT'
}

/** SKUs (sin repetir) que trae un ingreso a bodega (solo líneas con cantidad > 0, en el orden del ingreso). */
export function skusDeIngreso(ingreso: IngresoBodega, orden: OrdenCorte, maestros: Maestros): Sku[] {
  const cat = categoriaDe(orden, maestros)
  const vistos = new Set<Sku>()
  for (const l of ingreso.lineas ?? []) {
    if (num(l.cantidad) <= 0) continue
    vistos.add(skuInventario(cat, orden.referenciaCod, l.talla, l.tono ?? '', l.calidad))
  }
  return [...vistos]
}

/**
 * Asigna códigos a los SKUs que no tienen: siguiente = max(PRIMER_CODIGO_BARRAS − 1, mayor código numérico existente) + 1.
 * Devuelve SOLO los nuevos (en el orden de `skus`, sin repetir). Puro: el Repo los guarda.
 */
export function nuevosCodigosBarras(skus: Sku[], existentes: CodigoBarras[], ahora: string): CodigoBarras[] {
  const conCodigo = new Set(existentes.map((c) => c.sku))
  let ultimo = PRIMER_CODIGO_BARRAS - 1
  for (const c of existentes) {
    if (/^\d+$/.test(c.codigo ?? '')) ultimo = Math.max(ultimo, Number(c.codigo))
  }
  const nuevos: CodigoBarras[] = []
  for (const sku of skus) {
    if (!sku || conCodigo.has(sku)) continue
    conCodigo.add(sku)
    ultimo++
    nuevos.push({ sku, codigo: String(ultimo), creadoEn: ahora })
  }
  return nuevos
}

/**
 * Stock de producto terminado por SKU y bodega a partir de los ingresos (luego sumarán ventas y traslados). Sin filas en 0.
 * Orden: referencia, talla (como en la referencia), tono, primera antes que segunda, bodega (como en BODEGAS).
 * Ingresos de órdenes que no aparecen en `ordenes` se ignoran.
 */
export function stockProducto(
  ingresos: IngresoBodega[],
  ordenes: OrdenCorte[],
  maestros: Maestros,
  codigos: CodigoBarras[],
): StockProducto[] {
  const porId = new Map(ordenes.map((o) => [o.id, o]))
  const codigoDe = new Map(codigos.map((c) => [c.sku, c.codigo]))
  const filas = new Map<string, StockProducto>()
  for (const ing of ingresos) {
    const orden = porId.get(ing.ordenCorteId)
    if (!orden) continue
    const cat = categoriaDe(orden, maestros)
    for (const l of ing.lineas ?? []) {
      const q = num(l.cantidad)
      if (q === 0) continue
      const tono = l.tono ?? ''
      const calidad = l.calidad === 'SEGUNDA' ? 'SEGUNDA' : 'PRIMERA'
      const sku = skuInventario(cat, orden.referenciaCod, l.talla, tono, calidad)
      const k = `${sku}#${ing.bodega}`
      const f = filas.get(k)
      if (f) f.cantidad += q
      else {
        const fila: StockProducto = {
          sku, referenciaCod: orden.referenciaCod, talla: l.talla, tono, calidad, bodega: ing.bodega, cantidad: q,
        }
        const codigo = codigoDe.get(sku)
        if (codigo) fila.codigoBarras = codigo
        filas.set(k, fila)
      }
    }
  }
  const idxTalla = (f: StockProducto) => {
    const i = maestros.referencias.find((r) => r.cod === f.referenciaCod)?.tallas.indexOf(f.talla) ?? -1
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  const idxBodega = (b: string) => {
    const i = BODEGAS.findIndex((x) => x.id === b)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  return [...filas.values()]
    .filter((f) => f.cantidad !== 0)
    .sort(
      (a, b) =>
        a.referenciaCod.localeCompare(b.referenciaCod) ||
        idxTalla(a) - idxTalla(b) ||
        a.talla.localeCompare(b.talla) ||
        a.tono.localeCompare(b.tono) ||
        Number(a.calidad === 'SEGUNDA') - Number(b.calidad === 'SEGUNDA') ||
        idxBodega(a.bodega) - idxBodega(b.bodega) ||
        a.bodega.localeCompare(b.bodega),
    )
}
