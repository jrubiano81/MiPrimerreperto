import { useMemo, useState } from 'react'
import { reporteTintoreria } from '../../domain/reportes'
import { BASES } from '../../domain/types'
import { hoy, money, NOMBRE_BASE, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Barra, Rango } from './comunes'
import { descargarCSV, intentar, nombreRef, nombreTono } from './util'
import s from './reportes.module.css'

/** Reporte de tintorería en dos tablas: colores primarios (base del corte) y secundarios (tono). */
export default function TabTintoreria({ datos }: { datos: Datos }) {
  const hoyStr = hoy()
  const [desde, setDesde] = useState(hoyStr.slice(0, 8) + '01')
  const [hasta, setHasta] = useState(hoyStr)
  const [tinId, setTinId] = useState('')
  const tintorerias = datos.maestros.terceros.filter((t) => t.tipo === 'TINTORERIA')
  const m = datos.maestros

  const r = useMemo(() => {
    const rep = intentar(() => reporteTintoreria(datos.ordenes, datos.remisiones, datos.maestros, {
      desde: desde || undefined, hasta: hasta || undefined, terceroId: tinId || undefined,
    }))
    if (!rep.ok) {
      return {
        error: rep.error, prim: [], bases: [], totBase: {} as Partial<Record<string, number>>, totPrim: 0, sec: [],
        porTono: [] as [string, number][], totSec: { e: 0, r: 0, p: 0 }, costo: 0,
      }
    }
    const v = rep.v
    // Primarios: una fila por referencia, una columna por base.
    const refs = new Map<string, Partial<Record<string, number>>>()
    for (const p of v.primarios) {
      if (p.unidades <= 0) continue
      const fila = refs.get(p.referenciaCod) ?? {}
      fila[p.base] = (fila[p.base] ?? 0) + p.unidades
      refs.set(p.referenciaCod, fila)
    }
    const bases = BASES.filter((b) => v.primarios.some((p) => p.base === b && p.unidades > 0))
    const prim = [...refs.entries()]
      .map(([ref, porBase]) => ({ ref, porBase, total: Object.values(porBase).reduce<number>((a, n) => a + (n ?? 0), 0) }))
      .sort((a, b) => b.total - a.total)
    const totBase: Partial<Record<string, number>> = {}
    for (const b of bases) totBase[b] = prim.reduce((a, f) => a + (f.porBase[b] ?? 0), 0)
    const totPrim = prim.reduce((a, f) => a + f.total, 0)

    // Secundarios: solo tonos con cantidad (lista dinámica).
    const sec = v.secundarios
      .filter((x) => x.enviadas > 0 || x.recibidas > 0 || x.enPoder > 0)
      .sort((a, b) => a.referenciaCod.localeCompare(b.referenciaCod) || b.enviadas - a.enviadas)
    const tonos = new Map<string, number>()
    for (const x of sec) tonos.set(x.tono, (tonos.get(x.tono) ?? 0) + x.enviadas)
    const porTono = [...tonos.entries()].sort((a, b) => b[1] - a[1])
    const totSec = sec.reduce((a, x) => ({ e: a.e + x.enviadas, r: a.r + x.recibidas, p: a.p + x.enPoder }), { e: 0, r: 0, p: 0 })
    return { error: null, prim, bases, totBase, totPrim, sec, porTono, totSec, costo: v.costoEstimado }
  }, [datos, desde, hasta, tinId])

  const maxTono = Math.max(1, ...r.porTono.map(([, n]) => n))
  const rango = `${desde || 'inicio'}_a_${hasta || hoyStr}`
  const csv = () => descargarCSV(`tintoreria_${rango}`, [
    ['COLORES PRIMARIOS (base)'],
    ['Referencia', ...r.bases.map((b) => NOMBRE_BASE[b]), 'Total'],
    ...r.prim.map((f) => [`${f.ref} ${nombreRef(m, f.ref)}`, ...r.bases.map((b) => f.porBase[b] ?? 0), f.total]),
    ['Total', ...r.bases.map((b) => r.totBase[b] ?? 0), r.totPrim],
    [],
    ['COLORES SECUNDARIOS (tono)'],
    ['Referencia', 'Tono', 'Enviadas', 'Recibidas', 'En tintorería'],
    ...r.sec.map((x) => [`${x.referenciaCod} ${nombreRef(m, x.referenciaCod)}`, `${x.tono} ${nombreTono(m, x.tono)}`, x.enviadas, x.recibidas, x.enPoder]),
    ['Total', '', r.totSec.e, r.totSec.r, r.totSec.p],
    [],
    ['Costo estimado', r.costo],
  ])

  return (
    <>
      <div className="panel no-print">
        <div className={s.filtros}>
          <Rango desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} />
          <label className={s.filtroAncho}>Tintorería
            <select value={tinId} onChange={(e) => setTinId(e.target.value)}>
              <option value="">Todas</option>
              {tintorerias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
        </div>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={() => { setDesde(hoyStr.slice(0, 8) + '01'); setHasta(hoyStr) }}>Este mes</button>
          <button type="button" className="btn" onClick={() => { setDesde(''); setHasta('') }}>Todo</button>
          <button type="button" className="btn" onClick={csv}>Descargar (Excel)</button>
        </div>
      </div>
      <AvisoCalculo error={r.error} />

      <div className={s.kpis}>
        <div className={s.kpi}><b>{num(r.totPrim)}</b><span>Prendas enviadas (por base)</span></div>
        <div className={s.kpi}><b>{num(r.totSec.r)}</b><span>Recibidas con tono</span></div>
        <div className={s.kpi}><b>{num(r.totSec.p)}</b><span>Hoy en tintorería</span></div>
        <div className={`${s.kpi} ${s.kpiCobre}`}><b>{money(r.costo)}</b><span>Costo estimado</span></div>
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>1. Colores primarios</h2><span className="muted" style={{ fontSize: 13 }}>base con la que se cortó</span></div>
        <div className="scroll">
          <table>
            <thead><tr><th>Referencia</th>{r.bases.map((b) => <th key={b} className="n">{NOMBRE_BASE[b]}</th>)}<th className="n">Total</th></tr></thead>
            <tbody>
              {r.prim.length === 0 && <tr><td colSpan={r.bases.length + 2} className={s.sinDatos}>Nada enviado a tintorería en estas fechas.</td></tr>}
              {r.prim.map((f) => (
                <tr key={f.ref}>
                  <td><b>{f.ref}</b> <span className="muted">{nombreRef(m, f.ref)}</span></td>
                  {r.bases.map((b) => <td key={b} className="n">{f.porBase[b] ? num(f.porBase[b] ?? 0) : <span className="muted">—</span>}</td>)}
                  <td className="n"><b>{num(f.total)}</b></td>
                </tr>
              ))}
              {r.prim.length > 1 && (
                <tr className={s.total}><td>Total</td>{r.bases.map((b) => <td key={b} className="n">{num(r.totBase[b] ?? 0)}</td>)}<td className="n">{num(r.totPrim)}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>2. Colores secundarios</h2><span className="muted" style={{ fontSize: 13 }}>tono con el que entra a inventario</span></div>
        {r.porTono.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            {r.porTono.map(([tono, n]) => (
              <Barra key={tono} nombre={<><b>{tono}</b> {nombreTono(m, tono)}</>} valor={n} maximo={maxTono} texto={`${num(n)} enviadas`} />
            ))}
          </div>
        )}
        <div className="scroll">
          <table>
            <thead><tr><th>Referencia</th><th>Tono</th><th className="n">Enviadas</th><th className="n">Recibidas</th><th className="n">En tintorería</th></tr></thead>
            <tbody>
              {r.sec.length === 0 && <tr><td colSpan={5} className={s.sinDatos}>Sin tonos en estas fechas.</td></tr>}
              {r.sec.map((x) => (
                <tr key={x.referenciaCod + x.tono}>
                  <td><b>{x.referenciaCod}</b></td>
                  <td>{x.tono} <span className="muted">{nombreTono(m, x.tono)}</span></td>
                  <td className="n">{num(x.enviadas)}</td>
                  <td className="n">{num(x.recibidas)}</td>
                  <td className="n">{x.enPoder > 0 ? <span className="chip cu">{num(x.enPoder)}</span> : 0}</td>
                </tr>
              ))}
              {r.sec.length > 1 && (
                <tr className={s.total}><td colSpan={2}>Total</td><td className="n">{num(r.totSec.e)}</td><td className="n">{num(r.totSec.r)}</td><td className="n">{num(r.totSec.p)}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
