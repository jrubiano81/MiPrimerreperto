import { BODEGAS } from '../domain/types'
const cop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const n = new Intl.NumberFormat('es-CO')
export const money = (v: number) => cop.format(Math.round(v || 0))
export const num = (v: number) => n.format(v || 0)
/** Hoy en hora de Colombia, 'YYYY-MM-DD'. */
export const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)
/** '2026-12-10' → '10 dic 2026' */
export const fecha = (iso?: string) => {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${d} ${['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][m - 1]} ${y}`
}
export const NOMBRE_PROCESO = { CONFECCION: 'Confección', TINTORERIA: 'Tintorería', GARRA: 'Garra', ACABADO: 'Acabados' } as const
export const NOMBRE_TIPO_INSUMO = {
  CREMALLERA: 'Cremallera', BOTON: 'Botón', REMACHE: 'Remache', ETIQUETA_TALLA: 'Etiqueta de talla', MARQUILLA: 'Marquilla',
  INSTRUCCION_LAVADO: 'Instrucción de lavado', GARRA: 'Garra', CARTON: 'Cartón', BOLSA: 'Bolsa', HILO: 'Hilo', OTRO: 'Otro',
} as const
export const NOMBRE_MOV_MATERIAL = {
  ENTRADA: 'Entrada', CONSUMO_CORTE: 'Consumo en corte', ENTREGA_TALLER: 'Entrega a taller', DEVOLUCION: 'Devolución', AJUSTE: 'Ajuste',
} as const
/** 1.5 → '1,50 m' */
export const metros = (v: number) => `${(v || 0).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`
// v4 punto de venta
export const NOMBRE_MEDIO_PAGO = {
  EFECTIVO: 'Efectivo', NEQUI: 'Nequi', DAVIPLATA: 'Daviplata', LLAVE: 'Llave (Bre-B)', CREDITO: 'Crédito',
} as const
export const NOMBRE_MOV_CAJA = { BASE: 'Base', GASTO: 'Gasto', RETIRO: 'Retiro' } as const
export const NOMBRE_MOV_PRODUCTO = {
  INVENTARIO_INICIAL: 'Inventario inicial', AJUSTE: 'Ajuste de conteo', TRASLADO_SALIDA: 'Traslado (sale)',
  TRASLADO_ENTRADA: 'Traslado (llega)',
} as const
/** 'MADRUGON-1' → 'Madrugón · Puesto 1' (o el id si no está en BODEGAS). */
export const nombreBodega = (id?: string) => BODEGAS.find((b) => b.id === id)?.nombre ?? id ?? ''
/** UUID para documentos hechos en el celular (también sin internet). */
export const nuevoId = () => crypto.randomUUID()
