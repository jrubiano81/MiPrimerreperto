// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { balanceLote } from '../domain/balance'
import type { NuevaOrdenCorte } from '../domain/types'
import { CLAVE_LOCAL, LocalRepo } from './localRepo'
import { RepoError } from './repo'

const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)

const orden = (sateliteId = 'sat-wa'): NuevaOrdenCorte => ({
  sateliteId, fecha: hoy(), referenciaCod: 'SK',
  curva: { INDIGO: { '06': 10, '08': 20 } }, telaUsada: { INDIGO: 30 }, unidadTela: 'm', trazo: {},
  ruta: ['CONFECCION', 'TINTORERIA', 'ACABADO'], creadoPor: 'Prueba',
})

describe('LocalRepo', () => {
  beforeEach(() => localStorage.clear())

  it('siembra los maestros reales la primera vez', async () => {
    const m = await new LocalRepo().getMaestros()
    expect(m.terceros.filter((t) => t.tipo === 'SATELITE').map((t) => t.prefijo)).toEqual(['WA', 'WIG', 'WIM', 'JSQ'])
    expect(m.referencias).toHaveLength(15)
    expect(m.tonos).toHaveLength(12)
    expect(m.telas).toHaveLength(8)
    expect(localStorage.getItem(CLAVE_LOCAL)).not.toBeNull()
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
      lineas: [{ talla: '06', base: 'INDIGO', cantidad: 11 }], registradoPor: 'Prueba',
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
      lineas: [{ talla: '06', base: 'INDIGO', cantidad: 10 }], registradoPor: 'Prueba',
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
    await repo.borrarTodo()
    expect(await repo.listarOrdenesCorte({ incluirAnuladas: true })).toHaveLength(0)
  })
})
