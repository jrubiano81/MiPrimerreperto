import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BODEGAS, type StockProducto } from '../../domain/types'
import { hoy, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Kpi, Segmento } from './comunes'
import { descargarCSV, intentar, nombreRef } from './util'
import { DIAS_AGOTA, DIAS_QUIETO, diasDePromedio, rotacion, stockActual, type EstadoRotacion, type FilaRotacion } from './ventasUi'
import s from './reportes.module.css'

const ESTADO: Record<EstadoRotacion, [string, string]> = {
  SIN_STOCK: ['Agotado', 'chip bad'],
  AGOTA: ['Se agota', 'chip bad'],
  NORMAL: ['Normal', 'chip ok'],
  QUIETO: ['Quieto', 'chip cu'],
}

type Filtro = 'TODO' | 'CORTAR' | 'QUIETO'

/** Rotación: ventas de los últimos 30 días contra el stock actual → días de inventario. Sugiere qué cortar. */
export default function TabRotacion({ datos }: { datos: Datos }) {
  const hoyStr = hoy()
  const [bodega, setBodega] = useState('')
  const [por, setPor] = useState<'REFERENCIA' | 'TALLA'>('REFERENCIA')
  const [filtro, setFiltro] = useState<Filtro>('TODO')
  const m = datos.maestros

  const r = useMemo(() => {
    const st = intentar(() => stockActual(datos))
    const stock: StockProducto[] = st.ok ? st.v : []
    const diasPromedio = diasDePromedio(datos.ventas, hoyStr, 30)
    const filas = intentar(() => rotacion(datos.ventas, stock, hoyStr, { dias: 30, bodega: bodega || undefined, por, diasPromedio }))
    return {
      diasPromedio,
      error: st.ok ? (filas.ok ? null : filas.error) : st.error,
      filas: filas.ok ? filas.v : [] as FilaRotacion[],
    }
  }, [datos, hoyStr, bodega, por])

  const cortar = r.filas.filter((f) => f.estado === 'AGOTA' || f.estado === 'SIN_STOCK')
  const quietos = r.filas.filter((f) => f.estado === 'QUIETO')
  const visibles = filtro === 'CORTAR' ? cortar : filtro === 'QUIETO' ? quietos : r.filas
  const quietasPrendas = quietos.reduce((a, f) => a + f.stock, 0)
  const nombre = (f: FilaRotacion) => `${f.referenciaCod} ${nombreRef(m, f.referenciaCod)}${f.talla ? ' · talla ' + f.talla : ''}`

  const csv = () => descargarCSV(`rotacion_${hoyStr}${bodega ? '_' + bodega : ''}`, [
    ['Referencia', 'Talla', 'Vendidas 30 días', 'Stock', 'Días de inventario', 'Estado'],
    ...r.filas.map((f) => [`${f.referenciaCod} ${nombreRef(m, f.referenciaCod)}`, f.talla ?? '', f.vendidas, f.stock, f.diasInventario ?? '', ESTADO[f.estado][0]]),
  ])

  return (
    <>
      <div className="panel no-print">
        <div className={s.filtros}>
          <label className={s.filtroAncho}>Sitio
            <select value={bodega} onChange={(e) => setBodega(e.target.value)}>
              <option value="">Todos (bodega y puestos)</option>
              {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
            </select>
          </label>
          <div className={s.filtroAncho}>
            <Segmento valor={por} onCambio={setPor} opciones={[['REFERENCIA', 'Por referencia'], ['TALLA', 'Por talla']]} />
          </div>
        </div>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={csv}>Descargar (CSV)</button>
          <Link className="btn" to="/cortes/nueva" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Nueva orden de corte</Link>
        </div>
      </div>

      <AvisoCalculo error={r.error} />
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        Días de inventario = stock de hoy ÷ lo que se vende al día (promedio de los últimos 30 días).
        {r.diasPromedio < 30 && <> Las ventas empezaron hace {r.diasPromedio} {r.diasPromedio === 1 ? 'día' : 'días'}: por ahora se promedia con esos días y la cifra todavía es poco firme.</>}
        {' '}Menos de {DIAS_AGOTA} días: se agota, toca cortar. Más de {DIAS_QUIETO} días o sin ventas: mercancía quieta.
      </p>

      <div className={s.kpis}>
        <Kpi valor={cortar.length} texto="Para cortar" nota={`se agota en < ${DIAS_AGOTA} días`} alerta={cortar.length > 0} />
        <Kpi valor={quietos.length} texto="Quietas" nota={`${num(quietasPrendas)} prendas paradas`} cobre={quietos.length > 0} />
        <Kpi valor={r.filas.reduce((a, f) => a + Math.max(0, f.vendidas), 0)} texto="Vendidas en 30 días" />
        <Kpi valor={r.filas.reduce((a, f) => a + f.stock, 0)} texto="En stock hoy" />
      </div>

      <div className="panel">
        <div className={s.titulo}>
          <h2>Rotación</h2>
          <Segmento<Filtro> valor={filtro} onCambio={setFiltro}
            opciones={[['TODO', 'Todo'], ['CORTAR', `Para cortar (${cortar.length})`], ['QUIETO', `Quietas (${quietos.length})`]]} />
        </div>
        {visibles.length === 0 ? (
          <p className={s.sinDatos}>{r.filas.length === 0 ? 'No hay ventas ni stock para calcular la rotación.' : 'Nada en este filtro.'}</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr><th>{por === 'TALLA' ? 'Referencia · talla' : 'Referencia'}</th><th className="n">Vendidas 30 d</th><th className="n">Stock</th><th className="n">Días</th><th>Estado</th></tr>
              </thead>
              <tbody>
                {visibles.map((f) => (
                  <tr key={f.clave}>
                    <td>{nombre(f)}</td>
                    <td className="n">{num(f.vendidas)}</td>
                    <td className="n">{num(f.stock)}</td>
                    <td className="n">{f.diasInventario === null ? '—' : num(f.diasInventario)}</td>
                    <td><span className={ESTADO[f.estado][1]}>{ESTADO[f.estado][0]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
