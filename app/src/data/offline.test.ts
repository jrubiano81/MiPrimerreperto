import { afterEach, describe, expect, it } from 'vitest'
import type {
  AbonoCartera, Cliente, ConteoFisico, LineaSku, Maestros, MovimientoProducto, NuevaVenta, NuevoAbono, NuevoConteo,
  NuevoTraslado, Traslado, Venta,
} from '../domain/types'
import { AlmacenMemoria, conRespaldo, type Almacen, ErrorSinSenal, esErrorDeRed, MENSAJE_SOLO_EN_LINEA, RepoConCola } from './offline'
import { RepoError, type ListaSync, type Repo, type RepoNube } from './repo'

// ---------------------------------------------------------------- Repo falso (la "nube")

/**
 * Imita al SupabaseRepo: guarda por id (reenviar el mismo id devuelve el que ya estaba), llena sincronizadoEn,
 * y se puede "caer" (falla por red como fetch) o "perder la respuesta" (guarda y luego falla por red).
 */
class Nube {
  caida = false
  perderRespuesta = false
  /** Orden en que llegaron las escrituras (por id de documento). */
  llegadas: string[] = []
  ventas = new Map<string, Venta>()
  abonos = new Map<string, AbonoCartera>()
  clientes = new Map<string, Cliente>()
  traslados = new Map<string, Traslado>()
  conteos = new Map<string, ConteoFisico>()
  movimientos: MovimientoProducto[] = []
  avisos: (() => void)[] = []
  maestros: Maestros = { terceros: [], referencias: [], tonos: [], telas: [], insumos: [], cajas: [] }

  /** Quién está usando la nube (usuario y rol). */
  quien = 'andrea|vendedor'
  /** Filas que bajó el celular y lista que falla (para probar bajadas a medias). */
  bajadas: string[] = []
  fallaLista?: ListaSync
  /** Número de cambio de cada fila, como la columna `cambio` de la base. */
  reloj = 1
  private readonly filas = new Map<string, { json: string; cambio: number; borrado?: boolean }>()

  tablas(): Partial<Record<ListaSync, { id: string }[]>> {
    return {
      listarVentas: [...this.ventas.values()], listarAbonos: [...this.abonos.values()], listarClientes: [...this.clientes.values()],
      listarTraslados: [...this.traslados.values()], listarConteos: [...this.conteos.values()], listarMovimientosProducto: this.movimientos,
    }
  }
  /** Le pone número a lo que cambió (lo que en la base hacen los triggers). */
  numerar(): void {
    const n = ++this.reloj
    const vivas = new Set<string>()
    const ver = (k: string, x: unknown) => {
      vivas.add(k)
      const json = JSON.stringify(x)
      if (this.filas.get(k)?.json !== json) this.filas.set(k, { json, cambio: n })
    }
    for (const [lista, docs] of Object.entries(this.tablas())) for (const d of docs) ver(`${lista}|${d.id}`, d)
    ver('maestros|', this.maestros)
    for (const [k, f] of this.filas) if (!vivas.has(k) && !f.borrado) this.filas.set(k, { json: '', cambio: n, borrado: true })
    this.reloj = n + 1
  }
  cambios(desde: number): { lista: string; id: string; borrado: boolean }[] {
    return [...this.filas].filter(([, f]) => f.cambio >= desde)
      .map(([k, f]) => ({ lista: k.split('|')[0], id: k.split('|')[1], borrado: !!f.borrado }))
  }

  red(): void {
    if (this.caida) throw new TypeError('Failed to fetch')
  }
  async escribir<T>(id: string, guardar: () => T): Promise<T> {
    this.red()
    this.llegadas.push(id)
    const r = guardar()
    if (this.perderRespuesta) {
      this.perderRespuesta = false
      throw new TypeError('Failed to fetch') // guardó, pero la respuesta no llegó al celular
    }
    return structuredClone(r)
  }
}

/** El Repo de la "nube" falsa (solo lo que usan las pruebas; lo demás lanza error). */
function repoFalso(n: Nube): RepoNube {
    const impl: Partial<RepoNube> = {
      async cambiosDesde(desde) {
        n.red()
        n.numerar()
        const c = desde === undefined ? [] : n.cambios(desde)
        const de = (borrado: boolean) => c.filter((x) => x.lista !== 'maestros' && x.borrado === borrado)
        return {
          hasta: n.reloj, quien: n.quien, listas: [...new Set(de(false).map((x) => x.lista as ListaSync))],
          maestros: c.some((x) => x.lista === 'maestros'), borrados: de(true).map((x) => ({ lista: x.lista as ListaSync, id: x.id })),
        }
      },
      async listarCambios(lista, desde) {
        n.red()
        if (n.fallaLista === lista) throw new TypeError('Failed to fetch')
        const ids = desde === undefined ? undefined : new Set(n.cambios(desde).filter((x) => x.lista === lista).map((x) => x.id))
        const filas = (n.tablas()[lista] ?? []).filter((d) => !ids || ids.has(d.id))
        n.bajadas.push(...filas.map((d) => `${lista} ${(d as { codigo?: string }).codigo ?? d.id}`))
        return structuredClone(filas)
      },
      async getMaestros() { n.red(); return structuredClone(n.maestros) },
      async ultimosConsecutivos(caja) {
        n.red()
        return { ventas: Math.max(0, ...[...n.ventas.values()].filter((v) => v.cajaPrefijo === caja).map((v) => v.consecutivo)), traslados: 0 }
      },
      registrarVenta(v: NuevaVenta) {
        return n.escribir(v.id, () => {
          const ya = n.ventas.get(v.id)
          if (ya) return ya
          if (v.observaciones === 'RECHAZAR') throw new RepoError([{ campo: 'pagos', mensaje: 'Crédito: se pasa del cupo.' }])
          const g = { ...v, sincronizadoEn: '2026-12-12T15:00:00Z' }
          n.ventas.set(v.id, g)
          return g
        })
      },
      registrarAbono(a: NuevoAbono) {
        return n.escribir(a.id, () => {
          const g = n.abonos.get(a.id) ?? { ...a, sincronizadoEn: '2026-12-12T15:00:00Z' }
          n.abonos.set(a.id, g)
          return g
        })
      },
      guardarCliente(c: Cliente) {
        return n.escribir(c.id, () => { n.clientes.set(c.id, c); return c })
      },
      crearTraslado(t: NuevoTraslado) {
        return n.escribir(t.id, () => {
          const g: Traslado = n.traslados.get(t.id) ?? { ...t, estado: 'EN_CAMINO', sincronizadoEn: '2026-12-12T15:00:00Z' }
          n.traslados.set(t.id, g)
          return g
        })
      },
      recibirTraslado(id: string, recibido: LineaSku[], por: string) {
        return n.escribir(`recibo:${id}`, () => {
          const t = n.traslados.get(id)
          if (!t) throw new RepoError([{ campo: 'id', mensaje: 'El traslado no existe.' }])
          if (t.estado === 'RECIBIDO') return t
          const g: Traslado = { ...t, estado: 'RECIBIDO', recibido, recibidoPor: por, recibidoEn: '2026-12-12T16:00:00Z' }
          n.traslados.set(id, g)
          return g
        })
      },
      registrarConteo(c: NuevoConteo) {
        return n.escribir(c.id, () => { const g = { ...c, sincronizadoEn: 'x' }; n.conteos.set(c.id, g); return g })
      },
      async crearOrdenCorte() { n.red(); throw new Error('no debería llegar') },
      estadoSync() { return { enLinea: true, pendientes: 0 } },
      async sincronizar() { return { enLinea: true, pendientes: 0 } },
      suscribir(cb) { n.avisos.push(cb); return () => { n.avisos = n.avisos.filter((x) => x !== cb) } },
    }
    return new Proxy(impl, {
      get(t, k) {
        if (k in t) return t[k as keyof Repo]
        return () => { throw new Error(`método no usado en la prueba: ${String(k)}`) }
      },
    }) as RepoNube
}

// ---------------------------------------------------------------- Ayudantes

let id = 0
const uuid = () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`

function venta(consecutivo: number, extra: Partial<NuevaVenta> = {}): NuevaVenta {
  return {
    id: uuid(), codigo: `M1-${String(consecutivo).padStart(4, '0')}`, cajaPrefijo: 'M1', consecutivo, bodega: 'MADRUGON-1',
    fecha: '2026-12-12', tipoPrecio: 'DETAL',
    lineas: [{ sku: 'PT-SK-10-NG', referenciaCod: 'SK', talla: '10', tono: 'NG', calidad: 'PRIMERA', cantidad: 1, precioLista: 104990, precio: 104990 }],
    pagos: [{ medio: 'EFECTIVO', valor: 104990 }], total: 104990, vendedor: 'Andrea', creadoEn: '2026-12-12T14:00:00Z',
    ...extra,
  }
}
const abono = (valor: number): NuevoAbono => ({
  id: uuid(), clienteId: 'c1', fecha: '2026-12-12', valor, medio: 'NEQUI', registradoPor: 'Andrea', creadoEn: '2026-12-12T14:05:00Z',
})
const linea = (sku: string, cantidad: number): LineaSku => {
  const [, ref, talla, tono] = sku.split('-')
  return { sku, referenciaCod: ref, talla, tono, calidad: 'PRIMERA', cantidad }
}

const abiertos: RepoConCola[] = []
function armar(nube = new Nube(), almacen = new AlmacenMemoria()) {
  let red = true
  const repo = new RepoConCola(repoFalso(nube), {
    almacen, enLinea: () => red, intervaloMs: 0, escucharEventos: false, precargarAlIniciar: false, esperaMs: 0,
  })
  abiertos.push(repo)
  return { repo, nube, almacen, conSenal: (s: boolean) => { red = s; nube.caida = !s } }
}
afterEach(() => { abiertos.splice(0).forEach((r) => r.detener()) })

// ---------------------------------------------------------------- Pruebas

describe('no perder ventas', () => {
  it('con la app abierta en dos partes del mismo celular, ninguna borra lo que encoló la otra', async () => {
    const almacen = new AlmacenMemoria()
    const nube = new Nube()
    const a = armar(nube, almacen)
    const b = armar(nube, almacen)
    a.conSenal(false)
    b.conSenal(false)
    await Promise.all([a.repo.estadoSync(), b.repo.listarVentas(), a.repo.listarVentas()]) // las dos ya leyeron la cola vacía
    await a.repo.registrarVenta(venta(1))
    await b.repo.registrarVenta(venta(2))
    const c = armar(nube, almacen)
    expect((await c.repo.listarVentas()).map((v) => v.codigo).sort()).toEqual(['M1-0001', 'M1-0002'])
    c.conSenal(true)
    await c.repo.sincronizar()
    await a.repo.sincronizar()
    expect([...nube.ventas.values()].map((v) => v.codigo).sort()).toEqual(['M1-0001', 'M1-0002'])
  })

  it('si el celular se llena un momento, la cola va al respaldo y se encuentra al volver a abrir', async () => {
    const principal = new AlmacenMemoria()
    const respaldo = new AlmacenMemoria()
    let lleno = false
    const flojo: Almacen = {
      guardarVarios: (e) => principal.guardarVarios(e),
      leer: (k: string) => principal.leer(k), borrar: (k: string) => principal.borrar(k),
      guardar: async (k: string, v: string) => { if (lleno) throw new Error('QuotaExceededError'); await principal.guardar(k, v) },
    }
    const al = conRespaldo(flojo, respaldo)
    await al.guardar('cola', 'vieja')
    lleno = true
    await al.guardar('cola', 'nueva')
    expect(await conRespaldo(flojo, respaldo).leer('cola')).toBe('nueva')
    lleno = false
    await al.guardar('cola', 'última')
    expect(respaldo.datos.size).toBe(0)
    expect(await al.leer('cola')).toBe('última')
  })

  it('si la nube pide volver a entrar, la venta queda en cola sin marcarse como rechazada', async () => {
    const { repo, nube, conSenal } = armar()
    conSenal(false)
    await repo.registrarVenta(venta(1))
    conSenal(true)
    const normal = repo.interno.registrarVenta
    repo.interno.registrarVenta = async () => { throw new RepoError([{ campo: 'sesion', mensaje: 'Inicie sesión' }]) }
    expect(await repo.sincronizar()).toMatchObject({ pendientes: 1 })
    expect(repo.estadoSync().error).toBeUndefined()
    repo.interno.registrarVenta = normal
    await repo.sincronizar()
    expect(nube.ventas.size).toBe(1)
  })
})

describe('esErrorDeRed', () => {
  it('reconoce fetch caído y ErrorSinSenal, no los rechazos de la nube', () => {
    expect(esErrorDeRed(new TypeError('Failed to fetch'))).toBe(true)
    expect(esErrorDeRed({ message: 'TypeError: NetworkError when attempting to fetch resource.', code: '' })).toBe(true)
    expect(esErrorDeRed(new ErrorSinSenal())).toBe(true)
    expect(esErrorDeRed(new RepoError([{ campo: 'pagos', mensaje: 'Los pagos no cuadran' }]))).toBe(false)
    expect(esErrorDeRed(new TypeError('Cannot read properties of undefined'))).toBe(false)
  })
})

describe('RepoConCola: escrituras de la caja sin señal', () => {
  it('con señal guarda directo en la nube', async () => {
    const { repo, nube } = armar()
    const v = await repo.registrarVenta(venta(1))
    expect(v.sincronizadoEn).toBeDefined()
    expect(nube.ventas.size).toBe(1)
    expect(repo.estadoSync()).toMatchObject({ enLinea: true, pendientes: 0 })
  })

  it('sin señal encola, devuelve sin sincronizadoEn y la lista la incluye', async () => {
    const { repo, nube, conSenal } = armar()
    await repo.listarVentas() // copia (vacía) con señal
    conSenal(false)
    const v = await repo.registrarVenta(venta(1))
    expect(v.sincronizadoEn).toBeUndefined()
    expect(nube.ventas.size).toBe(0)
    expect(repo.estadoSync()).toMatchObject({ enLinea: false, pendientes: 1 })
    expect((await repo.listarVentas()).map((x) => x.codigo)).toEqual(['M1-0001'])
    expect((await repo.listarVentas({ cajaPrefijo: 'M2' }))).toEqual([])
    expect(await repo.ultimosConsecutivos('M1')).toEqual({ ventas: 1, traslados: 0 })
  })

  it('al volver la señal manda la cola EN ORDEN y queda vacía', async () => {
    const { repo, nube, conSenal } = armar()
    conSenal(false)
    const v1 = venta(1)
    const a = abono(50000)
    const v2 = venta(2)
    await repo.registrarVenta(v1)
    await repo.registrarAbono(a)
    await repo.registrarVenta(v2)
    expect(repo.estadoSync().pendientes).toBe(3)
    conSenal(true)
    const estado = await repo.sincronizar()
    expect(nube.llegadas).toEqual([v1.id, a.id, v2.id])
    expect(estado).toMatchObject({ enLinea: true, pendientes: 0 })
    expect(estado.ultimoSync).toBeDefined()
    expect(estado.error).toBeUndefined()
    const lista = await repo.listarVentas()
    expect(lista.map((x) => x.codigo)).toEqual(['M1-0001', 'M1-0002'])
    expect(lista.every((x) => x.sincronizadoEn)).toBe(true)
  })

  it('no duplica: doble toque sin señal y respuesta perdida al sincronizar', async () => {
    const { repo, nube, conSenal } = armar()
    conSenal(false)
    const v = venta(1)
    await repo.registrarVenta(v)
    await repo.registrarVenta(v) // doble toque
    expect(repo.estadoSync().pendientes).toBe(1)
    conSenal(true)
    nube.perderRespuesta = true // la nube guarda pero el celular no se entera
    await repo.sincronizar()
    expect(nube.ventas.size).toBe(1)
    expect(repo.estadoSync().pendientes).toBe(1) // sigue en cola: no supo que llegó
    await repo.sincronizar()
    expect(nube.ventas.size).toBe(1) // reenviar el mismo id no duplica
    expect(repo.estadoSync().pendientes).toBe(0)
    expect(await repo.listarVentas()).toHaveLength(1)
  })

  it('si sigue sin señal a mitad de la cola, para ahí y conserva el orden', async () => {
    const { repo, nube, conSenal } = armar()
    conSenal(false)
    const v1 = venta(1)
    const v2 = venta(2)
    await repo.registrarVenta(v1)
    await repo.registrarVenta(v2)
    conSenal(true)
    nube.perderRespuesta = true
    nube.caida = false
    await repo.sincronizar() // v1 llega pero se pierde la respuesta → para
    expect(nube.llegadas).toEqual([v1.id])
    await repo.sincronizar()
    expect(nube.llegadas).toEqual([v1.id, v1.id, v2.id])
    expect([...nube.ventas.keys()]).toEqual([v1.id, v2.id])
  })

  it('conserva lo que la nube rechaza, lo marca y sigue con los demás', async () => {
    const { repo, nube, conSenal } = armar()
    conSenal(false)
    const v1 = venta(1)
    const malo = venta(2, { observaciones: 'RECHAZAR' })
    const v3 = venta(3)
    for (const v of [v1, malo, v3]) await repo.registrarVenta(v)
    conSenal(true)
    const estado = await repo.sincronizar()
    expect([...nube.ventas.keys()]).toEqual([v1.id, v3.id])
    expect(estado.pendientes).toBe(1)
    expect(estado.error).toContain('Venta M1-0002')
    expect(estado.error).toContain('se pasa del cupo')
    const cola = repo.pendientesDeSync()
    expect(cola).toHaveLength(1)
    expect(cola[0]).toMatchObject({ op: 'registrarVenta', etiqueta: 'Venta M1-0002', intentos: 1 })
    // Sigue viéndose en la lista (sin sincronizadoEn) para que el cuadre no pierda la venta.
    const lista = await repo.listarVentas()
    expect(lista.map((x) => [x.codigo, !!x.sincronizadoEn])).toEqual([['M1-0001', true], ['M1-0003', true], ['M1-0002', false]])
    // Una venta nueva con señal no se queda esperando detrás del rechazado.
    const v4 = await repo.registrarVenta(venta(4))
    expect(v4.sincronizadoEn).toBeDefined()
    // "Reintentar" lo vuelve a mandar; si se arregla a mano, se puede descartar.
    await repo.sincronizar()
    expect(repo.pendientesDeSync()[0].intentos).toBe(2)
    await repo.descartarDeCola(cola[0].id)
    expect(repo.estadoSync()).toMatchObject({ pendientes: 0 })
    expect(repo.estadoSync().error).toBeUndefined()
  })

  it('con pendientes en cola, una escritura nueva va DETRÁS y, si hay señal, sale de una vez', async () => {
    const { repo, nube, conSenal } = armar()
    conSenal(false)
    const c: Cliente = { id: uuid(), nombre: 'Doña Marta', tipo: 'MAYORISTA', activo: true, creadoEn: '2026-12-12T13:00:00Z' }
    await repo.guardarCliente(c)
    conSenal(true)
    const v = await repo.registrarVenta(venta(1, { clienteId: c.id }))
    expect(nube.llegadas).toEqual([c.id, v.id]) // el cliente antes que su venta
    expect(v.sincronizadoEn).toBeDefined()
    expect(repo.estadoSync().pendientes).toBe(0)
  })

  it('la cola sobrevive a cerrar la app (queda en el almacén del celular)', async () => {
    const almacen = new AlmacenMemoria()
    const nube = new Nube()
    const a = armar(nube, almacen)
    a.conSenal(false)
    const v = venta(1)
    await a.repo.registrarVenta(v)
    const b = armar(nube, almacen) // "se abrió otra vez la app"
    expect((await b.repo.listarVentas()).map((x) => x.id)).toEqual([v.id])
    expect(b.repo.estadoSync().pendientes).toBe(1)
    b.conSenal(true)
    await b.repo.sincronizar()
    expect(nube.ventas.has(v.id)).toBe(true)
  })

  it('suscribir avisa cuando cambia la cola y reenvía los avisos de la nube', async () => {
    const { repo, nube, conSenal } = armar()
    let avisos = 0
    const quitar = repo.suscribir(() => { avisos += 1 })
    conSenal(false)
    await repo.registrarVenta(venta(1))
    expect(avisos).toBeGreaterThan(0)
    const antes = avisos
    nube.avisos.forEach((cb) => cb())
    expect(avisos).toBe(antes + 1)
    quitar()
    nube.avisos.forEach((cb) => cb())
    await repo.registrarVenta(venta(2))
    expect(avisos).toBe(antes + 1)
  })
})

describe('RepoConCola: lecturas con copia', () => {
  it('sin señal devuelve la última copia, filtrada aquí', async () => {
    const { repo, nube, conSenal } = armar()
    nube.maestros.cajas = [{ prefijo: 'M1', bodega: 'MADRUGON-1', nombre: 'Puesto 1', activo: true }]
    await repo.registrarVenta(venta(1))
    await repo.registrarVenta(venta(2, { cajaPrefijo: 'M2', codigo: 'M2-0002', bodega: 'MADRUGON-2' }))
    await repo.getMaestros()
    await repo.listarVentas()
    conSenal(false)
    expect((await repo.getMaestros()).cajas).toHaveLength(1)
    expect((await repo.listarVentas()).map((v) => v.codigo)).toEqual(['M1-0001', 'M2-0002'])
    expect((await repo.listarVentas({ cajaPrefijo: 'M2' })).map((v) => v.codigo)).toEqual(['M2-0002'])
    expect(repo.estadoSync().enLinea).toBe(false)
  })

  it('sin señal y sin copia: los maestros avisan claro; las listas salen vacías', async () => {
    const { repo, conSenal } = armar()
    conSenal(false)
    await expect(repo.getMaestros()).rejects.toThrow(/catálogo/)
    expect(await repo.listarClientes()).toEqual([])
  })

  it('sin señal conserva TODAS las ventas (el stock y la cartera salen del historial completo)', async () => {
    const { repo, nube, conSenal } = armar()
    const vieja = venta(1, { fecha: '2026-03-01' })
    nube.ventas.set(vieja.id, { ...vieja, sincronizadoEn: 'x' })
    await repo.registrarVenta(venta(2))
    await repo.listarVentas()
    conSenal(false)
    expect((await repo.listarVentas()).map((v) => v.codigo).sort()).toEqual(['M1-0001', 'M1-0002'])
  })

  it('los traslados, recibos y conteos en cola se ven en el stock (movimientos de producto)', async () => {
    const { repo, nube, conSenal } = armar()
    await repo.listarTraslados()
    conSenal(false)
    const t: NuevoTraslado = {
      id: uuid(), codigo: 'BD-T001', cajaPrefijo: 'BD', consecutivo: 1, fecha: '2026-12-12', origen: 'BODEGA',
      destino: 'MADRUGON-1', lineas: [linea('PT-SK-10-NG', 12), linea('PT-SK-12-NG', 6)], enviadoPor: 'Bodega',
      creadoEn: '2026-12-12T07:00:00Z',
    }
    const creado = await repo.crearTraslado(t)
    expect(creado.estado).toBe('EN_CAMINO')
    const recibido = await repo.recibirTraslado(t.id, [linea('PT-SK-10-NG', 12), linea('PT-SK-12-NG', 5)], 'Andrea')
    expect(recibido).toMatchObject({ estado: 'RECIBIDO', recibidoPor: 'Andrea' })
    await expect(repo.recibirTraslado(t.id, [linea('PT-SK-10-NG', 1)], 'Otra')).rejects.toThrow(/ya se recibió/)
    await repo.registrarConteo({
      id: uuid(), bodega: 'MADRUGON-1', fecha: '2026-12-12', inicial: true, registradoPor: 'Andrea', creadoEn: '2026-12-12T08:00:00Z',
      lineas: [{ ...linea('PT-SK-14-NG', 0), sistema: 0, contado: 3 }, { ...linea('PT-SK-10-NG', 0), sistema: 12, contado: 12 }],
    })
    const movs = await repo.listarMovimientosProducto()
    expect(movs.map((m) => `${m.tipo} ${m.bodega} ${m.sku} ${m.cantidad}`)).toEqual([
      'TRASLADO_SALIDA BODEGA PT-SK-10-NG -12', 'TRASLADO_SALIDA BODEGA PT-SK-12-NG -6',
      'TRASLADO_ENTRADA MADRUGON-1 PT-SK-10-NG 12', 'TRASLADO_ENTRADA MADRUGON-1 PT-SK-12-NG 5',
      'INVENTARIO_INICIAL MADRUGON-1 PT-SK-14-NG 3',
    ])
    expect((await repo.listarMovimientosProducto({ bodega: 'BODEGA' }))).toHaveLength(2)
    expect((await repo.listarTraslados({ estado: 'RECIBIDO' })).map((x) => x.codigo)).toEqual(['BD-T001'])
    expect((await repo.listarTraslados({ estado: 'EN_CAMINO' }))).toEqual([])
    // Al volver la señal: crear y luego recibir, en ese orden.
    conSenal(true)
    await repo.sincronizar()
    expect(nube.llegadas.slice(0, 2)).toEqual([t.id, `recibo:${t.id}`])
    expect(nube.traslados.get(t.id)?.estado).toBe('RECIBIDO')
    expect(repo.estadoSync().pendientes).toBe(0)
  })
})

describe('RepoConCola: baja solo lo que cambió', () => {
  const llenar = (nube: Nube, n: number) => {
    for (let i = 1; i <= n; i++) {
      const v = venta(i, { fecha: `2026-11-${String((i % 28) + 1).padStart(2, '0')}` })
      nube.ventas.set(v.id, { ...v, sincronizadoEn: 'x' })
    }
  }

  it('la primera vez baja todo; después, solo lo nuevo, lo cambiado y lo borrado (también al volver a abrir)', async () => {
    const { repo, nube, almacen } = armar()
    llenar(nube, 50)
    const m = (id: string): MovimientoProducto => ({ ...linea('PT-SK-10-NG', 1), tono: 'NG', id, fecha: '2026-12-12', tipo: 'AJUSTE', bodega: 'BODEGA', registradoPor: 'x', creadoEn: id })
    nube.movimientos = [m('a'), m('b')]
    expect(await repo.listarVentas()).toHaveLength(50)
    expect(nube.bajadas).toHaveLength(52)
    nube.bajadas = []
    await repo.listarVentas()
    expect(nube.bajadas).toEqual([])

    const otra = venta(51, { codigo: 'M2-0051', cajaPrefijo: 'M2' })
    nube.ventas.set(otra.id, { ...otra, sincronizadoEn: 'x' })
    const [primera] = nube.ventas.values()
    nube.ventas.set(primera.id, { ...primera, anulada: { fecha: 'x', motivo: 'x', por: 'x' } })
    nube.movimientos = [m('b')]
    const lista = await repo.listarVentas()
    expect(nube.bajadas.sort()).toEqual(['listarVentas M1-0001', 'listarVentas M2-0051'])
    expect(lista).toHaveLength(51)
    expect(lista.find((v) => v.id === primera.id)?.anulada).toBeDefined()
    expect((await repo.listarMovimientosProducto()).map((x) => x.id)).toEqual(['b'])

    nube.bajadas = []
    const b = armar(nube, almacen)
    expect(await b.repo.listarVentas()).toEqual(await repo.listarVentas())
    expect(nube.bajadas).toEqual([])
    b.conSenal(false)
    const c = armar(nube, almacen)
    c.conSenal(false)
    expect(await c.repo.listarVentas()).toHaveLength(51)
    expect((await c.repo.listarMovimientosProducto()).map((x) => x.id)).toEqual(['b'])
  })

  it('16 pantallas a la vez hacen una sola consulta', async () => {
    const { repo, nube } = armar()
    let veces = 0
    const f = repo.interno.cambiosDesde
    repo.interno.cambiosDesde = (d) => { veces += 1; return f(d) }
    await Promise.all([repo.getMaestros(), repo.listarVentas(), repo.listarAbonos(), repo.listarClientes(), repo.listarTraslados()])
    expect(veces).toBe(1)
    expect(nube.caida).toBe(false)
  })

  it('una bajada que se corta a la mitad no pierde nada: lo que faltó se pide la próxima vez', async () => {
    const { repo, nube, almacen } = armar()
    llenar(nube, 3)
    nube.fallaLista = 'listarVentas'
    await repo.listarClientes()
    nube.fallaLista = undefined
    expect(await repo.listarVentas()).toHaveLength(3)

    const v = venta(4)
    const c: Cliente = { id: uuid(), nombre: 'Marta', tipo: 'DETAL', activo: true, creadoEn: 'x' }
    nube.ventas.set(v.id, { ...v, sincronizadoEn: 'x' })
    nube.clientes.set(c.id, c)
    nube.fallaLista = 'listarVentas'
    expect(await repo.listarClientes()).toHaveLength(1)
    nube.fallaLista = undefined
    expect(await armar(nube, almacen).repo.listarVentas()).toHaveLength(4) // se cerró la app justo ahí
    expect(await repo.listarVentas()).toHaveLength(4)
  })

  it('una venta guardada mientras baja el historial no se pierde de la copia', async () => {
    const { repo, nube, conSenal } = armar()
    llenar(nube, 2)
    const f = repo.interno.listarCambios
    let soltar = () => {}
    const espera = new Promise<void>((r) => { soltar = r })
    repo.interno.listarCambios = async (l, d) => { const r = await f(l, d); if (l === 'listarVentas') await espera; return r }
    const p = repo.listarVentas()
    await new Promise((r) => setTimeout(r, 20))
    await repo.registrarVenta(venta(3))
    soltar()
    await p
    conSenal(false)
    expect((await repo.listarVentas()).map((x) => x.codigo)).toContain('M1-0003')
    expect((await repo.ultimosConsecutivos('M1')).ventas).toBe(3)
  })

  it('si entra otro usuario no hereda lo que veía el anterior; si restauran la base, baja todo otra vez', async () => {
    const { repo, nube, almacen } = armar()
    llenar(nube, 2)
    await repo.listarVentas()
    nube.quien = 'otra|bodega'
    nube.fallaLista = 'listarVentas'
    expect(await repo.listarVentas()).toEqual([])
    expect(await armar(nube, almacen).repo.listarVentas()).toEqual([])
    nube.fallaLista = undefined
    expect(await repo.listarVentas()).toHaveLength(2)

    const [una] = nube.ventas.keys()
    const viejo = nube.ventas.get(una)!
    const restaurada = new Nube() // la marca vuelve a empezar
    restaurada.quien = nube.quien
    restaurada.ventas.set(una, viejo)
    nube.reloj = 1000
    await repo.listarVentas()
    expect(await armar(restaurada, almacen).repo.listarVentas()).toHaveLength(1)
  })

  it('con muchos cambios sueltos los junta con la base', async () => {
    const { repo, nube, almacen } = armar()
    await repo.listarVentas()
    llenar(nube, 299)
    await repo.listarVentas()
    expect(almacen.datos.get('sync:base:listarVentas')).toBe('[]')
    llenar(nube, 2)
    await repo.listarVentas()
    expect(JSON.parse(almacen.datos.get('sync:base:listarVentas')!)).toHaveLength(301)
    expect(almacen.datos.has('sync:cambios:listarVentas')).toBe(false)
    expect(await armar(nube, almacen).repo.listarVentas()).toHaveLength(301)
  })

  it('con señal muy lenta muestra la copia y avisa cuando termina de bajar', async () => {
    const nube = new Nube()
    llenar(nube, 1)
    const repo = new RepoConCola(repoFalso(nube), {
      almacen: new AlmacenMemoria(), enLinea: () => true, intervaloMs: 0, escucharEventos: false, precargarAlIniciar: false, esperaMs: 20,
    })
    abiertos.push(repo)
    const f = repo.interno.listarCambios
    repo.interno.listarCambios = async (l, d) => { await new Promise((r) => setTimeout(r, 60)); return f(l, d) }
    expect(await repo.listarVentas()).toHaveLength(1) // la primera vez espera lo que haga falta
    llenar(nube, 1)
    let avisos = 0
    repo.suscribir(() => { avisos += 1 })
    expect(await repo.listarVentas()).toHaveLength(1)
    await new Promise((r) => setTimeout(r, 90))
    expect(avisos).toBe(1)
    expect(await repo.listarVentas()).toHaveLength(2)
  })
})

describe('RepoConCola: producción necesita internet', () => {
  it('sin señal lanza RepoError claro', async () => {
    const { repo, conSenal } = armar()
    conSenal(false)
    const p = repo.crearOrdenCorte({} as never)
    await expect(p).rejects.toBeInstanceOf(RepoError)
    await expect(repo.crearOrdenCorte({} as never)).rejects.toThrow(MENSAJE_SOLO_EN_LINEA)
    await expect(repo.anularVenta('x', 'm', 'p')).rejects.toThrow(/necesita internet/)
  })

  it('si navigator dice que hay señal pero fetch falla, también', async () => {
    const { repo, nube } = armar()
    nube.caida = true
    await expect(repo.crearOrdenCorte({} as never)).rejects.toThrow(MENSAJE_SOLO_EN_LINEA)
    expect(repo.estadoSync().enLinea).toBe(false)
  })
})
