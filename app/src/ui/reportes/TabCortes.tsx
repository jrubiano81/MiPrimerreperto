import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { cortesPorSatelite } from '../../domain/reportes'
import { fecha, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Rango } from './comunes'
import {
  agruparPorOrden, calcularBalances, CHIP_ESTADO, descargarCSV, enRango, estadoDe, intentar, NOMBRE_ESTADO, pct,
  sumaCurva,
} from './util'
import s from './reportes.module.css'

/** Reporte: a qué satélite fue cada corte, filtrable por fechas y por satélite. */
export default function TabCortes({ datos, hoyStr }: { datos: Datos; hoyStr: string }) {
  const [desde, setDesde] = useState(hoyStr.slice(0, 8) + '01')
  const [hasta, setHasta] = useState(hoyStr)
  const [satId, setSatId] = useState('')
  const satelites = datos.maestros.terceros.filter((t) => t.tipo === 'SATELITE')

  const r = useMemo(() => {
    const filtro = { desde: desde || undefined, hasta: hasta || undefined }
    const rep = intentar(() => cortesPorSatelite(
      datos.ordenes, datos.remisiones, datos.inspecciones, datos.ingresos, datos.maestros, hoyStr, filtro))
    const filas = (rep.ok ? rep.v : [])
      .filter((f) => !satId || f.sateliteId === satId)
      .sort((a, b) => b.unidadesCortadas - a.unidadesCortadas)
    const bal = calcularBalances(datos, agruparPorOrden(datos), hoyStr)
    const ordenes = datos.ordenes
      .filter((o) => (!satId || o.sateliteId === satId) && enRango(o.fecha, filtro.desde, filtro.hasta))
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero)
      .map((o) => ({ o, cortado: sumaCurva(o.curva), est: estadoDe(o, bal.porOrden.get(o.id)) }))
    const tot = filas.reduce(
      (a, f) => ({
        ordenes: a.ordenes + f.ordenes, cortadas: a.cortadas + f.unidadesCortadas, enPoder: a.enPoder + f.enPoder,
        recibidas: a.recibidas + f.recibidas, faltantes: a.faltantes + f.faltantes, segundas: a.segundas + f.segundas,
        atrasadas: a.atrasadas + f.atrasadas,
      }),
      { ordenes: 0, cortadas: 0, enPoder: 0, recibidas: 0, faltantes: 0, segundas: 0, atrasadas: 0 })
    return { filas, ordenes, tot, error: rep.ok ? bal.error : rep.error }
  }, [datos, hoyStr, desde, hasta, satId])

  const satNombre = (id: string) => satelites.find((t) => t.id === id)
  const rango = `${desde || 'inicio'}_a_${hasta || hoyStr}`

  const csvResumen = () => descargarCSV(`cortes-por-satelite_${rango}`, [
    ['Prefijo', 'Satélite', 'Órdenes', 'Cortadas', 'En poder', 'Recibidas', 'Faltantes', 'Segundas', '% segunda', 'Días promedio', 'Atrasadas'],
    ...r.filas.map((f) => [f.prefijo, f.nombre, f.ordenes, f.unidadesCortadas, f.enPoder, f.recibidas, f.faltantes,
      f.segundas, pct(f.porcentajeSegunda), f.diasPromedio == null ? '' : Math.round(f.diasPromedio), f.atrasadas]),
  ])
  const csvOrdenes = () => descargarCSV(`ordenes-por-satelite_${rango}`, [
    ['Código', 'No. orden', 'Fecha', 'Satélite', 'Referencia', 'Colección', 'Cortado', 'Estado'],
    ...r.ordenes.map(({ o, cortado, est }) => [o.codigoSatelite, o.numero, o.fecha, satNombre(o.sateliteId)?.nombre ?? '',
      o.referenciaCod, o.coleccion ?? '', cortado, NOMBRE_ESTADO[est]]),
  ])

  return (
    <>
      <div className="panel no-print">
        <div className={s.filtros}>
          <Rango desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} />
          <label className={s.filtroAncho}>Satélite
            <select value={satId} onChange={(e) => setSatId(e.target.value)}>
              <option value="">Todos</option>
              {satelites.map((t) => <option key={t.id} value={t.id}>{t.prefijo ? `${t.prefijo} — ` : ''}{t.nombre}</option>)}
            </select>
          </label>
        </div>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={() => { setDesde(hoyStr.slice(0, 8) + '01'); setHasta(hoyStr) }}>Este mes</button>
          <button type="button" className="btn" onClick={() => { setDesde(''); setHasta('') }}>Todo</button>
          <button type="button" className="btn" onClick={csvResumen}>Descargar resumen (Excel)</button>
          <button type="button" className="btn" onClick={csvOrdenes}>Descargar órdenes (Excel)</button>
        </div>
      </div>
      <AvisoCalculo error={r.error} />

      <div className="panel">
        <div className={s.titulo}><h2>Resumen por satélite</h2><span className="muted" style={{ fontSize: 13 }}>Toca un satélite para ver sus órdenes</span></div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Satélite</th><th className="n">Órdenes</th><th className="n">Cortadas</th><th className="n">En poder</th>
                <th className="n">Recibidas</th><th className="n">Faltantes</th><th className="n">% 2da</th>
                <th className="n">Días prom.</th><th className="n">Atrasadas</th>
              </tr>
            </thead>
            <tbody>
              {r.filas.length === 0 && <tr><td colSpan={9} className={s.sinDatos}>No hay cortes en estas fechas.</td></tr>}
              {r.filas.map((f) => (
                <tr key={f.sateliteId} className={`${s.fila} ${satId === f.sateliteId ? s.filaSel : ''}`}
                  onClick={() => setSatId(satId === f.sateliteId ? '' : f.sateliteId)}>
                  <td><span className="codigo">{f.prefijo}</span> {f.nombre}</td>
                  <td className="n">{num(f.ordenes)}</td>
                  <td className="n">{num(f.unidadesCortadas)}</td>
                  <td className="n">{num(f.enPoder)}</td>
                  <td className="n">{num(f.recibidas)}</td>
                  <td className="n">{f.faltantes > 0 ? <span className="chip bad">{num(f.faltantes)}</span> : 0}</td>
                  <td className="n">{pct(f.porcentajeSegunda)}</td>
                  <td className="n">{f.diasPromedio == null ? '—' : num(Math.round(f.diasPromedio))}</td>
                  <td className="n">{f.atrasadas > 0 ? <span className="chip bad">{f.atrasadas}</span> : 0}</td>
                </tr>
              ))}
              {r.filas.length > 1 && (
                <tr className={s.total}>
                  <td>Total</td><td className="n">{num(r.tot.ordenes)}</td><td className="n">{num(r.tot.cortadas)}</td>
                  <td className="n">{num(r.tot.enPoder)}</td><td className="n">{num(r.tot.recibidas)}</td>
                  <td className="n">{num(r.tot.faltantes)}</td><td className="n"></td><td className="n"></td>
                  <td className="n">{num(r.tot.atrasadas)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className={s.titulo}>
          <h2>Órdenes {satId ? `de ${satNombre(satId)?.nombre ?? ''}` : 'de todos los satélites'}</h2>
          <span className="muted" style={{ fontSize: 13 }}>{r.ordenes.length} órdenes</span>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Código</th><th>Fecha</th>{!satId && <th>Satélite</th>}<th>Ref.</th><th className="n">Cortado</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {r.ordenes.length === 0 && <tr><td colSpan={6} className={s.sinDatos}>Sin órdenes.</td></tr>}
              {r.ordenes.map(({ o, cortado, est }) => (
                <tr key={o.id}>
                  <td><Link className="codigo" to={`/lotes/${o.id}`}>{o.codigoSatelite}</Link></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fecha(o.fecha)}</td>
                  {!satId && <td>{satNombre(o.sateliteId)?.nombre ?? '—'}</td>}
                  <td>{o.referenciaCod}</td>
                  <td className="n" style={est === 'ANULADO' ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{num(cortado)}</td>
                  <td><span className={CHIP_ESTADO[est]}>{NOMBRE_ESTADO[est]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
