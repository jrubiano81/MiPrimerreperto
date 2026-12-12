/** Utilidades del punto de venta (sin React). */
import { RepoError } from '../../data/repo'
import { stockProducto } from '../../domain/inventario'
import { saldosCartera } from '../../domain/cartera'
import type {
  AbonoCartera, CodigoBarras, IngresoBodega, Maestros, MovimientoProducto, OrdenCorte, SaldoCliente, Sku,
  StockProducto, Venta,
} from '../../domain/types'
import type { Datos } from '../hooks'

/** Texto de error legible (RepoError trae la lista de errores de validación). */
export function textoError(e: unknown): string {
  if (e instanceof RepoError) return e.errores.map((x) => x.mensaje).join('\n')
  if (e instanceof Error) return e.message
  return String(e)
}

/** Ejecuta un cálculo de domain; si falla devuelve `respaldo` y el error (la pantalla no se cae). */
export function intentar<T>(fn: () => T, respaldo: T): [T, string | null] {
  try {
    return [fn(), null]
  } catch (e) {
    return [respaldo, e instanceof Error ? e.message : String(e)]
  }
}

/** '$ 1.250.000' / '1250000' / '1.250.000' → 1250000. Vacío → 0. */
export function plata(texto: string): number {
  const d = texto.replace(/\D/g, '')
  return d ? Number(d) : 0
}

/** Promesa con tiempo máximo (para no quedarse esperando cuando la señal está mala). */
export function conTiempo<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((ok, mal) => {
    const t = setTimeout(() => mal(new Error('Sin respuesta')), ms)
    p.then((v) => { clearTimeout(t); ok(v) }, (e) => { clearTimeout(t); mal(e) })
  })
}

/** Hora corta del celular: '6:42 a. m.'. */
export function hora(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' })
}

/** Prendas que lleva (positivas) y que devuelve (negativas, en positivo). */
export function prendas(v: Pick<Venta, 'lineas'>): { lleva: number; devuelve: number } {
  let lleva = 0
  let devuelve = 0
  for (const l of v.lineas) {
    if (l.cantidad > 0) lleva += l.cantidad
    else devuelve -= l.cantidad
  }
  return { lleva, devuelve }
}

/** 1 prenda / 5 prendas */
export const nPrendas = (n: number) => `${n} ${Math.abs(n) === 1 ? 'prenda' : 'prendas'}`

type StockConVentas = (
  ingresos: IngresoBodega[], ordenes: OrdenCorte[], maestros: Maestros, codigos: CodigoBarras[],
  ventas?: Venta[], movimientos?: MovimientoProducto[],
) => StockProducto[]

/**
 * Stock por SKU en un sitio: ingresos + conteos/traslados − ventas + devoluciones que reingresan.
 * (domain/inventario.stockProducto recibe ventas y movimientos al final, ver su contrato v4.)
 */
export function stockSitio(datos: Pick<Datos, 'ingresos' | 'ordenes' | 'maestros' | 'codigos' | 'ventas' | 'movProducto'>, bodega: string): Map<Sku, number> {
  const fn = stockProducto as unknown as StockConVentas
  const filas = fn(datos.ingresos, datos.ordenes, datos.maestros, datos.codigos, datos.ventas, datos.movProducto)
  const m = new Map<Sku, number>()
  for (const f of filas) if (f.bodega === bodega) m.set(f.sku, (m.get(f.sku) ?? 0) + f.cantidad)
  return m
}

/** Cartera de un cliente hoy (undefined si no tiene crédito ni deuda). */
export function saldoDe(clienteId: string | undefined, datos: Pick<Datos, 'clientes' | 'ventas' | 'abonos'>, fecha: string, extraVentas: Venta[] = [], extraAbonos: AbonoCartera[] = []): SaldoCliente | undefined {
  if (!clienteId) return undefined
  const ventas = [...datos.ventas.filter((v) => !extraVentas.some((x) => x.id === v.id)), ...extraVentas]
  const abonos = [...datos.abonos.filter((a) => !extraAbonos.some((x) => x.id === a.id)), ...extraAbonos]
  return saldosCartera(datos.clientes, ventas, abonos, fecha).find((s) => s.clienteId === clienteId)
}

/** Código escaneado → SKU (por código de barras; si ya escribieron el SKU, el mismo SKU). */
export function skuDeCodigo(texto: string, codigos: CodigoBarras[]): Sku | null {
  const t = texto.trim()
  if (!t) return null
  const porCodigo = codigos.find((c) => c.codigo === t)
  if (porCodigo) return porCodigo.sku
  const sku = t.toUpperCase()
  if (codigos.some((c) => c.sku === sku)) return sku
  // Un SKU escrito a mano (PT-SK-10-NG) aunque aún no tenga código: lo valida parseSku después.
  return /^[A-Z]+-[A-Z0-9]+-[A-Z0-9]+(-[A-Z0-9]+)*$/.test(sku) ? sku : null
}

/** Busca clientes por nombre, celular o documento (sin tildes, sin importar mayúsculas). */
export function buscarClientes<T extends { nombre: string; telefono?: string; documento?: string }>(clientes: T[], q: string): T[] {
  const n = normal(q)
  if (!n) return clientes
  const dig = q.replace(/\D/g, '')
  return clientes.filter((c) =>
    normal(c.nombre).includes(n) ||
    (dig.length >= 3 && ((c.telefono ?? '').includes(dig) || (c.documento ?? '').replace(/\D/g, '').includes(dig))))
}

export const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** '573001234567' → '300 123 4567' */
export function telefonoBonito(t?: string): string {
  if (!t) return ''
  const d = t.replace(/\D/g, '').replace(/^57(?=\d{10}$)/, '')
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : t
}

/** Suma días a una fecha ISO. */
export function sumarDias(f: string, dias: number): string {
  const d = new Date(`${f}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}
