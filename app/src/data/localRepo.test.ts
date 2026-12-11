// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { balanceLote } from '../domain/balance'
import { saldoRollos, stockMateriales } from '../domain/materiales'
import { CODIGOS_CATALOGO } from './codigosCatalogo'
import { DIAS_ARREGLO, type NuevaInspeccion, type NuevaOrdenCorte, type NuevoRollo } from '../domain/types'
import { CLAVE_LOCAL, LocalRepo } from './localRepo'
import { RepoError } from './repo'

const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)

const orden = (sateliteId = 'sat-wa', extra: Partial<NuevaOrdenCorte> = {}): NuevaOrdenCorte => ({
  sateliteId, fecha: hoy(), referenciaCod: 'SK',
  curva: { '06': 10, '08': 20 }, telaUsada: 30, unidadTela: 'm', trazo: {},
  ruta: ['CONFECCION', 'TINTORERIA', 'ACABADO'], creadoPor: 'Prueba', ...extra,
})

const rollo = (telaId: string, metros: number, anchoM: number): NuevoRollo => ({
  telaId, fechaEntrada: hoy(), metros, anchoM, factura: 'FE-1', partida: 'P1', registradoPor: 'Prueba',
})

const masDias = (f: string, n: number) => new Date(Date.parse(f) + n * 86_400_000).toISOString().slice(0, 10)

/** Orden de 30 (06:10, 08:20) que ya pasó por confección, tintorería (todo MO) y acabados: 30 esperan calidad. */
async function loteEnCalidad(repo: LocalRepo) {
  const o = await repo.crearOrdenCorte(orden('sat-wa'))
  const base = { ordenCorteId: o.id, fecha: hoy(), registradoPor: 'Prueba' }
  const porTalla = [{ talla: '06', cantidad: 10 }, { talla: '08', cantidad: 20 }]
  const conTono = porTalla.map((l) => ({ ...l, tono: 'MO' }))
  await repo.registrarRemision({ ...base, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: 'sat-wa', lineas: porTalla })
  await repo.registrarRemision({ ...base, tipo: 'RECIBO', proceso: 'CONFECCION', terceroId: 'sat-wa', lineas: porTalla })
  await repo.registrarRemision({ ...base, tipo: 'ENVIO', proceso: 'TINTORERIA', terceroId: 'tin-california', lineas: conTono })
  await repo.registrarRemision({ ...base, tipo: 'RECIBO', proceso: 'TINTORERIA', terceroId: 'tin-california', lineas: conTono })
  await repo.registrarRemision({ ...base, tipo: 'ENVIO', proceso: 'ACABADO', terceroId: 'acab-pendiente', lineas: conTono })
  await repo.registrarRemision({ ...base, tipo: 'RECIBO', proceso: 'ACABADO', terceroId: 'acab-pendiente', lineas: conTono })
  return o
}

/**
 * Revisión de los 30: 06 → 6 primera, 1 segunda, 2 arreglo (satélite), 1 baja (satélite);
 * 08 → 17 primera, 3 arreglo (tintorería).
 */
const inspeccionConArreglos = (ordenCorteId: string): NuevaInspeccion => ({
  ordenCorteId, fecha: hoy(), revisadoPor: 'Julián', responsableId: 'sat-wa',
  lineas: [
    { talla: '06', tono: 'MO', revisado: 10, primera: 6, segunda: 1, arreglo: 2, baja: 1 },
    { talla: '08', tono: 'MO', revisado: 20, primera: 17, segunda: 0, arreglo: 3, baja: 0 },
  ],
  motivos: { COSTURA: 3, TONO: 3 },
  destinos: [
    { tipo: 'ARREGLO', terceroId: 'sat-wa', proceso: 'CONFECCION', motivo: 'COSTURA', lineas: [{ talla: '06', tono: 'MO', cantidad: 2 }] },
    { tipo: 'ARREGLO', terceroId: 'tin-california', proceso: 'TINTORERIA', motivo: 'TONO', lineas: [{ talla: '08', tono: 'MO', cantidad: 3 }] },
    { tipo: 'BAJA', terceroId: 'sat-wa', proceso: 'CONFECCION', motivo: 'COSTURA', lineas: [{ talla: '06', tono: 'MO', cantidad: 1 }] },
  ],
})

describe('LocalRepo', () => {
  beforeEach(() => localStorage.clear())

  it('siembra los maestros reales la primera vez', async () => {
    const m = await new LocalRepo().getMaestros()
    expect(m.terceros.filter((t) => t.tipo === 'SATELITE').map((t) => t.prefijo)).toEqual(['WA', 'WIG', 'WIM', 'JSQ'])
    expect(m.referencias).toHaveLength(15)
    expect(m.tonos).toHaveLength(12)
    expect(m.telas).toHaveLength(8)
    expect(m.insumos.map((i) => i.id)).toEqual(expect.arrayContaining(['CRE-AZ-12', 'CRE-NG-15', 'BOTON', 'CARTON', 'ETQ-TALLA']))
    expect(m.referencias.find((r) => r.cod === 'SK')?.ficha?.length).toBeGreaterThan(0)
    expect(localStorage.getItem(CLAVE_LOCAL)).not.toBeNull()
    expect(CLAVE_LOCAL).toBe('df-produccion-v2')
  })

  it('numera por satélite y globalmente', async () => {
    const repo = new LocalRepo()
    const a = await repo.crearOrdenCorte(orden('sat-wa'))
    const b = await repo.crearOrdenCorte(orden('sat-wa'))
    const c = await repo.crearOrdenCorte(orden('sat-wig'))
    expect([a.codigoSatelite, b.codigoSatelite, c.codigoSatelite]).toEqual(['WA001', 'WA002', 'WIG001'])
    expect([a.numero, b.numero, c.numero]).toEqual([1, 2, 3])
    expect(a.estado).toBe('CORTADO')
    expect((await repo.buscarPorCodigo('wa002'))?.id).toBe(b.id)
  })

  it('reasignar anula la original y usa el consecutivo del nuevo satélite; el código anulado no se reutiliza', async () => {
    const repo = new LocalRepo()
    const a = await repo.crearOrdenCorte(orden('sat-wa'))
    const nueva = await repo.reasignarSatelite(a.id, 'sat-wig', 'Sin cupo', 'Prueba')
    expect(nueva.codigoSatelite).toBe('WIG001')
    expect(nueva.reemplazaAId).toBe(a.id)
    const vieja = await repo.getOrdenCorte(a.id)
    expect(vieja?.estado).toBe('ANULADO')
    expect(vieja?.anulada?.reemplazadaPorId).toBe(nueva.id)
    expect((await repo.crearOrdenCorte(orden('sat-wa'))).codigoSatelite).toBe('WA002')
    expect(await repo.listarOrdenesCorte()).toHaveLength(2)
    expect(await repo.listarOrdenesCorte({ incluirAnuladas: true })).toHaveLength(3)
  })

  it('valida con domain y lanza RepoError', async () => {
    const repo = new LocalRepo()
    await expect(repo.crearOrdenCorte({ ...orden(), curva: {} })).rejects.toBeInstanceOf(RepoError)
    const a = await repo.crearOrdenCorte(orden())
    await expect(repo.registrarRemision({
      ordenCorteId: a.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: 'sat-wa', fecha: hoy(),
      lineas: [{ talla: '06', cantidad: 11 }], registradoPor: 'Prueba',
    })).rejects.toBeInstanceOf(RepoError)
    await expect(repo.guardarTercero({ id: '', tipo: 'SATELITE', nombre: 'Otro', prefijo: 'WA', tarifas: {}, activo: true }))
      .rejects.toBeInstanceOf(RepoError)
  })

  it('no deja cambiar el prefijo de un satélite con órdenes', async () => {
    const repo = new LocalRepo()
    await repo.crearOrdenCorte(orden('sat-wa'))
    const wa = (await repo.getMaestros()).terceros.find((t) => t.id === 'sat-wa')!
    await expect(repo.guardarTercero({ ...wa, prefijo: 'WK' })).rejects.toBeInstanceOf(RepoError)
    await expect(repo.guardarTercero({ ...wa, telefono: '3000000000' })).resolves.toMatchObject({ prefijo: 'WA' })
  })

  it('actualiza el estado con el balance al registrar movimientos y avisa a los oyentes', async () => {
    const repo = new LocalRepo()
    let avisos = 0
    const off = repo.suscribir(() => avisos++)
    const a = await repo.crearOrdenCorte(orden())
    await repo.registrarRemision({
      ordenCorteId: a.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: 'sat-wa', fecha: hoy(),
      lineas: [{ talla: '06', cantidad: 10 }], registradoPor: 'Prueba',
    })
    expect((await repo.getOrdenCorte(a.id))?.estado).toBe('EN_PROCESO')
    expect(avisos).toBe(2)
    off()
    await repo.crearOrdenCorte(orden())
    expect(avisos).toBe(2)
  })

  it('carga los datos de ejemplo sin avisos y en distintas etapas', async () => {
    const repo = new LocalRepo()
    const avisos = await repo.cargarEjemplo()
    expect(avisos).toEqual([])
    const todas = await repo.listarOrdenesCorte({ incluirAnuladas: true })
    expect(todas.length).toBeGreaterThanOrEqual(8)
    const estados = new Set(todas.map((o) => o.estado))
    for (const e of ['CORTADO', 'EN_PROCESO', 'EN_CALIDAD', 'TERMINADO', 'ANULADO']) expect(estados).toContain(e)
    const [rems, insps, ings] = await Promise.all([repo.listarRemisiones(), repo.listarInspecciones(), repo.listarIngresos()])
    const etapas = new Set(todas.filter((o) => !o.anulada).map((o) => balanceLote(
      o, rems.filter((r) => r.ordenCorteId === o.id), insps.filter((i) => i.ordenCorteId === o.id),
      ings.filter((i) => i.ordenCorteId === o.id), hoy(),
    ).etapaActual))
    for (const e of ['CORTE', 'CONFECCION', 'TINTORERIA', 'ACABADO', 'CALIDAD', 'BODEGA']) expect(etapas).toContain(e)
    // Inventario de ejemplo: rollos, kardex y al menos un insumo bajo mínimo.
    const [rollos, movs, maestros] = await Promise.all([repo.listarRollos(), repo.listarMovimientosMaterial(), repo.getMaestros()])
    expect(rollos.length).toBeGreaterThan(20)
    for (const r of rollos) {
      expect(r.anchoM).toBeGreaterThan(0)
      expect(r.metros).toBeGreaterThanOrEqual(40)
      expect(r.metros).toBeLessThanOrEqual(60)
    }
    expect(todas.filter((o) => o.consumoTela?.length).length).toBeGreaterThanOrEqual(3)
    expect(todas.every((o) => o.insumosRequeridos !== undefined)).toBe(true)
    expect(movs.some((m) => m.tipo === 'ENTREGA_TALLER')).toBe(true)
    const stock = stockMateriales(maestros, rollos, movs, todas)
    expect(stock.some((x) => x.material === 'INSUMO' && x.bajoMinimo)).toBe(true)
    const negativo = [...saldoRollos(rollos, movs).values()].filter((v) => v < 0)
    expect(negativo.length).toBe(1)
    // El ingreso del lote terminado asignó códigos nuevos después del catálogo.
    const codigos = await repo.listarCodigosBarras()
    expect(codigos.length).toBeGreaterThan(CODIGOS_CATALOGO.length)

    await repo.borrarTodo()
    expect(await repo.listarOrdenesCorte({ incluirAnuladas: true })).toHaveLength(0)
    expect(await repo.listarRollos()).toHaveLength(0)
    expect(await repo.listarMovimientosMaterial()).toHaveLength(0)
    expect(await repo.listarCodigosBarras()).toHaveLength(CODIGOS_CATALOGO.length)
  })

  it('calcula los insumos de la orden con la ficha técnica (cremallera según talla y tela)', async () => {
    const repo = new LocalRepo()
    const azul = await repo.crearOrdenCorte(orden('sat-wa', {
      curva: { '06': 10, '08': 20, '12': 30 }, telaId: 'tela-velvet-azul',
    }))
    const req = Object.fromEntries((azul.insumosRequeridos ?? []).map((x) => [x.insumoId, x]))
    expect(req['CRE-AZ-12']?.cantidad).toBe(30)
    expect(req['CRE-AZ-15']?.cantidad).toBe(30)
    expect(req['CRE-NG-12']).toBeUndefined()
    expect(req['BOTON']).toMatchObject({ cantidad: 60, seEntregaEn: 'ACABADO' })
    expect(req['ETQ-TALLA']).toMatchObject({ cantidad: 60, seEntregaEn: 'CONFECCION' })
    // Si cambia la tela a una negra, cambian las cremalleras.
    const negra = await repo.actualizarOrdenCorte(azul.id, { telaId: 'tela-magnun-negra-115' })
    const req2 = Object.fromEntries((negra.insumosRequeridos ?? []).map((x) => [x.insumoId, x.cantidad]))
    expect(req2['CRE-NG-12']).toBe(30)
    expect(req2['CRE-AZ-12']).toBeUndefined()
    // Lo que viene en la entrada se respeta.
    const fija = await repo.crearOrdenCorte(orden('sat-wa', { insumosRequeridos: [] }))
    expect(fija.insumosRequeridos).toEqual([])
  })

  it('guarda insumos con código legible y valida', async () => {
    const repo = new LocalRepo()
    const ins = await repo.guardarInsumo({ id: '', nombre: 'Remache cobre', tipo: 'REMACHE', unidad: 'und', costoUnitario: 80, activo: true })
    expect(ins.id).toBe('REMACHE-COBRE')
    const otro = await repo.guardarInsumo({ id: '', nombre: 'Remache cobre', tipo: 'REMACHE', unidad: 'und', activo: true })
    expect(otro.id).toBe('REMACHE-COBRE-2')
    await expect(repo.guardarInsumo({ id: 'X', nombre: '', tipo: 'BOTON', unidad: 'und', activo: true })).rejects.toBeInstanceOf(RepoError)
    await expect(repo.guardarInsumo({ id: 'X', nombre: 'Y', tipo: 'BOTON', unidad: 'und', costoUnitario: 1.5, activo: true }))
      .rejects.toBeInstanceOf(RepoError)
    const editado = await repo.guardarInsumo({ ...ins, stockMinimo: 50 })
    expect((await repo.getMaestros()).insumos.find((i) => i.id === 'REMACHE-COBRE')?.stockMinimo).toBe(50)
    expect(editado.id).toBe('REMACHE-COBRE')
  })

  it('valida la ficha técnica de la referencia', async () => {
    const repo = new LocalRepo()
    const sk = (await repo.getMaestros()).referencias.find((r) => r.cod === 'SK')!
    await expect(repo.guardarReferencia({ ...sk, ficha: [{ insumoId: 'NO-EXISTE', cantidad: 1 }] })).rejects.toBeInstanceOf(RepoError)
    await expect(repo.guardarReferencia({ ...sk, ficha: [{ insumoId: 'BOTON', cantidad: 0 }] })).rejects.toBeInstanceOf(RepoError)
    await expect(repo.guardarReferencia({ ...sk, ficha: [{ insumoId: 'BOTON', cantidad: 1, tallas: ['XL'] }] })).rejects.toBeInstanceOf(RepoError)
    const ok = await repo.guardarReferencia({ ...sk, ficha: [{ insumoId: 'BOTON', cantidad: 2, tallas: [] }], telaIds: ['tela-oslo'] })
    expect(ok.ficha).toEqual([{ insumoId: 'BOTON', cantidad: 2 }])
    expect(ok.telaIds).toEqual(['tela-oslo'])
  })

  it('registra rollos con código consecutivo y su entrada al kardex', async () => {
    const repo = new LocalRepo()
    const rs = await repo.registrarRollos([rollo('tela-oslo', 50, 1.48), rollo('tela-oslo', 45.5, 1.52)])
    expect(rs.map((r) => r.codigo)).toEqual(['R0001', 'R0002'])
    const [r3] = await repo.registrarRollos([rollo('tela-london-azul', 40, 1.5)])
    expect(r3.codigo).toBe('R0003')
    const movs = await repo.listarMovimientosMaterial({ materialId: 'tela-oslo' })
    expect(movs.map((m) => [m.tipo, m.cantidad, m.rolloId])).toEqual([['ENTRADA', 50, rs[0].id], ['ENTRADA', 45.5, rs[1].id]])
    expect(movs[0].documento).toBe('FE-1')
    expect(await repo.listarRollos({ telaId: 'tela-oslo' })).toHaveLength(2)
    await expect(repo.registrarRollos([rollo('tela-oslo', 0, 1.5)])).rejects.toBeInstanceOf(RepoError)
    await expect(repo.registrarRollos([rollo('no-existe', 10, 1.5)])).rejects.toBeInstanceOf(RepoError)
    await expect(repo.registrarRollos([{ ...rollo('tela-oslo', 10, 1.5), registradoPor: '' }])).rejects.toBeInstanceOf(RepoError)
  })

  it('la tela anotada al crear descuenta del kardex y pasa a la orden nueva al reasignar', async () => {
    const repo = new LocalRepo()
    const [a] = await repo.registrarRollos([rollo('tela-oslo', 50, 1.5)])
    const o = await repo.crearOrdenCorte(orden('sat-wa', { telaId: 'tela-oslo', consumoTela: [{ rolloId: a.id, metros: 20 }] }))
    expect((await repo.listarMovimientosMaterial({ ordenCorteId: o.id })).map((m) => m.cantidad)).toEqual([-20])
    const nueva = await repo.reasignarSatelite(o.id, 'sat-wig', 'Sin cupo', 'Prueba')
    expect(await repo.listarMovimientosMaterial({ ordenCorteId: o.id })).toHaveLength(0)
    expect((await repo.listarMovimientosMaterial({ ordenCorteId: nueva.id })).map((m) => m.cantidad)).toEqual([-20])
    expect(saldoRollos(await repo.listarRollos(), await repo.listarMovimientosMaterial()).get(a.id)).toBe(30)
  })

  it('registra el consumo de tela por rollos, reemplaza el anterior y permite negativos', async () => {
    const repo = new LocalRepo()
    const [a, b] = await repo.registrarRollos([rollo('tela-oslo', 50, 1.48), rollo('tela-oslo', 40, 1.52)])
    const [otra] = await repo.registrarRollos([rollo('tela-london-azul', 40, 1.5)])
    const o = await repo.crearOrdenCorte(orden('sat-wa', { telaId: 'tela-oslo' }))
    let x = await repo.registrarConsumoCorte(o.id, [{ rolloId: a.id, metros: 50 }, { rolloId: b.id, metros: 12.345 }], 'Prueba')
    expect(x.telaUsada).toBe(62.35)
    expect(x.consumoTela).toHaveLength(2)
    expect((await repo.listarMovimientosMaterial({ ordenCorteId: o.id })).map((m) => m.cantidad)).toEqual([-50, -12.35])
    // Reemplaza: el rollo A se pasa (se anotó más de lo que traía) y no falla.
    x = await repo.registrarConsumoCorte(o.id, [{ rolloId: a.id, metros: 53 }], 'Prueba')
    expect(x.telaUsada).toBe(53)
    const movs = await repo.listarMovimientosMaterial({ ordenCorteId: o.id })
    expect(movs.map((m) => [m.tipo, m.cantidad])).toEqual([['CONSUMO_CORTE', -53]])
    expect(saldoRollos(await repo.listarRollos(), await repo.listarMovimientosMaterial()).get(a.id)).toBe(-3)
    // Números de movimiento no se reutilizan.
    const nums = (await repo.listarMovimientosMaterial()).map((m) => m.numero)
    expect(new Set(nums).size).toBe(nums.length)
    expect(Math.max(...nums)).toBe(6)
    // Validaciones.
    await expect(repo.registrarConsumoCorte(o.id, [{ rolloId: otra.id, metros: 5 }], 'Prueba')).rejects.toBeInstanceOf(RepoError)
    await expect(repo.registrarConsumoCorte(o.id, [{ rolloId: a.id, metros: 0 }], 'Prueba')).rejects.toBeInstanceOf(RepoError)
    await expect(repo.registrarConsumoCorte(o.id, [{ rolloId: a.id, metros: 5 }], '')).rejects.toBeInstanceOf(RepoError)
    await expect(repo.registrarConsumoCorte(o.id, [{ rolloId: a.id, metros: 5 }, { rolloId: a.id, metros: 2 }], 'Prueba'))
      .rejects.toBeInstanceOf(RepoError)
  })

  it('la entrega de insumos con la remisión descuenta del inventario', async () => {
    const repo = new LocalRepo()
    await repo.registrarMovimientoMaterial({
      fecha: hoy(), tipo: 'ENTRADA', material: 'INSUMO', materialId: 'CRE-AZ-12', cantidad: 100, registradoPor: 'Prueba',
    })
    const o = await repo.crearOrdenCorte(orden('sat-wa', { telaId: 'tela-velvet-azul' }))
    const r = await repo.registrarRemision({
      ordenCorteId: o.id, tipo: 'ENVIO', proceso: 'CONFECCION', terceroId: 'sat-wa', fecha: hoy(),
      lineas: [{ talla: '06', cantidad: 10 }, { talla: '08', cantidad: 20 }], registradoPor: 'Prueba',
      insumos: [
        { insumoId: 'CRE-AZ-12', insumo: 'Cremallera azul 12 cm', cantidad: 30 },
        { insumoId: 'ETQ-TALLA', insumo: 'Etiqueta de talla', cantidad: 30 },
        { insumo: 'Hilo (sin inventario)', cantidad: 2 },
      ],
    })
    const movs = (await repo.listarMovimientosMaterial()).filter((m) => m.tipo === 'ENTREGA_TALLER')
    expect(movs.map((m) => [m.materialId, m.cantidad])).toEqual([['CRE-AZ-12', -30], ['ETQ-TALLA', -30]])
    expect(movs[0]).toMatchObject({ remisionId: r.id, ordenCorteId: o.id, terceroId: 'sat-wa', material: 'INSUMO' })
    await expect(repo.registrarMovimientoMaterial({
      fecha: hoy(), tipo: 'ENTREGA_TALLER', material: 'INSUMO', materialId: 'CRE-AZ-12', cantidad: -1, registradoPor: 'Prueba',
    })).rejects.toBeInstanceOf(RepoError)
    await expect(repo.registrarMovimientoMaterial({
      fecha: hoy(), tipo: 'ENTRADA', material: 'INSUMO', materialId: 'NO-EXISTE', cantidad: 5, registradoPor: 'Prueba',
    })).rejects.toBeInstanceOf(RepoError)
  })

  it('la inspección con arreglos crea las remisiones de arreglo en la misma operación', async () => {
    const repo = new LocalRepo()
    const o = await loteEnCalidad(repo)
    const antes = (await repo.listarRemisiones()).length
    const x = await repo.registrarInspeccion(inspeccionConArreglos(o.id))
    const rems = await repo.listarRemisiones({ ordenCorteId: o.id })
    expect(rems).toHaveLength(antes + 2)
    const arr = rems.filter((r) => r.arreglo)
    expect(arr.map((r) => r.numero)).toEqual([antes + 1, antes + 2])
    expect(arr[0]).toMatchObject({
      tipo: 'ENVIO', arreglo: true, inspeccionId: x.id, proceso: 'CONFECCION', terceroId: 'sat-wa', fecha: hoy(),
      fechaEstimadaRegreso: masDias(hoy(), DIAS_ARREGLO), registradoPor: 'Julián',
      lineas: [{ talla: '06', tono: 'MO', cantidad: 2 }],
    })
    expect(arr[0].observaciones).toMatch(/costura/)
    expect(arr[1]).toMatchObject({
      tipo: 'ENVIO', arreglo: true, inspeccionId: x.id, proceso: 'TINTORERIA', terceroId: 'tin-california',
      lineas: [{ talla: '08', tono: 'MO', cantidad: 3 }],
    })
    // La baja no mueve inventario: no hay remisión para ella.
    expect(arr.some((r) => r.lineas.some((l) => l.cantidad === 1))).toBe(false)
    const bal = balanceLote(o, rems, await repo.listarInspecciones({ ordenCorteId: o.id }), [], hoy())
    expect(bal).toMatchObject({ enArreglo: 5, arregloPorEnviar: 0, bajas: 1, primera: 23, segunda: 1, pendienteCalidad: 0 })
    expect((await repo.getOrdenCorte(o.id))?.estado).toBe(bal.estado)
  })

  it('rechaza destinos que no cuadran sin guardar nada', async () => {
    const repo = new LocalRepo()
    const o = await loteEnCalidad(repo)
    const guardado = localStorage.getItem(CLAVE_LOCAL)
    const ok = inspeccionConArreglos(o.id)
    const malos: NuevaInspeccion[] = [
      // El arreglo de la línea 06 es 2 pero el destino solo manda 1.
      { ...ok, destinos: ok.destinos!.map((d, i) => (i === 0 ? { ...d, lineas: [{ talla: '06', tono: 'MO', cantidad: 1 }] } : d)) },
      // Sin destino para la baja.
      { ...ok, destinos: ok.destinos!.filter((d) => d.tipo !== 'BAJA') },
      // El segundo arreglo va a un tercero que no hace ese proceso (el primero sí está bien).
      { ...ok, destinos: ok.destinos!.map((d, i) => (i === 1 ? { ...d, terceroId: 'sat-wa' } : d)) },
      // El tercero no existe.
      { ...ok, destinos: ok.destinos!.map((d, i) => (i === 1 ? { ...d, terceroId: 'no-existe' } : d)) },
    ]
    for (const malo of malos) {
      await expect(repo.registrarInspeccion(malo)).rejects.toBeInstanceOf(RepoError)
      expect(localStorage.getItem(CLAVE_LOCAL)).toBe(guardado)
    }
    expect(await repo.listarInspecciones({ ordenCorteId: o.id })).toHaveLength(0)
    expect((await repo.listarRemisiones({ ordenCorteId: o.id })).some((r) => r.arreglo)).toBe(false)
  })

  it('recibe el arreglo con faltante y lo vuelve a pasar por calidad', async () => {
    const repo = new LocalRepo()
    const o = await loteEnCalidad(repo)
    await repo.registrarInspeccion(inspeccionConArreglos(o.id))
    const recibo = { ordenCorteId: o.id, tipo: 'RECIBO' as const, arreglo: true, fecha: hoy(), registradoPor: 'Prueba' }
    // No se recibe más de lo que el tercero tiene en arreglo.
    await expect(repo.registrarRemision({
      ...recibo, proceso: 'CONFECCION', terceroId: 'sat-wa', lineas: [{ talla: '06', tono: 'MO', cantidad: 3 }],
    })).rejects.toBeInstanceOf(RepoError)
    // La tintorería devuelve 2 de 3 y cierra: 1 queda como faltante de arreglo.
    await repo.registrarRemision({
      ...recibo, proceso: 'TINTORERIA', terceroId: 'tin-california', cierraEnvio: true,
      lineas: [{ talla: '08', tono: 'MO', cantidad: 2 }],
    })
    // Lo que volvió queda pendiente de calidad otra vez.
    let bal = balanceLote(o, await repo.listarRemisiones({ ordenCorteId: o.id }), await repo.listarInspecciones({ ordenCorteId: o.id }), [], hoy())
    expect(bal.pendienteCalidad).toBe(2)
    expect(bal.enArreglo).toBe(2)
    expect(bal.arreglos.find((a) => a.terceroId === 'tin-california')).toMatchObject({ enviado: 3, recibido: 2, faltante: 1, enPoder: 0 })
    // No se revisa más de lo que volvió.
    const re = (revisado: number, primera: number, segunda: number): NuevaInspeccion => ({
      ordenCorteId: o.id, fecha: hoy(), revisadoPor: 'Julián', motivos: segunda ? { TONO: segunda } : {},
      lineas: [{ talla: '08', tono: 'MO', revisado, primera, segunda, arreglo: 0, baja: 0 }],
    })
    await expect(repo.registrarInspeccion(re(3, 3, 0))).rejects.toBeInstanceOf(RepoError)
    await repo.registrarInspeccion(re(2, 1, 1))
    bal = balanceLote(o, await repo.listarRemisiones({ ordenCorteId: o.id }), await repo.listarInspecciones({ ordenCorteId: o.id }), [], hoy())
    expect(bal).toMatchObject({ pendienteCalidad: 0, primera: 24, segunda: 2, bajas: 1, enArreglo: 2 })
    // El satélite devuelve sus 2 y también se re-inspeccionan.
    await repo.registrarRemision({
      ...recibo, proceso: 'CONFECCION', terceroId: 'sat-wa', lineas: [{ talla: '06', tono: 'MO', cantidad: 2 }],
    })
    await repo.registrarInspeccion({
      ordenCorteId: o.id, fecha: hoy(), revisadoPor: 'Julián', motivos: {},
      lineas: [{ talla: '06', tono: 'MO', revisado: 2, primera: 2, segunda: 0, arreglo: 0, baja: 0 }],
    })
    bal = balanceLote(o, await repo.listarRemisiones({ ordenCorteId: o.id }), await repo.listarInspecciones({ ordenCorteId: o.id }), [], hoy())
    expect(bal).toMatchObject({ pendienteCalidad: 0, primera: 26, segunda: 2, bajas: 1, enArreglo: 0 })
    expect(bal.primera + bal.segunda + bal.bajas + 1).toBe(30)
  })

  it('el ejemplo trae un lote con arreglos, bajas y faltante de arreglo que cuadra', async () => {
    const repo = new LocalRepo()
    expect(await repo.cargarEjemplo()).toEqual([])
    const rems = await repo.listarRemisiones()
    const arr = rems.filter((r) => r.arreglo)
    expect(arr.filter((r) => r.tipo === 'ENVIO').map((r) => r.proceso).sort()).toEqual(['CONFECCION', 'TINTORERIA'])
    expect(arr.filter((r) => r.tipo === 'RECIBO')).toHaveLength(1)
    const o = (await repo.listarOrdenesCorte()).find((x) => x.id === arr[0].ordenCorteId)!
    const insps = await repo.listarInspecciones({ ordenCorteId: o.id })
    expect(insps).toHaveLength(2)
    const bal = balanceLote(
      o, rems.filter((r) => r.ordenCorteId === o.id), insps, await repo.listarIngresos({ ordenCorteId: o.id }), hoy(),
    )
    expect(bal).toMatchObject({ cortado: 120, enArreglo: 4, bajas: 3, primera: 107, segunda: 3, ingresado: 110, pendienteCalidad: 0 })
    const sat = bal.arreglos.find((a) => a.proceso === 'CONFECCION')!
    const tin = bal.arreglos.find((a) => a.proceso === 'TINTORERIA')!
    expect(sat).toMatchObject({ enviado: 6, recibido: 5, faltante: 1, enPoder: 0 })
    expect(tin).toMatchObject({ enviado: 4, recibido: 0, enPoder: 4, atrasado: true })
    // 2 faltante en confección + 1 faltante de arreglo + lo demás = lo cortado.
    expect(bal.primera + bal.segunda + bal.bajas + bal.enArreglo + 2 + 1).toBe(bal.cortado)
  })

  it('precarga el catálogo de códigos de barras y asigna los nuevos en serie', async () => {
    const repo = new LocalRepo()
    const cat = await repo.listarCodigosBarras()
    expect(cat).toHaveLength(CODIGOS_CATALOGO.length)
    expect(cat.find((c) => c.sku === 'PT-BC-06-NG')?.codigo).toBe('77000000001')
    const res = await repo.asignarCodigosBarras(['PT-BC-06-NG', 'PT-ZZ-06-NG', 'PT-ZZ-08-NG', 'PT-ZZ-06-NG'])
    expect(res.map((c) => [c.sku, c.codigo])).toEqual([
      ['PT-BC-06-NG', '77000000001'], ['PT-ZZ-06-NG', '77000001057'], ['PT-ZZ-08-NG', '77000001058'],
    ])
    expect((await repo.asignarCodigosBarras(['PT-ZZ-08-NG']))[0].codigo).toBe('77000001058')
    expect(await repo.listarCodigosBarras()).toHaveLength(CODIGOS_CATALOGO.length + 2)
  })
})
