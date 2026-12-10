import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PROCESOS, type EstadoLote, type Proceso } from '../../domain/types'
import { fecha, NOMBRE_PROCESO, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Barra, Rango } from './comunes'
import {
  agruparPorOrden, calcularBalances, CHIP_ESTADO, descargarCSV, diasEntre, enRango, estadoDe, mapaTerceros,
  NOMBRE_ESTADO, terceroDeProceso,
} from './util'
import s from './reportes.module.css'

const ORDEN_ESTADOS: EstadoLote[] = ['CORTADO', 'EN_PROCESO', 'EN_CALIDAD', 'TERMINADO', 'ANULADO']

/** Órdenes abiertas vs. cerradas y cumplimiento (días reales de cada proceso vs. días estimados del tercero). */
export default function TabCumplimiento({ datos, hoyStr }: { datos: Datos; hoyStr: string }) {
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [proceso, setProceso] = useState<Proceso | ''>('')

  const r = useMemo(() => {
    const bal = calcularBalances(datos, agruparPorOrden(datos), hoyStr)
    const terceros = mapaTerceros(datos.maestros)
    const ordenes = datos.ordenes.filter((o) => enRango(o.fecha, desde || undefined, hasta || undefined))

    const conteo: Record<EstadoLote, number> = { CORTADO: 0, EN_PROCESO: 0, EN_CALIDAD: 0, TERMINADO: 0, ANULADO: 0 }
    for (const o of ordenes) conteo[estadoDe(o, bal.porOrden.get(o.id))]++
    const abiertas = conteo.CORTADO + conteo.EN_PROCESO + conteo.EN_CALIDAD

    const filas = []
    for (const o of ordenes) {
      const b = bal.porOrden.get(o.id)
      if (!b) continue
      for (const p of b.procesos) {
        if (p.enviado <= 0 || !p.primeraFechaEnvio) continue
        if (proceso && p.proceso !== proceso) continue
        const terceroId = terceroDeProceso(o, p.proceso, p.terceroId)
        const t = terceroId ? terceros.get(terceroId) : undefined
        const enCurso = p.enPoder > 0 || !p.ultimaFechaRecibo
        const real = enCurso
          ? (p.diasEnTercero ?? diasEntre(p.primeraFechaEnvio, hoyStr))
          : diasEntre(p.primeraFechaEnvio, p.ultimaFechaRecibo!)
        const estimado = t?.diasEstimados
        const tarde = p.atrasado || (estimado !== undefined && real > estimado)
        filas.push({ o, p, t, real, estimado, enCurso, tarde })
      }
    }
    filas.sort((a, b) => Number(b.enCurso && b.tarde) - Number(a.enCurso && a.tarde) || b.real - a.real)

    // Resumen por tercero (solo procesos ya terminados).
    const porTercero = new Map<string, { nombre: string; n: number; aTiempo: number; sumaReal: number; estimado?: number }>()
    for (const f of filas) {
      if (f.enCurso || !f.t) continue
      const x = porTercero.get(f.t.id) ?? { nombre: f.t.nombre, n: 0, aTiempo: 0, sumaReal: 0, estimado: f.estimado }
      x.n++
      x.sumaReal += f.real
      if (!f.tarde) x.aTiempo++
      porTercero.set(f.t.id, x)
    }
    const resumen = [...porTercero.values()].sort((a, b) => b.n - a.n)
    return { error: bal.error, conteo, abiertas, total: ordenes.length, filas, resumen }
  }, [datos, hoyStr, desde, hasta, proceso])

  const maxEstado = Math.max(1, ...ORDEN_ESTADOS.map((e) => r.conteo[e]))
  const csv = () => descargarCSV(`cumplimiento_${desde || 'inicio'}_a_${hasta || hoyStr}`, [
    ['Código', 'Referencia', 'Proceso', 'Tercero', 'Envío', 'Recibo', 'Días reales', 'Días estimados', 'Estado'],
    ...r.filas.map((f) => [f.o.codigoSatelite, f.o.referenciaCod, NOMBRE_PROCESO[f.p.proceso], f.t?.nombre ?? '',
      f.p.primeraFechaEnvio ?? '', f.enCurso ? '' : f.p.ultimaFechaRecibo ?? '', f.real, f.estimado ?? '',
      f.enCurso ? (f.tarde ? 'Atrasado' : 'En curso') : f.tarde ? 'Tarde' : 'A tiempo']),
  ])

  return (
    <>
      <div className="panel no-print">
        <div className={s.filtros}>
          <Rango desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} />
          <label className={s.filtroAncho}>Proceso
            <select value={proceso} onChange={(e) => setProceso(e.target.value as Proceso | '')}>
              <option value="">Todos</option>
              {PROCESOS.map((p) => <option key={p} value={p}>{NOMBRE_PROCESO[p]}</option>)}
            </select>
          </label>
        </div>
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>Las fechas filtran por la fecha de la orden de corte.</p>
        <div className={s.botones}><button type="button" className="btn" onClick={csv}>Descargar cumplimiento (Excel)</button></div>
      </div>
      <AvisoCalculo error={r.error} />

      <div className={s.kpis}>
        <div className={s.kpi}><b>{num(r.abiertas)}</b><span>Órdenes abiertas</span></div>
        <div className={`${s.kpi}`}><b style={{ color: 'var(--ok)' }}>{num(r.conteo.TERMINADO)}</b><span>Cerradas (terminadas)</span></div>
        <div className={s.kpi}><b>{num(r.conteo.ANULADO)}</b><span>Anuladas</span></div>
        <div className={s.kpi}><b>{num(r.total)}</b><span>Total órdenes</span></div>
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Órdenes por estado</h2></div>
        {ORDEN_ESTADOS.map((e) => (
          <Barra key={e} nombre={<span className={CHIP_ESTADO[e]}>{NOMBRE_ESTADO[e]}</span>} valor={r.conteo[e]} maximo={maxEstado}
            texto={`${num(r.conteo[e])} ${r.conteo[e] === 1 ? 'orden' : 'órdenes'}`} />
        ))}
      </div>

      {r.resumen.length > 0 && (
        <div className="panel">
          <div className={s.titulo}><h2>Cumplimiento por tercero</h2><span className="muted" style={{ fontSize: 13 }}>procesos ya recibidos</span></div>
          <div className="scroll">
            <table>
              <thead><tr><th>Tercero</th><th className="n">Procesos</th><th className="n">A tiempo</th><th className="n">Días prom.</th><th className="n">Estimado</th></tr></thead>
              <tbody>
                {r.resumen.map((x) => {
                  const prom = x.sumaReal / x.n
                  const p = Math.round((x.aTiempo / x.n) * 100)
                  return (
                    <tr key={x.nombre}>
                      <td>{x.nombre}</td>
                      <td className="n">{num(x.n)}</td>
                      <td className="n"><span className={p >= 80 ? 'chip ok' : p >= 50 ? 'chip cu' : 'chip bad'}>{p} %</span></td>
                      <td className="n">{prom.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                      <td className="n">{x.estimado ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="panel">
        <div className={s.titulo}><h2>Detalle: días reales vs. estimados</h2></div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Código</th><th>Proceso</th><th>Tercero</th><th>Envío</th><th className="n">Real</th><th className="n">Estim.</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {r.filas.length === 0 && <tr><td colSpan={7} className={s.sinDatos}>Todavía no hay procesos con envíos.</td></tr>}
              {r.filas.map((f) => (
                <tr key={f.o.id + f.p.proceso}>
                  <td><Link className="codigo" to={`/lotes/${f.o.id}`}>{f.o.codigoSatelite}</Link> <span className="muted">{f.o.referenciaCod}</span></td>
                  <td>{NOMBRE_PROCESO[f.p.proceso]}</td>
                  <td>{f.t?.nombre ?? '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fecha(f.p.primeraFechaEnvio)}</td>
                  <td className="n">{num(f.real)}</td>
                  <td className="n">{f.estimado ?? '—'}</td>
                  <td>
                    {f.enCurso
                      ? <span className={f.tarde ? 'chip bad' : 'chip cu'}>{f.tarde ? 'Atrasado' : 'En curso'}</span>
                      : <span className={f.tarde ? 'chip bad' : 'chip ok'}>
                          {f.tarde ? `Tarde${f.estimado !== undefined ? ` +${f.real - f.estimado}` : ''}` : 'A tiempo'}
                        </span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
