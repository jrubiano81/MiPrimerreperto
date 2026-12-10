import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { costoLote, type CostoLote } from '../../domain/costos'
import type { OrdenCorte } from '../../domain/types'
import { money, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Rango } from './comunes'
import { agruparPorOrden, descargarCSV, enRango, intentar } from './util'
import s from './reportes.module.css'

const COLS: [keyof CostoLote, string][] = [
  ['tela', 'Tela'], ['confeccion', 'Confección'], ['tintoreria', 'Tintorería'], ['garra', 'Garra'],
  ['acabado', 'Acabado'], ['insumos', 'Insumos'],
]

/** Costo real por lote: tela, procesos e insumos, y lo que cuesta cada prenda buena (1ra). */
export default function TabCostos({ datos, hoyStr }: { datos: Datos; hoyStr: string }) {
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')

  const r = useMemo(() => {
    const g = agruparPorOrden(datos)
    let error: string | null = null
    const filas: { o: OrdenCorte; c: CostoLote }[] = []
    for (const o of datos.ordenes) {
      if (o.estado === 'ANULADO' || !enRango(o.fecha, desde || undefined, hasta || undefined)) continue
      const c = intentar(() => costoLote(o, g.remisiones.get(o.id) ?? [], g.inspecciones.get(o.id) ?? [],
        g.ingresos.get(o.id) ?? [], datos.maestros))
      if (c.ok) filas.push({ o, c: c.v })
      else error ??= c.error
    }
    filas.sort((a, b) => b.o.fecha.localeCompare(a.o.fecha) || b.o.numero - a.o.numero)
    const tot = { tela: 0, confeccion: 0, tintoreria: 0, garra: 0, acabado: 0, insumos: 0, total: 0, unidadesPrimera: 0 }
    for (const { c } of filas) for (const k of Object.keys(tot) as (keyof typeof tot)[]) tot[k] += c[k] as number
    return { filas, tot, error }
  }, [datos, desde, hasta])

  const csv = () => descargarCSV(`costo-por-lote_${desde || 'inicio'}_a_${hasta || hoyStr}`, [
    ['Código', 'Fecha', 'Referencia', ...COLS.map(([, t]) => t), 'Total', 'Prendas 1ra', 'Costo por prenda buena'],
    ...r.filas.map(({ o, c }) => [o.codigoSatelite, o.fecha, o.referenciaCod, ...COLS.map(([k]) => c[k] as number), c.total,
      c.unidadesPrimera, c.costoPorPrendaBuena ?? '']),
  ])
  // Promedio solo con los lotes que ya tienen primera (los que van en proceso aún no tienen todo su costo).
  const conPrimera = r.filas.filter(({ c }) => c.unidadesPrimera > 0)
  const unidadesConPrimera = conPrimera.reduce((a, { c }) => a + c.unidadesPrimera, 0)
  const promedio = unidadesConPrimera > 0 ? conPrimera.reduce((a, { c }) => a + c.total, 0) / unidadesConPrimera : null

  return (
    <>
      <div className="panel no-print">
        <div className={s.filtros}><Rango desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} /></div>
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>
          Costo real con lo que de verdad pasó: tela usada × precio, tarifas × prendas recibidas e insumos entregados.
          El costo por prenda buena se divide solo entre la primera.
        </p>
        <div className={s.botones}><button type="button" className="btn" onClick={csv}>Descargar (Excel)</button></div>
      </div>
      <AvisoCalculo error={r.error} />

      <div className={s.kpis}>
        <div className={s.kpi}><b>{num(r.filas.length)}</b><span>Lotes</span></div>
        <div className={s.kpi}><b>{money(r.tot.total)}</b><span>Costo total</span></div>
        <div className={s.kpi}><b>{num(r.tot.unidadesPrimera)}</b><span>Prendas de primera</span></div>
        <div className={`${s.kpi} ${s.kpiCobre}`}><b>{promedio === null ? '—' : money(promedio)}</b><span>Costo promedio por prenda buena</span><small>solo lotes con primera</small></div>
      </div>

      <div className="panel">
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Código</th>{COLS.map(([k, t]) => <th key={k} className="n">{t}</th>)}
                <th className="n">Total</th><th className="n">1ra</th><th className="n">$ / prenda buena</th>
              </tr>
            </thead>
            <tbody>
              {r.filas.length === 0 && <tr><td colSpan={COLS.length + 4} className={s.sinDatos}>No hay lotes en estas fechas.</td></tr>}
              {r.filas.map(({ o, c }) => (
                <tr key={o.id}>
                  <td style={{ whiteSpace: 'nowrap' }}><Link className="codigo" to={`/lotes/${o.id}`}>{o.codigoSatelite}</Link> <span className="muted">{o.referenciaCod}</span></td>
                  {COLS.map(([k]) => <td key={k} className="n">{(c[k] as number) ? money(c[k] as number) : <span className="muted">—</span>}</td>)}
                  <td className="n"><b>{money(c.total)}</b></td>
                  <td className="n">{num(c.unidadesPrimera)}</td>
                  <td className="n">{c.costoPorPrendaBuena === null ? <span className="muted">sin 1ra</span> : <b>{money(c.costoPorPrendaBuena)}</b>}</td>
                </tr>
              ))}
              {r.filas.length > 1 && (
                <tr className={s.total}>
                  <td>Total</td>{COLS.map(([k]) => <td key={k} className="n">{money(r.tot[k as keyof typeof r.tot])}</td>)}
                  <td className="n">{money(r.tot.total)}</td><td className="n">{num(r.tot.unidadesPrimera)}</td>
                  <td className="n">{promedio === null ? '—' : money(promedio)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
