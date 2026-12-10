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
export const NOMBRE_BASE = { INDIGO: 'Índigo', NEGRO: 'Negro', APT: 'APT' } as const
export const NOMBRE_PROCESO = { CONFECCION: 'Confección', TINTORERIA: 'Tintorería', GARRA: 'Garra', ACABADO: 'Acabados' } as const
