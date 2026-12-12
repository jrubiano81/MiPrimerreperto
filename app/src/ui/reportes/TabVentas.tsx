import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { masVendidos, ventasPorDia } from '../../domain/ventas'
import { BODEGAS, MEDIOS_PAGO } from '../../domain/types'
import { fecha, hoy, money, NOMBRE_MEDIO_PAGO, nombreBodega, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Barra, Kpi, Rango, Segmento } from './comunes'
import { descargarCSV, intentar, mapaTerceros, nombreRef, nombreTono, pct } from './util'
import { devoluciones, filtrarVentas, porcentaje, rangoPreset, resumenVentas, sumarPorMedio, type Preset } from './ventasUi'
import s from './reportes.module.css'

type Por = 'REFERENCIA' | 'TALLA' | 'TONO' | 'SKU'
type FilaDia = ReturnType<typeof ventasPorDia>[number]
type FilaTop = ReturnType<typeof masVendidos>[number]

const nombreMedio = (m: string) => (NOMBRE_MEDIO_PAGO as Record<string, string>)[m] ?? m

/** Ventas por día y sitio, más vendidos, mayor vs detal, rebajas y devoluciones (con el satélite que hizo la prenda). */
export default function TabVentas({ datos }: { datos: Datos }) {
  const hoyStr = hoy()
  const [preset, setPreset] = useState<Preset>('7D')
  const [mano, setMano] = useState(() => rangoPreset('7D', hoyStr))
  const [bodega, setBodega] = useState('')
  const [por, setPor] = useState<Por>('REFERENCIA')
  const m = datos.maestros
  const { desde, hasta } = preset === 'MANO' ? mano : rangoPreset(preset, hoyStr)

  const r = useMemo(() => {
    let error: string | null = null
    // Se filtra por sitio antes de llamar al dominio: así masVendidos y ventasPorDia salen del sitio escogido.
    const delSitio = bodega ? datos.ventas.filter((v) => v.bodega === bodega) : datos.ventas
    const enRango = filtrarVentas(datos.ventas, desde, hasta, bodega || undefined)
    const dias = intentar(() => ventasPorDia(delSitio, desde, hasta))
    if (!dias.ok) error = dias.error
    const top = intentar(() => masVendidos(delSitio, desde, hasta, por))
    if (!top.ok) error ??= top.error
    const filasDia: FilaDia[] = dias.ok ? dias.v : []
    const medios = sumarPorMedio(filasDia)
    const columnasMedio = [...MEDIOS_PAGO.filter((k) => medios[k]), ...Object.keys(medios).filter((k) => !(MEDIOS_PAGO as readonly string[]).includes(k) && medios[k])]
    const tot = filasDia.reduce((a, f) => ({ ventas: a.ventas + f.ventas, prendas: a.prendas + f.prendas, valor: a.valor + f.valor }), { ventas: 0, prendas: 0, valor: 0 })
    return {
      error, filasDia, medios, columnasMedio, tot,
      top: (top.ok ? top.v : []) as FilaTop[],
      res: resumenVentas(enRango),
      dev: devoluciones(enRango, datos.ordenes),
    }
  }, [datos, desde, hasta, bodega, por])

  const terceros = mapaTerceros(m)
  const etiquetaTop = (f: FilaTop) => {
    if (por === 'REFERENCIA') return <>{f.clave} · {nombreRef(m, f.clave)}</>
    if (por === 'TONO') return <>{f.clave} · {nombreTono(m, f.clave)}</>
    if (por === 'TALLA') return <>Talla {f.clave}</>
    return <><span className="codigo">{f.clave}</span>{f.referenciaCod && <> · {nombreRef(m, f.referenciaCod)}</>}</>
  }
  const textoTop = (f: FilaTop) =>
    por === 'REFERENCIA' ? `${f.clave} ${nombreRef(m, f.clave)}` : por === 'TONO' ? `${f.clave} ${nombreTono(m, f.clave)}` : por === 'TALLA' ? `Talla ${f.clave}` : f.clave
  const maxTop = Math.max(1, ...r.top.map((f) => f.prendas))
  const maxMedio = Math.max(1, ...Object.values(r.medios).map((v) => Math.abs(v)))
  const pctMayor = porcentaje(r.res.valorMayor, r.res.valorMayor + r.res.valorDetal)
  const pctMayorPrendas = porcentaje(r.res.prendasMayor, r.res.prendasMayor + r.res.prendasDetal)
  const sitio = bodega ? nombreBodega(bodega) : 'Todos los sitios'

  const csv = () => descargarCSV(`ventas_${desde}_a_${hasta}${bodega ? '_' + bodega : ''}`, [
    ['VENTAS POR DÍA Y SITIO', sitio],
    ['Fecha', 'Sitio', 'Ventas', 'Prendas', 'Valor', ...r.columnasMedio.map(nombreMedio)],
    ...r.filasDia.map((f) => [f.fecha, nombreBodega(f.bodega), f.ventas, f.prendas, f.valor, ...r.columnasMedio.map((k) => f.porMedio[k] ?? 0)]),
    ['Total', '', r.tot.ventas, r.tot.prendas, r.tot.valor, ...r.columnasMedio.map((k) => r.medios[k] ?? 0)],
    [],
    ['MÁS VENDIDOS POR ' + por],
    ['Clave', 'Prendas', 'Valor'],
    ...r.top.map((f) => [textoTop(f), f.prendas, f.valor]),
    [],
    ['Por mayor (valor)', r.res.valorMayor],
    ['Al detal (valor)', r.res.valorDetal],
    ['Rebajas', r.res.rebajas],
    [],
    ['DEVOLUCIONES'],
    ['Motivo', 'Prendas', 'Con defecto'],
    ...r.dev.porMotivo.map((x) => [x.motivo, x.prendas, x.conDefecto]),
    [],
    ['CON DEFECTO POR SATÉLITE'],
    ['Satélite', 'Lote', 'Referencia', 'Prendas'],
    ...r.dev.porSatelite.flatMap((x) => x.lotes.map((l) => [x.sateliteId ? terceros.get(x.sateliteId)?.nombre ?? x.sateliteId : 'Sin identificar', l.codigo, l.referenciaCod ?? '', l.prendas])),
  ])

  return (
    <>
      <div className="panel no-print">
        <div style={{ marginBottom: 10 }}>
          <Segmento<Preset> valor={preset} onCambio={(p) => { if (p === 'MANO') setMano({ desde, hasta }); setPreset(p) }}
            opciones={[['HOY', 'Hoy'], ['7D', '7 días'], ['MES', 'Este mes'], ['MANO', 'A mano']]} />
        </div>
        <div className={s.filtros}>
          {preset === 'MANO' && (
            <Rango desde={mano.desde} hasta={mano.hasta}
              onDesde={(v) => setMano((x) => ({ ...x, desde: v }))} onHasta={(v) => setMano((x) => ({ ...x, hasta: v }))} />
          )}
          <label className={s.filtroAncho}>Sitio
            <select value={bodega} onChange={(e) => setBodega(e.target.value)}>
              <option value="">Todos (bodega y puestos)</option>
              {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
            </select>
          </label>
        </div>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={csv}>Descargar Excel (CSV)</button>
          <Link className="btn" to="/ventas" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Ver ventas una por una</Link>
        </div>
      </div>

      <p className="muted" style={{ marginTop: 0 }}>{fecha(desde)}{desde !== hasta && <> a {fecha(hasta)}</>} · {sitio}</p>
      <AvisoCalculo error={r.error} />

      <div className={s.kpis}>
        <Kpi valor={money(r.res.valor)} texto="Vendido (neto)" nota={`${num(r.res.ventas)} ventas`} />
        <Kpi valor={r.res.vendidas} texto="Prendas vendidas" nota={r.res.devueltas ? `${num(r.res.devueltas)} devueltas` : 'sin devoluciones'} />
        <Kpi valor={pct(pctMayor)} texto="Al por mayor (valor)" nota={`en prendas: ${pct(pctMayorPrendas)}`} />
        <Kpi valor={money(r.res.rebajas)} texto="Rebajas" nota={`${num(r.res.ventasConRebaja)} ventas con rebaja`} cobre={r.res.rebajas > 0} />
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Por día y sitio</h2></div>
        {r.filasDia.length === 0 ? (
          <p className={s.sinDatos}>No hay ventas en estas fechas.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th><th>Sitio</th><th className="n">Ventas</th><th className="n">Prendas</th><th className="n">Valor</th>
                  {r.columnasMedio.map((k) => <th key={k} className="n">{nombreMedio(k)}</th>)}
                </tr>
              </thead>
              <tbody>
                {r.filasDia.map((f) => (
                  <tr key={f.fecha + f.bodega}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fecha(f.fecha)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{nombreBodega(f.bodega)}</td>
                    <td className="n">{num(f.ventas)}</td>
                    <td className="n">{num(f.prendas)}</td>
                    <td className="n">{money(f.valor)}</td>
                    {r.columnasMedio.map((k) => <td key={k} className="n">{f.porMedio[k] ? money(f.porMedio[k]) : '—'}</td>)}
                  </tr>
                ))}
                <tr className={s.total}>
                  <td>Total</td><td />
                  <td className="n">{num(r.tot.ventas)}</td>
                  <td className="n">{num(r.tot.prendas)}</td>
                  <td className="n">{money(r.tot.valor)}</td>
                  {r.columnasMedio.map((k) => <td key={k} className="n">{money(r.medios[k] ?? 0)}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {r.columnasMedio.length > 0 && (
          <>
            <h3 style={{ fontSize: 15, margin: '14px 0 4px' }}>Por medio de pago</h3>
            {r.columnasMedio.map((k) => (
              <Barra key={k} nombre={nombreMedio(k)} valor={Math.abs(r.medios[k] ?? 0)} maximo={maxMedio}
                texto={<>{money(r.medios[k] ?? 0)} · {pct(porcentaje(r.medios[k] ?? 0, r.tot.valor))}</>} />
            ))}
            {(r.medios.CREDITO ?? 0) > 0 && (
              <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>Lo de crédito no entró a la caja: queda en cartera.</p>
            )}
          </>
        )}
      </div>

      <div className="panel">
        <div className={s.titulo}>
          <h2>Más vendidos</h2>
          <Segmento<Por> valor={por} onCambio={setPor}
            opciones={[['REFERENCIA', 'Referencia'], ['TALLA', 'Talla'], ['TONO', 'Tono'], ['SKU', 'SKU']]} />
        </div>
        {r.top.length === 0 ? (
          <p className={s.sinDatos}>Nada vendido en estas fechas.</p>
        ) : (
          <>
            {r.top.slice(0, 8).map((f) => (
              <Barra key={f.clave} nombre={etiquetaTop(f)} valor={f.prendas} maximo={maxTop}
                texto={<>{num(f.prendas)} prendas · {money(f.valor)}</>} />
            ))}
            {r.top.length > 8 && (
              <details style={{ marginTop: 8 }}>
                <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>Ver los {r.top.length}</summary>
                <div className="scroll">
                  <table>
                    <thead><tr><th className="n">#</th><th>{por === 'SKU' ? 'SKU' : por === 'TONO' ? 'Tono' : por === 'TALLA' ? 'Talla' : 'Referencia'}</th><th className="n">Prendas</th><th className="n">Valor</th></tr></thead>
                    <tbody>
                      {r.top.map((f, i) => (
                        <tr key={f.clave}><td className="n">{i + 1}</td><td>{etiquetaTop(f)}</td><td className="n">{num(f.prendas)}</td><td className="n">{money(f.valor)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </>
        )}
      </div>

      <div className="panel">
        <div className={s.titulo}><h2>Por mayor y al detal</h2></div>
        <dl className={s.resumen} style={{ marginLeft: 0 }}>
          <dt>Por mayor</dt><dd>{money(r.res.valorMayor)} · {num(r.res.prendasMayor)} prendas</dd>
          <dt>Al detal</dt><dd>{money(r.res.valorDetal)} · {num(r.res.prendasDetal)} prendas</dd>
          <dt>Rebajas que dieron</dt><dd>{money(r.res.rebajas)}</dd>
        </dl>
      </div>

      <div className="panel">
        <div className={s.titulo}>
          <h2>Devoluciones</h2>
          {r.dev.prendas > 0 && <span className="chip cu">{num(r.dev.prendas)} prendas · {money(r.dev.valor)}</span>}
        </div>
        {r.dev.prendas === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Sin devoluciones en estas fechas.</p>
        ) : (
          <>
            <div className="scroll">
              <table>
                <thead><tr><th>Motivo</th><th className="n">Prendas</th><th className="n">Con defecto</th></tr></thead>
                <tbody>
                  {r.dev.porMotivo.map((x) => (
                    <tr key={x.motivo}><td>{x.motivo}</td><td className="n">{num(x.prendas)}</td><td className="n">{x.conDefecto ? num(x.conDefecto) : '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 style={{ fontSize: 15, margin: '14px 0 4px' }}>Con defecto: ¿quién hizo la prenda?</h3>
            <p className="muted" style={{ fontSize: 13, margin: '0 0 6px' }}>
              Sale del código del lote que se anotó al recibir la devolución (WA001…). Sirve para reclamar al satélite.
            </p>
            {r.dev.porSatelite.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Ninguna devolución con defecto.</p>
            ) : (
              <div className="scroll">
                <table>
                  <thead><tr><th>Satélite</th><th className="n">Prendas</th><th>Lotes</th><th>Motivos</th></tr></thead>
                  <tbody>
                    {r.dev.porSatelite.map((x) => {
                      const t = x.sateliteId ? terceros.get(x.sateliteId) : undefined
                      return (
                        <tr key={x.sateliteId || 'sin'}>
                          <td>{x.sateliteId ? <>{t?.prefijo && <b>{t.prefijo} </b>}{t?.nombre ?? x.sateliteId}</> : <span className="muted">Sin lote anotado</span>}</td>
                          <td className="n"><span className="chip bad">{num(x.prendas)}</span></td>
                          <td>
                            {x.lotes.map((l, i) => (
                              <span key={l.codigo} style={{ whiteSpace: 'nowrap' }}>
                                {i > 0 && ', '}
                                {l.ordenId ? <Link className="codigo" to={`/lotes/${l.ordenId}`}>{l.codigo}</Link> : <span className="codigo">{l.codigo}</span>}
                                {' '}×{num(l.prendas)}
                              </span>
                            ))}
                          </td>
                          <td style={{ fontSize: 13 }}>{Object.entries(x.motivos).map(([k, v]) => `${k} (${num(v)})`).join(', ')}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </>
  )
}
