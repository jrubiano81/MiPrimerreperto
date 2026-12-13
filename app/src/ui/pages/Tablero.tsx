import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { stockMateriales } from '../../domain/materiales'
import type { StockMaterial } from '../../domain/types'
import { fecha, hoy, metros, num, NOMBRE_PROCESO } from '../format'
import { useDatos } from '../hooks'
import BloqueVentasHoy from '../reportes/BloqueVentasHoy'
import { AvisoCalculo, Barra, Estado, Kpi } from '../reportes/comunes'
import { cargaPorTercero, prendasEnArreglo, prendasEnPoder } from '../reportes/produccion'
import { ordenesSinInsumos, type OrdenSinInsumos } from '../../domain/materialesReportes'
import { agruparPorOrden, calcularBalances, estadoDe, intentar, mapaTerceros, NOMBRE_TIPO } from '../reportes/util'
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

    let abiertos = 0, pendCalidad = 0, faltantes = 0, arregloPorEnviar = 0, bajas = 0
    const lotesAtrasados = new Set<string>()
    for (const o of vivas) {
      const b = bal.porOrden.get(o.id)
      const est = estadoDe(o, b)
      if (est !== 'TERMINADO') abiertos++
      if (!b) continue
      pendCalidad += b.pendienteCalidad
      faltantes += b.faltanteTotal
      arregloPorEnviar += b.arregloPorEnviar ?? 0
      bajas += b.bajas ?? 0
      if (b.procesos.some((p) => p.atrasado)) lotesAtrasados.add(o.id)
    }
    const mes = hoyStr.slice(0, 7)
    const ingresadasMes = datos.ingresos
      .filter((i) => i.fecha.slice(0, 7) === mes)
      .reduce((a, i) => a + i.lineas.reduce((x, l) => x + l.cantidad, 0), 0)

    const arreglos = prendasEnArreglo(vivas, bal.porOrden, datos.remisiones, hoyStr)
    const enArreglo = arreglos.reduce((a, e) => a + e.unidades, 0)
    const arreglosAtrasados = arreglos.filter((e) => e.atrasado).length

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

    // Inventario de telas e insumos: alertas.
    const inv = intentar(() => {
      const stock = stockMateriales(datos.maestros, datos.rollos, datos.movimientos, datos.ordenes)
      const insumos = stock
        .filter((x) => x.material === 'INSUMO' && (x.saldo < 0 || x.disponible < 0 || x.bajoMinimo))
        .sort((a, b) => a.disponible - b.disponible)
      const telas = stock.filter((x) => x.material === 'TELA' && (x.bajoMinimo || x.saldo < 0)).sort((a, b) => a.saldo - b.saldo)
      const sinInsumos = ordenesSinInsumos(datos.ordenes, stock, datos.movimientos, (o) => estadoDe(o, bal.porOrden.get(o.id)))
      return { insumos, telas, sinInsumos }
    })
    const inventario: { insumos: StockMaterial[]; telas: StockMaterial[]; sinInsumos: OrdenSinInsumos[]; error: string | null } =
      inv.ok ? { ...inv.v, error: null } : { insumos: [], telas: [], sinInsumos: [], error: inv.error }

    return {
      inventario,
      vivas, bal, terceros, abiertos, pendCalidad, faltantes, ingresadasMes, atrasados, filasCarga, maxCarga,
      ordenPorId, ultimos, lotesAtrasados: lotesAtrasados.size,
      arreglos, enArreglo, arreglosAtrasados, arregloPorEnviar, bajas,
      enSatelites: suma(['CONFECCION', 'GARRA']), enTintoreria: suma(['TINTORERIA']), enAcabados: suma(['ACABADO']),
    }
  }, [datos, hoyStr])

  if (!datos || !r) return <Estado titulo="Tablero" error={error} />

  if (r.vivas.length === 0) {
    return (
      <section className="page">
        <h1>Tablero</h1>
        <BloqueVentasHoy datos={datos} hoyStr={hoyStr} />
        <div className={`panel ${s.vacio}`}>
          <p><b>Todavía no hay órdenes de corte.</b></p>
          <p className="muted">Todo empieza en la orden de corte: elige el satélite y el sistema le da su código (WA001…).</p>
          <Link className="btn primary" to="/cortes/nueva" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
            Crear la primera orden de corte
          </Link>
        </div>
        <BloqueInventario inv={r.inventario} />
      </section>
    )
  }

  const nombre = (id?: string) => (id ? r.terceros.get(id)?.nombre ?? '—' : '—')

  return (
    <section className="page">
      <h1>Tablero</h1>
      <p className="muted" style={{ marginTop: 0 }}>Hoy, {fecha(hoyStr)}</p>
      <BloqueVentasHoy datos={datos} hoyStr={hoyStr} />
      <h2 style={{ fontSize: 18, margin: '4px 0 10px' }}>Producción</h2>
      <AvisoCalculo error={r.bal.error} />

      <div className={s.kpis}>
        <Kpi valor={r.abiertos} texto="Lotes abiertos" to="/cortes" />
        <Kpi valor={r.enSatelites} texto="Prendas en satélites" to="/satelites" />
        <Kpi valor={r.enTintoreria} texto="En tintorería" />
        <Kpi valor={r.enAcabados} texto="En acabados" />
        <Kpi valor={r.pendCalidad} texto="Pendientes de calidad" cobre={r.pendCalidad > 0} />
        <Kpi valor={r.enArreglo} texto="En arreglo"
          nota={r.arreglosAtrasados > 0 ? `${r.arreglosAtrasados} atrasado${r.arreglosAtrasados > 1 ? 's' : ''}` : 'con los terceros'}
          alerta={r.arreglosAtrasados > 0} cobre={r.enArreglo > 0 && r.arreglosAtrasados === 0} />
        <Kpi valor={r.faltantes} texto="Faltantes (unidades)" nota="por reclamar a terceros" alerta={r.faltantes > 0} to="/pagos" />
        <Kpi valor={r.bajas} texto="Dañadas (bajas)" nota="se cobran a precio por mayor" alerta={r.bajas > 0} to="/pagos" />
        <Kpi valor={r.lotesAtrasados} texto="Lotes atrasados" alerta={r.lotesAtrasados > 0} />
        <Kpi valor={r.ingresadasMes} texto="Ingresadas este mes" nota="a bodega" />
      </div>

      <BloqueInventario inv={r.inventario} />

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

      <div className="panel" id="arreglos">
        <div className={s.titulo}>
          <h2>En arreglo</h2>
          {r.arreglosAtrasados > 0 && <span className="chip bad">{r.arreglosAtrasados} atrasado{r.arreglosAtrasados > 1 ? 's' : ''}</span>}
        </div>
        {r.arregloPorEnviar > 0 && (
          <p className={s.aviso}>Hay {num(r.arregloPorEnviar)} prendas marcadas para arreglo que todavía no tienen remisión de envío.</p>
        )}
        {r.arreglos.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Ninguna prenda en arreglo.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Código</th><th>Ref.</th><th>Tercero</th><th>Proceso</th><th className="n">Und.</th><th className="n">Días</th><th>Regreso</th></tr>
              </thead>
              <tbody>
                {r.arreglos.map((e) => (
                  <tr key={`${e.orden.id}-${e.terceroId}-${e.proceso}`}>
                    <td><Link className="codigo" to={`/lotes/${e.orden.id}`}>{e.orden.codigoSatelite}</Link></td>
                    <td>{e.orden.referenciaCod}</td>
                    <td>{nombre(e.terceroId)}</td>
                    <td>{NOMBRE_PROCESO[e.proceso]}</td>
                    <td className="n">{num(e.unidades)}</td>
                    <td className="n">{e.dias === undefined ? '—' : e.atrasado ? <span className="chip bad">{e.dias}</span> : e.dias}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {e.fechaEstimadaRegreso ? fecha(e.fechaEstimadaRegreso) : '—'}
                      {e.diasTarde > 0 && <> <span className="chip bad">+{e.diasTarde} d</span></>}
                    </td>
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
                    <span className={m.tipo === 'ENVIO' ? 'chip cu' : 'chip ok'}>{m.tipo === 'ENVIO' ? 'Envío' : 'Recibo'}{m.arreglo ? ' arreglo' : ''}</span>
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

const cant = (x: StockMaterial, v: number) => (x.material === 'TELA' ? metros(v) : `${num(v)} ${x.unidad}`)

/** Alertas de inventario: insumos bajo mínimo o negativos, telas bajo mínimo y órdenes cortadas sin insumos suficientes. */
function BloqueInventario({ inv }: {
  inv: { insumos: StockMaterial[]; telas: StockMaterial[]; sinInsumos: OrdenSinInsumos[]; error: string | null }
}) {
  const alertas = inv.insumos.length + inv.telas.length + inv.sinInsumos.length
  return (
    <div className="panel">
      <div className={s.titulo}>
        <h2>Inventario</h2>
        {alertas > 0 && <span className="chip bad">{alertas} {alertas === 1 ? 'alerta' : 'alertas'}</span>}
        <Link className={s.link} to="/inventario" style={{ marginLeft: 'auto', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
          Ver inventario →
        </Link>
      </div>
      {inv.error ? (
        <p className="muted" style={{ margin: 0 }}>No se pudo calcular el inventario: {inv.error}</p>
      ) : alertas === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Telas e insumos al día: nada bajo el mínimo y las órdenes cortadas tienen sus insumos.</p>
      ) : (
        <>
          {inv.sinInsumos.length > 0 && (
            <>
              <h3 style={{ fontSize: 15, margin: '4px 0 6px' }}>Órdenes cortadas sin insumos suficientes</h3>
              <ul className={s.movs}>
                {inv.sinInsumos.map(({ orden, faltas }) => (
                  <li key={orden.id}>
                    <Link to={`/lotes/${orden.id}`}>
                      <span className="chip bad">Falta</span>
                      <span className={s.mov}>
                        <span className="codigo">{orden.codigoSatelite}</span> · {orden.referenciaCod}
                        <small>
                          {faltas.map((f) => `${f.nombre}: faltan ${num(f.falta)} ${f.unidad} (necesita ${num(f.necesita)})`).join(' · ')}
                        </small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          {inv.insumos.length > 0 && (
            <>
              <h3 style={{ fontSize: 15, margin: '12px 0 6px' }}>Insumos</h3>
              <div className="scroll">
                <table>
                  <thead><tr><th>Insumo</th><th className="n">Saldo</th><th className="n">Disponible</th><th className="n">Mínimo</th></tr></thead>
                  <tbody>
                    {inv.insumos.map((x) => (
                      <tr key={x.materialId}>
                        <td>{x.nombre}{x.saldo < 0 && <> <span className="chip bad">negativo</span></>}</td>
                        <td className="n">{cant(x, x.saldo)}</td>
                        <td className="n" style={{ color: x.disponible < 0 ? 'var(--bad)' : undefined }}>{cant(x, x.disponible)}</td>
                        <td className="n">{x.stockMinimo === undefined ? '—' : cant(x, x.stockMinimo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {inv.telas.length > 0 && (
            <>
              <h3 style={{ fontSize: 15, margin: '12px 0 6px' }}>Telas</h3>
              <div className="scroll">
                <table>
                  <thead><tr><th>Tela</th><th className="n">Saldo</th><th className="n">Rollos</th><th className="n">Mínimo</th></tr></thead>
                  <tbody>
                    {inv.telas.map((x) => (
                      <tr key={x.materialId}>
                        <td>{x.nombre}</td>
                        <td className="n" style={{ color: x.saldo < 0 ? 'var(--bad)' : undefined }}>{cant(x, x.saldo)}</td>
                        <td className="n">{num(x.rollosConSaldo ?? 0)}</td>
                        <td className="n">{x.stockMinimo === undefined ? '—' : cant(x, x.stockMinimo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
