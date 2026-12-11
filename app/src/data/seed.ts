import type {
  Curva, DestinoCalidad, Fecha, Insumo, InsumoEntregado, LineaCalidad, LineaFicha, LineaIngreso, LineaRemision, Maestros, MotivoRechazo, NuevoRollo, OrdenCorte, Proceso, Referencia, RolloTela, Tela, Tercero, Tono,
} from '../domain/types'
import type { Repo } from './repo'

/*
 * Maestros iniciales con los datos REALES de docs/memoria-negocio.md (10 dic 2026).
 * Ids fijos para que la semilla local y la de la nube coincidan.
 *
 * v2: sin bases (Índigo/Negro/APT). El color de partida lo da la tela; el tono sale en tintorería.
 */

const T_PANTALON = ['06', '08', '10', '12', '14', '16', '18', '20']
const T_06_16 = ['06', '08', '10', '12', '14', '16']
const T_06_14 = ['06', '08', '10', '12', '14']
const T_CHAQUETA = ['S', 'M', 'L', 'XL']

export const TERCEROS_INICIALES: Tercero[] = [
  {
    id: 'sat-wa', tipo: 'SATELITE', nombre: 'Wilkin Abuanza', prefijo: 'WA', ciudad: 'Bogotá',
    tarifas: { CONFECCION: 7000, GARRA: 0 }, diasEstimados: 30, activo: true,
    notas: 'Principal. Pantalón/falda/short $7.000 (incluye garra). 15–30 días. Pago por lote. Verificar apellido: ¿Abuanza o Aubanza?',
  },
  {
    id: 'sat-wig', tipo: 'SATELITE', nombre: 'Wilintong Gamez', prefijo: 'WIG', ciudad: 'Bogotá',
    tarifas: { CONFECCION: 7000, GARRA: 0 }, diasEstimados: 30, activo: true,
    notas: 'Principal. Mismas condiciones que WA: $7.000 (incluye garra), 15–30 días, pago por lote.',
  },
  {
    id: 'sat-wim', tipo: 'SATELITE', nombre: 'Wilmar Gamez', prefijo: 'WIM', ciudad: 'Bogotá',
    tarifas: { CONFECCION: 7000, GARRA: 0 }, diasEstimados: 30, activo: true,
    notas: 'Lotes específicos o cuando hay cupo. Verificar nombre: ¿Wilmar o Wilmer?',
  },
  {
    id: 'sat-jsq', tipo: 'SATELITE', nombre: 'José Quiroga', prefijo: 'JSQ', ciudad: 'Bogotá',
    tarifas: { CONFECCION: 7500, GARRA: 0 }, diasEstimados: 30, activo: true,
    notas: 'Chaquetería (Flecos, Pretinas) $7.500; también hace pantalón.',
  },
  {
    id: 'tin-california', tipo: 'TINTORERIA', nombre: 'Tintorería California', ciudad: 'Bogotá',
    tarifas: { TINTORERIA: 4200 }, diasEstimados: 8, activo: true,
    notas: 'Proveedor único. $4.200 por prenda base; lavandería $3.800–$5.000 según proceso. 3–8 días. Pago por lote procesado.',
  },
  {
    id: 'acab-pendiente', tipo: 'ACABADOS', nombre: 'Acabados (por definir)', ciudad: 'Bogotá',
    tarifas: { ACABADO: 0 }, diasEstimados: 5, activo: true,
    notas: 'PENDIENTE: nombre del taller y tarifa real (remate, botón, etiqueta, cartón). Kondory dejó $297 temporal; antes costaba $2.907 en sede.',
  },
]

// ---------------------------------------------------------------- Tonos (12 de la memoria, sin "Hielo")

/** Costo estimado = valor bajo del rango de la tabla de procesos de Tintorería California. */
export const TONOS_INICIALES: Tono[] = [
  { cod: 'NG', nombre: 'Negro', proceso: 'Teñido sólido negro', costoEstimado: 4200, activo: true },
  { cod: 'GR', nombre: 'Gris', proceso: 'Stone wash + teñido gris', costoEstimado: 4200, activo: true },
  { cod: 'GF', nombre: 'Gris Frosteado', proceso: 'Bleach + teñido gris frío', costoEstimado: 4200, activo: true },
  { cod: 'IN', nombre: 'Industrial', proceso: 'Stone wash estándar', costoEstimado: 3800, activo: true },
  { cod: 'MO', nombre: 'Medio Oscuro', proceso: 'Stone wash moderado', costoEstimado: 3800, activo: true },
  { cod: 'ME', nombre: 'Medio', proceso: 'Stone wash + enzimático', costoEstimado: 3800, activo: true },
  { cod: 'MC', nombre: 'Medio Claro', proceso: 'Enzimático + suavizado', costoEstimado: 3800, activo: true },
  { cod: 'FM', nombre: 'Frosteado Medio', proceso: 'Bleach parcial + stone', costoEstimado: 4200, activo: true },
  { cod: 'FB', nombre: 'Frosteado Matizado Bebé', proceso: 'Bleach suave + tono azul bebé', costoEstimado: 4500, activo: true },
  { cod: 'FV', nombre: 'Frosteado Matizado Verde', proceso: 'Bleach + tintura verde oliva', costoEstimado: 4500, activo: true },
  { cod: 'VE', nombre: 'Verdoso', proceso: 'Teñido verde + stone', costoEstimado: 4200, activo: true },
  { cod: 'FA2', nombre: 'Frosteado Achocolatado', proceso: 'Bleach + tintura marrón', costoEstimado: 4500, activo: true },
]

// ---------------------------------------------------------------- Telas

/*
 * Color: 'Azul' (antes base Índigo) o 'Negra' (antes base Negro), según el nombre de la tela.
 * La memoria no trae composición. Stock mínimo 100 m: SUPUESTO para que funcionen las alertas (ajústalo en Maestros).
 */
const tela = (id: string, nombre: string, color: 'Azul' | 'Negra', anchoM: number, precioMetro: number): Tela => ({
  id, nombre, color, anchoM, precioMetro, proveedor: 'Invertex', stockMinimoM: 100, activo: true,
})

export const TELAS_INICIALES: Tela[] = [
  tela('tela-magnun-negra-115', 'Magnun Negra 11.5 Onz', 'Negra', 1.7, 12600),
  tela('tela-magnun-azul-105', 'Magnun Azul 10.5 Onz', 'Azul', 1.7, 12600),
  tela('tela-magnun-azul-1275', 'Magnun Azul 12.75 Onz', 'Azul', 1.7, 12600),
  tela('tela-velvet-azul', 'Velvet Azul', 'Azul', 1.35, 13400),
  tela('tela-oslo', 'Oslo', 'Azul', 1.5, 14600),
  tela('tela-croscros-black-blue', 'CrosCros Black Blue', 'Negra', 1.5, 13600),
  tela('tela-croscros-azul', 'CrosCros Azul', 'Azul', 1.5, 13600),
  tela('tela-london-azul', 'London Azul', 'Azul', 1.5, 14600),
]

const TELAS_AZULES = TELAS_INICIALES.filter((t) => t.color === 'Azul').map((t) => t.id)
const TELAS_NEGRAS = TELAS_INICIALES.filter((t) => t.color === 'Negra').map((t) => t.id)

// ---------------------------------------------------------------- Insumos

/*
 * Costos de la hoja Costos: cremallera 12 cm $453,78 → $454; 15 cm $537,82 → $538 (Textiles N&G);
 * botón $200; etiqueta de talla $45; cartón $500.
 * Cremallera 10 cm: PREGUNTA ABIERTA (sin costo y ninguna ficha la usa todavía).
 * Stock mínimo: SUPUESTO para que funcionen las alertas (ajústalo en Maestros → Insumos).
 */
const cremallera = (color: 'Azul' | 'Negra', largoCm: 10 | 12 | 15): Insumo => ({
  id: `CRE-${color === 'Azul' ? 'AZ' : 'NG'}-${largoCm}`,
  nombre: `Cremallera ${color.toLowerCase()} ${largoCm} cm`,
  tipo: 'CREMALLERA', color, largoCm, unidad: 'und',
  costoUnitario: largoCm === 12 ? 454 : largoCm === 15 ? 538 : undefined,
  proveedor: 'Textiles N&G',
  stockMinimo: largoCm === 10 ? undefined : 100,
  seEntregaEn: 'CONFECCION', activo: true,
})

export const INSUMOS_INICIALES: Insumo[] = [
  cremallera('Azul', 10), cremallera('Azul', 12), cremallera('Azul', 15),
  cremallera('Negra', 10), cremallera('Negra', 12), cremallera('Negra', 15),
  { id: 'BOTON', nombre: 'Botón', tipo: 'BOTON', unidad: 'und', costoUnitario: 200, stockMinimo: 300, seEntregaEn: 'ACABADO', activo: true },
  { id: 'ETQ-TALLA', nombre: 'Etiqueta de talla', tipo: 'ETIQUETA_TALLA', unidad: 'und', costoUnitario: 45, stockMinimo: 300, seEntregaEn: 'CONFECCION', activo: true },
  { id: 'INST-LAVADO', nombre: 'Instrucción de lavado', tipo: 'INSTRUCCION_LAVADO', unidad: 'und', stockMinimo: 300, seEntregaEn: 'CONFECCION', activo: true },
  { id: 'GARRA', nombre: 'Garra', tipo: 'GARRA', unidad: 'und', stockMinimo: 300, seEntregaEn: 'CONFECCION', activo: true },
  { id: 'CARTON', nombre: 'Cartón', tipo: 'CARTON', unidad: 'und', costoUnitario: 500, stockMinimo: 300, seEntregaEn: 'ACABADO', activo: true },
]

// ---------------------------------------------------------------- Referencias y ficha técnica

/** Ficha de pantalón / falda / short: cremallera 12 cm en 06–10 y 15 cm de 12 en adelante, azul o negra según la tela. */
function fichaInferior(tallas: string[]): LineaFicha[] {
  const cortas = tallas.filter((t) => ['06', '08', '10'].includes(t))
  const largas = tallas.filter((t) => Number(t) >= 12)
  return [
    { insumoId: 'CRE-AZ-12', cantidad: 1, tallas: cortas, telaIds: TELAS_AZULES },
    { insumoId: 'CRE-AZ-15', cantidad: 1, tallas: largas, telaIds: TELAS_AZULES },
    { insumoId: 'CRE-NG-12', cantidad: 1, tallas: cortas, telaIds: TELAS_NEGRAS },
    { insumoId: 'CRE-NG-15', cantidad: 1, tallas: largas, telaIds: TELAS_NEGRAS },
    { insumoId: 'ETQ-TALLA', cantidad: 1 },
    { insumoId: 'INST-LAVADO', cantidad: 1 },
    { insumoId: 'GARRA', cantidad: 1 },
    { insumoId: 'BOTON', cantidad: 1 },
    { insumoId: 'CARTON', cantidad: 1 },
  ]
}

/** Chaquetas: lo demás (botones, remaches, cremallera) está POR CONFIRMAR con Julián. */
const FICHA_CHAQUETA: LineaFicha[] = [
  { insumoId: 'ETQ-TALLA', cantidad: 1 },
  { insumoId: 'INST-LAVADO', cantidad: 1 },
  { insumoId: 'CARTON', cantidad: 1 },
]

const T_MAGNUN_OSLO = ['tela-magnun-azul-1275', 'tela-magnun-azul-105', 'tela-magnun-negra-115', 'tela-oslo']
const T_CROSCROS = ['tela-croscros-azul', 'tela-croscros-black-blue']

/**
 * anchoConsumoM = ancho NOMINAL de la tela principal (la primera de `telaIds`). SUPUESTO: la memoria no dice con
 * qué ancho se midió el consumo estándar; confirmar con el trazador.
 */
const ref = (
  categoria: Referencia['categoria'], cod: string, nombre: string, tallas: string[],
  precioMayor: number, precioDetal: number, consumoTelaM?: number, telaIds?: string[],
): Referencia => {
  const principal = TELAS_INICIALES.find((t) => t.id === telaIds?.[0])
  return {
    cod, nombre, categoria, tallas, precioMayor, precioDetal, consumoTelaM,
    anchoConsumoM: consumoTelaM !== undefined ? principal?.anchoM : undefined,
    telaIds,
    ficha: categoria === 'CH' ? FICHA_CHAQUETA : fichaInferior(tallas),
    activo: true,
  }
}

export const REFERENCIAS_INICIALES: Referencia[] = [
  ref('PT', 'SK', 'Skinny', T_PANTALON, 42000, 104990, 1.0, ['tela-velvet-azul']),
  ref('PT', 'AC', 'Americano Cross', T_PANTALON, 43000, 104990, 1.14, T_CROSCROS),
  ref('PT', 'BC', 'Bota Campana', T_06_16, 48000, 114990, 1.14, T_CROSCROS),
  ref('PT', 'BR', 'Bota Recta Rígido', T_06_16, 48000, 124990, 1.14, T_MAGNUN_OSLO),
  ref('PT', 'PL', 'Palazzo Licrado', T_06_16, 51000, 124990, 1.2, ['tela-london-azul']),
  ref('PT', 'WL', 'Wideleg', T_06_16, 48000, 124990, 1.2, T_MAGNUN_OSLO),
  ref('PT', 'BG', 'Baggy', T_06_16, 0, 0),
  ref('PT', 'OB', 'Overol Baggy', T_06_16, 0, 0),
  ref('PT', 'BF', 'Bota Recta Flecos', T_06_16, 0, 0),
  ref('FA', 'FL', 'Falda Larga', T_06_14, 46000, 124990, 1.14, T_CROSCROS),
  ref('FA', 'FC', 'Falda Corta', T_06_14, 31000, 74990),
  ref('SH', 'SF', 'Short Flecos', T_06_16, 31000, 74990),
  ref('SH', 'SB', 'Short Bota', T_06_16, 31000, 74990),
  // Chaquetas: consumo 0,85–0,95 m (se deja 0,9); la tela no está en la memoria.
  ref('CH', 'CF', 'Chaqueta Flecos', T_CHAQUETA, 39000, 109990, 0.9),
  ref('CH', 'CP', 'Chaqueta Pretinas', T_CHAQUETA, 39000, 109990, 0.9),
]

/** Copia nueva (sin referencias compartidas) de los maestros iniciales. */
export function maestrosIniciales(): Maestros {
  return structuredClone({
    terceros: TERCEROS_INICIALES,
    referencias: REFERENCIAS_INICIALES,
    tonos: TONOS_INICIALES,
    telas: TELAS_INICIALES,
    insumos: INSUMOS_INICIALES,
  })
}

// ---------------------------------------------------------------------------------------------
// Datos de ejemplo: se arman llamando al repo (con sus validaciones), nunca escribiendo a mano.
// ---------------------------------------------------------------------------------------------

const POR = 'Ejemplo'

/** Fecha de hace `n` días (hora de Colombia). */
function hace(n: number): Fecha {
  return new Date(Date.now() - 5 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10)
}

/** Generador pseudoaleatorio fijo (los ejemplos salen iguales siempre). */
function aleatorio(semilla: number): () => number {
  let x = semilla
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
}

/** Líneas por talla a partir de la curva. */
function lineas(curva: Curva): LineaRemision[] {
  return Object.entries(curva).filter(([, q]) => q > 0).map(([talla, cantidad]) => ({ talla, cantidad }))
}

/** Reparte cada talla en dos tonos (mitad y mitad). */
function conTonos(ls: LineaRemision[], [a, b]: [string, string]): LineaRemision[] {
  const out: LineaRemision[] = []
  for (const l of ls) {
    const mitad = Math.floor(l.cantidad / 2)
    if (mitad > 0) out.push({ ...l, tono: a, cantidad: mitad })
    if (l.cantidad - mitad > 0) out.push({ ...l, tono: b, cantidad: l.cantidad - mitad })
  }
  return out
}

/** Recibo a partir de un envío: quita `menos` piezas (faltante) y marca `defecto` piezas en las primeras líneas. */
function recibo(enviado: LineaRemision[], menos: number, defecto: number): LineaRemision[] {
  let m = menos
  let d = defecto
  return enviado.map((l) => {
    let cant = l.cantidad
    const quita = Math.min(m, Math.max(0, cant - 1)); cant -= quita; m -= quita
    const def = Math.min(d, Math.max(0, cant - 1)); cant -= def; d -= def
    return def > 0 ? { ...l, cantidad: cant, defecto: def } : { ...l, cantidad: cant }
  })
}

/** Suma por (talla, tono). */
function porTallaTono(ls: LineaRemision[]): { talla: string; tono: string; cantidad: number }[] {
  const m = new Map<string, { talla: string; tono: string; cantidad: number }>()
  for (const l of ls) {
    const k = `${l.talla}|${l.tono ?? ''}`
    const x = m.get(k) ?? { talla: l.talla, tono: l.tono ?? '', cantidad: 0 }
    x.cantidad += l.cantidad + (l.defecto ?? 0)
    m.set(k, x)
  }
  return [...m.values()]
}

interface PasoEjemplo {
  orden: Omit<OrdenCorte, 'id' | 'numero' | 'consecutivoSatelite' | 'codigoSatelite' | 'estado' | 'anulada' | 'creadoEn'>
  /** Hasta dónde avanza el ejemplo. */
  hasta: 'CORTE' | 'EN_CONFECCION' | 'EN_TINTORERIA' | 'EN_GARRA' | 'EN_ACABADOS' | 'EN_CALIDAD' | 'TERMINADO'
  /** Días desde el corte hasta cada paso. */
  dias: number[]
  tonos?: [string, string]
  reasignarA?: string
  /** Metros a descontar de los rollos de la tela (consumo real). Si no, solo se anota `telaUsada`. */
  consumoRollosM?: number
  /** Metros que el último rollo usado queda en negativo (se anotó más tela de la que traía: hay que revisar el consumo). */
  pasarseM?: number
  /**
   * Calidad con arreglos y bajas (v3): arreglo al satélite (ya devuelto con 1 faltante y re-inspeccionado) y a la
   * tintorería (todavía en su poder y atrasado), bajas cobradas a cada uno. Usa 4 fechas más en `dias`.
   */
  conArreglos?: boolean
}

function curvaDe(tallas: string[], cantidades: number[]): Curva {
  return Object.fromEntries(tallas.map((t, i) => [t, cantidades[i] ?? 0]).filter(([, q]) => (q as number) > 0))
}

function nuevaOrden(
  fechaN: number, referenciaCod: string, sateliteId: string, curva: Curva, telaId: string,
  metros: number, garra = false,
): PasoEjemplo['orden'] {
  const ruta: Proceso[] = garra ? ['CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO'] : ['CONFECCION', 'TINTORERIA', 'ACABADO']
  const anchoNominal = TELAS_INICIALES.find((t) => t.id === telaId)?.anchoM
  return {
    sateliteId, fecha: hace(fechaN), referenciaCod, coleccion: 'Temporada fin de año 2026', mercado: 'Mayorista',
    curva, telaId, telaUsada: metros, unidadTela: 'm',
    trazo: { anchoM: anchoNominal, largoM: 5.5, capas: 40, piezasTrazadas: 6, fechaTrazo: hace(fechaN + 1), balaca: false },
    fechaCorte: hace(fechaN), ruta,
    tercerosPlaneados: { TINTORERIA: 'tin-california', ACABADO: 'acab-pendiente', ...(garra ? { GARRA: sateliteId } : {}) },
    cortadoPor: 'Cortador', revisadoPor: 'Julián', observaciones: 'Orden de ejemplo para conocer el sistema.',
    creadoPor: POR,
  }
}

/** Rollos de ejemplo: dos compras por tela (factura y partida), anchos medidos ±4 cm del nominal, 40–60 m. */
function rollosDeEjemplo(): NuevoRollo[] {
  const rnd = aleatorio(2026)
  // Cuántos rollos por compra según lo que se usa en los ejemplos.
  const cuantos: Record<string, [number, number]> = {
    'tela-croscros-azul': [9, 3], 'tela-croscros-black-blue': [3, 3], 'tela-london-azul': [5, 2],
    'tela-magnun-negra-115': [6, 2], 'tela-velvet-azul': [5, 3], 'tela-magnun-azul-1275': [3, 2],
    'tela-oslo': [2, 2], 'tela-magnun-azul-105': [2, 0],
  }
  const out: NuevoRollo[] = []
  let factura = 4810
  TELAS_INICIALES.forEach((t, i) => {
    const [a, b] = cuantos[t.id] ?? [2, 0]
    const compras: [number, number][] = [[a, 75], [b, 20]]
    compras.forEach(([n, dias], c) => {
      factura += 7
      for (let k = 0; k < n; k++) {
        const ancho = Math.round(((t.anchoM ?? 1.5) - 0.04 + rnd() * 0.08) * 100) / 100
        const metros = Math.round((40 + rnd() * 20) * 10) / 10
        out.push({
          telaId: t.id, fechaEntrada: hace(dias - i % 3), proveedor: t.proveedor, factura: `FE-${factura}`,
          partida: `P${String(230 + i * 4 + c).padStart(4, '0')}`, metros, anchoM: ancho, costoMetro: t.precioMetro,
          registradoPor: POR,
        })
      }
    })
  })
  return out
}

/** Compras de insumos (al menos una cremallera queda bajo el mínimo con lo que piden las órdenes). */
const ENTRADAS_INSUMOS: [string, number][] = [
  ['CRE-AZ-12', 600], ['CRE-AZ-15', 800], ['CRE-NG-12', 300], ['CRE-NG-15', 200],
  ['ETQ-TALLA', 3000], ['INST-LAVADO', 3000], ['GARRA', 2000], ['BOTON', 2000], ['CARTON', 1500],
]

/**
 * Carga rollos, compras de insumos y 9 órdenes de ejemplo en distintas etapas usando el repo
 * (pasan por las mismas validaciones). Devuelve la lista de avisos de lo que no se pudo completar.
 */
export async function datosDeEjemplo(repo: Repo): Promise<string[]> {
  const avisos: string[] = []
  const maestros = await repo.getMaestros()

  // Inventario de telas e insumos.
  let rollos: RolloTela[] = []
  try {
    rollos = await repo.registrarRollos(rollosDeEjemplo())
  } catch (e) {
    avisos.push(`Rollos: ${e instanceof Error ? e.message : String(e)}`)
  }
  for (const [insumoId, cantidad] of ENTRADAS_INSUMOS) {
    const ins = maestros.insumos.find((i) => i.id === insumoId)
    try {
      await repo.registrarMovimientoMaterial({
        fecha: hace(70), tipo: 'ENTRADA', material: 'INSUMO', materialId: insumoId, cantidad,
        costoUnitario: ins?.costoUnitario, documento: insumoId.startsWith('CRE-') ? 'FE-3301' : 'FE-3315',
        observaciones: 'Compra de ejemplo', registradoPor: POR,
      })
    } catch (e) {
      avisos.push(`Insumo ${insumoId}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const ejemplos: PasoEjemplo[] = [
    // 1. Terminado: pasó por todo e ingresó a bodega. Tela descontada de los rollos.
    {
      orden: nuevaOrden(62, 'FL', 'sat-wa', curvaDe(T_06_14, [20, 30, 40, 30, 20]), 'tela-croscros-azul', 160),
      hasta: 'TERMINADO', dias: [2, 28, 31, 38, 40, 45, 47, 48], tonos: ['MO', 'MC'], consumoRollosM: 161.4,
    },
    // 2. En calidad: volvió de acabados, falta revisar.
    {
      orden: nuevaOrden(55, 'PL', 'sat-wig', curvaDe(T_06_16, [15, 25, 35, 35, 25, 15]), 'tela-london-azul', 180),
      hasta: 'EN_CALIDAD', dias: [1, 27, 29, 36, 38, 44], tonos: ['IN', 'FM'], consumoRollosM: 182.6,
    },
    // 3. En acabados, con garra puesta por el satélite después de tintorería.
    {
      orden: nuevaOrden(48, 'CF', 'sat-jsq', curvaDe(T_CHAQUETA, [30, 50, 50, 30]), 'tela-magnun-azul-1275', 145, true),
      hasta: 'EN_ACABADOS', dias: [1, 26, 28, 35, 36, 40, 45], tonos: ['ME', 'FB'],
    },
    // 4. En confección y ATRASADO (salió hace más de 30 días).
    {
      orden: nuevaOrden(45, 'BC', 'sat-wa', curvaDe(T_06_16, [20, 30, 40, 40, 30, 20]), 'tela-croscros-azul', 205),
      hasta: 'EN_CONFECCION', dias: [2], consumoRollosM: 206.3,
    },
    // 5. En tintorería (con faltante y defectos en confección). Tela negra → tonos negros.
    {
      orden: nuevaOrden(40, 'WL', 'sat-wim', curvaDe(T_06_16, [20, 30, 40, 40, 30, 20]), 'tela-magnun-negra-115', 216),
      hasta: 'EN_TINTORERIA', dias: [2, 32, 34], tonos: ['NG', 'GR'], consumoRollosM: 214.8,
    },
    // 6. En confección, al día. En tela negra.
    {
      orden: nuevaOrden(12, 'AC', 'sat-wig', curvaDe(T_PANTALON, [10, 20, 30, 30, 20, 10, 6, 4]), 'tela-croscros-black-blue', 148),
      hasta: 'EN_CONFECCION', dias: [1],
    },
    // 7. Se creó para WIM y se reasignó a JSQ (la de WIM queda anulada; su código no se reutiliza).
    {
      orden: nuevaOrden(3, 'SB', 'sat-wim', curvaDe(T_06_16, [10, 15, 20, 20, 15, 10]), 'tela-oslo', 70),
      hasta: 'CORTE', dias: [], reasignarA: 'sat-jsq',
    },
    // 9. Calidad con arreglos y bajas: el satélite ya devolvió su arreglo (le faltó 1 prenda) y se re-inspeccionó;
    //    la tintorería todavía tiene el suyo y va atrasada. Bajas cobradas a cada uno.
    //    120 cortadas = 2 faltante confección + 107 primera + 3 segunda + 3 bajas + 1 faltante arreglo + 4 en arreglo
    //    (110 ingresadas: 103+2 de la primera revisión y 4+1 de la re-inspección).
    {
      orden: nuevaOrden(35, 'BR', 'sat-wim', curvaDe(T_06_16, [10, 20, 30, 30, 20, 10]), 'tela-magnun-azul-105', 137),
      hasta: 'TERMINADO', dias: [2, 15, 17, 22, 23, 26, 27, 28, 32, 33, 34], tonos: ['MO', 'ME'], conArreglos: true,
    },
    // 8. Recién cortada: aún en sede. El último rollo traía menos metros de los facturados (queda en negativo).
    {
      orden: nuevaOrden(1, 'SK', 'sat-wa', curvaDe(T_PANTALON, [20, 30, 40, 50, 40, 30, 20, 10]), 'tela-velvet-azul', 240),
      hasta: 'CORTE', dias: [], consumoRollosM: 230, pasarseM: 1.6,
    },
  ]

  /** Metros que le quedan a cada rollo mientras se reparten los consumos de ejemplo. */
  const saldo = new Map(rollos.map((r) => [r.id, r.metros]))

  for (const ej of ejemplos) {
    let codigo = ej.orden.referenciaCod
    try {
      let o = await repo.crearOrdenCorte(ej.orden)
      codigo = o.codigoSatelite
      if (ej.reasignarA) {
        o = await repo.reasignarSatelite(o.id, ej.reasignarA, 'Ejemplo: el satélite no tenía cupo', POR)
        codigo = o.codigoSatelite
      }
      if (ej.consumoRollosM) {
        const consumos = repartirEnRollos(rollos.filter((r) => r.telaId === o.telaId), saldo, ej.consumoRollosM, ej.pasarseM)
        if (consumos.length) o = await repo.registrarConsumoCorte(o.id, consumos, POR)
      }
      await avanzar(repo, o, ej, maestros)
    } catch (e) {
      avisos.push(`${codigo}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return avisos
}

/**
 * Saca `metros` de los rollos en orden (FIFO). Con `pasarseM` se gastan rollos completos y el último queda además
 * en negativo por esa cantidad (se anotó más tela de la que traía el rollo), para que se vea la alerta.
 */
function repartirEnRollos(
  rollos: RolloTela[], saldo: Map<string, number>, metros: number, pasarseM = 0,
): { rolloId: string; metros: number }[] {
  const r1 = (v: number) => Math.round(v * 10) / 10
  const out: { rolloId: string; metros: number }[] = []
  let falta = r1(metros)
  for (const r of rollos) {
    if (falta <= 0) break
    const hay = saldo.get(r.id) ?? 0
    if (hay <= 0.05) continue
    let saca = pasarseM > 0 ? hay : Math.min(hay, falta)
    falta = r1(falta - saca)
    if (pasarseM > 0 && falta <= 0) saca += pasarseM
    saca = r1(saca)
    out.push({ rolloId: r.id, metros: saca })
    saldo.set(r.id, r1(hay - saca))
  }
  return out
}

/** Insumos que se entregan con el envío a un proceso (todo lo pendiente de la orden para ese proceso). */
function insumosPara(o: OrdenCorte, proceso: Proceso, maestros: Maestros): InsumoEntregado[] {
  return (o.insumosRequeridos ?? [])
    .filter((x) => x.seEntregaEn === proceso && x.cantidad > 0)
    .map((x) => {
      const ins = maestros.insumos.find((i) => i.id === x.insumoId)
      return { insumoId: x.insumoId, insumo: ins?.nombre ?? x.insumoId, detalle: ins?.color, cantidad: x.cantidad }
    })
}

async function avanzar(repo: Repo, o: OrdenCorte, ej: PasoEjemplo, maestros: Maestros): Promise<void> {
  const orden = ['CORTE', 'EN_CONFECCION', 'EN_TINTORERIA', 'EN_GARRA', 'EN_ACABADOS', 'EN_CALIDAD', 'TERMINADO']
  const llega = (p: PasoEjemplo['hasta']) => orden.indexOf(ej.hasta) >= orden.indexOf(p)
  const d = [...ej.dias]
  const f = () => hace(Math.max(0, diasDesdeCorte(o) - (d.shift() ?? 0)))
  const garra = o.ruta.includes('GARRA')
  const base = { ordenCorteId: o.id, registradoPor: POR }
  if (!llega('EN_CONFECCION')) return

  // Confección: con el corte van los insumos de la ficha (cremalleras, etiquetas, instrucciones, garras).
  const envConf = lineas(o.curva)
  const fEnvConf = f()
  await repo.registrarRemision({
    ...base, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: o.sateliteId, fecha: fEnvConf,
    fechaEstimadaRegreso: sumar(fEnvConf, 30), lineas: envConf, insumos: insumosPara(o, 'CONFECCION', maestros),
  })
  if (!llega('EN_TINTORERIA')) return
  const recConf = recibo(envConf, 2, 3)
  await repo.registrarRemision({
    ...base, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: o.sateliteId, fecha: f(), lineas: recConf,
    cierraEnvio: true, observaciones: 'Faltaron 2 piezas: reclamar al taller.',
  })

  // Tintorería: aquí se decide el tono (cualquier tono activo).
  // Lo que llega con defecto también sigue (se recibe marcado); lo que faltó no.
  const envTin = conTonos(recConf.map((l) => ({ talla: l.talla, cantidad: l.cantidad + (l.defecto ?? 0) })), ej.tonos ?? ['IN', 'ME'])
  const fEnvTin = f()
  await repo.registrarRemision({
    ...base, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: 'tin-california', fecha: fEnvTin,
    fechaEstimadaRegreso: sumar(fEnvTin, 8), lineas: envTin,
  })
  if (!llega('EN_GARRA')) return
  const recTin = recibo(envTin, 0, 0)
  await repo.registrarRemision({
    ...base, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: 'tin-california', fecha: f(), lineas: recTin, cierraEnvio: true,
  })

  const previo = recTin
  if (garra) {
    const fEnvG = f()
    await repo.registrarRemision({
      ...base, tipo: 'ENVIO', proceso: 'GARRA', terceroId: o.sateliteId, fecha: fEnvG,
      fechaEstimadaRegreso: sumar(fEnvG, 5), lineas: previo, insumos: insumosPara(o, 'GARRA', maestros),
    })
    await repo.registrarRemision({
      ...base, tipo: 'RECIBO', proceso: 'GARRA', terceroId: o.sateliteId, fecha: f(), lineas: previo, cierraEnvio: true,
    })
  }
  if (!llega('EN_ACABADOS')) return

  // Acabados: van el botón y el cartón.
  const fEnvA = f()
  await repo.registrarRemision({
    ...base, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: 'acab-pendiente', fecha: fEnvA,
    fechaEstimadaRegreso: sumar(fEnvA, 5), lineas: previo, insumos: insumosPara(o, 'ACABADO', maestros),
  })
  if (!llega('EN_CALIDAD')) return
  const recA = recibo(previo, 0, 0)
  await repo.registrarRemision({
    ...base, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: 'acab-pendiente', fecha: f(), lineas: recA, cierraEnvio: true,
  })
  if (!llega('TERMINADO')) return
  if (ej.conArreglos) {
    await calidadConArreglos(repo, o, recA, f)
    return
  }

  // Calidad: unas pocas de segunda.
  let segundas = 4
  const lc: LineaCalidad[] = porTallaTono(recA).map((x) => {
    const s = Math.min(segundas, x.cantidad > 5 ? 1 : 0); segundas -= s
    return { talla: x.talla, tono: x.tono, revisado: x.cantidad, primera: x.cantidad - s, segunda: s }
  })
  const fCal = f()
  await repo.registrarInspeccion({
    ordenCorteId: o.id, fecha: fCal, lineas: lc, motivos: { COSTURA: 3, MANCHA: 1 }, responsableId: o.sateliteId,
    revisadoPor: POR, observaciones: 'Ejemplo: 3 con costura torcida, 1 con mancha.',
  })

  // Ingreso a bodega: primera y segunda (marcada). Aquí se asignan los códigos de barras.
  const li: LineaIngreso[] = []
  for (const l of lc) {
    if (l.primera > 0) li.push({ talla: l.talla, tono: l.tono, cantidad: l.primera, calidad: 'PRIMERA' })
    if (l.segunda > 0) li.push({ talla: l.talla, tono: l.tono, cantidad: l.segunda, calidad: 'SEGUNDA' })
  }
  await repo.registrarIngreso({ ordenCorteId: o.id, fecha: f(), bodega: 'BODEGA', lineas: li, registradoPor: POR })
}

/** Una cantidad de una talla+tono con su destino en calidad. */
type Marca = [talla: string, tono: string, cantidad: number]

/**
 * Calidad de un lote con arreglos y bajas (v3), todo por el repo:
 * 1. Revisión: 2 de segunda, 6 a arreglo del satélite (costura) y 4 a arreglo de la tintorería (tono),
 *    2 bajas del satélite y 1 de la tintorería. El repo crea solo las dos remisiones de arreglo.
 * 2. Ingreso de primera y segunda.
 * 3. El satélite devuelve 5 de las 6 y cierra: 1 queda como faltante de arreglo (se le cobra).
 * 4. Re-inspección de las 5: 4 primera, 1 segunda. 5. Ingreso de esas.
 * La tintorería se queda con 4 (su regreso estimado ya pasó: sale atrasada).
 */
async function calidadConArreglos(
  repo: Repo, o: OrdenCorte, recA: LineaRemision[], f: () => Fecha,
): Promise<void> {
  const sat = o.sateliteId
  const tin = 'tin-california'
  const k = (talla: string, tono: string) => `${talla}|${tono}`
  const segunda: Marca[] = [['14', 'MO', 1], ['16', 'ME', 1]]
  const destinos: DestinoCalidad[] = [
    { tipo: 'ARREGLO', terceroId: sat, proceso: 'CONFECCION', motivo: 'COSTURA', lineas: lin([['10', 'MO', 3], ['12', 'ME', 3]]) },
    { tipo: 'ARREGLO', terceroId: tin, proceso: 'TINTORERIA', motivo: 'TONO', lineas: lin([['12', 'MO', 2], ['14', 'ME', 2]]) },
    { tipo: 'BAJA', terceroId: sat, proceso: 'CONFECCION', motivo: 'OTRO', lineas: lin([['10', 'ME', 2]]) },
    { tipo: 'BAJA', terceroId: tin, proceso: 'TINTORERIA', motivo: 'MANCHA', lineas: lin([['08', 'MO', 1]]) },
  ]
  const cuenta = (lista: { talla: string; tono: string; cantidad: number }[]) => {
    const m = new Map<string, number>()
    for (const x of lista) m.set(k(x.talla, x.tono), (m.get(k(x.talla, x.tono)) ?? 0) + x.cantidad)
    return m
  }
  const seg = cuenta(lin(segunda))
  const arr = cuenta(destinos.filter((d) => d.tipo === 'ARREGLO').flatMap((d) => d.lineas))
  const baj = cuenta(destinos.filter((d) => d.tipo === 'BAJA').flatMap((d) => d.lineas))
  const lc: LineaCalidad[] = porTallaTono(recA).map((x) => {
    const c = k(x.talla, x.tono)
    const s = seg.get(c) ?? 0, a = arr.get(c) ?? 0, b = baj.get(c) ?? 0
    return { talla: x.talla, tono: x.tono, revisado: x.cantidad, primera: x.cantidad - s - a - b, segunda: s, arreglo: a, baja: b }
  })
  const motivos: Partial<Record<MotivoRechazo, number>> = { BOTON: 1, MANCHA: 1 }
  for (const d of destinos) {
    if (d.motivo) motivos[d.motivo] = (motivos[d.motivo] ?? 0) + d.lineas.reduce((t, l) => t + l.cantidad, 0)
  }
  await repo.registrarInspeccion({
    ordenCorteId: o.id, fecha: f(), lineas: lc, motivos, responsableId: sat, destinos, revisadoPor: POR,
    observaciones: 'Ejemplo: 6 con costura reventada vuelven al satélite y 4 disparejas de tono a la tintorería. ' +
      '2 rotas (satélite) y 1 manchada de cloro (tintorería) quedan de baja.',
  })
  await ingresar(repo, o, lc, f())

  // El satélite devuelve 5 de 6 y cierra: la que falta se le cobra.
  const fRec = f()
  await repo.registrarRemision({
    ordenCorteId: o.id, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: sat, fecha: fRec, arreglo: true,
    lineas: [{ talla: '10', tono: 'MO', cantidad: 3 }, { talla: '12', tono: 'ME', cantidad: 2 }], cierraEnvio: true,
    observaciones: 'Devolvió 5 de 6 arreglos: 1 no apareció (se le cobra a precio por mayor).', registradoPor: POR,
  })
  // Re-inspección de lo que volvió del arreglo.
  const lc2: LineaCalidad[] = [
    { talla: '10', tono: 'MO', revisado: 3, primera: 3, segunda: 0, arreglo: 0, baja: 0 },
    { talla: '12', tono: 'ME', revisado: 2, primera: 1, segunda: 1, arreglo: 0, baja: 0 },
  ]
  await repo.registrarInspeccion({
    ordenCorteId: o.id, fecha: f(), lineas: lc2, motivos: { COSTURA: 1 }, responsableId: sat, revisadoPor: POR,
    observaciones: 'Re-inspección del arreglo del satélite: 1 quedó con la costura marcada (segunda).',
  })
  await ingresar(repo, o, lc2, f())
}

function lin(ms: Marca[]): { talla: string; tono: string; cantidad: number }[] {
  return ms.map(([talla, tono, cantidad]) => ({ talla, tono, cantidad }))
}

/** Ingresa a bodega la primera y la segunda de una revisión. */
async function ingresar(repo: Repo, o: OrdenCorte, lc: LineaCalidad[], fecha: Fecha): Promise<void> {
  const li: LineaIngreso[] = []
  for (const l of lc) {
    if (l.primera > 0) li.push({ talla: l.talla, tono: l.tono, cantidad: l.primera, calidad: 'PRIMERA' })
    if (l.segunda > 0) li.push({ talla: l.talla, tono: l.tono, cantidad: l.segunda, calidad: 'SEGUNDA' })
  }
  await repo.registrarIngreso({ ordenCorteId: o.id, fecha, bodega: 'BODEGA', lineas: li, registradoPor: POR })
}

function diasDesdeCorte(o: OrdenCorte): number {
  const ms = Date.parse(hace(0)) - Date.parse(o.fecha)
  return Math.round(ms / 86_400_000)
}

function sumar(f: Fecha, dias: number): Fecha {
  return new Date(Date.parse(f) + dias * 86_400_000).toISOString().slice(0, 10)
}
