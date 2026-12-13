import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { metros, money, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Rango } from './comunes'
import { eficienciaCorte } from '../../domain/materialesReportes'
import { descargarCSV, intentar, nombreRef, pct } from './util'
import s from './reportes.module.css'

const signo = (v: number) => (v > 0 ? '+' : '')
/** Más tela de la estándar = rojo; menos = verde. */
const colorDif = (v: number | null) => (v === null || v === 0 ? undefined : v > 0 ? 'var(--bad)' : 'var(--ok)')
const mDif = (v: number | null) => (v === null ? '—' : signo(v) + metros(v))
const pDif = (v: number | null) => (v === null ? '—' : signo(v) + pct(v))
const $Dif = (v: number | null) => (v === null ? '—' : signo(v) + money(v))

/** Eficiencia de corte: tela estándar (piezas × consumo de la referencia) contra la tela que de verdad se gastó. */
export default function TabEficiencia({ datos, hoyStr }: { datos: Datos; hoyStr: string }) {
  const [desde, setDesde] = useState(hoyStr.slice(0, 8) + '01')
  const [hasta, setHasta] = useState(hoyStr)
  const [ref, setRef] = useState('')
  const [tela, setTela] = useState('')
  const m = datos.maestros

  const r = useMemo(() => {
    const x = intentar(() => eficienciaCorte(datos.ordenes, datos.maestros, datos.rollos, {
      desde: desde || undefined, hasta: hasta || undefined, referenciaCod: ref || undefined, telaId: tela || undefined,
    }))
    return x.ok ? { ...x.v, error: null } : { filas: [], porReferencia: [], total: null, enKilos: 0, error: x.error }
  }, [datos, desde, hasta, ref, tela])

  const csv = () => descargarCSV(`eficiencia-corte_${desde || 'inicio'}_a_${hasta || hoyStr}`, [
    ['Código', 'Fecha', 'Referencia', 'Tela', 'Piezas', 'Consumo m/prenda', 'Tela estándar (m)', 'Tela real (m)',
      'Diferencia (m)', 'Diferencia %', 'Precio m', 'Valor diferencia (COP)'],
    ...r.filas.map((f) => [f.orden.codigoSatelite, f.orden.fecha, f.orden.referenciaCod, f.telaNombre, f.piezas, f.consumoM,
      f.estandarM, f.realM, f.difM, f.difPct, Math.round(f.precioM), f.valorDif]),
    [],
    ['TOTALES POR REFERENCIA'],
    ['Referencia', 'Órdenes', 'Piezas', 'Tela estándar (m)', 'Tela real (m)', 'Diferencia (m)', 'Diferencia %',
      'Valor diferencia (COP)', 'Órdenes sin consumo estándar'],
    ...r.porReferencia.map((t) => [`${t.referenciaCod} ${nombreRef(m, t.referenciaCod)}`, t.ordenes, t.piezas, t.estandarM,
      t.realM, t.difM, t.difPct, t.valorDif, t.sinConsumo]),
    ...(r.total ? [['Total', r.total.ordenes, r.total.piezas, r.total.estandarM, r.total.realM, r.total.difM, r.total.difPct,
      r.total.valorDif, r.total.sinConsumo]] : []),
  ])

  const t = r.total
  return (
    <>
      <div className="panel no-print">
        <div className={s.filtros}>
          <Rango desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} />
          <label>Referencia
            <select value={ref} onChange={(e) => setRef(e.target.value)}>
              <option value="">Todas</option>
              {m.referencias.map((x) => <option key={x.cod} value={x.cod}>{x.cod} · {x.nombre}</option>)}
            </select>
          </label>
          <label>Tela
            <select value={tela} onChange={(e) => setTela(e.target.value)}>
              <option value="">Todas</option>
              {m.telas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          </label>
        </div>
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>
          Tela estándar = piezas × consumo de la referencia. Tela real = la anotada en la orden (o lo sacado de los rollos).
          Solo órdenes con tela registrada en metros. Diferencia positiva = se gastó más tela de la estándar.
        </p>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={() => { setDesde(hoyStr.slice(0, 8) + '01'); setHasta(hoyStr) }}>Este mes</button>
          <button type="button" className="btn" onClick={() => { setDesde(''); setHasta('') }}>Todo</button>
          <button type="button" className="btn" onClick={csv}>Descargar (Excel)</button>
        </div>
      </div>
      <AvisoCalculo error={r.error} />

      {t && (
        <div className={s.kpis}>
          <div className={s.kpi}><b>{num(t.ordenes)}</b><span>Órdenes con tela</span><small>{num(t.piezas)} piezas comparables</small></div>
          <div className={s.kpi}><b>{metros(t.realM)}</b><span>Tela real</span><small>estándar {metros(t.estandarM)}</small></div>
          <div className={`${s.kpi} ${t.difM > 0 ? s.kpiAlerta : ''}`}><b>{pDif(t.difPct)}</b><span>Diferencia</span><small>{mDif(t.difM)}</small></div>
          <div className={`${s.kpi} ${t.valorDif > 0 ? s.kpiAlerta : s.kpiCobre}`}><b>{$Dif(t.valorDif)}</b><span>Valor de la diferencia</span></div>
        </div>
      )}
      {r.enKilos > 0 && (
        <p className="muted" style={{ fontSize: 13 }}>{num(r.enKilos)} {r.enKilos === 1 ? 'orden anotó' : 'órdenes anotaron'} la tela en kilos y no se comparan.</p>
      )}

      <div className="panel">
        <div className={s.titulo}><h2>Por orden</h2></div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Código</th><th>Tela</th><th className="n">Piezas</th><th className="n">Estándar</th><th className="n">Real</th>
                <th className="n">Diferencia</th><th className="n">%</th><th className="n">Valor</th>
              </tr>
            </thead>
            <tbody>
              {r.filas.length === 0 && <tr><td colSpan={8} className={s.sinDatos}>No hay órdenes con tela registrada en estos filtros.</td></tr>}
              {r.filas.map((f) => (
                <tr key={f.orden.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Link className="codigo" to={`/lotes/${f.orden.id}`}>{f.orden.codigoSatelite}</Link> <span className="muted">{f.orden.referenciaCod}</span>
                  </td>
                  <td>{f.telaNombre}</td>
                  <td className="n">{num(f.piezas)}</td>
                  <td className="n">{f.estandarM === null ? <span className="muted" title="La referencia no tiene consumo estándar">sin consumo</span> : metros(f.estandarM)}</td>
                  <td className="n">{metros(f.realM)}</td>
                  <td className="n" style={{ color: colorDif(f.difM) }}>{mDif(f.difM)}</td>
                  <td className="n" style={{ color: colorDif(f.difM) }}>{pDif(f.difPct)}</td>
                  <td className="n" style={{ color: colorDif(f.valorDif) }}>{$Dif(f.valorDif)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Totales por referencia</h2></div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Referencia</th><th className="n">Órdenes</th><th className="n">Piezas</th><th className="n">Estándar</th><th className="n">Real</th>
                <th className="n">Diferencia</th><th className="n">%</th><th className="n">Valor</th>
              </tr>
            </thead>
            <tbody>
              {r.porReferencia.length === 0 && <tr><td colSpan={8} className={s.sinDatos}>Sin datos.</td></tr>}
              {r.porReferencia.map((x) => (
                <tr key={x.referenciaCod}>
                  <td>
                    <b>{x.referenciaCod}</b> <span className="muted">{nombreRef(m, x.referenciaCod)}</span>
                    {x.sinConsumo > 0 && <small className="muted" style={{ display: 'block' }}>{x.sinConsumo} sin consumo estándar</small>}
                  </td>
                  <td className="n">{num(x.ordenes)}</td>
                  <td className="n">{num(x.piezas)}</td>
                  <td className="n">{metros(x.estandarM)}</td>
                  <td className="n">{metros(x.realM)}</td>
                  <td className="n" style={{ color: colorDif(x.difM) }}>{mDif(x.difM)}</td>
                  <td className="n" style={{ color: colorDif(x.difM) }}>{pDif(x.difPct)}</td>
                  <td className="n" style={{ color: colorDif(x.valorDif) }}>{$Dif(x.valorDif)}</td>
                </tr>
              ))}
              {t && r.porReferencia.length > 1 && (
                <tr className={s.total}>
                  <td>Total</td><td className="n">{num(t.ordenes)}</td><td className="n">{num(t.piezas)}</td>
                  <td className="n">{metros(t.estandarM)}</td><td className="n">{metros(t.realM)}</td>
                  <td className="n">{mDif(t.difM)}</td><td className="n">{pDif(t.difPct)}</td><td className="n">{$Dif(t.valorDif)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
