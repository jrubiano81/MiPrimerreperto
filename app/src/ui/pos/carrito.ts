/**
 * Carrito de la caja (sin React): agrupa por SKU, aplica la regla del precio por mayor y recalcula precios de lista.
 * Lo que devuelve el cliente va en líneas aparte con cantidad negativa.
 */
import { cambioPorMayor, precioLista, reglaPrecioMayor } from '../../domain/ventas'
import type { LineaSku, LineaVenta, Maestros, Referencia, Venta } from '../../domain/types'

export type Prenda = Omit<LineaSku, 'cantidad'>

export interface ItemCarrito extends Prenda {
  /** + lleva; − devuelve. Nunca 0. */
  cantidad: number
  precioLista: number
  precio: number
  reingresa?: boolean
  motivoDevolucion?: string
  loteCodigo?: string
}

export interface Carrito {
  items: ItemCarrito[]
  /** El vendedor marcó "Cobrar al por mayor". */
  mayorManual: boolean
  /** Precio que se está aplicando a lo que lleva. */
  tipo: 'MAYOR' | 'DETAL'
  /** Es un cambio de una venta que fue por mayor: lo que se lleva (hasta lo que devuelve) sigue por mayor. */
  origenMayor?: boolean
  /** Aviso del último cambio (ej. se quitaron las rebajas al pasar a mayor). */
  aviso?: string
}

export const carritoVacio = (): Carrito => ({ items: [], mayorManual: false, tipo: 'DETAL' })

export const claveItem = (i: Pick<ItemCarrito, 'sku' | 'cantidad'>) => `${i.sku}|${i.cantidad < 0 ? 'D' : 'L'}`

const refDe = (cod: string, m: Maestros): Referencia | undefined => m.referencias.find((r) => r.cod === cod)

/** Precio de lista de una prenda con el tipo de precio dado (0 si no hay referencia). */
export function listaDe(p: Prenda, tipo: 'MAYOR' | 'DETAL', m: Maestros): number {
  const ref = refDe(p.referenciaCod, m)
  return ref ? precioLista(ref, p.calidad, tipo) : 0
}

/** Regla del precio por mayor sobre lo que lleva. */
export function regla(items: ItemCarrito[], m: Maestros): { mayor: boolean; motivo: string; faltan: number } {
  const lleva = items.filter((i) => i.cantidad > 0)
  if (!lleva.length) return { mayor: false, motivo: '', faltan: 0 }
  return reglaPrecioMayor(lleva, m)
}

export const esCambioMayor = (c: Carrito): boolean => !!c.origenMayor && cambioPorMayor(c.items, { tipoPrecio: 'MAYOR' })

/** Amarra el carrito a la venta original: lo devuelto va a lo que pagó y, si fue por mayor, el cambio también. */
export function conOrigen(c: Carrito, v: Venta | undefined, m: Maestros): Carrito {
  const items = c.items.map((i) => {
    const pago = i.cantidad < 0 ? precioPagadoEn(v, i.sku) : undefined
    return pago === undefined ? i : { ...i, precioLista: pago, precio: pago }
  })
  return ajustar({ ...c, items, origenMayor: v?.tipoPrecio === 'MAYOR', aviso: undefined }, m)
}

/**
 * Deja el carrito coherente: decide MAYOR/DETAL (regla o manual) y, si cambió, pone los precios de lista nuevos a
 * lo que lleva. Las rebajas manuales se pierden con aviso. Las devoluciones conservan su precio.
 */
export function ajustar(c: Carrito, m: Maestros): Carrito {
  const r = regla(c.items, m)
  const tipo: Carrito['tipo'] = r.mayor || c.mayorManual || esCambioMayor(c) ? 'MAYOR' : 'DETAL'
  if (tipo === c.tipo) return c
  let habiaRebajas = false
  const items = c.items.map((i) => {
    if (i.cantidad < 0) return i
    if (i.precio !== i.precioLista) habiaRebajas = true
    const lista = listaDe(i, tipo, m)
    return { ...i, precioLista: lista, precio: lista }
  })
  const aviso = habiaRebajas
    ? `Cambió a precio ${tipo === 'MAYOR' ? 'por mayor' : 'al detal'}: se quitaron las rebajas que había puesto.`
    : undefined
  return { ...c, items, tipo, aviso }
}

/**
 * Agrega una prenda. `signo` −1 = la devuelve: con lo que pagó si se sabe; sin la venta original, a precio por mayor.
 */
export function agregar(c: Carrito, p: Prenda, m: Maestros, signo: 1 | -1 = 1, precioPagado?: number): Carrito {
  const k = claveItem({ sku: p.sku, cantidad: signo })
  const ya = c.items.find((i) => claveItem(i) === k)
  let items: ItemCarrito[]
  if (ya) items = c.items.map((i) => (i === ya ? { ...i, cantidad: i.cantidad + signo } : i))
  else {
    const lista = signo > 0 ? listaDe(p, c.tipo, m) : (precioPagado ?? listaDe(p, 'MAYOR', m))
    const nuevo: ItemCarrito = {
      sku: p.sku, referenciaCod: p.referenciaCod, talla: p.talla, tono: p.tono, calidad: p.calidad,
      cantidad: signo, precioLista: lista, precio: lista,
    }
    if (signo < 0) nuevo.reingresa = true
    items = [...c.items, nuevo]
  }
  return ajustar({ ...c, items, aviso: undefined }, m)
}

/** Suma o resta unidades (en valor absoluto: en una devolución "+" es una prenda más devuelta). Llegar a 0 la quita. */
export function cambiarCantidad(c: Carrito, clave: string, delta: number, m: Maestros): Carrito {
  const items = c.items.flatMap((i) => {
    if (claveItem(i) !== clave) return [i]
    const signo = i.cantidad < 0 ? -1 : 1
    const abs = Math.abs(i.cantidad) + delta
    return abs <= 0 ? [] : [{ ...i, cantidad: signo * abs }]
  })
  return ajustar({ ...c, items, aviso: undefined }, m)
}

export function quitar(c: Carrito, clave: string, m: Maestros): Carrito {
  return ajustar({ ...c, items: c.items.filter((i) => claveItem(i) !== clave), aviso: undefined }, m)
}

/** Cambia algo de una línea (precio, si reingresa, motivo, lote). */
export function editar(c: Carrito, clave: string, cambios: Partial<Pick<ItemCarrito, 'precio' | 'reingresa' | 'motivoDevolucion' | 'loteCodigo'>>): Carrito {
  return { ...c, items: c.items.map((i) => (claveItem(i) === clave ? { ...i, ...cambios } : i)), aviso: undefined }
}

export function setMayorManual(c: Carrito, v: boolean, m: Maestros): Carrito {
  return ajustar({ ...c, mayorManual: v, aviso: undefined }, m)
}

export function total(items: Pick<ItemCarrito, 'cantidad' | 'precio'>[]): number {
  return items.reduce((a, i) => a + i.cantidad * i.precio, 0)
}

export function cuenta(items: ItemCarrito[]): { lleva: number; devuelve: number; rebajas: number } {
  let lleva = 0
  let devuelve = 0
  let rebajas = 0
  for (const i of items) {
    if (i.cantidad > 0) {
      lleva += i.cantidad
      rebajas += Math.max(0, i.precioLista - i.precio) * i.cantidad
    } else devuelve -= i.cantidad
  }
  return { lleva, devuelve, rebajas }
}

/** Líneas para la venta (lo que lleva primero, luego lo que devuelve). */
export function lineasVenta(items: ItemCarrito[]): LineaVenta[] {
  const orden = [...items.filter((i) => i.cantidad > 0), ...items.filter((i) => i.cantidad < 0)]
  return orden.map((i) => {
    const l: LineaVenta = {
      sku: i.sku, referenciaCod: i.referenciaCod, talla: i.talla, tono: i.tono, calidad: i.calidad,
      cantidad: i.cantidad, precioLista: i.precioLista, precio: i.precio,
    }
    if (i.cantidad < 0) {
      l.reingresa = i.reingresa !== false
      if (i.motivoDevolucion?.trim()) l.motivoDevolucion = i.motivoDevolucion.trim()
      if (i.loteCodigo?.trim()) l.loteCodigo = i.loteCodigo.trim().toUpperCase()
    }
    return l
  })
}

/** Precio que pagó por un SKU en la venta original (para devolverle lo mismo). */
export function precioPagadoEn(v: Venta | undefined, sku: string): number | undefined {
  return v?.lineas.find((l) => l.sku === sku && l.cantidad > 0)?.precio
}

/** Nombre corto de la prenda: 'Skinny 10 Negro' (+ ' · 2da'). */
export function nombrePrenda(p: Pick<Prenda, 'referenciaCod' | 'talla' | 'tono' | 'calidad'>, m: Maestros): string {
  const ref = refDe(p.referenciaCod, m)?.nombre ?? p.referenciaCod
  const tono = p.tono ? (m.tonos.find((t) => t.cod === p.tono)?.nombre ?? p.tono) : ''
  return [ref, p.talla, tono].filter(Boolean).join(' ') + (p.calidad === 'SEGUNDA' ? ' · 2da' : '')
}

/** Referencias de lo que lleva en segunda sin precio de segunda definido. */
export function segundasSinPrecio(items: ItemCarrito[], m: Maestros): string[] {
  const cods = new Set(items.filter((i) => i.calidad === 'SEGUNDA' && i.cantidad > 0).map((i) => i.referenciaCod))
  return [...cods].filter((c) => !refDe(c, m)?.precioSegunda).map((c) => refDe(c, m)?.nombre ?? c)
}
