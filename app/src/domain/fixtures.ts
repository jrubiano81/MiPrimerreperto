/**
 * Datos de ejemplo del dominio, tomados de docs/memoria-negocio.md.
 * Los usan las pruebas y cualquier agente que necesite datos realistas (no los mutes: usa las fábricas).
 *
 * Caso real completo: orden WA001 — Skinny cortada en Índigo y Negro para Wilkin Abuanza (WA).
 *   Corte: Índigo 08:20, 10:40, 12:40 + Negro 10:20, 12:20 = 140 prendas.
 *   R1 ENVIO confección a WA (3 nov) — 140, con insumos.
 *   R2 RECIBO confección (18 nov, cierra) — vuelven 137 físicas (1 con defecto); faltan 2 (10 Índigo) y 1 (12 Negro).
 *   R3 ENVIO tintorería California (19 nov) — 137 repartidas: Índigo → IN/MO, Negro → NG/GR.
 *   R4 RECIBO tintorería (24 nov, cierra) — vuelven las 137.
 *   R5 ENVIO acabados (25 nov) — 137.  R6 RECIBO acabados (28 nov, cierra) — 137.
 *   Calidad (30 nov) — 135 primera, 2 segunda (responsable WA).  Ingreso a bodega (1 dic) — todo.
 */
import type {
  IngresoBodega, InspeccionCalidad, LineaRemision, Maestros, OrdenCorte, Referencia, Remision, Tela, Tercero, Tono,
} from './types'
import { RUTA_DEFECTO } from './types'

// ---------- Maestros ----------

export const ID = {
  WA: 'sat-wa',
  WIG: 'sat-wig',
  WIM: 'sat-wim',
  JSQ: 'sat-jsq',
  CALIFORNIA: 'tin-california',
  ACABADOS: 'aca-taller',
} as const

export const TERCEROS: Tercero[] = [
  {
    id: ID.WA, tipo: 'SATELITE', nombre: 'Wilkin Abuanza', prefijo: 'WA', tarifas: { CONFECCION: 7000, GARRA: 0 },
    diasEstimados: 30, activo: true, notas: 'Principal. Pantalón/falda/short $7.000 (incluye garra). 15–30 días. Pago por lote.',
  },
  {
    id: ID.WIG, tipo: 'SATELITE', nombre: 'Wilintong Gamez', prefijo: 'WIG', tarifas: { CONFECCION: 7000, GARRA: 0 },
    diasEstimados: 30, activo: true, notas: 'Principal. Mismas condiciones.',
  },
  {
    id: ID.WIM, tipo: 'SATELITE', nombre: 'Wilmar Gamez', prefijo: 'WIM', tarifas: { CONFECCION: 7000, GARRA: 0 },
    diasEstimados: 30, activo: true, notas: 'Lotes específicos o cuando hay cupo.',
  },
  {
    id: ID.JSQ, tipo: 'SATELITE', nombre: 'José Quiroga', prefijo: 'JSQ', tarifas: { CONFECCION: 7500, GARRA: 0 },
    diasEstimados: 30, activo: true, notas: 'Chaquetería (Flecos, Pretinas) $7.500; también pantalón.',
  },
  {
    id: ID.CALIFORNIA, tipo: 'TINTORERIA', nombre: 'Tintorería California', ciudad: 'Bogotá', tarifas: { TINTORERIA: 4200 },
    diasEstimados: 8, activo: true, notas: 'Proveedor único. 3–8 días. Pago por lote procesado.',
  },
  {
    id: ID.ACABADOS, tipo: 'ACABADOS', nombre: 'Taller de acabados', tarifas: { ACABADO: 297 },
    diasEstimados: 5, activo: true, notas: 'Tarifa temporal ($297) puesta por Kondory: verificar la real.',
  },
]

const TALLAS_06_20 = ['06', '08', '10', '12', '14', '16', '18', '20']
const TALLAS_06_16 = ['06', '08', '10', '12', '14', '16']
const TALLAS_06_14 = ['06', '08', '10', '12', '14']
const TALLAS_CH = ['S', 'M', 'L', 'XL']

/** Las 15 bases de corte del catálogo (precio 0 = aún no definido). */
export const REFERENCIAS: Referencia[] = [
  { cod: 'SK', nombre: 'Skinny', categoria: 'PT', tallas: TALLAS_06_20, consumoTelaM: 1.0, precioMayor: 42000, precioDetal: 104990, activo: true },
  { cod: 'AC', nombre: 'Americano Cross', categoria: 'PT', tallas: TALLAS_06_20, consumoTelaM: 1.14, precioMayor: 43000, precioDetal: 104990, activo: true },
  { cod: 'BC', nombre: 'Bota Campana', categoria: 'PT', tallas: TALLAS_06_16, consumoTelaM: 1.14, precioMayor: 48000, precioDetal: 114990, activo: true },
  { cod: 'BR', nombre: 'Bota Recta Rígido', categoria: 'PT', tallas: TALLAS_06_16, consumoTelaM: 1.14, precioMayor: 48000, precioDetal: 124990, activo: true },
  { cod: 'PL', nombre: 'Palazzo Licrado', categoria: 'PT', tallas: TALLAS_06_16, consumoTelaM: 1.2, precioMayor: 51000, precioDetal: 124990, activo: true },
  { cod: 'WL', nombre: 'Wideleg', categoria: 'PT', tallas: TALLAS_06_16, consumoTelaM: 1.2, precioMayor: 48000, precioDetal: 124990, activo: true },
  { cod: 'BG', nombre: 'Baggy', categoria: 'PT', tallas: TALLAS_06_16, precioMayor: 0, precioDetal: 0, activo: true },
  { cod: 'OB', nombre: 'Overol Baggy', categoria: 'PT', tallas: TALLAS_06_16, precioMayor: 0, precioDetal: 0, activo: true },
  { cod: 'BF', nombre: 'Bota Recta Flecos', categoria: 'PT', tallas: TALLAS_06_16, precioMayor: 0, precioDetal: 0, activo: true },
  { cod: 'FL', nombre: 'Falda Larga', categoria: 'FA', tallas: TALLAS_06_14, consumoTelaM: 1.14, precioMayor: 46000, precioDetal: 124990, activo: true },
  { cod: 'FC', nombre: 'Falda Corta', categoria: 'FA', tallas: TALLAS_06_14, precioMayor: 31000, precioDetal: 74990, activo: true },
  { cod: 'SF', nombre: 'Short Flecos', categoria: 'SH', tallas: TALLAS_06_16, precioMayor: 31000, precioDetal: 74990, activo: true },
  { cod: 'SB', nombre: 'Short Bota', categoria: 'SH', tallas: TALLAS_06_16, precioMayor: 31000, precioDetal: 74990, activo: true },
  { cod: 'CF', nombre: 'Chaqueta Flecos', categoria: 'CH', tallas: TALLAS_CH, consumoTelaM: 0.9, precioMayor: 39000, precioDetal: 109990, activo: true },
  { cod: 'CP', nombre: 'Chaqueta Pretinas', categoria: 'CH', tallas: TALLAS_CH, consumoTelaM: 0.9, precioMayor: 39000, precioDetal: 109990, activo: true },
]

/** 12 tonos de tintorería: 3 desde Negro, 9 desde Índigo. (APT: pregunta abierta, sin tonos asignados.) */
export const TONOS: Tono[] = [
  { cod: 'NG', nombre: 'Negro', bases: ['NEGRO'], proceso: 'Teñido sólido negro', costoEstimado: 4200 },
  { cod: 'GR', nombre: 'Gris', bases: ['NEGRO'], proceso: 'Stone wash + teñido gris', costoEstimado: 4200 },
  { cod: 'GF', nombre: 'Gris Frosteado', bases: ['NEGRO'], proceso: 'Bleach + teñido gris frío', costoEstimado: 4200 },
  { cod: 'IN', nombre: 'Industrial', bases: ['INDIGO'], proceso: 'Stone wash estándar', costoEstimado: 3800 },
  { cod: 'MO', nombre: 'Medio Oscuro', bases: ['INDIGO'], proceso: 'Stone wash moderado', costoEstimado: 3800 },
  { cod: 'ME', nombre: 'Medio', bases: ['INDIGO'], proceso: 'Stone wash + enzimático', costoEstimado: 3800 },
  { cod: 'MC', nombre: 'Medio Claro', bases: ['INDIGO'], proceso: 'Enzimático + suavizado', costoEstimado: 3800 },
  { cod: 'FM', nombre: 'Frosteado Medio', bases: ['INDIGO'], proceso: 'Bleach parcial + stone', costoEstimado: 4200 },
  { cod: 'FB', nombre: 'Frosteado Matizado Bebé', bases: ['INDIGO'], proceso: 'Bleach suave + tono azul bebé', costoEstimado: 4500 },
  { cod: 'FV', nombre: 'Frosteado Matizado Verde', bases: ['INDIGO'], proceso: 'Bleach + tintura verde oliva', costoEstimado: 4500 },
  { cod: 'VE', nombre: 'Verdoso', bases: ['INDIGO'], proceso: 'Teñido verde + stone', costoEstimado: 4200 },
  { cod: 'FA2', nombre: 'Frosteado Achocolatado', bases: ['INDIGO'], proceso: 'Bleach + tintura marrón', costoEstimado: 4500 },
]

export const TELAS: Tela[] = [
  { id: 'tela-magnun-negra-115', nombre: 'Magnun Negra 11.5 Onz', base: 'NEGRO', anchoM: 1.7, precioMetro: 12600, proveedor: 'Invertex', activo: true },
  { id: 'tela-magnun-azul-105', nombre: 'Magnun Azul 10.5 Onz', base: 'INDIGO', anchoM: 1.7, precioMetro: 12600, proveedor: 'Invertex', activo: true },
  { id: 'tela-magnun-azul-1275', nombre: 'Magnun Azul 12.75 Onz', base: 'INDIGO', anchoM: 1.7, precioMetro: 12600, proveedor: 'Invertex', activo: true },
  { id: 'tela-velvet-azul', nombre: 'Velvet Azul', base: 'INDIGO', anchoM: 1.35, precioMetro: 13400, proveedor: 'Invertex', activo: true },
  { id: 'tela-oslo', nombre: 'Oslo', base: 'INDIGO', anchoM: 1.5, precioMetro: 14600, proveedor: 'Invertex', activo: true },
  { id: 'tela-croscros-black-blue', nombre: 'CrosCros Black Blue', base: 'NEGRO', anchoM: 1.5, precioMetro: 13600, proveedor: 'Invertex', activo: true },
  { id: 'tela-croscros-azul', nombre: 'CrosCros Azul', base: 'INDIGO', anchoM: 1.5, precioMetro: 13600, proveedor: 'Invertex', activo: true },
  { id: 'tela-london-azul', nombre: 'London Azul', base: 'INDIGO', anchoM: 1.5, precioMetro: 14600, proveedor: 'Invertex', activo: true },
]

/** Precios de insumos (hoja Costos), para costoLote. */
export const PRECIOS_INSUMOS: Record<string, number> = {
  'Cremallera 12 cm': 454,
  'Cremallera 15 cm': 538,
  'Etiqueta de talla': 45,
  'Botón': 200,
  'Cartón': 500,
}

/** Copia nueva de los maestros (se puede modificar en una prueba sin afectar a las demás). */
export function maestros(): Maestros {
  return structuredClone({ terceros: TERCEROS, referencias: REFERENCIAS, tonos: TONOS, telas: TELAS })
}

// ---------- Fábricas ----------

let secuencia = 0

export function crearOrden(parcial: Partial<OrdenCorte> = {}): OrdenCorte {
  secuencia++
  return {
    id: `orden-${secuencia}`,
    numero: secuencia,
    sateliteId: ID.WA,
    consecutivoSatelite: secuencia,
    codigoSatelite: `WA${String(secuencia).padStart(3, '0')}`,
    fecha: '2026-11-02',
    referenciaCod: 'SK',
    curva: { INDIGO: { '10': 10 } },
    telaUsada: {},
    unidadTela: 'm',
    trazo: {},
    ruta: [...RUTA_DEFECTO],
    estado: 'CORTADO',
    creadoEn: '2026-11-02T08:00:00-05:00',
    creadoPor: 'julian',
    ...parcial,
  }
}

type LineaCorta = [talla: string, base: LineaRemision['base'], cantidad: number, tono?: string, defecto?: number]

/** Atajo para líneas: ['10', 'INDIGO', 20, 'IN'] o ['10', 'INDIGO', 37, undefined, 1]. */
export function lineas(...ls: LineaCorta[]): LineaRemision[] {
  return ls.map(([talla, base, cantidad, tono, defecto]) => {
    const l: LineaRemision = { talla, base, cantidad }
    if (tono) l.tono = tono
    if (defecto !== undefined) l.defecto = defecto
    return l
  })
}

export function crearRemision(parcial: Partial<Remision> & Pick<Remision, 'ordenCorteId' | 'tipo' | 'proceso' | 'terceroId' | 'fecha' | 'lineas'>): Remision {
  secuencia++
  return {
    id: `rem-${secuencia}`,
    numero: secuencia,
    registradoPor: 'julian',
    creadoEn: `${parcial.fecha}T09:00:00-05:00`,
    ...parcial,
  }
}

// ---------- Caso real: WA001 Skinny ----------

export const ORDEN_WA001: OrdenCorte = {
  id: 'orden-wa001',
  numero: 1,
  sateliteId: ID.WA,
  consecutivoSatelite: 1,
  codigoSatelite: 'WA001',
  fecha: '2026-11-02',
  referenciaCod: 'SK',
  coleccion: 'Temporada fin de año',
  mercado: 'Mayorista',
  descripcion: 'Skinny índigo y negro',
  curva: {
    INDIGO: { '08': 20, '10': 40, '12': 40 },
    NEGRO: { '10': 20, '12': 20 },
  },
  telaId: 'tela-velvet-azul',
  telaUsada: { INDIGO: 100, NEGRO: 40 },
  unidadTela: 'm',
  trazo: { anchoM: 1.35, largoM: 5, capas: 45, piezasTrazadas: 14, fechaTrazo: '2026-11-01', balaca: false },
  fechaCorte: '2026-11-02',
  ruta: ['CONFECCION', 'TINTORERIA', 'ACABADO'],
  tercerosPlaneados: { TINTORERIA: ID.CALIFORNIA, ACABADO: ID.ACABADOS },
  cortadoPor: 'Cortador 1',
  revisadoPor: 'Julián Rubiano',
  estado: 'CORTADO',
  creadoEn: '2026-11-02T08:00:00-05:00',
  creadoPor: 'julian',
}

const base = { ordenCorteId: ORDEN_WA001.id, registradoPor: 'julian' }

/** Líneas que van a tintorería, a acabados y vuelven (137 prendas ya con tono). */
const LINEAS_CON_TONO = (): LineaRemision[] =>
  lineas(
    ['08', 'INDIGO', 10, 'IN'], ['08', 'INDIGO', 10, 'MO'],
    ['10', 'INDIGO', 20, 'IN'], ['10', 'INDIGO', 18, 'MO'],
    ['12', 'INDIGO', 20, 'IN'], ['12', 'INDIGO', 20, 'MO'],
    ['10', 'NEGRO', 10, 'NG'], ['10', 'NEGRO', 10, 'GR'],
    ['12', 'NEGRO', 10, 'NG'], ['12', 'NEGRO', 9, 'GR'],
  )

export const REMISIONES_WA001: Remision[] = [
  {
    ...base, id: 'rem-1', numero: 1, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA,
    fecha: '2026-11-03', fechaEstimadaRegreso: '2026-11-20', creadoEn: '2026-11-03T09:00:00-05:00',
    lineas: lineas(['08', 'INDIGO', 20], ['10', 'INDIGO', 40], ['12', 'INDIGO', 40], ['10', 'NEGRO', 20], ['12', 'NEGRO', 20]),
    insumos: [
      { insumo: 'Cremallera 12 cm', detalle: 'Azul', cantidad: 60 },
      { insumo: 'Cremallera 15 cm', detalle: 'Azul', cantidad: 40 },
      { insumo: 'Cremallera 12 cm', detalle: 'Negra', cantidad: 20 },
      { insumo: 'Cremallera 15 cm', detalle: 'Negra', cantidad: 20 },
      { insumo: 'Etiqueta de talla', cantidad: 140 },
      { insumo: 'Instrucciones de lavado', cantidad: 140 },
      { insumo: 'Garra', cantidad: 140 },
    ],
  },
  {
    ...base, id: 'rem-2', numero: 2, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA,
    fecha: '2026-11-18', cierraEnvio: true, creadoEn: '2026-11-18T09:00:00-05:00',
    observaciones: 'Faltan 2 de la 10 índigo y 1 de la 12 negro: reclamar al taller.',
    lineas: lineas(['08', 'INDIGO', 20], ['10', 'INDIGO', 37, undefined, 1], ['12', 'INDIGO', 40], ['10', 'NEGRO', 20], ['12', 'NEGRO', 19]),
  },
  {
    ...base, id: 'rem-3', numero: 3, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA,
    fecha: '2026-11-19', fechaEstimadaRegreso: '2026-11-25', creadoEn: '2026-11-19T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
  {
    ...base, id: 'rem-4', numero: 4, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA,
    fecha: '2026-11-24', cierraEnvio: true, creadoEn: '2026-11-24T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
  {
    ...base, id: 'rem-5', numero: 5, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS,
    fecha: '2026-11-25', fechaEstimadaRegreso: '2026-11-28', creadoEn: '2026-11-25T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
  {
    ...base, id: 'rem-6', numero: 6, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: ID.ACABADOS,
    fecha: '2026-11-28', cierraEnvio: true, creadoEn: '2026-11-28T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
]

export const INSPECCIONES_WA001: InspeccionCalidad[] = [
  {
    id: 'cal-1', ordenCorteId: ORDEN_WA001.id, fecha: '2026-11-30', responsableId: ID.WA, revisadoPor: 'Julián Rubiano',
    creadoEn: '2026-11-30T10:00:00-05:00',
    motivos: { COSTURA: 1, MANCHA: 1 },
    lineas: [
      { talla: '08', tono: 'IN', revisado: 10, primera: 10, segunda: 0 },
      { talla: '08', tono: 'MO', revisado: 10, primera: 10, segunda: 0 },
      { talla: '10', tono: 'IN', revisado: 20, primera: 19, segunda: 1 },
      { talla: '10', tono: 'MO', revisado: 18, primera: 18, segunda: 0 },
      { talla: '12', tono: 'IN', revisado: 20, primera: 20, segunda: 0 },
      { talla: '12', tono: 'MO', revisado: 20, primera: 20, segunda: 0 },
      { talla: '10', tono: 'NG', revisado: 10, primera: 10, segunda: 0 },
      { talla: '10', tono: 'GR', revisado: 10, primera: 10, segunda: 0 },
      { talla: '12', tono: 'NG', revisado: 10, primera: 9, segunda: 1 },
      { talla: '12', tono: 'GR', revisado: 9, primera: 9, segunda: 0 },
    ],
  },
]

export const INGRESOS_WA001: IngresoBodega[] = [
  {
    id: 'ing-1', ordenCorteId: ORDEN_WA001.id, fecha: '2026-12-01', bodega: 'BODEGA', registradoPor: 'julian',
    creadoEn: '2026-12-01T11:00:00-05:00',
    lineas: [
      { talla: '08', tono: 'IN', cantidad: 10, calidad: 'PRIMERA' },
      { talla: '08', tono: 'MO', cantidad: 10, calidad: 'PRIMERA' },
      { talla: '10', tono: 'IN', cantidad: 19, calidad: 'PRIMERA' },
      { talla: '10', tono: 'IN', cantidad: 1, calidad: 'SEGUNDA' },
      { talla: '10', tono: 'MO', cantidad: 18, calidad: 'PRIMERA' },
      { talla: '12', tono: 'IN', cantidad: 20, calidad: 'PRIMERA' },
      { talla: '12', tono: 'MO', cantidad: 20, calidad: 'PRIMERA' },
      { talla: '10', tono: 'NG', cantidad: 10, calidad: 'PRIMERA' },
      { talla: '10', tono: 'GR', cantidad: 10, calidad: 'PRIMERA' },
      { talla: '12', tono: 'NG', cantidad: 9, calidad: 'PRIMERA' },
      { talla: '12', tono: 'NG', cantidad: 1, calidad: 'SEGUNDA' },
      { talla: '12', tono: 'GR', cantidad: 9, calidad: 'PRIMERA' },
    ],
  },
]

/** Las primeras `n` remisiones del caso WA001 (para ver el lote en cada etapa). */
export function remisionesWA001(n: number = REMISIONES_WA001.length): Remision[] {
  return structuredClone(REMISIONES_WA001.slice(0, n))
}
