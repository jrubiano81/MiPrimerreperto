import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { cobrosTercero } from '../../domain/liquidacion'
import { PROCESOS, type EstadoLote, type Proceso } from '../../domain/types'
import { fecha, money, NOMBRE_PROCESO, num } from '../format'
import type { Datos } from '../hooks'
import { calidadPorTerceroUi } from './calidadUi'
import { AvisoCalculo, Barra, Rango } from './comunes'
import {
  agruparPorOrden, calcularBalances, CHIP_ESTADO, descargarCSV, diasEntre, enRango, estadoDe, intentar, mapaTerceros,
  NOMBRE_ESTADO, NOMBRE_TIPO, pct, terceroDeProceso,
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

    // Calidad por tercero (v3): arreglos, dañadas y cobros. Aquí las fechas son las de calidad / del recibo.
    let errorCalidad: string | null = null
    const cal = calidadPorTerceroUi(datos.ordenes, datos.remisiones, datos.inspecciones, bal.porOrden,
      { desde: desde || undefined, hasta: hasta || undefined })
    const calidad = datos.maestros.terceros
      .map((t) => {
        const c = cal.get(t.id)
        const liq = intentar(() => cobrosTercero(t.id, desde || undefined, hasta || undefined,
          datos.ordenes, datos.remisiones, datos.inspecciones, datos.maestros))
        if (!liq.ok) errorCalidad ??= liq.error
        const cobros = liq.ok ? liq.v : []
        const cobroFaltantes = cobros.filter((x) => x.tipo === 'FALTANTE').reduce((a, x) => a + x.subtotal, 0)
        const cobroBajas = cobros.filter((x) => x.tipo === 'BAJA').reduce((a, x) => a + x.subtotal, 0)
        return { t, c, cobroFaltantes, cobroBajas }
      })
      .filter(({ c, cobroFaltantes, cobroBajas }) =>
        (c && (c.arreglos > 0 || c.bajas > 0 || c.enArreglo > 0)) || cobroFaltantes > 0 || cobroBajas > 0)
      .sort((a, b) => (b.c?.arreglos ?? 0) - (a.c?.arreglos ?? 0) || (b.c?.bajas ?? 0) - (a.c?.bajas ?? 0))
    return { error: bal.error ?? errorCalidad, conteo, abiertas, total: ordenes.length, filas, resumen, calidad }
  }, [datos, hoyStr, desde, hasta, proceso])

  const maxEstado = Math.max(1, ...ORDEN_ESTADOS.map((e) => r.conteo[e]))
  const csv = () => descargarCSV(`cumplimiento_${desde || 'inicio'}_a_${hasta || hoyStr}`, [
    ['Código', 'Referencia', 'Proceso', 'Tercero', 'Envío', 'Recibo', 'Días reales', 'Días estimados', 'Estado'],
    ...r.filas.map((f) => [f.o.codigoSatelite, f.o.referenciaCod, NOMBRE_PROCESO[f.p.proceso], f.t?.nombre ?? '',
      f.p.primeraFechaEnvio ?? '', f.enCurso ? '' : f.p.ultimaFechaRecibo ?? '', f.real, f.estimado ?? '',
      f.enCurso ? (f.tarde ? 'Atrasado' : 'En curso') : f.tarde ? 'Tarde' : 'A tiempo']),
  ])
  const csvCalidad = () => descargarCSV(`calidad_terceros_${desde || 'inicio'}_a_${hasta || hoyStr}`, [
    ['Tercero', 'Tipo', 'Revisadas', 'Arreglos', '% arreglos', 'Dañadas', '% dañadas', 'En arreglo hoy',
      'Arreglos atrasados', 'Cobro faltantes', 'Cobro dañadas', 'Total cobros'],
    ...r.calidad.map(({ t, c, cobroFaltantes, cobroBajas }) => [t.nombre, NOMBRE_TIPO[t.tipo], c?.revisadas ?? 0,
      c?.arreglos ?? 0, c?.porcentajeArreglo ?? 0, c?.bajas ?? 0, c?.porcentajeBaja ?? 0, c?.enArreglo ?? 0,
      c?.arreglosAtrasados ?? 0, cobroFaltantes, cobroBajas, cobroFaltantes + cobroBajas]),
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
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>Las fechas filtran por la fecha de la orden de corte (arreglos y dañadas: por la fecha de calidad).</p>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={csv}>Descargar cumplimiento (Excel)</button>
          <button type="button" className="btn" onClick={csvCalidad}>Descargar arreglos y dañadas (Excel)</button>
        </div>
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
        <div className={s.titulo}>
          <h2>Arreglos y dañadas por tercero</h2>
          <span className="muted" style={{ fontSize: 13 }}>por fecha de calidad · cobros a precio por mayor</span>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Tercero</th><th className="n">Revisadas</th><th className="n">Arreglos</th><th className="n">%</th>
                <th className="n">Dañadas</th><th className="n">%</th><th className="n">En arreglo hoy</th><th className="n">Cobros</th>
              </tr>
            </thead>
            <tbody>
              {r.calidad.length === 0 && <tr><td colSpan={8} className={s.sinDatos}>Sin arreglos ni dañadas en estas fechas.</td></tr>}
              {r.calidad.map(({ t, c, cobroFaltantes, cobroBajas }, i) => (
                <tr key={t.id}>
                  <td>
                    {t.prefijo && <span className="codigo">{t.prefijo} </span>}{t.nombre}
                    {i === 0 && (c?.arreglos ?? 0) > 0 && <> <span className="chip bad">Más arreglos</span></>}
                  </td>
                  <td className="n">{num(c?.revisadas ?? 0)}</td>
                  <td className="n">{num(c?.arreglos ?? 0)}</td>
                  <td className="n">{c && c.revisadas > 0 ? pct(c.porcentajeArreglo) : '—'}</td>
                  <td className="n">{num(c?.bajas ?? 0)}</td>
                  <td className="n">{c && c.revisadas > 0 ? pct(c.porcentajeBaja) : '—'}</td>
                  <td className="n">
                    {(c?.arreglosAtrasados ?? 0) > 0 ? <span className="chip bad">{num(c?.enArreglo ?? 0)}</span> : num(c?.enArreglo ?? 0)}
                  </td>
                  <td className="n" title={`Faltantes ${money(cobroFaltantes)} · Dañadas ${money(cobroBajas)}`}>{money(cobroFaltantes + cobroBajas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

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
