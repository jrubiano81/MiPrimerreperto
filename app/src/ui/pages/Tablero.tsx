import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { fecha, hoy, num, NOMBRE_PROCESO } from '../format'
import { useDatos } from '../hooks'
import { AvisoCalculo, Barra, Estado, Kpi } from '../reportes/comunes'
import { cargaPorTercero, prendasEnPoder } from '../reportes/produccion'
import { agruparPorOrden, calcularBalances, estadoDe, mapaTerceros, NOMBRE_TIPO } from '../reportes/util'
import s from '../reportes/reportes.module.css'

/** Tablero de producción: lo que el dueño mira cada mañana. */
export default function Tablero() {
  const { datos, error } = useDatos()
  const hoyStr = hoy()

  const r = useMemo(() => {
    if (!datos) return null
    const vivas = datos.ordenes.filter((o) => o.estado !== 'ANULADO')
    const g = agruparPorOrden(datos)
    const bal = calcularBalances(datos, g, hoyStr)
    const enPoder = prendasEnPoder(vivas, bal.porOrden)
    const terceros = mapaTerceros(datos.maestros)
    const suma = (procs: string[]) =>
      enPoder.filter((e) => procs.includes(e.proceso)).reduce((a, e) => a + e.unidades, 0)

    let abiertos = 0, pendCalidad = 0, faltantes = 0
    const lotesAtrasados = new Set<string>()
    for (const o of vivas) {
      const b = bal.porOrden.get(o.id)
      const est = estadoDe(o, b)
      if (est !== 'TERMINADO') abiertos++
      if (!b) continue
      pendCalidad += b.pendienteCalidad
      faltantes += b.faltanteTotal
      if (b.procesos.some((p) => p.atrasado)) lotesAtrasados.add(o.id)
    }
    const mes = hoyStr.slice(0, 7)
    const ingresadasMes = datos.ingresos
      .filter((i) => i.fecha.slice(0, 7) === mes)
      .reduce((a, i) => a + i.lineas.reduce((x, l) => x + l.cantidad, 0), 0)

    const atrasados = enPoder.filter((e) => e.atrasado).sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0))

    const carga = cargaPorTercero(enPoder)
    const filasCarga = datos.maestros.terceros
      .filter((t) => (t.activo && t.capacidadSemanal) || (carga.get(t.id)?.unidades ?? 0) > 0)
      .map((t) => ({ t, ...(carga.get(t.id) ?? { unidades: 0, lotes: new Set<string>(), atrasados: new Set<string>() }) }))
      .sort((a, b) => b.unidades - a.unidades)
    const maxCarga = Math.max(1, ...filasCarga.map((f) => f.unidades))

    const ordenPorId = new Map(datos.ordenes.map((o) => [o.id, o]))
    const ultimos = [...datos.remisiones]
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.numero ?? 0) - (a.numero ?? 0))
      .slice(0, 10)

    return {
      vivas, bal, terceros, abiertos, pendCalidad, faltantes, ingresadasMes, atrasados, filasCarga, maxCarga,
      ordenPorId, ultimos, lotesAtrasados: lotesAtrasados.size,
      enSatelites: suma(['CONFECCION', 'GARRA']), enTintoreria: suma(['TINTORERIA']), enAcabados: suma(['ACABADO']),
    }
  }, [datos, hoyStr])

  if (!datos || !r) return <Estado titulo="Tablero" error={error} />

  if (r.vivas.length === 0) {
    return (
      <section className="page">
        <h1>Tablero</h1>
        <div className={`panel ${s.vacio}`}>
          <p><b>Todavía no hay órdenes de corte.</b></p>
          <p className="muted">Todo empieza en la orden de corte: elige el satélite y el sistema le da su código (WA001…).</p>
          <Link className="btn primary" to="/cortes/nueva" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
            Crear la primera orden de corte
          </Link>
        </div>
      </section>
    )
  }

  const nombre = (id?: string) => (id ? r.terceros.get(id)?.nombre ?? '—' : '—')

  return (
    <section className="page">
      <h1>Tablero</h1>
      <p className="muted" style={{ marginTop: 0 }}>Hoy, {fecha(hoyStr)}</p>
      <AvisoCalculo error={r.bal.error} />

      <div className={s.kpis}>
        <Kpi valor={r.abiertos} texto="Lotes abiertos" to="/cortes" />
        <Kpi valor={r.enSatelites} texto="Prendas en satélites" to="/satelites" />
        <Kpi valor={r.enTintoreria} texto="En tintorería" />
        <Kpi valor={r.enAcabados} texto="En acabados" />
        <Kpi valor={r.pendCalidad} texto="Pendientes de calidad" cobre={r.pendCalidad > 0} />
        <Kpi valor={r.faltantes} texto="Faltantes (unidades)" nota="por reclamar a terceros" alerta={r.faltantes > 0} to="/pagos" />
        <Kpi valor={r.lotesAtrasados} texto="Lotes atrasados" alerta={r.lotesAtrasados > 0} />
        <Kpi valor={r.ingresadasMes} texto="Ingresadas este mes" nota="a bodega" />
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Atrasados</h2>{r.atrasados.length > 0 && <span className="chip bad">{r.atrasados.length}</span>}</div>
        {r.atrasados.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Ningún lote atrasado. ¡Bien!</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Código</th><th>Ref.</th><th>Tercero</th><th>Proceso</th><th className="n">Días</th><th className="n">En poder</th></tr>
              </thead>
              <tbody>
                {r.atrasados.map((e) => (
                  <tr key={e.orden.id + e.proceso}>
                    <td><Link className="codigo" to={`/lotes/${e.orden.id}`}>{e.orden.codigoSatelite}</Link></td>
                    <td>{e.orden.referenciaCod}</td>
                    <td>{nombre(e.terceroId)}</td>
                    <td>{NOMBRE_PROCESO[e.proceso]}</td>
                    <td className="n"><span className="chip bad">{e.dias ?? '—'}</span></td>
                    <td className="n">{num(e.unidades)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Carga por tercero</h2><span className="muted" style={{ fontSize: 13 }}>prendas en su poder</span></div>
        {r.filasCarga.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Ningún tercero tiene prendas en este momento.</p>
        ) : (
          r.filasCarga.map(({ t, unidades, lotes, atrasados }) => {
            const cap = t.capacidadSemanal ?? 0
            return (
              <Barra
                key={t.id}
                nombre={<>{t.prefijo && <b>{t.prefijo} </b>}{t.nombre}</>}
                valor={unidades}
                maximo={cap > 0 ? cap : r.maxCarga}
                colorPorCarga={cap > 0}
                texto={
                  <>
                    {num(unidades)} {cap > 0 ? `de ${num(cap)} por semana (${Math.round((unidades / cap) * 100)} %)` : 'prendas'}
                    {' · '}{lotes.size} {lotes.size === 1 ? 'lote' : 'lotes'}
                    {atrasados.size > 0 && <span style={{ color: 'var(--bad)' }}> · {atrasados.size} atrasado{atrasados.size > 1 ? 's' : ''}</span>}
                    {' · '}{NOMBRE_TIPO[t.tipo]}
                  </>
                }
              />
            )
          })
        )}
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Últimos movimientos</h2></div>
        {r.ultimos.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aún no hay envíos ni recibos.</p>
        ) : (
          <ul className={s.movs}>
            {r.ultimos.map((m) => {
              const o = r.ordenPorId.get(m.ordenCorteId)
              const und = m.lineas.reduce((a, l) => a + l.cantidad + (l.defecto ?? 0), 0)
              return (
                <li key={m.id}>
                  <Link to={`/lotes/${m.ordenCorteId}`}>
                    <span className={m.tipo === 'ENVIO' ? 'chip cu' : 'chip ok'}>{m.tipo === 'ENVIO' ? 'Envío' : 'Recibo'}</span>
                    <span className={s.mov}>
                      <span className="codigo">{o?.codigoSatelite ?? '—'}</span> · {NOMBRE_PROCESO[m.proceso]} · {nombre(m.terceroId)}
                      <small>{fecha(m.fecha)} · {num(und)} prendas{m.insumos?.length ? ' · con insumos' : ''}</small>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <p className="muted" style={{ fontSize: 12 }}>
        Las cifras se actualizan solas cuando alguien registra un movimiento.
      </p>
    </section>
  )
}
