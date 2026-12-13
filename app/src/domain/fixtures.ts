/**
 * Datos de ejemplo del dominio, tomados de docs/memoria-negocio.md.
 * Los usan las pruebas y cualquier agente que necesite datos realistas (no los mutes: usa las fábricas).
 *
 * Caso real completo: orden WA001 — Skinny cortada en Velvet Azul para Wilkin Abuanza (WA).
 *   Corte: 08:20, 10:60, 12:60 = 140 prendas (140 m de tela).
 *   R1 ENVIO confección a WA (3 nov) — 140, con los insumos de la ficha (cremallera azul 12/15 cm, etiqueta…).
 *   R2 RECIBO confección (18 nov, cierra) — vuelven 137 físicas (1 con defecto); faltan 2 de la 10 y 1 de la 12.
 *   R3 ENVIO tintorería California (19 nov) — 137 repartidas en tonos IN / MO / ME / MC.
 *   R4 RECIBO tintorería (24 nov, cierra) — vuelven las 137.
 *   R5 ENVIO acabados (25 nov) — 137.  R6 RECIBO acabados (28 nov, cierra) — 137.
 *   Calidad (30 nov) — 135 primera, 2 segunda (responsable WA).  Ingreso a bodega (1 dic) — todo.
 */
import type {
  AbonoCartera, Caja, Cliente, LineaSku, LineaVenta, MedioPago, MovimientoCaja, PagoVenta, Venta,
  IngresoBodega, Insumo, InspeccionCalidad, LineaFicha, LineaRemision, Maestros, MovimientoMaterial, OrdenCorte,
  Referencia, Remision, RolloTela, Tela, Tercero, Tono,
} from './types'
import { RUTA_DEFECTO } from './types'
import { parseSku, precioLista, totalVenta } from './ventas'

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

export const TELAS: Tela[] = [
  { id: 'tela-magnun-negra-115', nombre: 'Magnun Negra 11.5 Onz', color: 'Negra', anchoM: 1.7, precioMetro: 12600, proveedor: 'Invertex', activo: true },
  { id: 'tela-magnun-azul-105', nombre: 'Magnun Azul 10.5 Onz', color: 'Azul', anchoM: 1.7, precioMetro: 12600, proveedor: 'Invertex', activo: true },
  { id: 'tela-magnun-azul-1275', nombre: 'Magnun Azul 12.75 Onz', color: 'Azul', anchoM: 1.7, precioMetro: 12600, proveedor: 'Invertex', activo: true },
  { id: 'tela-velvet-azul', nombre: 'Velvet Azul', color: 'Azul', anchoM: 1.35, precioMetro: 13400, proveedor: 'Invertex', activo: true },
  { id: 'tela-oslo', nombre: 'Oslo', color: 'Azul', anchoM: 1.5, precioMetro: 14600, proveedor: 'Invertex', activo: true },
  { id: 'tela-croscros-black-blue', nombre: 'CrosCros Black Blue', color: 'Negra', anchoM: 1.5, precioMetro: 13600, proveedor: 'Invertex', activo: true },
  { id: 'tela-croscros-azul', nombre: 'CrosCros Azul', color: 'Azul', anchoM: 1.5, precioMetro: 13600, proveedor: 'Invertex', stockMinimoM: 80, activo: true },
  { id: 'tela-london-azul', nombre: 'London Azul', color: 'Azul', anchoM: 1.5, precioMetro: 14600, proveedor: 'Invertex', activo: true },
]

export const TELAS_AZULES = TELAS.filter((t) => t.color === 'Azul').map((t) => t.id)
export const TELAS_NEGRAS = TELAS.filter((t) => t.color === 'Negra').map((t) => t.id)

/** Insumos (hoja Costos; cremalleras de Textiles N&G). */
export const INSUMOS: Insumo[] = [
  { id: 'CRE-AZ-12', nombre: 'Cremallera azul 12 cm', tipo: 'CREMALLERA', color: 'Azul', largoCm: 12, unidad: 'und', costoUnitario: 454, proveedor: 'Textiles N&G', stockMinimo: 200, activo: true },
  { id: 'CRE-AZ-15', nombre: 'Cremallera azul 15 cm', tipo: 'CREMALLERA', color: 'Azul', largoCm: 15, unidad: 'und', costoUnitario: 538, proveedor: 'Textiles N&G', stockMinimo: 200, activo: true },
  { id: 'CRE-NG-12', nombre: 'Cremallera negra 12 cm', tipo: 'CREMALLERA', color: 'Negra', largoCm: 12, unidad: 'und', costoUnitario: 454, proveedor: 'Textiles N&G', activo: true },
  { id: 'CRE-NG-15', nombre: 'Cremallera negra 15 cm', tipo: 'CREMALLERA', color: 'Negra', largoCm: 15, unidad: 'und', costoUnitario: 538, proveedor: 'Textiles N&G', activo: true },
  { id: 'ETQ-TALLA', nombre: 'Etiqueta de talla', tipo: 'ETIQUETA_TALLA', unidad: 'und', costoUnitario: 45, activo: true },
  { id: 'INS-LAVADO', nombre: 'Instrucciones de lavado', tipo: 'INSTRUCCION_LAVADO', unidad: 'und', activo: true },
  { id: 'GARRA', nombre: 'Garra', tipo: 'GARRA', unidad: 'und', activo: true },
  { id: 'BOTON', nombre: 'Botón', tipo: 'BOTON', unidad: 'und', costoUnitario: 200, seEntregaEn: 'ACABADO', activo: true },
  { id: 'CARTON', nombre: 'Cartón', tipo: 'CARTON', unidad: 'und', costoUnitario: 500, seEntregaEn: 'ACABADO', activo: true },
]

const T_12CM = ['06', '08', '10']
const T_15CM = ['12', '14', '16', '18', '20']

/**
 * Ficha del pantalón: cremallera de 12 cm en 06/08/10 y de 15 cm de la 12 en adelante; azul con telas azules y
 * negra con telas negras; etiqueta de talla, instrucciones de lavado y garra (1 por prenda) al satélite;
 * botón y cartón (1 por prenda) al taller de acabados.
 */
export const FICHA_PANTALON: LineaFicha[] = [
  { insumoId: 'CRE-AZ-12', cantidad: 1, tallas: T_12CM, telaIds: TELAS_AZULES },
  { insumoId: 'CRE-AZ-15', cantidad: 1, tallas: T_15CM, telaIds: TELAS_AZULES },
  { insumoId: 'CRE-NG-12', cantidad: 1, tallas: T_12CM, telaIds: TELAS_NEGRAS },
  { insumoId: 'CRE-NG-15', cantidad: 1, tallas: T_15CM, telaIds: TELAS_NEGRAS },
  { insumoId: 'ETQ-TALLA', cantidad: 1 },
  { insumoId: 'INS-LAVADO', cantidad: 1 },
  { insumoId: 'GARRA', cantidad: 1 },
  { insumoId: 'BOTON', cantidad: 1 },
  { insumoId: 'CARTON', cantidad: 1 },
]

/** Las 15 referencias del catálogo (precio 0 = aún no definido). */
export const REFERENCIAS: Referencia[] = [
  { cod: 'SK', nombre: 'Skinny', categoria: 'PT', tallas: TALLAS_06_20, consumoTelaM: 1.0, anchoConsumoM: 1.35, telaIds: ['tela-velvet-azul'], ficha: FICHA_PANTALON, precioMayor: 42000, precioDetal: 104990, activo: true },
  { cod: 'AC', nombre: 'Americano Cross', categoria: 'PT', tallas: TALLAS_06_20, consumoTelaM: 1.14, anchoConsumoM: 1.5, telaIds: ['tela-croscros-azul', 'tela-croscros-black-blue'], ficha: FICHA_PANTALON, precioMayor: 43000, precioDetal: 104990, activo: true },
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

/** 12 tonos de tintorería (cualquier tono activo sale de cualquier tela). */
export const TONOS: Tono[] = [
  { cod: 'NG', nombre: 'Negro', proceso: 'Teñido sólido negro', costoEstimado: 4200 },
  { cod: 'GR', nombre: 'Gris', proceso: 'Stone wash + teñido gris', costoEstimado: 4200 },
  { cod: 'GF', nombre: 'Gris Frosteado', proceso: 'Bleach + teñido gris frío', costoEstimado: 4200 },
  { cod: 'IN', nombre: 'Industrial', proceso: 'Stone wash estándar', costoEstimado: 3800 },
  { cod: 'MO', nombre: 'Medio Oscuro', proceso: 'Stone wash moderado', costoEstimado: 3800 },
  { cod: 'ME', nombre: 'Medio', proceso: 'Stone wash + enzimático', costoEstimado: 3800 },
  { cod: 'MC', nombre: 'Medio Claro', proceso: 'Enzimático + suavizado', costoEstimado: 3800 },
  { cod: 'FM', nombre: 'Frosteado Medio', proceso: 'Bleach parcial + stone', costoEstimado: 4200 },
  { cod: 'FB', nombre: 'Frosteado Matizado Bebé', proceso: 'Bleach suave + tono azul bebé', costoEstimado: 4500 },
  { cod: 'FV', nombre: 'Frosteado Matizado Verde', proceso: 'Bleach + tintura verde oliva', costoEstimado: 4500 },
  { cod: 'VE', nombre: 'Verdoso', proceso: 'Teñido verde + stone', costoEstimado: 4200 },
  { cod: 'FA2', nombre: 'Frosteado Achocolatado', proceso: 'Bleach + tintura marrón', costoEstimado: 4500 },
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
  return structuredClone({ terceros: TERCEROS, referencias: REFERENCIAS, tonos: TONOS, telas: TELAS, insumos: INSUMOS })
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
    curva: { '10': 10 },
    unidadTela: 'm',
    trazo: {},
    ruta: [...RUTA_DEFECTO],
    estado: 'CORTADO',
    creadoEn: '2026-11-02T08:00:00-05:00',
    creadoPor: 'julian',
    ...parcial,
  }
}

type LineaCorta = [talla: string, cantidad: number, tono?: string, defecto?: number]

/** Atajo para líneas: ['10', 20, 'IN'] o ['10', 57, undefined, 1]. */
export function lineas(...ls: LineaCorta[]): LineaRemision[] {
  return ls.map(([talla, cantidad, tono, defecto]) => {
    const l: LineaRemision = { talla, cantidad }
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
  descripcion: 'Skinny azul',
  curva: { '08': 20, '10': 60, '12': 60 },
  telaId: 'tela-velvet-azul',
  telaUsada: 140,
  unidadTela: 'm',
  insumosRequeridos: [
    { insumoId: 'CRE-AZ-12', cantidad: 80, seEntregaEn: 'CONFECCION' },
    { insumoId: 'CRE-AZ-15', cantidad: 60, seEntregaEn: 'CONFECCION' },
    { insumoId: 'ETQ-TALLA', cantidad: 140, seEntregaEn: 'CONFECCION' },
    { insumoId: 'INS-LAVADO', cantidad: 140, seEntregaEn: 'CONFECCION' },
    { insumoId: 'GARRA', cantidad: 140, seEntregaEn: 'CONFECCION' },
    { insumoId: 'BOTON', cantidad: 140, seEntregaEn: 'ACABADO' },
    { insumoId: 'CARTON', cantidad: 140, seEntregaEn: 'ACABADO' },
  ],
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

const comun = { ordenCorteId: ORDEN_WA001.id, registradoPor: 'julian' }

/** Líneas que van a tintorería, a acabados y vuelven (137 prendas ya con tono). */
const LINEAS_CON_TONO = (): LineaRemision[] =>
  lineas(
    ['08', 10, 'IN'], ['08', 10, 'MO'],
    ['10', 20, 'IN'], ['10', 18, 'MO'], ['10', 10, 'ME'], ['10', 10, 'MC'],
    ['12', 20, 'IN'], ['12', 20, 'MO'], ['12', 10, 'ME'], ['12', 9, 'MC'],
  )

export const REMISIONES_WA001: Remision[] = [
  {
    ...comun, id: 'rem-1', numero: 1, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA,
    fecha: '2026-11-03', fechaEstimadaRegreso: '2026-11-20', creadoEn: '2026-11-03T09:00:00-05:00',
    lineas: lineas(['08', 20], ['10', 60], ['12', 60]),
    insumos: [
      { insumoId: 'CRE-AZ-12', insumo: 'Cremallera 12 cm', detalle: 'Azul', cantidad: 80 },
      { insumoId: 'CRE-AZ-15', insumo: 'Cremallera 15 cm', detalle: 'Azul', cantidad: 60 },
      { insumoId: 'ETQ-TALLA', insumo: 'Etiqueta de talla', cantidad: 140 },
      { insumoId: 'INS-LAVADO', insumo: 'Instrucciones de lavado', cantidad: 140 },
      { insumoId: 'GARRA', insumo: 'Garra', cantidad: 140 },
    ],
  },
  {
    ...comun, id: 'rem-2', numero: 2, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA,
    fecha: '2026-11-18', cierraEnvio: true, creadoEn: '2026-11-18T09:00:00-05:00',
    observaciones: 'Faltan 2 de la talla 10 y 1 de la 12: reclamar al taller.',
    lineas: lineas(['08', 20], ['10', 57, undefined, 1], ['12', 59]),
  },
  {
    ...comun, id: 'rem-3', numero: 3, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA,
    fecha: '2026-11-19', fechaEstimadaRegreso: '2026-11-25', creadoEn: '2026-11-19T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
  {
    ...comun, id: 'rem-4', numero: 4, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA,
    fecha: '2026-11-24', cierraEnvio: true, creadoEn: '2026-11-24T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
  {
    ...comun, id: 'rem-5', numero: 5, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS,
    fecha: '2026-11-25', fechaEstimadaRegreso: '2026-11-28', creadoEn: '2026-11-25T09:00:00-05:00',
    lineas: LINEAS_CON_TONO(),
  },
  {
    ...comun, id: 'rem-6', numero: 6, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: ID.ACABADOS,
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
      { talla: '10', tono: 'ME', revisado: 10, primera: 10, segunda: 0 },
      { talla: '10', tono: 'MC', revisado: 10, primera: 10, segunda: 0 },
      { talla: '12', tono: 'ME', revisado: 10, primera: 9, segunda: 1 },
      { talla: '12', tono: 'MC', revisado: 9, primera: 9, segunda: 0 },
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
      { talla: '10', tono: 'ME', cantidad: 10, calidad: 'PRIMERA' },
      { talla: '10', tono: 'MC', cantidad: 10, calidad: 'PRIMERA' },
      { talla: '12', tono: 'ME', cantidad: 9, calidad: 'PRIMERA' },
      { talla: '12', tono: 'ME', cantidad: 1, calidad: 'SEGUNDA' },
      { talla: '12', tono: 'MC', cantidad: 9, calidad: 'PRIMERA' },
    ],
  },
]

/** Las primeras `n` remisiones del caso WA001 (para ver el lote en cada etapa). */
export function remisionesWA001(n: number = REMISIONES_WA001.length): Remision[] {
  return structuredClone(REMISIONES_WA001.slice(0, n))
}

// ---------- Inventario de materiales ----------

export function crearRollo(parcial: Partial<RolloTela> & Pick<RolloTela, 'id' | 'codigo' | 'telaId' | 'metros' | 'anchoM'>): RolloTela {
  return {
    fechaEntrada: '2026-12-01',
    proveedor: 'Invertex',
    creadoEn: '2026-12-01T08:00:00-05:00',
    registradoPor: 'julian',
    ...parcial,
  }
}

export function crearMovimiento(
  parcial: Partial<MovimientoMaterial> & Pick<MovimientoMaterial, 'tipo' | 'material' | 'materialId' | 'cantidad'>,
): MovimientoMaterial {
  secuencia++
  return {
    id: `mov-${secuencia}`,
    numero: secuencia,
    fecha: '2026-12-01',
    registradoPor: 'julian',
    creadoEn: '2026-12-01T08:00:00-05:00',
    ...parcial,
  }
}

/** Movimiento de ENTRADA del rollo (lo que hace el Repo al registrarlo). */
export function entradaDeRollo(r: RolloTela): MovimientoMaterial {
  return crearMovimiento({
    tipo: 'ENTRADA', material: 'TELA', materialId: r.telaId, rolloId: r.id, cantidad: r.metros, costoUnitario: r.costoMetro,
    fecha: r.fechaEntrada,
  })
}

// ---------- Caso v3: lote de 400 con arreglos y bajas ----------
//
// WA020 Skinny (precio por mayor $42.000): 10:200 y 12:200 = 400. Confección WA → tintorería California (10 en ME,
// 12 en MO) → acabados. Vuelven las 400.
// Calidad 1 (1 dic): 340 primera, 12 segunda, 25 arreglo del satélite, 15 arreglo de tintorería, 8 bajas
//   (5 de WA, 3 de California) → 340 + 25 + 15 + 12 + 8 = 400. El Repo crea los dos ENVIOS de arreglo.
// Ingreso 1 (2 dic): las 340 de primera y 12 de segunda.
// California devuelve sus 15 arreglos (4 dic, cierra) → Calidad 2 (5 dic): 14 primera, 1 segunda.
// WA devuelve 22 de 25 (8 dic, cierra): faltan 3 de la 12 MO → Calidad 3 (9 dic): 21 primera, 1 baja (WA).
// Ingreso 2 (10 dic): 35 primera, 1 segunda.
// Final: primera 375 + segunda 13 + bajas 9 + faltante 3 = 400 → TERMINADO.

export const ORDEN_400: OrdenCorte = {
  ...ORDEN_WA001,
  id: 'orden-wa020',
  numero: 20,
  consecutivoSatelite: 20,
  codigoSatelite: 'WA020',
  descripcion: 'Skinny azul, lote de 400',
  curva: { '10': 200, '12': 200 },
  telaUsada: 400,
  insumosRequeridos: undefined,
}

const c400 = { ordenCorteId: ORDEN_400.id, registradoPor: 'julian' }
const L400 = () => lineas(['10', 200, 'ME'], ['12', 200, 'MO'])

export const REMISIONES_400: Remision[] = [
  { ...c400, id: 'r400-1', numero: 401, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-03', fechaEstimadaRegreso: '2026-11-20', creadoEn: '2026-11-03T09:00:00-05:00', lineas: lineas(['10', 200], ['12', 200]) },
  { ...c400, id: 'r400-2', numero: 402, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-11-18', cierraEnvio: true, creadoEn: '2026-11-18T09:00:00-05:00', lineas: lineas(['10', 200], ['12', 200]) },
  { ...c400, id: 'r400-3', numero: 403, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-19', fechaEstimadaRegreso: '2026-11-25', creadoEn: '2026-11-19T09:00:00-05:00', lineas: L400() },
  { ...c400, id: 'r400-4', numero: 404, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-11-24', cierraEnvio: true, creadoEn: '2026-11-24T09:00:00-05:00', lineas: L400() },
  { ...c400, id: 'r400-5', numero: 405, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: ID.ACABADOS, fecha: '2026-11-25', fechaEstimadaRegreso: '2026-11-28', creadoEn: '2026-11-25T09:00:00-05:00', lineas: L400() },
  { ...c400, id: 'r400-6', numero: 406, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: ID.ACABADOS, fecha: '2026-11-28', cierraEnvio: true, creadoEn: '2026-11-28T09:00:00-05:00', lineas: L400() },
  // Arreglos que crea el Repo al guardar la calidad 1 (regreso = fecha + DIAS_ARREGLO).
  { ...c400, id: 'r400-7', numero: 407, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-12-01', fechaEstimadaRegreso: '2026-12-06', arreglo: true, inspeccionId: 'cal400-1', creadoEn: '2026-12-01T10:00:00-05:00', lineas: lineas(['10', 12, 'ME'], ['12', 13, 'MO']) },
  { ...c400, id: 'r400-8', numero: 408, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-12-01', fechaEstimadaRegreso: '2026-12-06', arreglo: true, inspeccionId: 'cal400-1', creadoEn: '2026-12-01T10:00:00-05:00', lineas: lineas(['10', 8, 'ME'], ['12', 7, 'MO']) },
  { ...c400, id: 'r400-9', numero: 409, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: ID.CALIFORNIA, fecha: '2026-12-04', cierraEnvio: true, arreglo: true, creadoEn: '2026-12-04T09:00:00-05:00', lineas: lineas(['10', 8, 'ME'], ['12', 7, 'MO']) },
  { ...c400, id: 'r400-10', numero: 410, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: ID.WA, fecha: '2026-12-08', cierraEnvio: true, arreglo: true, creadoEn: '2026-12-08T09:00:00-05:00', observaciones: 'Faltan 3 de la 12 MO.', lineas: lineas(['10', 12, 'ME'], ['12', 10, 'MO']) },
]

export const INSPECCIONES_400: InspeccionCalidad[] = [
  {
    id: 'cal400-1', ordenCorteId: ORDEN_400.id, fecha: '2026-12-01', responsableId: ID.WA, revisadoPor: 'Julián Rubiano',
    creadoEn: '2026-12-01T10:00:00-05:00',
    motivos: { COSTURA: 30, MANCHA: 12, TONO: 18 },
    lineas: [
      { talla: '10', tono: 'ME', revisado: 200, primera: 170, segunda: 6, arreglo: 20, baja: 4 },
      { talla: '12', tono: 'MO', revisado: 200, primera: 170, segunda: 6, arreglo: 20, baja: 4 },
    ],
    destinos: [
      { tipo: 'ARREGLO', terceroId: ID.WA, proceso: 'CONFECCION', motivo: 'COSTURA', lineas: [{ talla: '10', tono: 'ME', cantidad: 12 }, { talla: '12', tono: 'MO', cantidad: 13 }] },
      { tipo: 'ARREGLO', terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', motivo: 'TONO', lineas: [{ talla: '10', tono: 'ME', cantidad: 8 }, { talla: '12', tono: 'MO', cantidad: 7 }] },
      { tipo: 'BAJA', terceroId: ID.WA, proceso: 'CONFECCION', lineas: [{ talla: '10', tono: 'ME', cantidad: 3 }, { talla: '12', tono: 'MO', cantidad: 2 }] },
      { tipo: 'BAJA', terceroId: ID.CALIFORNIA, proceso: 'TINTORERIA', lineas: [{ talla: '10', tono: 'ME', cantidad: 1 }, { talla: '12', tono: 'MO', cantidad: 2 }] },
    ],
  },
  {
    id: 'cal400-2', ordenCorteId: ORDEN_400.id, fecha: '2026-12-05', revisadoPor: 'Julián Rubiano', creadoEn: '2026-12-05T10:00:00-05:00',
    motivos: { TONO: 1 },
    lineas: [
      { talla: '10', tono: 'ME', revisado: 8, primera: 8, segunda: 0, arreglo: 0, baja: 0 },
      { talla: '12', tono: 'MO', revisado: 7, primera: 6, segunda: 1, arreglo: 0, baja: 0 },
    ],
  },
  {
    id: 'cal400-3', ordenCorteId: ORDEN_400.id, fecha: '2026-12-09', revisadoPor: 'Julián Rubiano', creadoEn: '2026-12-09T10:00:00-05:00',
    motivos: { COSTURA: 1 },
    lineas: [
      { talla: '10', tono: 'ME', revisado: 12, primera: 11, segunda: 0, arreglo: 0, baja: 1 },
      { talla: '12', tono: 'MO', revisado: 10, primera: 10, segunda: 0, arreglo: 0, baja: 0 },
    ],
    destinos: [{ tipo: 'BAJA', terceroId: ID.WA, proceso: 'CONFECCION', motivo: 'COSTURA', lineas: [{ talla: '10', tono: 'ME', cantidad: 1 }] }],
  },
]

export const INGRESOS_400: IngresoBodega[] = [
  {
    id: 'ing400-1', ordenCorteId: ORDEN_400.id, fecha: '2026-12-02', bodega: 'BODEGA', registradoPor: 'julian', creadoEn: '2026-12-02T11:00:00-05:00',
    lineas: [
      { talla: '10', tono: 'ME', cantidad: 170, calidad: 'PRIMERA' },
      { talla: '10', tono: 'ME', cantidad: 6, calidad: 'SEGUNDA' },
      { talla: '12', tono: 'MO', cantidad: 170, calidad: 'PRIMERA' },
      { talla: '12', tono: 'MO', cantidad: 6, calidad: 'SEGUNDA' },
    ],
  },
  {
    id: 'ing400-2', ordenCorteId: ORDEN_400.id, fecha: '2026-12-10', bodega: 'BODEGA', registradoPor: 'julian', creadoEn: '2026-12-10T11:00:00-05:00',
    lineas: [
      { talla: '10', tono: 'ME', cantidad: 19, calidad: 'PRIMERA' },
      { talla: '12', tono: 'MO', cantidad: 16, calidad: 'PRIMERA' },
      { talla: '12', tono: 'MO', cantidad: 1, calidad: 'SEGUNDA' },
    ],
  },
]

/** Copia del caso de 400 hasta cierta fecha (incluida): remisiones, inspecciones e ingresos con fecha ≤ `hasta`. */
export function lote400(hasta: string = '2026-12-31') {
  const hastaF = <T extends { fecha: string }>(xs: T[]) => structuredClone(xs.filter((x) => x.fecha <= hasta))
  return { orden: ORDEN_400, remisiones: hastaF(REMISIONES_400), inspecciones: hastaF(INSPECCIONES_400), ingresos: hastaF(INGRESOS_400) }
}

// ---------- Punto de venta (v4) ----------

export const CAJAS: Caja[] = [
  { prefijo: 'M1', bodega: 'MADRUGON-1', nombre: 'Puesto 1 · celular de Andrea', activo: true },
  { prefijo: 'M2', bodega: 'MADRUGON-2', nombre: 'Puesto 2 · celular de Yuli', activo: true },
  { prefijo: 'BD', bodega: 'BODEGA', nombre: 'Bodega · PC', activo: true },
  { prefijo: 'M9', bodega: 'MADRUGON-1', nombre: 'Celular viejo', activo: false },
]

/** Maestros con cajas y precio de segunda en el Skinny ($30.000). La Chaqueta Flecos queda SIN precio de segunda. */
export function maestrosPos(): Maestros {
  const m = maestros()
  m.cajas = structuredClone(CAJAS)
  m.referencias.find((r) => r.cod === 'SK')!.precioSegunda = 30000
  return m
}

export const CLIENTES: Cliente[] = [
  {
    id: 'cli-dora', nombre: 'Dora Cárdenas', telefono: '573001234567', tipo: 'MAYORISTA', ciudad: 'Bucaramanga',
    credito: { cupo: 500000, plazoDias: 30 }, activo: true, creadoEn: '2026-10-01T08:00:00-05:00',
  },
  { id: 'cli-pedro', nombre: 'Pedro Ruiz', telefono: '573109876543', tipo: 'DETAL', activo: true, creadoEn: '2026-10-01T08:00:00-05:00' },
  {
    id: 'cli-marta', nombre: 'Marta Gil', telefono: '573155550000', tipo: 'MAYORISTA', credito: { cupo: 1000000, plazoDias: 15 },
    activo: false, creadoEn: '2026-10-01T08:00:00-05:00',
  },
]

/**
 * Línea de venta a partir del SKU: ['PT-SK-10-NG', 2] lleva 2 al precio de lista (`tipo`); cantidad negativa = devuelve.
 * `precio` sin definir = precio de lista.
 */
export function lineaVenta(sku: string, cantidad: number, tipo: 'MAYOR' | 'DETAL' = 'DETAL', extra: Partial<LineaVenta> = {}): LineaVenta {
  const m = maestrosPos()
  const p = parseSku(sku, m)
  if (!p) throw new Error(`SKU de prueba inválido: ${sku}`)
  const ref = m.referencias.find((r) => r.cod === p.referenciaCod)!
  const lista = precioLista(ref, p.calidad, tipo)
  const l: LineaVenta = { ...p, cantidad, precioLista: lista, precio: lista }
  if (cantidad < 0) l.reingresa = true
  return { ...l, ...extra }
}

export function lineaSku(sku: string, cantidad: number): LineaSku {
  const p = parseSku(sku, maestrosPos())
  if (!p) throw new Error(`SKU de prueba inválido: ${sku}`)
  return { ...p, cantidad }
}

/** Venta de prueba en la caja M1 (Madrugón 1). El total se calcula de las líneas; pagos por defecto: todo en efectivo. */
export function crearVenta(parcial: Partial<Venta> & Pick<Venta, 'lineas'>): Venta {
  secuencia++
  const consecutivo = parcial.consecutivo ?? secuencia
  const prefijo = parcial.cajaPrefijo ?? 'M1'
  const total = totalVenta(parcial.lineas)
  const pagos: PagoVenta[] = total === 0 ? [] : [{ medio: 'EFECTIVO', valor: total }]
  return {
    id: `venta-${secuencia}`,
    codigo: `${prefijo}-${String(consecutivo).padStart(4, '0')}`,
    cajaPrefijo: prefijo,
    consecutivo,
    bodega: CAJAS.find((c) => c.prefijo === prefijo)?.bodega ?? 'MADRUGON-1',
    fecha: '2026-12-12',
    tipoPrecio: 'DETAL',
    total,
    pagos,
    vendedor: 'andrea',
    creadoEn: '2026-12-12T05:30:00-05:00',
    ...parcial,
  }
}

/** Atajo de pagos: pagos(['EFECTIVO', 50000], ['NEQUI', 34000]). */
export function pagos(...ps: [MedioPago, number][]): PagoVenta[] {
  return ps.map(([medio, valor]) => ({ medio, valor }))
}

export function crearAbono(parcial: Partial<AbonoCartera> & Pick<AbonoCartera, 'clienteId' | 'valor' | 'fecha'>): AbonoCartera {
  secuencia++
  return {
    id: `abono-${secuencia}`, medio: 'EFECTIVO', registradoPor: 'andrea', creadoEn: `${parcial.fecha}T10:00:00-05:00`, ...parcial,
  }
}

export function crearMovCaja(parcial: Partial<MovimientoCaja> & Pick<MovimientoCaja, 'tipo' | 'valor'>): MovimientoCaja {
  secuencia++
  return {
    id: `movcaja-${secuencia}`, cajaPrefijo: 'M1', fecha: '2026-12-12', concepto: '', registradoPor: 'andrea',
    creadoEn: '2026-12-12T05:00:00-05:00', ...parcial,
  }
}
