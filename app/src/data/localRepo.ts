import { balanceLote } from '../domain/balance'
import { validarCaja, validarCierre, validarMovimientoCaja } from '../domain/caja'
import { normalizarTelefono, saldosCartera, validarAbono, validarCliente } from '../domain/cartera'
import {
  movimientosDeConteo, nuevosCodigosBarras, skusDeIngreso, stockProducto, validarRecepcion, validarTraslado,
} from '../domain/inventario'
import { validarVenta } from '../domain/ventas'
import {
  formatearCodigoSatelite, siguienteConsecutivoSatelite, siguienteNumeroOrden, validarPrefijo,
} from '../domain/consecutivo'
import { insumosDeOrden } from '../domain/ficha'
import { siguienteCodigoRollo, validarMovimientoMaterial } from '../domain/materiales'
import {
  puedeReasignarSatelite, validarIngreso, validarInspeccion, validarOrdenCorte, validarRemision,
} from '../domain/validaciones'
import {
  BODEGAS, DIAS_ARREGLO, PROCESOS,
  type AbonoCartera, type Caja, type CierreCaja, type Cliente, type ConteoFisico, type EstadoSync, type LineaSku,
  type MovimientoCaja, type MovimientoProducto, type NuevaVenta, type NuevoAbono, type NuevoCierreCaja, type NuevoConteo,
  type NuevoMovimientoCaja, type NuevoTraslado, type SaldoCliente, type StockProducto, type Traslado, type Venta,
  type CodigoBarras, type ConsumoRollo, type ErrorValidacion, type IngresoBodega, type InspeccionCalidad, type Insumo,
  type Maestros, type MotivoRechazo, type MovimientoMaterial, type NuevaInspeccion, type NuevaOrdenCorte, type NuevaRemision,
  type NuevoIngreso, type NuevoMovimientoMaterial, type NuevoRollo, type OrdenCorte, type Referencia, type Remision,
  type RolloTela, type Sku, type Tela, type Tercero, type TipoInsumo, type Tono,
} from '../domain/types'
import { CODIGOS_CATALOGO } from './codigosCatalogo'
import { RepoError, type Repo } from './repo'
import { datosDeEjemplo, maestrosIniciales } from './seed'

/** v2 (sin bases, con inventario de materiales y códigos de barras). Los datos guardados con la v1 se ignoran. */
export const CLAVE_LOCAL = 'df-produccion-v2'

interface Estado {
  version: 2
  maestros: Maestros
  ordenes: OrdenCorte[]
  remisiones: Remision[]
  inspecciones: InspeccionCalidad[]
  ingresos: IngresoBodega[]
  rollos: RolloTela[]
  movimientos: MovimientoMaterial[]
  /** Último número de movimiento usado (no se reutiliza aunque se reemplacen consumos). */
  ultimoMovimiento: number
  codigos: CodigoBarras[]
  /** false hasta que se cargan los 1056 códigos del catálogo de Kondory (la primera vez que se piden). */
  catalogoCargado: boolean
  // v4 punto de venta (los datos guardados antes de la v4 no los traen: `leer` los completa vacíos).
  clientes: Cliente[]
  ventas: Venta[]
  abonos: AbonoCartera[]
  movimientosCaja: MovimientoCaja[]
  cierres: CierreCaja[]
  traslados: Traslado[]
  conteos: ConteoFisico[]
  /** Kardex de producto terminado: inventario inicial, ajustes de conteo y traslados. */
  movProducto: MovimientoProducto[]
}

const TIPOS_INSUMO: TipoInsumo[] = [
  'CREMALLERA', 'BOTON', 'REMACHE', 'ETIQUETA_TALLA', 'MARQUILLA', 'INSTRUCCION_LAVADO', 'GARRA', 'CARTON', 'BOLSA', 'HILO', 'OTRO',
]
const UNIDADES: Insumo['unidad'][] = ['und', 'm', 'cono', 'kg']
const r2 = (v: number) => Math.round(v * 100) / 100

const ahora = () => new Date().toISOString()
/** Hoy en hora de Colombia, 'YYYY-MM-DD'. */
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)
const uuid = () => crypto.randomUUID()
const err = (campo: string, mensaje: string): RepoError => new RepoError([{ campo, mensaje }])
const lanzarSiHay = (errores: ErrorValidacion[]) => {
  if (errores.length) throw new RepoError(errores)
}

/** La orden sin los campos que pone el sistema (para validarla o copiarla). */
function comoNueva(o: OrdenCorte): NuevaOrdenCorte {
  const c: Partial<OrdenCorte> = structuredClone(o)
  delete c.id; delete c.numero; delete c.consecutivoSatelite; delete c.codigoSatelite
  delete c.estado; delete c.anulada; delete c.creadoEn
  return c as NuevaOrdenCorte
}

function estadoInicial(): Estado {
  return {
    version: 2, maestros: maestrosIniciales(), ordenes: [], remisiones: [], inspecciones: [], ingresos: [],
    rollos: [], movimientos: [], ultimoMovimiento: 0, codigos: [], catalogoCargado: false,
    clientes: [], ventas: [], abonos: [], movimientosCaja: [], cierres: [], traslados: [], conteos: [], movProducto: [],
  }
}

/** Completa las listas que no traen los datos guardados con una versión anterior (misma clave, sin migración). */
function completar(e: Estado): Estado {
  e.clientes ??= []
  e.ventas ??= []
  e.abonos ??= []
  e.movimientosCaja ??= []
  e.cierres ??= []
  e.traslados ??= []
  e.conteos ??= []
  e.movProducto ??= []
  e.maestros.cajas ??= []
  return e
}

/** Los avisos (campo 'aviso…') no bloquean: solo se lanzan los errores de verdad. */
const soloErrores = (errores: ErrorValidacion[]) => errores.filter((x) => !x.campo.startsWith('aviso'))


const NOMBRE_MOTIVO: Record<MotivoRechazo, string> = {
  COSTURA: 'costura', MANCHA: 'mancha', TONO: 'tono', TALLA: 'talla', GARRA: 'garra', BOTON: 'botón',
  CREMALLERA: 'cremallera', OTRO: 'otro motivo',
}

/** Suma `dias` a una fecha 'YYYY-MM-DD'. */
function sumarDias(f: string, dias: number): string {
  return new Date(Date.parse(f) + dias * 86_400_000).toISOString().slice(0, 10)
}

/**
 * ENVIO de arreglo (v3) por cada destino ARREGLO de la inspección: al tercero y proceso del destino, con sus líneas
 * talla+tono, en la fecha de la inspección y con regreso estimado a DIAS_ARREGLO días.
 */
export function enviosDeArreglo(x: InspeccionCalidad): NuevaRemision[] {
  const out: NuevaRemision[] = []
  for (const d of x.destinos ?? []) {
    if (d.tipo !== 'ARREGLO') continue
    const lineas = (d.lineas ?? []).filter((l) => l.cantidad > 0).map((l) => ({ talla: l.talla, tono: l.tono, cantidad: l.cantidad }))
    if (!lineas.length) continue
    const total = lineas.reduce((t, l) => t + l.cantidad, 0)
    const motivo = d.motivo ? ` por ${NOMBRE_MOTIVO[d.motivo] ?? d.motivo}` : ''
    out.push({
      ordenCorteId: x.ordenCorteId, tipo: 'ENVIO', proceso: d.proceso, terceroId: d.terceroId, fecha: x.fecha,
      fechaEstimadaRegreso: sumarDias(x.fecha, DIAS_ARREGLO), lineas, arreglo: true, inspeccionId: x.id,
      observaciones: `Arreglo${motivo} (${total} ${total === 1 ? 'prenda' : 'prendas'}) devuelto por calidad.`,
      registradoPor: x.revisadoPor,
    })
  }
  return out
}

/** Código legible para un insumo nuevo a partir del nombre: 'Cremallera azul 18 cm' → 'CREMALLERA-AZUL-18-CM'. */
function idDeNombre(nombre: string): string {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'INSUMO'
}

/**
 * Capa de datos en el navegador (localStorage). Sirve para el piloto en un solo equipo.
 * Cada operación lee, valida con `domain`, modifica y guarda de forma síncrona: dentro de una
 * pestaña no hay carreras entre lectura y escritura del consecutivo.
 */
export class LocalRepo implements Repo {
  private oyentes = new Set<() => void>()
  /** Mientras es > 0 no se avisa a los oyentes (cargas masivas). */
  private silencio = 0

  // ---------- almacenamiento ----------

  private leer(): Estado {
    const raw = localStorage.getItem(CLAVE_LOCAL)
    if (raw) {
      try {
        const e = JSON.parse(raw) as Estado
        if (e && e.version === 2 && e.maestros) return completar(e)
      } catch {
        /* dato dañado: se vuelve a sembrar abajo */
      }
    }
    const e = estadoInicial()
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(e))
    return e
  }

  private escribir(e: Estado): void {
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(e))
    this.avisar()
  }

  /** La primera vez precarga los códigos del catálogo (sin guardar). Devuelve true si los cargó. */
  private asegurarCatalogo(e: Estado): boolean {
    if (e.catalogoCargado) return false
    const ya = new Set(e.codigos.map((c) => c.sku))
    const creado = ahora()
    for (const [sku, codigo] of CODIGOS_CATALOGO) {
      if (!ya.has(sku)) e.codigos.push({ sku, codigo, creadoEn: creado })
    }
    e.catalogoCargado = true
    return true
  }

  /** Agrega un movimiento de material con el siguiente número (sin guardar). */
  private agregarMovimiento(e: Estado, m: NuevoMovimientoMaterial): MovimientoMaterial {
    e.ultimoMovimiento = Math.max(e.ultimoMovimiento ?? 0, ...e.movimientos.map((x) => x.numero)) + 1
    const mov: MovimientoMaterial = { ...structuredClone(m), id: uuid(), numero: e.ultimoMovimiento, creadoEn: ahora() }
    e.movimientos.push(mov)
    return mov
  }

  /** Asigna códigos de barras a los SKUs que no tienen (sin guardar). Devuelve el código de cada SKU pedido. */
  private asignarCodigosEn(e: Estado, skus: Sku[]): CodigoBarras[] {
    this.asegurarCatalogo(e)
    const nuevos = nuevosCodigosBarras(skus, e.codigos, ahora())
    e.codigos.push(...nuevos)
    const porSku = new Map(e.codigos.map((c) => [c.sku, c]))
    return [...new Set(skus)].map((s) => porSku.get(s)).filter((c): c is CodigoBarras => !!c)
  }

  private avisar(): void {
    if (this.silencio > 0) return
    for (const cb of [...this.oyentes]) {
      try { cb() } catch { /* un oyente roto no tumba a los demás */ }
    }
  }

  private movimientosDe(e: Estado, ordenId: string) {
    return {
      remisiones: e.remisiones.filter((r) => r.ordenCorteId === ordenId),
      inspecciones: e.inspecciones.filter((i) => i.ordenCorteId === ordenId),
      ingresos: e.ingresos.filter((i) => i.ordenCorteId === ordenId),
    }
  }

  /** Recalcula el estado de la orden con el balance del lote (la anulada se queda anulada). */
  private refrescarEstado(e: Estado, orden: OrdenCorte): void {
    if (orden.anulada) { orden.estado = 'ANULADO'; return }
    const m = this.movimientosDe(e, orden.id)
    orden.estado = balanceLote(orden, m.remisiones, m.inspecciones, m.ingresos, hoy()).estado
  }

  private ordenViva(e: Estado, id: string): OrdenCorte {
    const o = e.ordenes.find((x) => x.id === id)
    if (!o) throw err('ordenCorteId', 'No se encontró la orden de corte.')
    if (o.anulada) throw err('ordenCorteId', `La orden ${o.codigoSatelite} está anulada: no admite cambios ni movimientos.`)
    return o
  }

  // ---------- maestros ----------

  async getMaestros(): Promise<Maestros> {
    return structuredClone(this.leer().maestros)
  }

  async guardarTercero(t: Tercero): Promise<Tercero> {
    const e = this.leer()
    const errores: ErrorValidacion[] = []
    const nombre = (t.nombre ?? '').trim()
    if (!nombre) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre.' })
    const nuevo: Tercero = { ...t, id: t.id || uuid(), nombre }
    if (nuevo.tipo === 'SATELITE') {
      nuevo.prefijo = (nuevo.prefijo ?? '').trim().toUpperCase()
      const satelites = e.maestros.terceros.filter((x) => x.tipo === 'SATELITE')
      const msg = validarPrefijo(nuevo.prefijo, satelites, nuevo.id)
      if (msg) errores.push({ campo: 'prefijo', mensaje: msg })
      const anterior = e.maestros.terceros.find((x) => x.id === nuevo.id)
      const tieneOrdenes = e.ordenes.some((o) => o.sateliteId === nuevo.id)
      if (anterior && tieneOrdenes && (anterior.prefijo ?? '') !== nuevo.prefijo) {
        errores.push({
          campo: 'prefijo',
          mensaje: `El prefijo ${anterior.prefijo} ya está en órdenes y prendas; no se puede cambiar.`,
        })
      }
    } else {
      delete nuevo.prefijo
    }
    for (const [proc, v] of Object.entries(nuevo.tarifas ?? {})) {
      if (v !== undefined && (!Number.isInteger(v) || v < 0)) {
        errores.push({ campo: `tarifas.${proc}`, mensaje: 'La tarifa debe ser un valor entero en pesos, 0 o más.' })
      }
    }
    lanzarSiHay(errores)
    const i = e.maestros.terceros.findIndex((x) => x.id === nuevo.id)
    if (i >= 0) e.maestros.terceros[i] = nuevo
    else e.maestros.terceros.push(nuevo)
    this.escribir(e)
    return structuredClone(nuevo)
  }

  async guardarReferencia(r: Referencia): Promise<Referencia> {
    const e = this.leer()
    const cod = (r.cod ?? '').trim().toUpperCase()
    const tallas = (r.tallas ?? []).map((t) => t.trim()).filter(Boolean)
    const errores: ErrorValidacion[] = []
    if (!/^[A-Z0-9]{1,4}$/.test(cod)) errores.push({ campo: 'cod', mensaje: 'El código lleva de 1 a 4 letras o números (ej. SK).' })
    if (!r.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre de la referencia.' })
    if (!tallas.length) errores.push({ campo: 'tallas', mensaje: 'La referencia necesita al menos una talla.' })
    if (new Set(tallas).size !== tallas.length) errores.push({ campo: 'tallas', mensaje: 'Hay tallas repetidas.' })
    for (const [k, v] of [['precioMayor', r.precioMayor], ['precioDetal', r.precioDetal]] as const) {
      if (!Number.isInteger(v) || v < 0) errores.push({ campo: k, mensaje: 'Los precios van en pesos enteros, 0 o más.' })
    }
    if (r.precioSegunda !== undefined && (!Number.isInteger(r.precioSegunda) || r.precioSegunda <= 0)) {
      errores.push({ campo: 'precioSegunda', mensaje: 'El precio de segunda va en pesos enteros, mayor que 0 (o déjalo vacío).' })
    }
    for (const [k, v, t] of [['consumoTelaM', r.consumoTelaM, 'El consumo de tela'], ['anchoConsumoM', r.anchoConsumoM, 'El ancho del consumo']] as const) {
      if (v !== undefined && !(Number.isFinite(v) && v > 0)) errores.push({ campo: k, mensaje: `${t} debe ser mayor que 0 (en metros).` })
    }
    const telaIds = [...new Set(r.telaIds ?? [])]
    for (const id of telaIds) {
      if (!e.maestros.telas.some((t) => t.id === id)) errores.push({ campo: 'telaIds', mensaje: 'Una de las telas sugeridas no existe.' })
    }
    const ficha = (r.ficha ?? []).map((l) => ({
      ...l,
      tallas: l.tallas?.length ? [...new Set(l.tallas)] : undefined,
      telaIds: l.telaIds?.length ? [...new Set(l.telaIds)] : undefined,
    }))
    ficha.forEach((l, i) => {
      const ins = e.maestros.insumos.find((x) => x.id === l.insumoId)
      const nombre = ins?.nombre ?? `Línea ${i + 1}`
      if (!ins) errores.push({ campo: `ficha[${i}].insumoId`, mensaje: `Ficha, línea ${i + 1}: elige un insumo que exista.` })
      if (!(Number.isFinite(l.cantidad) && l.cantidad > 0)) {
        errores.push({ campo: `ficha[${i}].cantidad`, mensaje: `Ficha, ${nombre}: la cantidad por prenda debe ser mayor que 0.` })
      }
      const malas = (l.tallas ?? []).filter((t) => !tallas.includes(t))
      if (malas.length) errores.push({ campo: `ficha[${i}].tallas`, mensaje: `Ficha, ${nombre}: la talla ${malas.join(', ')} no está en la referencia.` })
      if ((l.telaIds ?? []).some((id) => !e.maestros.telas.some((t) => t.id === id))) {
        errores.push({ campo: `ficha[${i}].telaIds`, mensaje: `Ficha, ${nombre}: una de las telas no existe.` })
      }
    })
    lanzarSiHay(errores)
    const nueva: Referencia = {
      ...r, cod, nombre: r.nombre.trim(), tallas,
      telaIds: telaIds.length ? telaIds : undefined,
      ficha,
    }
    const i = e.maestros.referencias.findIndex((x) => x.cod === cod)
    if (i >= 0) e.maestros.referencias[i] = nueva
    else e.maestros.referencias.push(nueva)
    this.escribir(e)
    return structuredClone(nueva)
  }

  async guardarTono(t: Tono): Promise<Tono> {
    const e = this.leer()
    const cod = (t.cod ?? '').trim().toUpperCase()
    const errores: ErrorValidacion[] = []
    if (!/^[A-Z0-9]{1,4}$/.test(cod)) errores.push({ campo: 'cod', mensaje: 'El código lleva de 1 a 4 letras o números (ej. NG).' })
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre del tono.' })
    if (t.costoEstimado !== undefined && (!Number.isInteger(t.costoEstimado) || t.costoEstimado < 0)) {
      errores.push({ campo: 'costoEstimado', mensaje: 'El costo va en pesos enteros, 0 o más.' })
    }
    lanzarSiHay(errores)
    const nuevo: Tono = { ...t, cod, nombre: t.nombre.trim(), activo: t.activo ?? true }
    const i = e.maestros.tonos.findIndex((x) => x.cod === cod)
    if (i >= 0) e.maestros.tonos[i] = nuevo
    else e.maestros.tonos.push(nuevo)
    this.escribir(e)
    return structuredClone(nuevo)
  }

  async guardarTela(t: Tela): Promise<Tela> {
    const e = this.leer()
    const errores: ErrorValidacion[] = []
    if (!t.nombre?.trim()) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre de la tela.' })
    if (t.anchoM !== undefined && !(t.anchoM > 0)) errores.push({ campo: 'anchoM', mensaje: 'El ancho debe ser mayor que 0.' })
    if (t.stockMinimoM !== undefined && !(Number.isFinite(t.stockMinimoM) && t.stockMinimoM >= 0)) {
      errores.push({ campo: 'stockMinimoM', mensaje: 'El stock mínimo va en metros, 0 o más.' })
    }
    if (t.precioMetro !== undefined && (!Number.isInteger(t.precioMetro) || t.precioMetro < 0)) {
      errores.push({ campo: 'precioMetro', mensaje: 'El precio va en pesos enteros, 0 o más.' })
    }
    lanzarSiHay(errores)
    const nueva: Tela = { ...t, id: t.id || uuid(), nombre: t.nombre.trim() }
    const i = e.maestros.telas.findIndex((x) => x.id === nueva.id)
    if (i >= 0) e.maestros.telas[i] = nueva
    else e.maestros.telas.push(nueva)
    this.escribir(e)
    return structuredClone(nueva)
  }

  async guardarInsumo(ins: Insumo): Promise<Insumo> {
    const e = this.leer()
    const errores: ErrorValidacion[] = []
    const nombre = (ins.nombre ?? '').trim()
    if (!nombre) errores.push({ campo: 'nombre', mensaje: 'Escribe el nombre del insumo.' })
    let id = (ins.id ?? '').trim().toUpperCase()
    if (id && !/^[A-Z0-9][A-Z0-9-]{0,23}$/.test(id)) {
      errores.push({ campo: 'id', mensaje: 'El código lleva letras, números y guiones, máximo 24 (ej. CRE-AZ-12).' })
    }
    if (!id) {
      const base = idDeNombre(nombre)
      id = base
      for (let n = 2; e.maestros.insumos.some((x) => x.id === id); n++) id = `${base}-${n}`
    }
    if (!TIPOS_INSUMO.includes(ins.tipo)) errores.push({ campo: 'tipo', mensaje: 'Elige el tipo de insumo.' })
    if (!UNIDADES.includes(ins.unidad)) errores.push({ campo: 'unidad', mensaje: 'Elige la unidad (und, m, cono o kg).' })
    if (ins.costoUnitario !== undefined && (!Number.isInteger(ins.costoUnitario) || ins.costoUnitario < 0)) {
      errores.push({ campo: 'costoUnitario', mensaje: 'El costo va en pesos enteros, 0 o más.' })
    }
    if (ins.stockMinimo !== undefined && !(Number.isFinite(ins.stockMinimo) && ins.stockMinimo >= 0)) {
      errores.push({ campo: 'stockMinimo', mensaje: 'El stock mínimo debe ser 0 o más.' })
    }
    if (ins.largoCm !== undefined && !(Number.isFinite(ins.largoCm) && ins.largoCm > 0)) {
      errores.push({ campo: 'largoCm', mensaje: 'El largo debe ser mayor que 0 (en cm).' })
    }
    if (ins.seEntregaEn !== undefined && !PROCESOS.includes(ins.seEntregaEn)) {
      errores.push({ campo: 'seEntregaEn', mensaje: 'Elige a qué proceso se entrega el insumo.' })
    }
    lanzarSiHay(errores)
    const nuevo: Insumo = { ...ins, id, nombre }
    const i = e.maestros.insumos.findIndex((x) => x.id === id)
    if (i >= 0) e.maestros.insumos[i] = nuevo
    else e.maestros.insumos.push(nuevo)
    this.escribir(e)
    return structuredClone(nuevo)
  }

  // ---------- órdenes de corte ----------

  /** Crea la orden dentro de un estado ya leído (sin guardar). */
  private crearEn(e: Estado, input: NuevaOrdenCorte): OrdenCorte {
    lanzarSiHay(validarOrdenCorte(input, e.maestros))
    if (!input.creadoPor?.trim()) throw err('creadoPor', 'Escribe tu nombre antes de crear la orden.')
    const sat = e.maestros.terceros.find((t) => t.id === input.sateliteId)
    if (!sat || sat.tipo !== 'SATELITE' || !sat.prefijo) throw err('sateliteId', 'Elige un satélite con prefijo.')
    const consecutivo = siguienteConsecutivoSatelite(e.ordenes, sat.id)
    const codigo = formatearCodigoSatelite(sat.prefijo, consecutivo)
    if (e.ordenes.some((o) => o.codigoSatelite === codigo)) {
      throw err('codigoSatelite', `El código ${codigo} ya existe. Revisa el prefijo del satélite.`)
    }
    const ref = e.maestros.referencias.find((r) => r.cod === input.referenciaCod)
    const orden: OrdenCorte = {
      ...structuredClone(input),
      insumosRequeridos: input.insumosRequeridos
        ? structuredClone(input.insumosRequeridos)
        : ref ? insumosDeOrden(ref, input.curva, input.telaId, e.maestros) : [],
      id: uuid(),
      numero: siguienteNumeroOrden(e.ordenes),
      consecutivoSatelite: consecutivo,
      codigoSatelite: codigo,
      estado: 'CORTADO',
      creadoEn: ahora(),
    }
    e.ordenes.push(orden)
    // Si la orden nace con la tela ya anotada por rollos, se descuenta del kardex (igual que en la nube).
    for (const c of orden.consumoTela ?? []) {
      const rollo = e.rollos.find((r) => r.id === c.rolloId)
      if (!rollo) throw err('consumoTela', 'Uno de los rollos de la tela usada no existe.')
      const tela = e.maestros.telas.find((t) => t.id === rollo.telaId)
      this.agregarMovimiento(e, {
        fecha: orden.fechaCorte ?? orden.fecha, tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: rollo.telaId,
        rolloId: rollo.id, cantidad: -r2(c.metros), costoUnitario: rollo.costoMetro ?? tela?.precioMetro,
        ordenCorteId: orden.id, documento: orden.codigoSatelite, registradoPor: orden.creadoPor,
      })
    }
    return orden
  }

  async crearOrdenCorte(input: NuevaOrdenCorte): Promise<OrdenCorte> {
    const e = this.leer()
    const orden = this.crearEn(e, input)
    this.escribir(e)
    return structuredClone(orden)
  }

  async actualizarOrdenCorte(
    id: string,
    cambios: Parameters<Repo['actualizarOrdenCorte']>[1],
  ): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, id)
    const m = this.movimientosDe(e, id)
    const permitidos = [
      'coleccion', 'mercado', 'descripcion', 'telaId', 'telaUsada', 'unidadTela', 'trazo', 'fechaCorte', 'ruta',
      'tercerosPlaneados', 'cortadoPor', 'revisadoPor', 'observaciones',
    ] as const
    const limpio: Partial<OrdenCorte> = {}
    for (const k of permitidos) if (k in cambios) (limpio as Record<string, unknown>)[k] = structuredClone(cambios[k])
    const nueva: OrdenCorte = { ...o, ...limpio }
    if (limpio.ruta) {
      const usados = new Set(m.remisiones.map((r) => r.proceso))
      const quitados = [...usados].filter((p) => !nueva.ruta.includes(p))
      if (quitados.length) throw err('ruta', `No puedes quitar de la ruta un proceso que ya tiene movimientos (${quitados.join(', ')}).`)
    }
    lanzarSiHay(validarOrdenCorte(comoNueva(nueva), e.maestros))
    if ('telaId' in limpio && limpio.telaId !== o.telaId) {
      // Con otra tela cambian los insumos (ej. cremallera azul ↔ negra).
      const ref = e.maestros.referencias.find((r) => r.cod === nueva.referenciaCod)
      if (ref) nueva.insumosRequeridos = insumosDeOrden(ref, nueva.curva, nueva.telaId, e.maestros)
    }
    const i = e.ordenes.findIndex((x) => x.id === id)
    e.ordenes[i] = nueva
    this.refrescarEstado(e, nueva)
    this.escribir(e)
    return structuredClone(nueva)
  }

  async registrarConsumoCorte(ordenCorteId: string, consumos: ConsumoRollo[], por: string): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, ordenCorteId)
    const errores: ErrorValidacion[] = []
    if (!por?.trim()) errores.push({ campo: 'por', mensaje: 'Escribe quién registra la tela usada.' })
    const vistos = new Set<string>()
    const telas = new Set<string>()
    consumos.forEach((c, i) => {
      const rollo = e.rollos.find((r) => r.id === c.rolloId)
      if (!rollo) { errores.push({ campo: `consumos[${i}].rolloId`, mensaje: 'Uno de los rollos no existe.' }); return }
      if (vistos.has(rollo.id)) errores.push({ campo: `consumos[${i}].rolloId`, mensaje: `El rollo ${rollo.codigo} está repetido.` })
      vistos.add(rollo.id)
      telas.add(rollo.telaId)
      if (!(Number.isFinite(c.metros) && c.metros > 0)) {
        errores.push({ campo: `consumos[${i}].metros`, mensaje: `Rollo ${rollo.codigo}: los metros deben ser mayores que 0.` })
      }
      if (o.telaId && rollo.telaId !== o.telaId) {
        const t = e.maestros.telas.find((x) => x.id === o.telaId)?.nombre ?? 'la de la orden'
        errores.push({ campo: `consumos[${i}].rolloId`, mensaje: `El rollo ${rollo.codigo} no es de la tela de la orden (${t}).` })
      }
    })
    if (!o.telaId && telas.size > 1) errores.push({ campo: 'consumos', mensaje: 'Los rollos deben ser todos de la misma tela.' })
    lanzarSiHay(errores)

    // Reemplaza los consumos anteriores de esta orden.
    e.movimientos = e.movimientos.filter((m) => !(m.tipo === 'CONSUMO_CORTE' && m.ordenCorteId === o.id))
    const limpios = consumos.map((c) => ({ rolloId: c.rolloId, metros: r2(c.metros) }))
    for (const c of limpios) {
      const rollo = e.rollos.find((r) => r.id === c.rolloId)!
      const tela = e.maestros.telas.find((t) => t.id === rollo.telaId)
      this.agregarMovimiento(e, {
        fecha: o.fechaCorte ?? o.fecha, tipo: 'CONSUMO_CORTE', material: 'TELA', materialId: rollo.telaId,
        rolloId: rollo.id, cantidad: -c.metros, costoUnitario: rollo.costoMetro ?? tela?.precioMetro,
        ordenCorteId: o.id, documento: o.codigoSatelite, registradoPor: por.trim(),
      })
    }
    if (limpios.length) {
      o.consumoTela = limpios
      o.telaUsada = r2(limpios.reduce((a, c) => a + c.metros, 0))
      o.unidadTela = 'm'
      if (!o.telaId) {
        o.telaId = e.rollos.find((r) => r.id === limpios[0].rolloId)!.telaId
        const ref = e.maestros.referencias.find((r) => r.cod === o.referenciaCod)
        if (ref) o.insumosRequeridos = insumosDeOrden(ref, o.curva, o.telaId, e.maestros)
      }
    } else {
      delete o.consumoTela
    }
    this.escribir(e)
    return structuredClone(o)
  }

  async anularOrdenCorte(id: string, motivo: string, por: string): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, id)
    if (!motivo?.trim()) throw err('motivo', 'Escribe el motivo de la anulación.')
    if (!por?.trim()) throw err('por', 'Escribe quién anula la orden.')
    if (e.remisiones.some((r) => r.ordenCorteId === id)) {
      throw err('ordenCorteId', `La orden ${o.codigoSatelite} ya tiene movimientos (envíos o recibos): no se puede anular.`)
    }
    o.anulada = { fecha: ahora(), motivo: motivo.trim(), por: por.trim() }
    o.estado = 'ANULADO'
    this.escribir(e)
    return structuredClone(o)
  }

  async reasignarSatelite(id: string, nuevoSateliteId: string, motivo: string, por: string): Promise<OrdenCorte> {
    const e = this.leer()
    const o = this.ordenViva(e, id)
    if (!motivo?.trim()) throw err('motivo', 'Escribe el motivo del cambio de satélite.')
    if (!por?.trim()) throw err('por', 'Escribe quién hace el cambio.')
    if (nuevoSateliteId === o.sateliteId) throw err('sateliteId', 'Elige un satélite distinto al actual.')
    if (!puedeReasignarSatelite(o, this.movimientosDe(e, id).remisiones)) {
      throw err('sateliteId', `La orden ${o.codigoSatelite} ya salió a confección: no se puede cambiar de satélite.`)
    }
    const base = comoNueva(o)
    // La tela gastada pasa a la orden nueva: se quitan los consumos de la vieja y crearEn los vuelve a crear.
    e.movimientos = e.movimientos.filter((m) => !(m.tipo === 'CONSUMO_CORTE' && m.ordenCorteId === o.id))
    const tp = { ...(base.tercerosPlaneados ?? {}) }
    if (tp.GARRA === o.sateliteId) tp.GARRA = nuevoSateliteId
    const copia = this.crearEn(e, {
      ...base,
      sateliteId: nuevoSateliteId,
      reemplazaAId: o.id,
      tercerosPlaneados: tp,
      creadoPor: por.trim(),
      observaciones: [base.observaciones, `Reasignada desde ${o.codigoSatelite}: ${motivo.trim()}`].filter(Boolean).join('\n'),
    })
    o.anulada = { fecha: ahora(), motivo: motivo.trim(), por: por.trim(), reemplazadaPorId: copia.id }
    o.estado = 'ANULADO'
    this.escribir(e)
    return structuredClone(copia)
  }

  async listarOrdenesCorte(filtro?: { sateliteId?: string; desde?: string; hasta?: string; incluirAnuladas?: boolean }): Promise<OrdenCorte[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().ordenes
        .filter((o) => (f.incluirAnuladas ? true : !o.anulada))
        .filter((o) => !f.sateliteId || o.sateliteId === f.sateliteId)
        .filter((o) => !f.desde || o.fecha >= f.desde)
        .filter((o) => !f.hasta || o.fecha <= f.hasta)
        .sort((a, b) => b.numero - a.numero),
    )
  }

  async getOrdenCorte(id: string): Promise<OrdenCorte | null> {
    const o = this.leer().ordenes.find((x) => x.id === id)
    return o ? structuredClone(o) : null
  }

  async buscarPorCodigo(codigoSatelite: string): Promise<OrdenCorte | null> {
    const c = codigoSatelite.trim().toUpperCase()
    const o = this.leer().ordenes.find((x) => x.codigoSatelite.toUpperCase() === c)
    return o ? structuredClone(o) : null
  }

  // ---------- movimientos ----------

  async registrarRemision(input: NuevaRemision): Promise<Remision> {
    const e = this.leer()
    const o = this.ordenViva(e, input.ordenCorteId)
    if (!input.registradoPor?.trim()) throw err('registradoPor', 'Escribe quién registra.')
    const m = this.movimientosDe(e, o.id)
    lanzarSiHay(validarRemision(input, o, m.remisiones, e.maestros, m.inspecciones))
    const conId = input.tipo === 'ENVIO' ? (input.insumos ?? []).filter((x) => x.insumoId && x.cantidad > 0) : []
    lanzarSiHay(conId.filter((x) => !e.maestros.insumos.some((i) => i.id === x.insumoId))
      .map((x) => ({ campo: 'insumos', mensaje: `El insumo ${x.insumo} no existe en el inventario.` })))
    const numero = e.remisiones.reduce((mx, r) => Math.max(mx, r.numero), 0) + 1
    const r: Remision = { ...structuredClone(input), id: uuid(), numero, creadoEn: ahora() }
    e.remisiones.push(r)
    for (const x of conId) {
      const ins = e.maestros.insumos.find((i) => i.id === x.insumoId)
      this.agregarMovimiento(e, {
        fecha: r.fecha, tipo: 'ENTREGA_TALLER', material: 'INSUMO', materialId: x.insumoId!, cantidad: -x.cantidad,
        costoUnitario: ins?.costoUnitario, ordenCorteId: o.id, remisionId: r.id, terceroId: r.terceroId,
        documento: `Remisión ${numero}`, registradoPor: r.registradoPor,
      })
    }
    this.refrescarEstado(e, o)
    this.escribir(e)
    return structuredClone(r)
  }

  async listarRemisiones(filtro?: { ordenCorteId?: string; terceroId?: string }): Promise<Remision[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().remisiones
        .filter((r) => !f.ordenCorteId || r.ordenCorteId === f.ordenCorteId)
        .filter((r) => !f.terceroId || r.terceroId === f.terceroId)
        .sort((a, b) => a.numero - b.numero),
    )
  }

  async registrarInspeccion(input: NuevaInspeccion): Promise<InspeccionCalidad> {
    const e = this.leer()
    const o = this.ordenViva(e, input.ordenCorteId)
    if (!input.revisadoPor?.trim()) throw err('revisadoPor', 'Escribe quién revisó.')
    const m = this.movimientosDe(e, o.id)
    lanzarSiHay(validarInspeccion(input, o, m.remisiones, m.inspecciones, e.maestros))
    const x: InspeccionCalidad = { ...structuredClone(input), id: uuid(), creadoEn: ahora() }

    // Remisiones de arreglo: un ENVIO por destino ARREGLO, validado contra el lote con la inspección ya incluida.
    // Todo se arma sobre copias: si una falla no se guarda nada (ni la inspección ni las otras remisiones).
    const inspecciones = [...m.inspecciones, x]
    const remisiones = [...m.remisiones]
    let numero = e.remisiones.reduce((mx, r) => Math.max(mx, r.numero), 0)
    const nuevas: Remision[] = []
    for (const envio of enviosDeArreglo(x)) {
      lanzarSiHay(validarRemision(envio, o, remisiones, e.maestros, inspecciones))
      const r: Remision = { ...envio, id: uuid(), numero: ++numero, creadoEn: ahora() }
      remisiones.push(r)
      nuevas.push(r)
    }

    e.inspecciones.push(x)
    e.remisiones.push(...nuevas)
    this.refrescarEstado(e, o)
    this.escribir(e)
    return structuredClone(x)
  }

  async listarInspecciones(filtro?: { ordenCorteId?: string }): Promise<InspeccionCalidad[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().inspecciones
        .filter((i) => !f.ordenCorteId || i.ordenCorteId === f.ordenCorteId)
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn)),
    )
  }

  async registrarIngreso(input: NuevoIngreso): Promise<IngresoBodega> {
    const e = this.leer()
    const o = this.ordenViva(e, input.ordenCorteId)
    if (!input.registradoPor?.trim()) throw err('registradoPor', 'Escribe quién registra.')
    const m = this.movimientosDe(e, o.id)
    lanzarSiHay(validarIngreso(input, o, m.inspecciones, m.ingresos))
    const x: IngresoBodega = { ...structuredClone(input), id: uuid(), creadoEn: ahora() }
    e.ingresos.push(x)
    this.asignarCodigosEn(e, skusDeIngreso(x, o, e.maestros))
    this.refrescarEstado(e, o)
    this.escribir(e)
    return structuredClone(x)
  }

  async listarIngresos(filtro?: { ordenCorteId?: string }): Promise<IngresoBodega[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().ingresos
        .filter((i) => !f.ordenCorteId || i.ordenCorteId === f.ordenCorteId)
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn)),
    )
  }

  // ---------- inventario de telas e insumos ----------

  async registrarRollos(rollos: NuevoRollo[]): Promise<RolloTela[]> {
    const e = this.leer()
    const errores: ErrorValidacion[] = []
    if (!rollos.length) errores.push({ campo: 'rollos', mensaje: 'Agrega al menos un rollo.' })
    rollos.forEach((r, i) => {
      const n = rollos.length > 1 ? `Rollo ${i + 1}: ` : ''
      const tela = e.maestros.telas.find((t) => t.id === r.telaId)
      if (!tela) errores.push({ campo: `rollos[${i}].telaId`, mensaje: `${n}elige una tela que exista.` })
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.fechaEntrada ?? '')) errores.push({ campo: `rollos[${i}].fechaEntrada`, mensaje: `${n}la fecha de entrada no es válida.` })
      if (!(Number.isFinite(r.metros) && r.metros > 0)) errores.push({ campo: `rollos[${i}].metros`, mensaje: `${n}los metros deben ser mayores que 0.` })
      if (!(Number.isFinite(r.anchoM) && r.anchoM > 0.5 && r.anchoM < 3.5)) {
        errores.push({ campo: `rollos[${i}].anchoM`, mensaje: `${n}el ancho medido va en metros (ej. 1,48).` })
      }
      if (r.costoMetro !== undefined && (!Number.isInteger(r.costoMetro) || r.costoMetro < 0)) {
        errores.push({ campo: `rollos[${i}].costoMetro`, mensaje: `${n}el costo por metro va en pesos enteros, 0 o más.` })
      }
      if (!r.registradoPor?.trim()) errores.push({ campo: `rollos[${i}].registradoPor`, mensaje: 'Escribe quién registra la entrada.' })
    })
    lanzarSiHay(errores.filter((x, i) => errores.findIndex((y) => y.mensaje === x.mensaje) === i))
    const creados: RolloTela[] = []
    for (const r of rollos) {
      const tela = e.maestros.telas.find((t) => t.id === r.telaId)
      const rollo: RolloTela = {
        ...structuredClone(r), metros: r2(r.metros), anchoM: r2(r.anchoM),
        id: uuid(), codigo: siguienteCodigoRollo(e.rollos), creadoEn: ahora(),
      }
      e.rollos.push(rollo)
      creados.push(rollo)
      this.agregarMovimiento(e, {
        fecha: rollo.fechaEntrada, tipo: 'ENTRADA', material: 'TELA', materialId: rollo.telaId, rolloId: rollo.id,
        cantidad: rollo.metros, costoUnitario: rollo.costoMetro ?? tela?.precioMetro, documento: rollo.factura,
        observaciones: rollo.partida ? `Partida ${rollo.partida}` : undefined, registradoPor: rollo.registradoPor,
      })
    }
    this.escribir(e)
    return structuredClone(creados)
  }

  async listarRollos(filtro?: { telaId?: string }): Promise<RolloTela[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().rollos
        .filter((r) => !f.telaId || r.telaId === f.telaId)
        .sort((a, b) => a.codigo.length - b.codigo.length || a.codigo.localeCompare(b.codigo)),
    )
  }

  async registrarMovimientoMaterial(input: NuevoMovimientoMaterial): Promise<MovimientoMaterial> {
    const e = this.leer()
    if (input.tipo === 'CONSUMO_CORTE' || input.tipo === 'ENTREGA_TALLER') {
      throw err('tipo', 'Los consumos de corte y las entregas a taller los registra el sistema desde la orden y la remisión.')
    }
    if (!input.registradoPor?.trim()) throw err('registradoPor', 'Escribe quién registra.')
    lanzarSiHay(validarMovimientoMaterial(input, e.maestros, e.rollos))
    const mov = this.agregarMovimiento(e, input)
    this.escribir(e)
    return structuredClone(mov)
  }

  async listarMovimientosMaterial(filtro?: { materialId?: string; ordenCorteId?: string }): Promise<MovimientoMaterial[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().movimientos
        .filter((m) => !f.materialId || m.materialId === f.materialId)
        .filter((m) => !f.ordenCorteId || m.ordenCorteId === f.ordenCorteId)
        .sort((a, b) => a.numero - b.numero),
    )
  }

  // ---------- códigos de barras ----------

  async listarCodigosBarras(): Promise<CodigoBarras[]> {
    const e = this.leer()
    // Guarda sin avisar: precargar el catálogo no cambia nada que se vea (y evita recargas en cadena).
    if (this.asegurarCatalogo(e)) localStorage.setItem(CLAVE_LOCAL, JSON.stringify(e))
    return structuredClone(e.codigos)
  }

  async asignarCodigosBarras(skus: Sku[]): Promise<CodigoBarras[]> {
    const e = this.leer()
    const antes = e.codigos.length
    const res = this.asignarCodigosEn(e, skus)
    if (e.codigos.length !== antes) this.escribir(e)
    return structuredClone(res)
  }

  // ---------- punto de venta (v4) ----------

  /** Saldo de cartera actual (sin documentos nuevos) de un cliente, si tiene crédito o deuda. */
  private saldoDe(e: Estado, cliente?: Cliente): SaldoCliente | undefined {
    if (!cliente) return undefined
    return saldosCartera([cliente], e.ventas, e.abonos, hoy()).find((x) => x.clienteId === cliente.id)
  }

  /** Stock de producto terminado por SKU y sitio con ingresos, ventas y kardex de producto. */
  private stockDe(e: Estado): StockProducto[] {
    this.asegurarCatalogo(e)
    return stockProducto(e.ingresos, e.ordenes, e.maestros, e.codigos, e.ventas, e.movProducto)
  }

  private agregarMovProducto(e: Estado, m: Omit<MovimientoProducto, 'id' | 'creadoEn'>): void {
    e.movProducto.push({ ...structuredClone(m), id: uuid(), creadoEn: ahora() })
  }

  async guardarCaja(c: Caja): Promise<Caja> {
    const e = this.leer()
    const cajas = e.maestros.cajas ?? []
    const nueva: Caja = {
      ...c, prefijo: (c.prefijo ?? '').trim().toUpperCase(), nombre: (c.nombre ?? '').trim(), activo: c.activo ?? true,
    }
    const anterior = cajas.find((x) => x.prefijo === nueva.prefijo)
    const errores = soloErrores(validarCaja(nueva, cajas.filter((x) => x.prefijo !== nueva.prefijo)))
    if (anterior && anterior.bodega !== nueva.bodega && e.ventas.some((v) => v.cajaPrefijo === nueva.prefijo && !v.anulada)) {
      errores.push({ campo: 'bodega', mensaje: `La caja ${nueva.prefijo} ya tiene ventas en su sitio: crea otra caja para el sitio nuevo.` })
    }
    lanzarSiHay(errores)
    const i = cajas.findIndex((x) => x.prefijo === nueva.prefijo)
    if (i >= 0) cajas[i] = nueva
    else cajas.push(nueva)
    e.maestros.cajas = cajas
    this.escribir(e)
    return structuredClone(nueva)
  }

  async listarClientes(): Promise<Cliente[]> {
    return structuredClone([...this.leer().clientes].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
  }

  async guardarCliente(c: Cliente): Promise<Cliente> {
    const e = this.leer()
    const anterior = c.id ? e.clientes.find((x) => x.id === c.id) : undefined
    const nuevo: Cliente = {
      ...structuredClone(c), id: c.id || uuid(), nombre: (c.nombre ?? '').trim(), activo: c.activo ?? true,
      creadoEn: anterior?.creadoEn ?? c.creadoEn ?? ahora(),
    }
    const tel = (c.telefono ?? '').trim()
    // Se guarda con 57 adelante; si no es válido se deja como vino y validarCliente lo rechaza.
    if (tel) nuevo.telefono = normalizarTelefono(tel) ?? tel
    else delete nuevo.telefono
    lanzarSiHay(soloErrores(validarCliente(nuevo, e.clientes.filter((x) => x.id !== nuevo.id))))
    const i = e.clientes.findIndex((x) => x.id === nuevo.id)
    if (i >= 0) e.clientes[i] = nuevo
    else e.clientes.push(nuevo)
    this.escribir(e)
    return structuredClone(nuevo)
  }

  async registrarVenta(v: NuevaVenta): Promise<Venta> {
    const e = this.leer()
    const ya = v.id ? e.ventas.find((x) => x.id === v.id) : undefined
    if (ya) return structuredClone(ya)
    if (!v.id) throw err('id', 'La venta no trae id: vuelve a intentarlo desde la caja.')
    if (e.ventas.some((x) => x.codigo === v.codigo)) {
      throw err('codigo', `Ya existe otra venta con el código ${v.codigo}. Revisa el contador de la caja ${v.cajaPrefijo}.`)
    }
    const cliente = v.clienteId ? e.clientes.find((x) => x.id === v.clienteId) : undefined
    if (v.clienteId && !cliente) throw err('clienteId', 'El cliente de la venta no existe.')
    lanzarSiHay(soloErrores(validarVenta(v, e.maestros, cliente, this.saldoDe(e, cliente))))
    const venta: Venta = { ...structuredClone(v), sincronizadoEn: ahora() }
    e.ventas.push(venta)
    this.escribir(e)
    return structuredClone(venta)
  }

  async anularVenta(id: string, motivo: string, por: string): Promise<Venta> {
    const e = this.leer()
    const v = e.ventas.find((x) => x.id === id)
    if (!v) throw err('id', 'No se encontró la venta.')
    if (v.anulada) throw err('id', `La venta ${v.codigo} ya está anulada.`)
    if (!motivo?.trim()) throw err('motivo', 'Escribe el motivo de la anulación.')
    if (!por?.trim()) throw err('por', 'Escribe quién anula la venta.')
    v.anulada = { fecha: ahora(), motivo: motivo.trim(), por: por.trim() }
    this.escribir(e)
    return structuredClone(v)
  }

  async listarVentas(filtro?: { desde?: string; hasta?: string; bodega?: string; cajaPrefijo?: string; clienteId?: string }): Promise<Venta[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().ventas
        .filter((v) => !f.desde || v.fecha >= f.desde)
        .filter((v) => !f.hasta || v.fecha <= f.hasta)
        .filter((v) => !f.bodega || v.bodega === f.bodega)
        .filter((v) => !f.cajaPrefijo || v.cajaPrefijo === f.cajaPrefijo)
        .filter((v) => !f.clienteId || v.clienteId === f.clienteId)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn) || b.codigo.localeCompare(a.codigo)),
    )
  }

  async registrarAbono(a: NuevoAbono): Promise<AbonoCartera> {
    const e = this.leer()
    const ya = a.id ? e.abonos.find((x) => x.id === a.id) : undefined
    if (ya) return structuredClone(ya)
    if (!a.id) throw err('id', 'El abono no trae id: vuelve a intentarlo.')
    const cliente = e.clientes.find((x) => x.id === a.clienteId)
    const errores = soloErrores(validarAbono(a, e.clientes, this.saldoDe(e, cliente)))
    if (a.cajaPrefijo && !(e.maestros.cajas ?? []).some((c) => c.prefijo === a.cajaPrefijo)) {
      errores.push({ campo: 'cajaPrefijo', mensaje: `La caja ${a.cajaPrefijo} no existe.` })
    }
    lanzarSiHay(errores)
    const abono: AbonoCartera = { ...structuredClone(a), sincronizadoEn: ahora() }
    e.abonos.push(abono)
    this.escribir(e)
    return structuredClone(abono)
  }

  async listarAbonos(filtro?: { clienteId?: string }): Promise<AbonoCartera[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().abonos
        .filter((a) => !f.clienteId || a.clienteId === f.clienteId)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn)),
    )
  }

  async registrarMovimientoCaja(m: NuevoMovimientoCaja): Promise<MovimientoCaja> {
    const e = this.leer()
    const ya = m.id ? e.movimientosCaja.find((x) => x.id === m.id) : undefined
    if (ya) return structuredClone(ya)
    if (!m.id) throw err('id', 'El movimiento no trae id: vuelve a intentarlo.')
    lanzarSiHay(soloErrores(validarMovimientoCaja(m, e.maestros.cajas ?? [], e.movimientosCaja)))
    const mov: MovimientoCaja = { ...structuredClone(m), sincronizadoEn: ahora() }
    e.movimientosCaja.push(mov)
    this.escribir(e)
    return structuredClone(mov)
  }

  async listarMovimientosCaja(filtro?: { cajaPrefijo?: string; desde?: string; hasta?: string }): Promise<MovimientoCaja[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().movimientosCaja
        .filter((m) => !f.cajaPrefijo || m.cajaPrefijo === f.cajaPrefijo)
        .filter((m) => !f.desde || m.fecha >= f.desde)
        .filter((m) => !f.hasta || m.fecha <= f.hasta)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn)),
    )
  }

  async registrarCierreCaja(c: NuevoCierreCaja): Promise<CierreCaja> {
    const e = this.leer()
    const ya = c.id ? e.cierres.find((x) => x.id === c.id) : undefined
    if (ya) return structuredClone(ya)
    if (!c.id) throw err('id', 'El cierre no trae id: vuelve a intentarlo.')
    if (e.cierres.some((x) => x.cajaPrefijo === c.cajaPrefijo && x.fecha === c.fecha)) {
      throw err('fecha', `La caja ${c.cajaPrefijo} ya se cerró el ${c.fecha}: una caja se cierra una sola vez por día.`)
    }
    lanzarSiHay(soloErrores(validarCierre(c, e.maestros.cajas ?? [], e.cierres)))
    const cierre: CierreCaja = { ...structuredClone(c), sincronizadoEn: ahora() }
    e.cierres.push(cierre)
    this.escribir(e)
    return structuredClone(cierre)
  }

  async listarCierresCaja(filtro?: { cajaPrefijo?: string; desde?: string; hasta?: string }): Promise<CierreCaja[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().cierres
        .filter((c) => !f.cajaPrefijo || c.cajaPrefijo === f.cajaPrefijo)
        .filter((c) => !f.desde || c.fecha >= f.desde)
        .filter((c) => !f.hasta || c.fecha <= f.hasta)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.cajaPrefijo.localeCompare(b.cajaPrefijo)),
    )
  }

  async crearTraslado(t: NuevoTraslado): Promise<Traslado> {
    const e = this.leer()
    const ya = t.id ? e.traslados.find((x) => x.id === t.id) : undefined
    if (ya) return structuredClone(ya)
    if (!t.id) throw err('id', 'El traslado no trae id: vuelve a intentarlo.')
    if (e.traslados.some((x) => x.codigo === t.codigo)) {
      throw err('codigo', `Ya existe otro traslado con el código ${t.codigo}. Revisa el contador de la caja ${t.cajaPrefijo}.`)
    }
    lanzarSiHay(soloErrores(validarTraslado(t, e.maestros, this.stockDe(e))))
    const traslado: Traslado = { ...structuredClone(t), estado: 'EN_CAMINO', sincronizadoEn: ahora() }
    e.traslados.push(traslado)
    for (const l of traslado.lineas) {
      if (!(l.cantidad > 0)) continue
      this.agregarMovProducto(e, {
        sku: l.sku, referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono, calidad: l.calidad,
        cantidad: -l.cantidad, fecha: traslado.fecha, tipo: 'TRASLADO_SALIDA', bodega: traslado.origen,
        trasladoId: traslado.id, registradoPor: traslado.enviadoPor,
      })
    }
    this.escribir(e)
    return structuredClone(traslado)
  }

  async recibirTraslado(id: string, recibido: LineaSku[], por: string): Promise<Traslado> {
    const e = this.leer()
    const t = e.traslados.find((x) => x.id === id)
    if (!t) throw err('id', 'No se encontró el traslado.')
    if (t.estado === 'RECIBIDO') throw err('estado', `El traslado ${t.codigo} ya se recibió: no se puede recibir dos veces.`)
    const errores = soloErrores(validarRecepcion(t, recibido))
    if (!por?.trim()) errores.push({ campo: 'por', mensaje: 'Escribe quién recibe el traslado.' })
    lanzarSiHay(errores)
    const llegaron = structuredClone(recibido).filter((l) => l.cantidad > 0)
    t.estado = 'RECIBIDO'
    t.recibido = llegaron
    t.recibidoPor = por.trim()
    t.recibidoEn = ahora()
    t.sincronizadoEn = ahora()
    for (const l of llegaron) {
      this.agregarMovProducto(e, {
        sku: l.sku, referenciaCod: l.referenciaCod, talla: l.talla, tono: l.tono, calidad: l.calidad,
        cantidad: l.cantidad, fecha: hoy(), tipo: 'TRASLADO_ENTRADA', bodega: t.destino, trasladoId: t.id,
        registradoPor: t.recibidoPor,
      })
    }
    this.escribir(e)
    return structuredClone(t)
  }

  async listarTraslados(filtro?: { bodega?: string; estado?: Traslado['estado'] }): Promise<Traslado[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().traslados
        .filter((t) => !f.bodega || t.origen === f.bodega || t.destino === f.bodega)
        .filter((t) => !f.estado || t.estado === f.estado)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn)),
    )
  }

  async registrarConteo(c: NuevoConteo): Promise<ConteoFisico> {
    const e = this.leer()
    const ya = c.id ? e.conteos.find((x) => x.id === c.id) : undefined
    if (ya) return structuredClone(ya)
    const errores: ErrorValidacion[] = []
    if (!c.id) errores.push({ campo: 'id', mensaje: 'El conteo no trae id: vuelve a intentarlo.' })
    if (!BODEGAS.some((b) => b.id === c.bodega)) errores.push({ campo: 'bodega', mensaje: 'Elige el sitio que se contó.' })
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha ?? '')) errores.push({ campo: 'fecha', mensaje: 'La fecha del conteo no es válida.' })
    if (!c.registradoPor?.trim()) errores.push({ campo: 'registradoPor', mensaje: 'Escribe quién hizo el conteo.' })
    if (!(c.lineas ?? []).length) errores.push({ campo: 'lineas', mensaje: 'El conteo no tiene prendas.' })
    const vistos = new Set<string>()
    for (const l of c.lineas ?? []) {
      if (!l.sku) { errores.push({ campo: 'lineas', mensaje: 'Hay una línea sin SKU.' }); continue }
      if (vistos.has(l.sku)) errores.push({ campo: 'lineas', mensaje: `El SKU ${l.sku} está repetido en el conteo.` })
      vistos.add(l.sku)
      if (!Number.isInteger(l.contado) || l.contado < 0) errores.push({ campo: 'lineas', mensaje: `${l.sku}: lo contado debe ser un número entero, 0 o más.` })
      if (!Number.isInteger(l.sistema)) errores.push({ campo: 'lineas', mensaje: `${l.sku}: el saldo del sistema no es válido.` })
    }
    lanzarSiHay(errores)
    const conteo: ConteoFisico = { ...structuredClone(c), sincronizadoEn: ahora() }
    e.conteos.push(conteo)
    for (const m of movimientosDeConteo(c)) this.agregarMovProducto(e, m)
    this.escribir(e)
    return structuredClone(conteo)
  }

  async listarConteos(filtro?: { bodega?: string }): Promise<ConteoFisico[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().conteos
        .filter((c) => !f.bodega || c.bodega === f.bodega)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadoEn.localeCompare(a.creadoEn)),
    )
  }

  async listarMovimientosProducto(filtro?: { bodega?: string; sku?: Sku }): Promise<MovimientoProducto[]> {
    const f = filtro ?? {}
    return structuredClone(
      this.leer().movProducto
        .filter((m) => !f.bodega || m.bodega === f.bodega)
        .filter((m) => !f.sku || m.sku === f.sku)
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn)),
    )
  }

  async ultimosConsecutivos(cajaPrefijo: string): Promise<{ ventas: number; traslados: number }> {
    const e = this.leer()
    const p = (cajaPrefijo ?? '').trim().toUpperCase()
    const mayor = (xs: { cajaPrefijo: string; consecutivo: number }[]) =>
      xs.filter((x) => x.cajaPrefijo === p).reduce((mx, x) => Math.max(mx, x.consecutivo || 0), 0)
    return { ventas: mayor(e.ventas), traslados: mayor(e.traslados) }
  }

  estadoSync(): EstadoSync {
    return { enLinea: true, pendientes: 0 }
  }

  async sincronizar(): Promise<EstadoSync> {
    return this.estadoSync()
  }

  // ---------- avisos ----------

  suscribir(cb: () => void): () => void {
    this.oyentes.add(cb)
    const alCambiarOtraPestana = (ev: StorageEvent) => {
      if (ev.key === CLAVE_LOCAL || ev.key === null) cb()
    }
    window.addEventListener('storage', alCambiarOtraPestana)
    return () => {
      this.oyentes.delete(cb)
      window.removeEventListener('storage', alCambiarOtraPestana)
    }
  }

  // ---------- extras del piloto (no están en la interfaz Repo) ----------

  /**
   * Borra todo y carga maestros + órdenes de ejemplo en distintas etapas.
   * Devuelve avisos de los ejemplos que no se pudieron completar (si las reglas los rechazan).
   */
  async cargarEjemplo(): Promise<string[]> {
    this.silencio++
    let avisos: string[]
    try {
      localStorage.setItem(CLAVE_LOCAL, JSON.stringify(estadoInicial()))
      avisos = await datosDeEjemplo(this)
    } finally {
      this.silencio--
    }
    this.avisar()
    return avisos
  }

  /**
   * Borra órdenes, movimientos, rollos, kardex de materiales, códigos asignados y cambios a maestros.
   * Vuelve a los maestros iniciales (los códigos del catálogo se vuelven a precargar).
   */
  async borrarTodo(): Promise<void> {
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(estadoInicial()))
    this.avisar()
  }
}
