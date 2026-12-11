import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { cobrosTercero } from '../../domain/liquidacion'
import { calidadPorTercero, cortesPorSatelite, type FilaCalidadTercero, type FilaCortesPorSatelite } from '../../domain/reportes'
import { fecha, hoy, money, num } from '../format'
import { useDatos } from '../hooks'
import { arreglosAtrasadosPorTercero } from '../reportes/calidadUi'
import { AvisoCalculo, Estado, Rango, Segmento } from '../reportes/comunes'
import { cargaPorTercero, prendasEnPoder } from '../reportes/produccion'
import {
  agruparPorOrden, calcularBalances, codigosSatelite, diasEntre, estadoDe, intentar, NOMBRE_ETAPA, pct, sumaCurva,
} from '../reportes/util'
import s from '../reportes/reportes.module.css'

type Filtro = 'proceso' | 'terminados' | 'todos'
type Orden = 'carga' | 'arreglos'

/** Tablero de talleres satélite: carga, calidad, cumplimiento y lotes de cada uno. */
export default function Satelites() {
  const { datos, error } = useDatos()
  const hoyStr = hoy()
  const [abierto, setAbierto] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('proceso')
  const [orden, setOrden] = useState<Orden>('carga')
  const [desde, setDesde] = useState(() => hoyStr.slice(0, 8) + '01')
  const [hasta, setHasta] = useState(hoyStr)

  const r = useMemo(() => {
    if (!datos) return null
    const g = agruparPorOrden(datos)
    const bal = calcularBalances(datos, g, hoyStr)
    const vivas = datos.ordenes.filter((o) => o.estado !== 'ANULADO')
    const carga = cargaPorTercero(prendasEnPoder(vivas, bal.porOrden).filter((e) => e.proceso === 'CONFECCION' || e.proceso === 'GARRA'))
    const rep = intentar(() =>
      cortesPorSatelite(datos.ordenes, datos.remisiones, datos.inspecciones, datos.ingresos, datos.maestros, hoyStr))
    const filas = new Map<string, FilaCortesPorSatelite>(rep.ok ? rep.v.map((f) => [f.sateliteId, f]) : [])
    const periodo = { desde: desde || undefined, hasta: hasta || undefined }
    const cal = intentar(() => calidadPorTercero(datos.ordenes, datos.remisiones, datos.inspecciones, datos.maestros, periodo))
    const calidad = new Map<string, FilaCalidadTercero>(cal.ok ? cal.v.map((f) => [f.terceroId, f]) : [])
    const atrasoArreglo = arreglosAtrasadosPorTercero(bal.porOrden)
    let errorCobros: string | null = cal.ok ? null : cal.error

    const tarjetas = datos.maestros.terceros
      .filter((t) => t.tipo === 'SATELITE')
      .map((t) => {
        const c = carga.get(t.id)
        const lotes = vivas
          .filter((o) => o.sateliteId === t.id)
          .map((o) => {
            const b = bal.porOrden.get(o.id)
            const est = estadoDe(o, b)
            // Días: en el proceso actual si un tercero lo tiene; si no, desde el corte hasta hoy.
            const enCurso = b?.procesos.find((p) => p.enPoder > 0)
            const dias = enCurso?.diasEnTercero ?? (est === 'TERMINADO' ? undefined : diasEntre(o.fecha, hoyStr))
            return { o, b, est, dias, atrasado: !!b?.procesos.some((p) => p.atrasado), unidades: b?.cortado ?? sumaCurva(o.curva) }
          })
          .sort((a, b) => b.o.fecha.localeCompare(a.o.fecha) || b.o.consecutivoSatelite - a.o.consecutivoSatelite)
        // Cobros del periodo (faltantes y dañadas a precio por mayor), del cálculo de la liquidación.
        const liq = intentar(() => cobrosTercero(t.id, desde || undefined, hasta || undefined,
          datos.ordenes, datos.remisiones, datos.inspecciones, datos.maestros))
        if (!liq.ok) errorCobros ??= liq.error
        const cobros = liq.ok ? liq.v : []
        return {
          t, lotes, fila: filas.get(t.id), codigos: codigosSatelite(datos.ordenes, t),
          unidades: c?.unidades ?? 0, lotesEnPoder: c?.lotes.size ?? 0, atrasados: c?.atrasados.size ?? 0,
          cal: calidad.get(t.id), arreglosAtrasados: atrasoArreglo.get(t.id) ?? 0, cobros, totalCobros: cobros.reduce((a, x) => a + x.subtotal, 0),
        }
      })
      .sort((a, b) =>
        (orden === 'arreglos'
          ? (b.cal?.arreglos ?? 0) - (a.cal?.arreglos ?? 0) || (b.cal?.enArreglo ?? 0) - (a.cal?.enArreglo ?? 0)
          : 0) ||
        b.unidades - a.unidades || Number(b.t.activo) - Number(a.t.activo) || a.t.nombre.localeCompare(b.t.nombre))
    const maxArreglos = Math.max(0, ...tarjetas.map((x) => x.cal?.arreglos ?? 0))
    return { tarjetas, maxArreglos, error: bal.error ?? (rep.ok ? null : rep.error) ?? errorCobros }
  }, [datos, hoyStr, desde, hasta, orden])

  if (!datos || !r) return <Estado titulo="Satélites" error={error} />

  return (
    <section className="page">
      <h1>Satélites</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {orden === 'carga' ? 'Ordenados por carga: el que más prendas tiene va primero.' : 'Ordenados por arreglos: el que más devolvió calidad va primero.'}
        {' '}Toca uno para ver sus lotes.
      </p>
      <div className="panel no-print">
        <div className={s.filtros}>
          <Rango desde={desde} hasta={hasta} onDesde={setDesde} onHasta={setHasta} />
        </div>
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 10px' }}>
          Las fechas aplican a arreglos, dañadas y cobros (por fecha de calidad o del recibo). Lo "en poder" es de hoy.
        </p>
        <Segmento<Orden> valor={orden} onCambio={setOrden} opciones={[['carga', 'Por carga'], ['arreglos', 'Por arreglos']]} />
      </div>
      <AvisoCalculo error={r.error} />
      {r.tarjetas.length === 0 && (
        <div className={`panel ${s.vacio}`}>
          <p>No hay satélites registrados.</p>
          <Link className="btn primary" to="/maestros" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Ir a Maestros</Link>
        </div>
      )}
      <div className={s.tarjetas}>
        {r.tarjetas.map(({ t, lotes, fila, codigos, unidades, lotesEnPoder, atrasados, cal, arreglosAtrasados, cobros, totalCobros }) => {
          const ver = abierto === t.id
          const visibles = lotes.filter((l) =>
            filtro === 'todos' ? true : filtro === 'terminados' ? l.est === 'TERMINADO' : l.est !== 'TERMINADO')
          const cap = t.capacidadSemanal ?? 0
          return (
            <article key={t.id} className={s.tarjeta}>
              <button type="button" className={s.tarjetaCab} aria-expanded={ver} onClick={() => setAbierto(ver ? null : t.id)}>
                <div className={s.tarjetaNombre}>
                  <span className={s.prefijo}>{t.prefijo ?? '—'}</span>
                  <b style={{ fontSize: 17 }}>{t.nombre}</b>
                  {!t.activo && <span className="chip">Inactivo</span>}
                  {atrasados > 0 && <span className="chip bad">{atrasados} atrasado{atrasados > 1 ? 's' : ''}</span>}
                  {r.maxArreglos > 0 && cal?.arreglos === r.maxArreglos && <span className="chip bad">Más arreglos</span>}
                  {arreglosAtrasados > 0 && <span className="chip bad">Arreglo atrasado</span>}
                </div>
                <div className="muted" style={{ fontSize: 14 }}>
                  Último código: <span className="codigo">{codigos.ultimo ?? 'ninguno'}</span> · Siguiente: <span className="codigo">{codigos.siguiente}</span>
                </div>
                <div className={s.datos}>
                  <Dato v={num(unidades)} t={cap > 0 ? `en poder (cap. ${num(cap)}/sem)` : 'prendas en poder'} malo={cap > 0 && unidades > cap} />
                  <Dato v={num(lotesEnPoder)} t="lotes en poder" />
                  <Dato v={num(atrasados)} t="atrasados" malo={atrasados > 0} />
                  <Dato v={fila ? pct(fila.porcentajeSegunda) : '—'} t="% de segunda" />
                  <Dato v={fila?.diasPromedio != null ? num(Math.round(fila.diasPromedio)) : '—'} t={`días prom.${t.diasEstimados ? ` (esperado ${t.diasEstimados})` : ''}`}
                    malo={!!(fila?.diasPromedio != null && t.diasEstimados && fila.diasPromedio > t.diasEstimados)} />
                  <Dato v={fila ? num(fila.faltantes) : '—'} t="faltantes acumulados" malo={!!fila && fila.faltantes > 0} />
                  <Dato v={num(cal?.enArreglo ?? 0)} t="en arreglo hoy" malo={arreglosAtrasados > 0} />
                  <Dato v={cal && cal.revisado > 0 ? pct(cal.porcentajeArreglo) : '—'} t={`arreglos (${num(cal?.arreglos ?? 0)} und.)`}
                    malo={(cal?.arreglos ?? 0) > 0 && cal?.arreglos === r.maxArreglos} />
                  <Dato v={num(cal?.bajas ?? 0)} t="dañadas en el periodo" malo={(cal?.bajas ?? 0) > 0} />
                  <Dato v={money(totalCobros)} t="cobros del periodo" malo={totalCobros > 0} />
                </div>
                <span className={s.abrir}>{ver ? 'Ocultar lotes ▲' : `Ver lotes (${lotes.length}) ▼`}</span>
              </button>
              {ver && (
                <div className={s.tarjetaCuerpo}>
                  {cobros.length > 0 && (
                    <>
                      <h3 style={{ fontSize: 15, margin: '0 0 6px' }}>Cobros del periodo</h3>
                      <div className="scroll" style={{ marginBottom: 12 }}>
                        <table>
                          <thead>
                            <tr><th>Código</th><th>Ref.</th><th>Tipo</th><th>Fecha</th><th className="n">Und.</th><th className="n">Precio mayor</th><th className="n">Subtotal</th></tr>
                          </thead>
                          <tbody>
                            {cobros.map((x, i) => (
                              <tr key={`${x.ordenCorteId}-${x.tipo}-${x.fecha}-${i}`}>
                                <td><Link className="codigo" to={`/lotes/${x.ordenCorteId}`}>{x.codigoSatelite}</Link></td>
                                <td>{x.referenciaCod}</td>
                                <td>{x.tipo === 'BAJA' ? 'Dañada' : 'Faltante'}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>{fecha(x.fecha)}</td>
                                <td className="n">{num(x.unidades)}</td>
                                <td className="n">{money(x.valorUnitario)}</td>
                                <td className="n">{money(x.subtotal)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                  <Segmento<Filtro> valor={filtro} onCambio={setFiltro}
                    opciones={[['proceso', 'En proceso'], ['terminados', 'Terminados'], ['todos', 'Todos']]} />
                  {visibles.length === 0 ? (
                    <p className="muted">No hay lotes en esta vista.</p>
                  ) : (
                    <div className="scroll" style={{ marginTop: 10 }}>
                      <table>
                        <thead>
                          <tr><th>Código</th><th>Ref.</th><th className="n">Und.</th><th>Etapa</th><th className="n">Días</th></tr>
                        </thead>
                        <tbody>
                          {visibles.map(({ o, b, est, dias, atrasado, unidades: u }) => (
                            <tr key={o.id}>
                              <td><Link className="codigo" to={`/lotes/${o.id}`}>{o.codigoSatelite}</Link></td>
                              <td>{o.referenciaCod}</td>
                              <td className="n">{num(u)}</td>
                              <td>{est === 'TERMINADO' ? <span className="chip ok">Terminado</span> : b ? NOMBRE_ETAPA[b.etapaActual] : 'Cortado'}</td>
                              <td className="n">{dias === undefined ? '—' : atrasado ? <span className="chip bad">{dias}</span> : dias}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}

function Dato({ v, t, malo }: { v: string; t: string; malo?: boolean }) {
  return <div className={`${s.dato} ${malo ? s.datoMalo : ''}`}><b>{v}</b><span>{t}</span></div>
}
