import type {
  Base, CurvaPorBase, Fecha, InsumoEntregado, LineaCalidad, LineaIngreso, LineaRemision, Maestros, OrdenCorte, Proceso,
  Referencia, Tela, Tercero, Tono,
} from '../domain/types'
import type { Repo } from './repo'

/*
 * Maestros iniciales con los datos REALES de docs/memoria-negocio.md (10 dic 2026).
 * Ids fijos para que la semilla local y la de la nube coincidan.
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

const ref = (
  categoria: Referencia['categoria'], cod: string, nombre: string, tallas: string[],
  precioMayor: number, precioDetal: number, consumoTelaM?: number,
): Referencia => ({ cod, nombre, categoria, tallas, precioMayor, precioDetal, consumoTelaM, activo: true })

export const REFERENCIAS_INICIALES: Referencia[] = [
  ref('PT', 'SK', 'Skinny', T_PANTALON, 42000, 104990, 1.0),
  ref('PT', 'AC', 'Americano Cross', T_PANTALON, 43000, 104990, 1.14),
  ref('PT', 'BC', 'Bota Campana', T_06_16, 48000, 114990, 1.14),
  ref('PT', 'BR', 'Bota Recta Rígido', T_06_16, 48000, 124990, 1.14),
  ref('PT', 'PL', 'Palazzo Licrado', T_06_16, 51000, 124990, 1.2),
  ref('PT', 'WL', 'Wideleg', T_06_16, 48000, 124990, 1.2),
  ref('PT', 'BG', 'Baggy', T_06_16, 0, 0),
  ref('PT', 'OB', 'Overol Baggy', T_06_16, 0, 0),
  ref('PT', 'BF', 'Bota Recta Flecos', T_06_16, 0, 0),
  ref('FA', 'FL', 'Falda Larga', T_06_14, 46000, 124990, 1.14),
  ref('FA', 'FC', 'Falda Corta', T_06_14, 31000, 74990),
  ref('SH', 'SF', 'Short Flecos', T_06_16, 31000, 74990),
  ref('SH', 'SB', 'Short Bota', T_06_16, 31000, 74990),
  ref('CH', 'CF', 'Chaqueta Flecos', T_CHAQUETA, 39000, 109990, 0.9),
  ref('CH', 'CP', 'Chaqueta Pretinas', T_CHAQUETA, 39000, 109990, 0.9),
]

/*
 * Base APT (apta para teñir): pregunta abierta. Por ahora "cualquier tono", así que todos los tonos
 * aceptan también APT para que el envío a tintorería de un corte APT no quede bloqueado.
 * Costo estimado = valor bajo del rango de la tabla de procesos.
 */
const DESDE_INDIGO: Base[] = ['INDIGO', 'APT']
const DESDE_NEGRO: Base[] = ['NEGRO', 'APT']
export const TONOS_INICIALES: Tono[] = [
  { cod: 'NG', nombre: 'Negro', bases: DESDE_NEGRO, proceso: 'Teñido sólido negro', costoEstimado: 4200 },
  { cod: 'GR', nombre: 'Gris', bases: DESDE_NEGRO, proceso: 'Stone wash + teñido gris', costoEstimado: 4200 },
  { cod: 'GF', nombre: 'Gris Frosteado', bases: DESDE_NEGRO, proceso: 'Bleach + teñido gris frío', costoEstimado: 4200 },
  { cod: 'IN', nombre: 'Industrial', bases: DESDE_INDIGO, proceso: 'Stone wash estándar', costoEstimado: 3800 },
  { cod: 'MO', nombre: 'Medio Oscuro', bases: DESDE_INDIGO, proceso: 'Stone wash moderado', costoEstimado: 3800 },
  { cod: 'ME', nombre: 'Medio', bases: DESDE_INDIGO, proceso: 'Stone wash + enzimático', costoEstimado: 3800 },
  { cod: 'MC', nombre: 'Medio Claro', bases: DESDE_INDIGO, proceso: 'Enzimático + suavizado', costoEstimado: 3800 },
  { cod: 'FM', nombre: 'Frosteado Medio', bases: DESDE_INDIGO, proceso: 'Bleach parcial + stone', costoEstimado: 4200 },
  { cod: 'FB', nombre: 'Frosteado Matizado Bebé', bases: DESDE_INDIGO, proceso: 'Bleach suave + tono azul bebé', costoEstimado: 4500 },
  { cod: 'FV', nombre: 'Frosteado Matizado Verde', bases: DESDE_INDIGO, proceso: 'Bleach + tintura verde oliva', costoEstimado: 4500 },
  { cod: 'VE', nombre: 'Verdoso', bases: DESDE_INDIGO, proceso: 'Teñido verde + stone', costoEstimado: 4200 },
  { cod: 'FA2', nombre: 'Frosteado Achocolatado', bases: DESDE_INDIGO, proceso: 'Bleach + tintura marrón', costoEstimado: 4500 },
]

const tela = (id: string, nombre: string, base: Base, anchoM: number, precioMetro: number): Tela => ({
  id, nombre, base, anchoM, precioMetro, proveedor: 'Invertex', activo: true,
})

export const TELAS_INICIALES: Tela[] = [
  tela('tela-magnun-negra-115', 'Magnun Negra 11.5 Onz', 'NEGRO', 1.7, 12600),
  tela('tela-magnun-azul-105', 'Magnun Azul 10.5 Onz', 'INDIGO', 1.7, 12600),
  tela('tela-magnun-azul-1275', 'Magnun Azul 12.75 Onz', 'INDIGO', 1.7, 12600),
  tela('tela-velvet-azul', 'Velvet Azul', 'INDIGO', 1.35, 13400),
  tela('tela-oslo', 'Oslo', 'INDIGO', 1.5, 14600),
  tela('tela-croscros-black-blue', 'CrosCros Black Blue', 'NEGRO', 1.5, 13600),
  tela('tela-croscros-azul', 'CrosCros Azul', 'INDIGO', 1.5, 13600),
  tela('tela-london-azul', 'London Azul', 'INDIGO', 1.5, 14600),
]

/** Copia nueva (sin referencias compartidas) de los maestros iniciales. */
export function maestrosIniciales(): Maestros {
  return structuredClone({
    terceros: TERCEROS_INICIALES,
    referencias: REFERENCIAS_INICIALES,
    tonos: TONOS_INICIALES,
    telas: TELAS_INICIALES,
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

/** Líneas (talla, base) a partir de la curva, aplicando `f` a cada cantidad. */
function lineas(curva: CurvaPorBase, f: (q: number) => number = (q) => q): LineaRemision[] {
  const out: LineaRemision[] = []
  for (const [base, c] of Object.entries(curva) as [Base, Record<string, number>][]) {
    for (const [talla, q] of Object.entries(c)) {
      const cant = f(q)
      if (cant > 0) out.push({ talla, base, cantidad: cant })
    }
  }
  return out
}

/** Reparte cada línea en dos tonos según su base (mitad y mitad). */
function conTonos(ls: LineaRemision[], tonos: Partial<Record<Base, [string, string]>>): LineaRemision[] {
  const out: LineaRemision[] = []
  for (const l of ls) {
    const [a, b] = tonos[l.base] ?? ['IN', 'ME']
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

/** Suma por (talla, tono) — calidad e ingreso no llevan base. */
function porTallaTono(ls: LineaRemision[]): { talla: string; tono: string; cantidad: number }[] {
  const m = new Map<string, { talla: string; tono: string; cantidad: number }>()
  for (const l of ls) {
    const k = `${l.talla}|${l.tono ?? ''}`
    const x = m.get(k) ?? { talla: l.talla, tono: l.tono ?? '', cantidad: 0 }
    x.cantidad += l.cantidad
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
  tonos?: Partial<Record<Base, [string, string]>>
  reasignarA?: string
}

function curvaDe(tallas: string[], base: Base, cantidades: number[]): CurvaPorBase {
  return { [base]: Object.fromEntries(tallas.map((t, i) => [t, cantidades[i] ?? 0])) }
}

function nuevaOrden(
  fechaN: number, referenciaCod: string, sateliteId: string, curva: CurvaPorBase, telaId: string,
  metros: Partial<Record<Base, number>>, garra = false,
): PasoEjemplo['orden'] {
  const ruta: Proceso[] = garra ? ['CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO'] : ['CONFECCION', 'TINTORERIA', 'ACABADO']
  return {
    sateliteId, fecha: hace(fechaN), referenciaCod, coleccion: 'Temporada fin de año 2026', mercado: 'Mayorista',
    curva, telaId, telaUsada: metros, unidadTela: 'm',
    trazo: { anchoM: 1.6, largoM: 5.5, capas: 40, piezasTrazadas: 6, fechaTrazo: hace(fechaN + 1), balaca: false },
    fechaCorte: hace(fechaN), ruta,
    tercerosPlaneados: { TINTORERIA: 'tin-california', ACABADO: 'acab-pendiente', ...(garra ? { GARRA: sateliteId } : {}) },
    cortadoPor: 'Cortador', revisadoPor: 'Julián', observaciones: 'Orden de ejemplo para conocer el sistema.',
    creadoPor: POR,
  }
}

/**
 * Carga 8 órdenes de ejemplo en distintas etapas usando el repo (pasan por las mismas validaciones).
 * Devuelve la lista de avisos de los ejemplos que no se pudieron completar.
 */
export async function datosDeEjemplo(repo: Repo): Promise<string[]> {
  const ejemplos: PasoEjemplo[] = [
    // 1. Terminado: pasó por todo e ingresó a bodega.
    {
      orden: nuevaOrden(62, 'FL', 'sat-wa', curvaDe(T_06_14, 'INDIGO', [20, 30, 40, 30, 20]), 'tela-croscros-azul', { INDIGO: 160 }),
      hasta: 'TERMINADO', dias: [2, 28, 31, 38, 40, 45, 47, 48], tonos: { INDIGO: ['MO', 'MC'] },
    },
    // 2. En calidad: volvió de acabados, falta revisar.
    {
      orden: nuevaOrden(55, 'PL', 'sat-wig', curvaDe(T_06_16, 'INDIGO', [15, 25, 35, 35, 25, 15]), 'tela-london-azul', { INDIGO: 180 }),
      hasta: 'EN_CALIDAD', dias: [1, 27, 29, 36, 38, 44], tonos: { INDIGO: ['IN', 'FM'] },
    },
    // 3. En acabados, con garra puesta por el satélite después de tintorería.
    {
      orden: nuevaOrden(48, 'CF', 'sat-jsq', curvaDe(T_CHAQUETA, 'INDIGO', [30, 50, 50, 30]), 'tela-magnun-azul-1275', { INDIGO: 145 }, true),
      hasta: 'EN_ACABADOS', dias: [1, 26, 28, 35, 36, 40, 45], tonos: { INDIGO: ['ME', 'FB'] },
    },
    // 4. En confección y ATRASADO (salió hace más de 30 días).
    {
      orden: nuevaOrden(45, 'BC', 'sat-wa', curvaDe(T_06_16, 'INDIGO', [20, 30, 40, 40, 30, 20]), 'tela-croscros-azul', { INDIGO: 205 }),
      hasta: 'EN_CONFECCION', dias: [2],
    },
    // 5. En tintorería (con faltante y defectos en confección).
    {
      orden: nuevaOrden(40, 'WL', 'sat-wim', curvaDe(T_06_16, 'NEGRO', [20, 30, 40, 40, 30, 20]), 'tela-magnun-negra-115', { NEGRO: 216 }),
      hasta: 'EN_TINTORERIA', dias: [2, 32, 34], tonos: { NEGRO: ['NG', 'GR'] },
    },
    // 6. En confección, al día. Índigo y negro en el mismo corte.
    {
      orden: nuevaOrden(12, 'AC', 'sat-wig', {
        ...curvaDe(T_PANTALON, 'INDIGO', [10, 20, 30, 30, 20, 10, 6, 4]),
        ...curvaDe(T_PANTALON, 'NEGRO', [5, 10, 15, 15, 10, 5, 0, 0]),
      }, 'tela-croscros-azul', { INDIGO: 148, NEGRO: 68 }),
      hasta: 'EN_CONFECCION', dias: [1],
    },
    // 7. Se creó para WIM y se reasignó a JSQ (la de WIM queda anulada; su código no se reutiliza).
    {
      orden: nuevaOrden(3, 'SB', 'sat-wim', curvaDe(T_06_16, 'APT', [10, 15, 20, 20, 15, 10]), 'tela-oslo', { APT: 70 }),
      hasta: 'CORTE', dias: [], reasignarA: 'sat-jsq',
    },
    // 8. Recién cortada: aún en sede.
    {
      orden: nuevaOrden(1, 'SK', 'sat-wa', curvaDe(T_PANTALON, 'INDIGO', [20, 30, 40, 50, 40, 30, 20, 10]), 'tela-velvet-azul', { INDIGO: 240 }),
      hasta: 'CORTE', dias: [],
    },
  ]

  const avisos: string[] = []
  for (const ej of ejemplos) {
    let codigo = ej.orden.referenciaCod
    try {
      let o = await repo.crearOrdenCorte(ej.orden)
      codigo = o.codigoSatelite
      if (ej.reasignarA) {
        o = await repo.reasignarSatelite(o.id, ej.reasignarA, 'Ejemplo: el satélite no tenía cupo', POR)
        codigo = o.codigoSatelite
      }
      await avanzar(repo, o, ej)
    } catch (e) {
      avisos.push(`${codigo}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return avisos
}

async function avanzar(repo: Repo, o: OrdenCorte, ej: PasoEjemplo): Promise<void> {
  const orden = ['CORTE', 'EN_CONFECCION', 'EN_TINTORERIA', 'EN_GARRA', 'EN_ACABADOS', 'EN_CALIDAD', 'TERMINADO']
  const llega = (p: PasoEjemplo['hasta']) => orden.indexOf(ej.hasta) >= orden.indexOf(p)
  const d = [...ej.dias]
  const f = () => hace(Math.max(0, diasDesdeCorte(o) - (d.shift() ?? 0)))
  const garra = o.ruta.includes('GARRA')
  const base = {
    ordenCorteId: o.id, registradoPor: POR,
  }
  if (!llega('EN_CONFECCION')) return

  // Confección
  const envConf = lineas(o.curva)
  const fEnvConf = f()
  await repo.registrarRemision({
    ...base, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: o.sateliteId, fecha: fEnvConf,
    fechaEstimadaRegreso: sumar(fEnvConf, 30), lineas: envConf,
    insumos: [
      ...cremalleras(envConf),
      { insumo: 'Etiqueta de talla', cantidad: total(envConf) },
      { insumo: 'Instrucciones de lavado', cantidad: total(envConf) },
      { insumo: 'Garra', cantidad: total(envConf) },
    ],
  })
  if (!llega('EN_TINTORERIA')) return
  const recConf = recibo(envConf, 2, 3)
  await repo.registrarRemision({
    ...base, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: o.sateliteId, fecha: f(), lineas: recConf,
    cierraEnvio: true, observaciones: 'Faltaron 2 piezas: reclamar al taller.',
  })

  // Tintorería: aquí se decide el tono.
  // Lo que llega con defecto también sigue (se recibe marcado); lo que faltó no.
  const envTin = conTonos(
    recConf.map((l) => ({ talla: l.talla, base: l.base, cantidad: l.cantidad + (l.defecto ?? 0) })), ej.tonos ?? {},
  )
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

  let previo = recTin
  if (garra) {
    const fEnvG = f()
    await repo.registrarRemision({
      ...base, tipo: 'ENVIO', proceso: 'GARRA', terceroId: o.sateliteId, fecha: fEnvG,
      fechaEstimadaRegreso: sumar(fEnvG, 5), lineas: previo,
      insumos: [{ insumo: 'Garra', cantidad: total(previo) }],
    })
    await repo.registrarRemision({
      ...base, tipo: 'RECIBO', proceso: 'GARRA', terceroId: o.sateliteId, fecha: f(), lineas: previo, cierraEnvio: true,
    })
  }
  if (!llega('EN_ACABADOS')) return

  // Acabados
  const fEnvA = f()
  await repo.registrarRemision({
    ...base, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: 'acab-pendiente', fecha: fEnvA,
    fechaEstimadaRegreso: sumar(fEnvA, 5), lineas: previo,
  })
  if (!llega('EN_CALIDAD')) return
  const recA = recibo(previo, 0, 0)
  await repo.registrarRemision({
    ...base, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: 'acab-pendiente', fecha: f(), lineas: recA, cierraEnvio: true,
  })
  if (!llega('TERMINADO')) return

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

  // Ingreso a bodega: primera y segunda (marcada).
  const li: LineaIngreso[] = []
  for (const l of lc) {
    if (l.primera > 0) li.push({ talla: l.talla, tono: l.tono, cantidad: l.primera, calidad: 'PRIMERA' })
    if (l.segunda > 0) li.push({ talla: l.talla, tono: l.tono, cantidad: l.segunda, calidad: 'SEGUNDA' })
  }
  await repo.registrarIngreso({ ordenCorteId: o.id, fecha: f(), bodega: 'BODEGA', lineas: li, registradoPor: POR })
}

/** Cremallera 12 cm (tallas 06/08/10) o 15 cm (12 en adelante); azul si es índigo, negra si es negro. */
function cremalleras(ls: LineaRemision[]): InsumoEntregado[] {
  const m = new Map<string, InsumoEntregado>()
  for (const l of ls) {
    const insumo = ['06', '08', '10'].includes(l.talla) ? 'Cremallera 12 cm' : 'Cremallera 15 cm'
    const detalle = l.base === 'NEGRO' ? 'Negra' : 'Azul'
    const k = insumo + detalle
    const x = m.get(k) ?? { insumo, detalle, cantidad: 0 }
    x.cantidad += l.cantidad
    m.set(k, x)
  }
  return [...m.values()]
}

function total(ls: LineaRemision[]): number {
  return ls.reduce((s, l) => s + l.cantidad, 0)
}

function diasDesdeCorte(o: OrdenCorte): number {
  const ms = Date.parse(hace(0)) - Date.parse(o.fecha)
  return Math.round(ms / 86_400_000)
}

function sumar(f: Fecha, dias: number): Fecha {
  return new Date(Date.parse(f) + dias * 86_400_000).toISOString().slice(0, 10)
}
