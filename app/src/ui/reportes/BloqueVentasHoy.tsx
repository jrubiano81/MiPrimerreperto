import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ventasPorDia } from '../../domain/ventas'
import { BODEGAS } from '../../domain/types'
import { fecha, money, nombreBodega, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Kpi } from './comunes'
import { intentar, sumarDias } from './util'
import { cierresConDiferencia, resumenCartera } from './ventasUi'
import s from './reportes.module.css'

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const diaSemana = (f: string) => DIAS[new Date(f + 'T12:00:00Z').getUTCDay()]

/** Cambio en % contra la semana pasada ('+12 %', '−5 %'); null si la semana pasada fue 0. */
function cambio(hoy: number, antes: number): { texto: string; sube: boolean } | null {
  if (!antes) return null
  const p = Math.round(((hoy - antes) / antes) * 100)
  return { texto: `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)} %`, sube: p >= 0 }
}

/** Arriba del tablero: ventas de hoy por puesto, cierres de caja descuadrados y cartera vencida. */
export default function BloqueVentasHoy({ datos, hoyStr }: { datos: Datos; hoyStr: string }) {
  const r = useMemo(() => {
    const hace7 = sumarDias(hoyStr, -7)
    const dHoy = intentar(() => ventasPorDia(datos.ventas, hoyStr, hoyStr))
    const dAntes = intentar(() => ventasPorDia(datos.ventas, hace7, hace7))
    const error = dHoy.ok ? (dAntes.ok ? null : dAntes.error) : dHoy.error
    const filasHoy = dHoy.ok ? dHoy.v : []
    const filasAntes = dAntes.ok ? dAntes.v : []
    const sitios = BODEGAS.map((b) => b.id as string)
    for (const f of [...filasHoy, ...filasAntes]) if (!sitios.includes(f.bodega)) sitios.push(f.bodega)
    const porSitio = sitios
      .map((id) => {
        const h = filasHoy.filter((f) => f.bodega === id)
        const a = filasAntes.filter((f) => f.bodega === id)
        return {
          id,
          valor: h.reduce((x, f) => x + f.valor, 0), prendas: h.reduce((x, f) => x + f.prendas, 0), ventas: h.reduce((x, f) => x + f.ventas, 0),
          valorAntes: a.reduce((x, f) => x + f.valor, 0), prendasAntes: a.reduce((x, f) => x + f.prendas, 0),
        }
      })
      .filter((x) => x.ventas || x.valor || x.valorAntes || x.id !== 'BODEGA')
    const tot = porSitio.reduce((a, x) => ({ valor: a.valor + x.valor, prendas: a.prendas + x.prendas, ventas: a.ventas + x.ventas, valorAntes: a.valorAntes + x.valorAntes }),
      { valor: 0, prendas: 0, ventas: 0, valorAntes: 0 })
    const hayAntes = filasAntes.length > 0
    return {
      error, hace7, porSitio, tot, hayAntes,
      cierres: cierresConDiferencia(datos.cierres, hoyStr, 7),
      cartera: resumenCartera(datos, hoyStr),
    }
  }, [datos, hoyStr])

  // Antes de que arranque el punto de venta no se muestra nada.
  const usaPos = datos.ventas.length > 0 || datos.cierres.length > 0 || datos.clientes.some((c) => c.credito)
  if (!usaPos) return null

  const cTot = r.hayAntes ? cambio(r.tot.valor, r.tot.valorAntes) : null
  const dia = diaSemana(r.hace7)

  return (
    <div className="panel">
      <div className={s.titulo}>
        <h2>Ventas de hoy</h2>
        <Link className={s.link} to="/reportes?tab=ventas" style={{ marginLeft: 'auto', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
          Ver reporte →
        </Link>
      </div>
      <AvisoCalculo error={r.error ?? r.cartera.error} />

      <div className={s.kpis}>
        <Kpi valor={money(r.tot.valor)} texto="Vendido hoy"
          nota={r.hayAntes ? `el ${dia} pasado: ${money(r.tot.valorAntes)}${cTot ? ` (${cTot.texto})` : ''}` : 'en todos los sitios'} />
        <Kpi valor={r.tot.prendas} texto="Prendas hoy" nota={`${num(r.tot.ventas)} ventas`} />
        <Kpi valor={money(r.cartera.vencido)} texto="Cartera vencida" to="/reportes?tab=cartera"
          nota={r.cartera.enMora.length ? `${num(r.cartera.enMora.length)} clientes en mora` : `por cobrar: ${money(r.cartera.debe)}`}
          alerta={r.cartera.vencido > 0} />
        <Kpi valor={r.cierres.length} texto="Cierres descuadrados" nota="últimos 7 días" alerta={r.cierres.length > 0} to="/caja" />
      </div>

      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Sitio</th><th className="n">Ventas</th><th className="n">Prendas</th><th className="n">Valor</th>
              {r.hayAntes && <th className="n">{dia} pasado</th>}
            </tr>
          </thead>
          <tbody>
            {r.porSitio.map((x) => {
              const c = r.hayAntes ? cambio(x.valor, x.valorAntes) : null
              return (
                <tr key={x.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{nombreBodega(x.id)}</td>
                  <td className="n">{num(x.ventas)}</td>
                  <td className="n">{num(x.prendas)}</td>
                  <td className="n">{money(x.valor)}</td>
                  {r.hayAntes && (
                    <td className="n" style={{ whiteSpace: 'nowrap' }}>
                      {money(x.valorAntes)}
                      {c && <> <span className={c.sube ? 'chip ok' : 'chip bad'}>{c.texto}</span></>}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {r.cierres.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, margin: '14px 0 6px' }}>Cierres de caja con diferencia</h3>
          <ul className={s.movs}>
            {r.cierres.map((c) => (
              <li key={c.id}>
                <Link to="/caja">
                  <span className={c.diferencia < 0 ? 'chip bad' : 'chip cu'}>{c.diferencia < 0 ? 'Faltó' : 'Sobró'}</span>
                  <span className={s.mov}>
                    <b>{money(Math.abs(c.diferencia))}</b> · caja <span className="codigo">{c.cajaPrefijo}</span>
                    <small>{fecha(c.fecha)} · contado {money(c.efectivoContado)} · cerró {c.cerradoPor}{c.observaciones ? ` · ${c.observaciones}` : ''}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
