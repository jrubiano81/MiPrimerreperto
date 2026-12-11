import { useMemo, useState } from 'react'
import { reporteTintoreria, type ReporteTintoreria } from '../../domain/reportes'
import { hoy, money, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Barra, Rango } from './comunes'
import { descargarCSV, intentar, nombreRef, nombreTono } from './util'
import s from './reportes.module.css'

type Secundario = ReporteTintoreria['secundarios'][number]
interface FilaTela { llave: string; tela: string; porRef: { ref: string; unidades: number }[]; total: number }

/** Reporte de tintorería en dos tablas: por tela de partida (la tela de la orden) y por tono (lo que sale de tintorería). */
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
        error: rep.error, prim: [] as FilaTela[], totPrim: 0, sec: [] as Secundario[],
        porTono: [] as [string, number][], totSec: { e: 0, r: 0, p: 0 }, costo: 0,
      }
    }
    const v = rep.v
    // Tabla 1: por tela de partida (la tela con que se cortó la orden). Una fila por tela, con el detalle por referencia.
    const telas = new Map<string, FilaTela>()
    for (const p of v.primarios) {
      if (p.unidades <= 0) continue
      const llave = p.telaId ?? `sin:${p.telaNombre}`
      let f = telas.get(llave)
      if (!f) telas.set(llave, (f = { llave, tela: p.telaNombre || 'Sin tela registrada', porRef: [], total: 0 }))
      f.porRef.push({ ref: p.referenciaCod, unidades: p.unidades })
      f.total += p.unidades
    }
    const prim = [...telas.values()].sort((a, b) => b.total - a.total)
    for (const f of prim) f.porRef.sort((a, b) => b.unidades - a.unidades || a.ref.localeCompare(b.ref))
    const totPrim = prim.reduce((a, f) => a + f.total, 0)

    // Tabla 2: por tono, solo tonos con cantidad (lista dinámica).
    const sec: Secundario[] = v.secundarios
      .filter((x) => x.enviadas > 0 || x.recibidas > 0 || x.enPoder > 0)
      .sort((a, b) => a.referenciaCod.localeCompare(b.referenciaCod) || b.enviadas - a.enviadas)
    const tonos = new Map<string, number>()
    for (const x of sec) tonos.set(x.tono, (tonos.get(x.tono) ?? 0) + x.enviadas)
    const porTono = [...tonos.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
    const totSec = sec.reduce((a, x) => ({ e: a.e + x.enviadas, r: a.r + x.recibidas, p: a.p + x.enPoder }), { e: 0, r: 0, p: 0 })
    return { error: null, prim, totPrim, sec, porTono, totSec, costo: v.costoEstimado }
  }, [datos, desde, hasta, tinId])

  const maxTono = Math.max(1, ...r.porTono.map(([, n]) => n))
  const rango = `${desde || 'inicio'}_a_${hasta || hoyStr}`
  const maxTela = Math.max(1, ...r.prim.map((f) => f.total))
  const csv = () => descargarCSV(`tintoreria_${rango}`, [
    ['POR TELA DE PARTIDA'],
    ['Tela', 'Referencia', 'Unidades'],
    ...r.prim.flatMap((f) => f.porRef.map((x) => [f.tela, `${x.ref} ${nombreRef(m, x.ref)}`, x.unidades])),
    ['Total', '', r.totPrim],
    [],
    ['POR TONO'],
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
        <div className={s.kpi}><b>{num(r.totPrim)}</b><span>Prendas enviadas</span></div>
        <div className={s.kpi}><b>{num(r.totSec.r)}</b><span>Recibidas con tono</span></div>
        <div className={s.kpi}><b>{num(r.totSec.p)}</b><span>Hoy en tintorería</span></div>
        <div className={`${s.kpi} ${s.kpiCobre}`}><b>{money(r.costo)}</b><span>Costo estimado</span></div>
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>1. Por tela de partida</h2><span className="muted" style={{ fontSize: 13 }}>tela con que se cortó la orden</span></div>
        {r.prim.length > 1 && (
          <div style={{ marginBottom: 12 }}>
            {r.prim.map((f) => (
              <Barra key={f.llave} nombre={f.tela} valor={f.total} maximo={maxTela} texto={`${num(f.total)} enviadas`} />
            ))}
          </div>
        )}
        <div className="scroll">
          <table>
            <thead><tr><th>Tela</th><th>Referencia</th><th className="n">Unidades</th></tr></thead>
            <tbody>
              {r.prim.length === 0 && <tr><td colSpan={3} className={s.sinDatos}>Nada enviado a tintorería en estas fechas.</td></tr>}
              {r.prim.map((f) => f.porRef.map((x, i) => (
                <tr key={f.llave + x.ref}>
                  <td>{i === 0 ? <b>{f.tela}</b> : <span className="muted">〃</span>}</td>
                  <td><b>{x.ref}</b> <span className="muted">{nombreRef(m, x.ref)}</span></td>
                  <td className="n">{num(x.unidades)}</td>
                </tr>
              )).concat(f.porRef.length > 1 ? [
                <tr key={f.llave + '|sub'}><td /><td className="muted">Subtotal {f.tela}</td><td className="n"><b>{num(f.total)}</b></td></tr>,
              ] : []))}
              {r.prim.length > 0 && (
                <tr className={s.total}><td colSpan={2}>Total</td><td className="n">{num(r.totPrim)}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>2. Por tono</h2><span className="muted" style={{ fontSize: 13 }}>tono con el que entra a inventario</span></div>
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
