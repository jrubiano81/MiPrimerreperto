/**
 * Reglas de materiales para tablero y reportes: reparto del saldo de insumos entre órdenes, eficiencia de corte
 * (tela estándar contra real) y costo estándar por prenda. Funciones puras.
 */
import type { EstadoLote, Maestros, MovimientoMaterial, OrdenCorte, Proceso, RolloTela, StockMaterial } from './types'
import { sumaCurva } from './motor'

// ---------- Alertas de inventario (Tablero) ----------

export interface FaltaInsumo {
  insumoId: string
  nombre: string
  unidad: string
  /** Lo que la orden aún necesita (requerido − ya entregado). */
  necesita: number
  /** Lo que alcanza para esta orden después de las anteriores. */
  alcanza: number
  falta: number
}

export interface OrdenSinInsumos {
  orden: OrdenCorte
  faltas: FaltaInsumo[]
}

/** Lo ya entregado de cada insumo a cada orden (movimientos ENTREGA_TALLER − DEVOLUCION). Llave `ordenId|insumoId`. */
function entregadoPorOrden(movimientos: MovimientoMaterial[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const mv of movimientos) {
    if (mv.material !== 'INSUMO' || !mv.ordenCorteId) continue
    if (mv.tipo !== 'ENTREGA_TALLER' && mv.tipo !== 'DEVOLUCION') continue
    const k = `${mv.ordenCorteId}|${mv.materialId}`
    // Las entregas vienen con signo negativo: lo entregado es −cantidad.
    m.set(k, (m.get(k) ?? 0) - (Number(mv.cantidad) || 0))
  }
  return m
}

/**
 * Órdenes en CORTADO cuyos insumos (ficha técnica) no alcanzan con lo que hay en bodega.
 * El saldo de cada insumo se reparte primero a las órdenes que ya están en proceso (ya salieron, tienen prioridad)
 * y luego a las cortadas, de la más antigua a la más nueva. La orden que se queda corta en algún insumo sale aquí.
 */
export function ordenesSinInsumos(
  ordenes: OrdenCorte[],
  stock: StockMaterial[],
  movimientos: MovimientoMaterial[],
  estado: (o: OrdenCorte) => EstadoLote,
): OrdenSinInsumos[] {
  const saldo = new Map<string, StockMaterial>()
  for (const s of stock) if (s.material === 'INSUMO') saldo.set(s.materialId, s)
  const entregado = entregadoPorOrden(movimientos)
  const pendiente = (o: OrdenCorte) =>
    (o.insumosRequeridos ?? [])
      .map((r) => ({ insumoId: r.insumoId, cant: Math.max(0, (Number(r.cantidad) || 0) - (entregado.get(`${o.id}|${r.insumoId}`) ?? 0)) }))
      .filter((r) => r.cant > 0)

  const queda = new Map<string, number>()
  for (const s of saldo.values()) queda.set(s.materialId, Math.max(0, s.saldo))

  const vivas = ordenes.filter((o) => !o.anulada && estado(o) !== 'ANULADO')
  // 1. Reservar lo de las órdenes que ya van en proceso.
  for (const o of vivas) {
    const est = estado(o)
    if (est === 'CORTADO' || est === 'TERMINADO') continue
    for (const p of pendiente(o)) queda.set(p.insumoId, (queda.get(p.insumoId) ?? 0) - p.cant)
  }
  // 2. Repartir a las cortadas, de la más antigua a la más nueva.
  const cortadas = vivas
    .filter((o) => estado(o) === 'CORTADO')
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero - b.numero)
  const out: OrdenSinInsumos[] = []
  for (const o of cortadas) {
    const faltas: FaltaInsumo[] = []
    for (const p of pendiente(o)) {
      const hay = Math.max(0, queda.get(p.insumoId) ?? 0)
      queda.set(p.insumoId, (queda.get(p.insumoId) ?? 0) - p.cant)
      if (hay >= p.cant) continue
      const s = saldo.get(p.insumoId)
      faltas.push({
        insumoId: p.insumoId,
        nombre: s?.nombre ?? p.insumoId,
        unidad: s?.unidad ?? 'und',
        necesita: p.cant,
        alcanza: hay,
        falta: redondear(p.cant - hay),
      })
    }
    if (faltas.length) out.push({ orden: o, faltas })
  }
  return out
}

// ---------- Eficiencia de corte (Reportes) ----------

const redondear = (v: number, dec = 2) => Math.round(v * 10 ** dec) / 10 ** dec

export interface FilaEficiencia {
  orden: OrdenCorte
  telaId?: string
  telaNombre: string
  piezas: number
  /** Metros por prenda de la referencia. null si la referencia no tiene consumo. */
  consumoM: number | null
  /** piezas × consumo. null si no hay consumo. */
  estandarM: number | null
  realM: number
  /** real − estándar (positivo = se gastó más de lo estándar). */
  difM: number | null
  /** dif / estándar × 100. */
  difPct: number | null
  /** Precio por metro usado para valorar (promedio de los rollos usados, o el de la tela). */
  precioM: number
  /** dif × precio (positivo = sobrecosto). */
  valorDif: number | null
}

export interface TotalEficiencia {
  referenciaCod: string
  ordenes: number
  piezas: number
  estandarM: number
  realM: number
  difM: number
  difPct: number | null
  valorDif: number
  /** Órdenes sin consumo estándar (no entran en estándar ni diferencia). */
  sinConsumo: number
}

/** Metros reales de tela de una orden: telaUsada o, si no, la suma de lo sacado de los rollos. 0 si no hay. */
export function telaRealM(o: OrdenCorte): number {
  if (typeof o.telaUsada === 'number' && o.telaUsada > 0) return o.telaUsada
  return (o.consumoTela ?? []).reduce((a, c) => a + (Number(c.metros) || 0), 0)
}

/** Precio por metro: promedio ponderado de los rollos usados (si traen costo); si no, el precio de la tela. */
export function precioMetroOrden(o: OrdenCorte, maestros: Maestros, rollos: RolloTela[]): number {
  let m = 0
  let v = 0
  const porId = new Map(rollos.map((r) => [r.id, r]))
  for (const c of o.consumoTela ?? []) {
    const costo = porId.get(c.rolloId)?.costoMetro
    if (typeof costo === 'number' && costo > 0 && c.metros > 0) {
      m += c.metros
      v += c.metros * costo
    }
  }
  if (m > 0) return v / m
  return maestros.telas.find((t) => t.id === o.telaId)?.precioMetro ?? 0
}

/**
 * Eficiencia de corte por orden: tela estándar (piezas × consumo de la referencia) contra tela real.
 * Solo órdenes no anuladas, en metros y con tela registrada. Filtros por fecha de la orden, referencia y tela.
 */
export function eficienciaCorte(
  ordenes: OrdenCorte[],
  maestros: Maestros,
  rollos: RolloTela[],
  filtro: { desde?: string; hasta?: string; referenciaCod?: string; telaId?: string },
): { filas: FilaEficiencia[]; porReferencia: TotalEficiencia[]; total: TotalEficiencia; enKilos: number } {
  const refs = new Map(maestros.referencias.map((r) => [r.cod, r]))
  const telas = new Map(maestros.telas.map((t) => [t.id, t]))
  const filas: FilaEficiencia[] = []
  let enKilos = 0
  for (const o of ordenes) {
    if (o.anulada || o.estado === 'ANULADO') continue
    const f = o.fecha.slice(0, 10)
    if (filtro.desde && f < filtro.desde) continue
    if (filtro.hasta && f > filtro.hasta) continue
    if (filtro.referenciaCod && o.referenciaCod !== filtro.referenciaCod) continue
    if (filtro.telaId && o.telaId !== filtro.telaId) continue
    const realM = telaRealM(o)
    if (realM <= 0) continue
    if (o.unidadTela === 'kg') { enKilos++; continue }
    const piezas = sumaCurva(o.curva)
    const consumo = refs.get(o.referenciaCod)?.consumoTelaM
    const consumoM = typeof consumo === 'number' && consumo > 0 ? consumo : null
    const estandarM = consumoM === null ? null : redondear(piezas * consumoM)
    const difM = estandarM === null ? null : redondear(realM - estandarM)
    const precioM = precioMetroOrden(o, maestros, rollos)
    filas.push({
      orden: o,
      telaId: o.telaId,
      telaNombre: (o.telaId && telas.get(o.telaId)?.nombre) || 'Sin tela',
      piezas,
      consumoM,
      estandarM,
      realM: redondear(realM),
      difM,
      difPct: difM === null || !estandarM ? null : redondear((difM / estandarM) * 100, 1),
      precioM,
      valorDif: difM === null ? null : Math.round(difM * precioM),
    })
  }
  filas.sort((a, b) => b.orden.fecha.localeCompare(a.orden.fecha) || b.orden.numero - a.orden.numero)

  const nuevo = (referenciaCod: string): TotalEficiencia => ({
    referenciaCod, ordenes: 0, piezas: 0, estandarM: 0, realM: 0, difM: 0, difPct: null, valorDif: 0, sinConsumo: 0,
  })
  const acumular = (t: TotalEficiencia, x: FilaEficiencia) => {
    t.ordenes++
    if (x.estandarM === null) { t.sinConsumo++; return }
    // Estándar, real y diferencia se suman solo con las órdenes comparables (las que tienen consumo).
    t.piezas += x.piezas
    t.estandarM += x.estandarM
    t.realM += x.realM
    t.difM += x.difM ?? 0
    t.valorDif += x.valorDif ?? 0
  }
  const cerrar = (t: TotalEficiencia): TotalEficiencia => ({
    ...t,
    estandarM: redondear(t.estandarM),
    realM: redondear(t.realM),
    difM: redondear(t.difM),
    difPct: t.estandarM > 0 ? redondear((t.difM / t.estandarM) * 100, 1) : null,
  })
  const porRef = new Map<string, TotalEficiencia>()
  const total = nuevo('')
  for (const x of filas) {
    const k = x.orden.referenciaCod
    let t = porRef.get(k)
    if (!t) porRef.set(k, (t = nuevo(k)))
    acumular(t, x)
    acumular(total, x)
  }
  const porReferencia = [...porRef.values()].map(cerrar).sort((a, b) => a.referenciaCod.localeCompare(b.referenciaCod))
  return { filas, porReferencia, total: cerrar(total), enKilos }
}

// ---------- Costo estándar por prenda (TabCostos) ----------

export interface CostoEstandar {
  tela: number
  insumos: number
  procesos: number
  /** Costo estándar de una prenda (tela + insumos + procesos). */
  porPrenda: number
  /** Lo que no se pudo valorar (sin consumo, sin precio, sin tarifa…). Vacío = completo. */
  faltan: string[]
}

/**
 * Costo estándar de UNA prenda de la orden, con lo que dice la ficha:
 * tela = consumo de la referencia × precio por metro; insumos = requeridos de la orden × costo del insumo ÷ piezas;
 * procesos = tarifa por prenda del tercero de cada proceso de la ruta (el planeado o, si no, el que de verdad la tuvo).
 * `insumosRequeridos` se usa si la orden lo trae; si no, `insumosDeFicha` (cálculo del dominio).
 */
export function costoEstandarPorPrenda(
  o: OrdenCorte,
  maestros: Maestros,
  rollos: RolloTela[],
  terceroReal: (proceso: Proceso) => string | undefined,
  insumosDeFicha?: () => { insumoId: string; cantidad: number }[],
): CostoEstandar {
  const faltan: string[] = []
  const piezas = sumaCurva(o.curva)
  const ref = maestros.referencias.find((r) => r.cod === o.referenciaCod)

  let tela = 0
  const consumo = ref?.consumoTelaM
  const precio = precioMetroOrden(o, maestros, rollos)
  if (!consumo) faltan.push('consumo de tela')
  else if (!precio) faltan.push('precio de la tela')
  else tela = consumo * precio

  let insumos = 0
  let req: { insumoId: string; cantidad: number }[] | undefined = o.insumosRequeridos
  if (!req && insumosDeFicha) {
    try { req = insumosDeFicha() } catch { req = undefined }
  }
  if (piezas > 0 && req) {
    const porId = new Map(maestros.insumos.map((i) => [i.id, i]))
    let sinCosto = false
    for (const r of req) {
      const c = porId.get(r.insumoId)?.costoUnitario
      if (!c) sinCosto = true
      else insumos += (r.cantidad * c) / piezas
    }
    if (sinCosto) faltan.push('costo de algún insumo')
  } else if (!ref?.ficha?.length) {
    faltan.push('ficha técnica')
  }

  let procesos = 0
  for (const p of o.ruta) {
    const id = (p === 'CONFECCION' ? o.sateliteId : o.tercerosPlaneados?.[p]) ?? terceroReal(p)
    const tarifa = id ? maestros.terceros.find((t) => t.id === id)?.tarifas?.[p] : undefined
    // La garra suele venir incluida en la tarifa de confección: sin tarifa no es un faltante.
    if (tarifa === undefined && p !== 'GARRA') faltan.push(`tarifa de ${p.toLowerCase()}`)
    procesos += tarifa ?? 0
  }

  const r = (v: number) => Math.round(v)
  return { tela: r(tela), insumos: r(insumos), procesos: r(procesos), porPrenda: r(tela + insumos + procesos), faltan }
}
