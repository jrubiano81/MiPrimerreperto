import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { liquidarTercero, type Liquidacion } from '../../domain/liquidacion'
import type { Tercero } from '../../domain/types'
import { fecha, hoy, money, NOMBRE_PROCESO, num } from '../format'
import { useDatos } from '../hooks'
import { AvisoCalculo, Estado } from '../reportes/comunes'
import { intentar, lunesDe, NOMBRE_TIPO, sumarDias, telefonoWa } from '../reportes/util'
import s from '../reportes/reportes.module.css'

const soloDigitos = (v: string) => Math.max(0, Math.floor(Number(v.replace(/\D/g, '')) || 0))

/** Liquidación a terceros: cuánto se le paga a cada satélite, tintorería y acabados en la semana. */
export default function Pagos() {
  const { datos, error } = useDatos()
  const hoyStr = hoy()
  const [terceroId, setTerceroId] = useState('')
  const [desde, setDesde] = useState(() => lunesDe(hoyStr))
  const [hasta, setHasta] = useState(() => sumarDias(lunesDe(hoyStr), 6))
  const [faltante, setFaltante] = useState('')
  const [segunda, setSegunda] = useState('')
  const [soloImprimir, setSoloImprimir] = useState<string | null>(null)

  /** Imprime solo la liquidación de un tercero (oculta las demás mientras sale la impresión). */
  const imprimirSolo = (id: string) => {
    flushSync(() => setSoloImprimir(id))
    window.print()
    setSoloImprimir(null)
  }

  const moverSemana = (n: number) => {
    const l = sumarDias(lunesDe(desde || hoyStr), 7 * n)
    setDesde(l)
    setHasta(sumarDias(l, 6))
  }
  const estaSemana = () => { setDesde(lunesDe(hoyStr)); setHasta(sumarDias(lunesDe(hoyStr), 6)) }

  const r = useMemo(() => {
    if (!datos) return null
    const elegidos = datos.maestros.terceros.filter((t) => (terceroId ? t.id === terceroId : t.activo))
    const opciones = {
      costoReposicion: soloDigitos(faltante) || undefined,
      descontarSegundaPorUnidad: soloDigitos(segunda) || undefined,
    }
    let error: string | null = null
    const liqs: { t: Tercero; l: Liquidacion }[] = []
    if (desde && hasta && desde <= hasta) {
      for (const t of elegidos) {
        const x = intentar(() => liquidarTercero(t.id, desde, hasta, datos.ordenes, datos.remisiones, datos.inspecciones, datos.maestros, opciones))
        if (!x.ok) { error ??= x.error; continue }
        if (terceroId || x.v.lineas.length > 0 || descuentos(x.v) > 0 || x.v.cobros.length > 0) liqs.push({ t, l: x.v })
      }
    }
    liqs.sort((a, b) => b.l.neto - a.l.neto)
    const tot = liqs.reduce((a, { l }) => ({
      unidades: a.unidades + l.unidades, bruto: a.bruto + l.bruto,
      faltantes: a.faltantes + l.descuentoFaltantes, bajas: a.bajas + l.descuentoBajas,
      otros: a.otros + l.descuentoSegundas, neto: a.neto + l.neto,
    }), { unidades: 0, bruto: 0, faltantes: 0, bajas: 0, otros: 0, neto: 0 })
    return { liqs, tot, error }
  }, [datos, terceroId, desde, hasta, faltante, segunda])

  if (!datos || !r) return <Estado titulo="Pagos a terceros" error={error} />
  const terceros = [...datos.maestros.terceros].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nombre.localeCompare(b.nombre))

  return (
    <section className="page">
      <h1>Pagos a terceros</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Se paga lo recibido (buenas + con defecto) en las fechas elegidas por la tarifa del tercero. Lo que no devolvió
        (faltante) y lo que dañó (baja) se le descuenta a precio por mayor. Los arreglos no se pagan otra vez.
      </p>

      <div className="panel no-print">
        <div className={s.filtros}>
          <label className={s.filtroAncho}>Tercero
            <select value={terceroId} onChange={(e) => setTerceroId(e.target.value)}>
              <option value="">Todos</option>
              {terceros.map((t) => (
                <option key={t.id} value={t.id}>
                  {NOMBRE_TIPO[t.tipo]}: {t.prefijo ? `${t.prefijo} — ` : ''}{t.nombre}{t.activo ? '' : ' (inactivo)'}
                </option>
              ))}
            </select>
          </label>
          <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        </div>
        <div className={s.botones}>
          <button type="button" className="btn" onClick={() => moverSemana(-1)}>◀ Semana anterior</button>
          <button type="button" className="btn" onClick={estaSemana}>Esta semana</button>
          <button type="button" className="btn" onClick={() => moverSemana(1)}>Semana siguiente ▶</button>
        </div>
        <div className={s.filtros} style={{ marginTop: 12 }}>
          <label className={s.filtroAncho}>Cobrar faltante a $ por prenda
            <input inputMode="numeric" placeholder="vacío = precio por mayor" value={faltante}
              onChange={(e) => setFaltante(e.target.value.replace(/\D/g, ''))} />
          </label>
          <label className={s.filtroAncho}>Descontar segunda a $ por prenda
            <input inputMode="numeric" placeholder="0 = no descontar" value={segunda}
              onChange={(e) => setSegunda(e.target.value.replace(/\D/g, ''))} />
          </label>
        </div>
        {desde > hasta && <p className="err" style={{ marginTop: 10 }}>La fecha "desde" es después de "hasta".</p>}
      </div>
      <AvisoCalculo error={r.error} />

      <p style={{ margin: '0 0 12px' }}><b>Del {fecha(desde)} al {fecha(hasta)}</b></p>

      {!terceroId && r.liqs.length > 1 && (
        <div className={`panel ${soloImprimir ? 'no-print' : ''}`}>
          <div className={s.titulo}><h2>Total de la semana</h2><button type="button" className="btn no-print" onClick={() => window.print()}>Imprimir todo</button></div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Tercero</th><th className="n">Und.</th><th className="n">Bruto</th><th className="n">Faltantes</th>
                  <th className="n">Dañadas</th>{r.tot.otros > 0 && <th className="n">Segundas</th>}<th className="n">Neto</th>
                </tr>
              </thead>
              <tbody>
                {r.liqs.map(({ t, l }) => (
                  <tr key={t.id}>
                    <td>{t.prefijo && <span className="codigo">{t.prefijo} </span>}{t.nombre}</td>
                    <td className="n">{num(l.unidades)}</td>
                    <td className="n">{money(l.bruto)}</td>
                    <td className="n">{l.descuentoFaltantes > 0 ? `− ${money(l.descuentoFaltantes)}` : '—'}</td>
                    <td className="n">{l.descuentoBajas > 0 ? `− ${money(l.descuentoBajas)}` : '—'}</td>
                    {r.tot.otros > 0 && <td className="n">{l.descuentoSegundas > 0 ? `− ${money(l.descuentoSegundas)}` : '—'}</td>}
                    <td className="n">{l.neto < 0 ? <span className="chip bad">Debe {money(-l.neto)}</span> : <b>{money(l.neto)}</b>}</td>
                  </tr>
                ))}
                <tr className={s.total}>
                  <td>Total</td><td className="n">{num(r.tot.unidades)}</td><td className="n">{money(r.tot.bruto)}</td>
                  <td className="n">{money(r.tot.faltantes)}</td><td className="n">{money(r.tot.bajas)}</td>
                  {r.tot.otros > 0 && <td className="n">{money(r.tot.otros)}</td>}
                  <td className="n">{money(r.tot.neto)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {r.liqs.length === 0 && (
        <div className={`panel ${s.vacio}`}>
          <p className="muted">No hay recibos para pagar en estas fechas.</p>
        </div>
      )}

      {r.liqs.map(({ t, l }) => (
        <TarjetaLiquidacion key={t.id} t={t} l={l}
          oculta={soloImprimir !== null && soloImprimir !== t.id}
          onImprimir={() => imprimirSolo(t.id)} />
      ))}
    </section>
  )
}

function TarjetaLiquidacion({ t, l, oculta, onImprimir }: { t: Tercero; l: Liquidacion; oculta: boolean; onImprimir: () => void }) {
  const sinTarifa = l.lineas.some((x) => !x.tarifa) || (l.lineas.length === 0 && !Object.values(t.tarifas).some((v) => (v ?? 0) > 0))
  const tel = telefonoWa(t.telefono)
  const texto = textoWhatsApp(t, l)
  const cobros = l.cobros
  return (
    <div className={`panel ${s.liquidacion} ${oculta ? 'no-print' : ''}`}>
      <div className={s.titulo}>
        <div>
          <h2>{t.prefijo && <span className="codigo">{t.prefijo} </span>}{t.nombre}</h2>
          <span className="muted" style={{ fontSize: 13 }}>
            {NOMBRE_TIPO[t.tipo]}{t.telefono ? ` · Tel. ${t.telefono}` : ''} · Del {fecha(l.desde)} al {fecha(l.hasta)}
          </span>
        </div>
      </div>
      {sinTarifa && (
        <p className={s.aviso}>
          Falta la tarifa de este tercero (<Link className={s.link} to="/maestros">Maestros</Link>). Las líneas sin tarifa salen en $0.
        </p>
      )}
      {l.lineas.length === 0 ? (
        <p className="muted">Sin recibos en estas fechas.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Código</th><th>Ref.</th><th>Proceso</th><th>Recibo</th><th className="n">Und.</th><th className="n">Tarifa</th><th className="n">Subtotal</th></tr>
            </thead>
            <tbody>
              {l.lineas.map((x, i) => (
                <tr key={`${x.ordenCorteId}-${x.proceso}-${x.fechaRecibo}-${i}`}>
                  <td><Link className="codigo" to={`/lotes/${x.ordenCorteId}`}>{x.codigoSatelite}</Link></td>
                  <td>{x.referenciaCod}</td>
                  <td>{NOMBRE_PROCESO[x.proceso]}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fecha(x.fechaRecibo)}</td>
                  <td className="n">{num(x.unidades)}</td>
                  <td className="n">{x.tarifa ? money(x.tarifa) : <span className="chip bad">$0</span>}</td>
                  <td className="n">{money(x.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cobros.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, margin: '12px 0 6px' }}>Descuentos: faltantes y dañadas (a precio por mayor)</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Código</th><th>Ref.</th><th>Tipo</th><th>Fecha</th><th className="n">Und.</th><th className="n">Precio mayor</th><th className="n">Descuento</th></tr>
              </thead>
              <tbody>
                {cobros.map((x, i) => (
                  <tr key={`${x.ordenCorteId}-${x.tipo}-${x.fecha}-${i}`}>
                    <td><Link className="codigo" to={`/lotes/${x.ordenCorteId}`}>{x.codigoSatelite}</Link></td>
                    <td>{x.referenciaCod}</td>
                    <td>{NOMBRE_COBRO[x.tipo]}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fecha(x.fecha)}</td>
                    <td className="n">{num(x.unidades)}</td>
                    <td className="n">{x.valorUnitario ? money(x.valorUnitario) : <span className="chip bad">$0</span>}</td>
                    <td className="n" style={{ color: 'var(--bad)' }}>− {money(x.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cobros.some((x) => !x.valorUnitario) && (
            <p className={s.aviso} style={{ marginTop: 8 }}>
              Hay referencias sin precio por mayor (<Link className={s.link} to="/referencias">Referencias</Link>): ese descuento sale en $0.
            </p>
          )}
        </>
      )}
      <dl className={s.resumen}>
        <dt>Prendas</dt><dd>{num(l.unidades)}</dd>
        <dt>Bruto</dt><dd>{money(l.bruto)}</dd>
        {l.descuentoFaltantes > 0 && <><dt>Descuento faltantes</dt><dd style={{ color: 'var(--bad)' }}>− {money(l.descuentoFaltantes)}</dd></>}
        {l.descuentoBajas > 0 && <><dt>Descuento dañadas</dt><dd style={{ color: 'var(--bad)' }}>− {money(l.descuentoBajas)}</dd></>}
        {l.descuentoSegundas > 0 && <><dt>Descuento segundas</dt><dd style={{ color: 'var(--bad)' }}>− {money(l.descuentoSegundas)}</dd></>}
        {l.neto < 0 ? (
          <><dt><b>El tercero debe</b></dt><dd className={s.neto} style={{ color: 'var(--bad)' }}>{money(-l.neto)}</dd></>
        ) : (
          <><dt><b>Neto a pagar</b></dt><dd className={s.neto}>{money(l.neto)}</dd></>
        )}
      </dl>
      <div className={`${s.botones} no-print`}>
        <button type="button" className="btn" onClick={onImprimir}>Imprimir</button>
        {tel ? (
          <a className="btn primary" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
            href={`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">
            Enviar por WhatsApp
          </a>
        ) : (
          <button type="button" className="btn" disabled title="Agrega el teléfono en Maestros">Sin teléfono (Maestros)</button>
        )}
      </div>
    </div>
  )
}

/** Mensaje corto para el tercero con el resumen de lo que se le paga. */
function textoWhatsApp(t: Tercero, l: Liquidacion): string {
  const lineas = l.lineas.map((x) =>
    `• ${x.codigoSatelite} ${x.referenciaCod} ${NOMBRE_PROCESO[x.proceso]} (${fecha(x.fechaRecibo)}): ${num(x.unidades)} × ${money(x.tarifa)} = ${money(x.subtotal)}`)
  const cobros = l.cobros.map((x) =>
    `• ${x.codigoSatelite} ${x.referenciaCod} ${NOMBRE_COBRO[x.tipo].toLowerCase()} (${fecha(x.fecha)}): ${num(x.unidades)} × ${money(x.valorUnitario)} = −${money(x.subtotal)}`)
  return [
    `*DF Jeans — Liquidación*`,
    `${t.nombre}`,
    `Del ${fecha(l.desde)} al ${fecha(l.hasta)}`,
    '',
    ...lineas,
    '',
    `Prendas: ${num(l.unidades)}`,
    `Bruto: ${money(l.bruto)}`,
    ...(cobros.length > 0 ? ['', 'Descuentos (a precio por mayor):', ...cobros] : []),
    ...(l.descuentoFaltantes > 0 ? [`Descuento faltantes: −${money(l.descuentoFaltantes)}`] : []),
    ...(l.descuentoBajas > 0 ? [`Descuento dañadas: −${money(l.descuentoBajas)}`] : []),
    ...(l.descuentoSegundas > 0 ? [`Descuento segundas: −${money(l.descuentoSegundas)}`] : []),
    l.neto < 0 ? `*El tercero debe: ${money(-l.neto)}*` : `*Neto a pagar: ${money(l.neto)}*`,
  ].join('\n')
}

const NOMBRE_COBRO: Record<'FALTANTE' | 'BAJA', string> = { FALTANTE: 'Faltante', BAJA: 'Dañada' }

const descuentos = (l: Liquidacion) => l.descuentoFaltantes + l.descuentoBajas + l.descuentoSegundas
