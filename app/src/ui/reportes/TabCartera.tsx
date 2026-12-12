import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { fecha, hoy, money, num } from '../format'
import type { Datos } from '../hooks'
import { AvisoCalculo, Kpi } from './comunes'
import { descargarCSV, telefonoWa } from './util'
import { resumenCartera } from './ventasUi'
import s from './reportes.module.css'

/** Cartera: total por cobrar, vencido y clientes en mora. */
export default function TabCartera({ datos }: { datos: Datos }) {
  const hoyStr = hoy()
  const r = useMemo(() => resumenCartera(datos, hoyStr), [datos, hoyStr])
  const clientes = new Map(datos.clientes.map((c) => [c.id, c]))
  const conDeuda = r.saldos.filter((x) => x.debe > 0)
  const nombre = (id: string) => clientes.get(id)?.nombre ?? id
  const sobreCupo = r.saldos.filter((x) => x.disponible < 0).length

  const csv = () => descargarCSV(`cartera_${hoyStr}`, [
    ['Cliente', 'Teléfono', 'Cupo', 'Debe', 'Vencido', 'Días de mora', 'Disponible'],
    ...r.saldos.map((x) => [nombre(x.clienteId), clientes.get(x.clienteId)?.telefono ?? '', x.cupo, x.debe, x.vencido, x.diasMora, x.disponible]),
  ])

  return (
    <>
      <AvisoCalculo error={r.error} />
      <div className={s.kpis}>
        <Kpi valor={money(r.debe)} texto="Por cobrar" nota={`${num(conDeuda.length)} clientes deben`} />
        <Kpi valor={money(r.vencido)} texto="Vencido" alerta={r.vencido > 0} nota={r.vencido > 0 ? 'ya pasó el plazo' : 'nada vencido'} />
        <Kpi valor={r.enMora.length} texto="Clientes en mora" alerta={r.enMora.length > 0} />
        <Kpi valor={sobreCupo} texto="Pasados del cupo" cobre={sobreCupo > 0} nota={r.aFavor > 0 ? `saldo a favor: ${money(r.aFavor)}` : undefined} />
      </div>

      <div className="panel">
        <div className={s.titulo}>
          <h2>Clientes en mora</h2>
          <Link className={s.link} to="/clientes" style={{ marginLeft: 'auto', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
            Registrar abonos →
          </Link>
        </div>
        {r.enMora.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{r.error ? 'Sin datos.' : 'Nadie está en mora. ¡Bien!'}</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Cliente</th><th className="n">Vencido</th><th className="n">Días</th><th className="n">Debe</th><th>Más vieja</th><th></th></tr>
              </thead>
              <tbody>
                {r.enMora.map((x) => {
                  const c = clientes.get(x.clienteId)
                  const tel = telefonoWa(c?.telefono)
                  const vieja = x.pendientes[0]
                  return (
                    <tr key={x.clienteId}>
                      <td>{nombre(x.clienteId)}{c?.ciudad && <small className="muted"> · {c.ciudad}</small>}</td>
                      <td className="n" style={{ color: 'var(--bad)', fontWeight: 700 }}>{money(x.vencido)}</td>
                      <td className="n"><span className="chip bad">{num(x.diasMora)}</span></td>
                      <td className="n">{money(x.debe)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{vieja ? <><span className="codigo">{vieja.codigo}</span> · venció {fecha(vieja.vence)}</> : '—'}</td>
                      <td>
                        {tel && (
                          <a className={s.link} href={`https://wa.me/${tel}`} target="_blank" rel="noreferrer"
                            style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>WhatsApp</a>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className={s.titulo}>
          <h2>Todos los clientes con crédito</h2>
          <button type="button" className="btn" onClick={csv}>Descargar (CSV)</button>
        </div>
        {r.saldos.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No hay clientes con crédito.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead><tr><th>Cliente</th><th className="n">Cupo</th><th className="n">Debe</th><th className="n">Vencido</th><th className="n">Disponible</th></tr></thead>
              <tbody>
                {r.saldos.map((x) => (
                  <tr key={x.clienteId}>
                    <td>{nombre(x.clienteId)}</td>
                    <td className="n">{money(x.cupo)}</td>
                    <td className="n">{x.debe < 0 ? <span className="chip ok">a favor {money(-x.debe)}</span> : money(x.debe)}</td>
                    <td className="n" style={{ color: x.vencido > 0 ? 'var(--bad)' : undefined }}>{x.vencido ? money(x.vencido) : '—'}</td>
                    <td className="n" style={{ color: x.disponible < 0 ? 'var(--bad)' : undefined }}>{money(x.disponible)}</td>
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
