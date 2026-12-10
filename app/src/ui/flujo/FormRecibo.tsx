import { useState } from 'react'
import type { LineaRemision, Proceso } from '../../domain/types'
import { fecha as fmtFecha, hoy, NOMBRE_PROCESO, num } from '../format'
import { NumInput, PieGuardar } from './comun'
import type { Borrador, Ctx, Resultado } from './textos'
import { deClave, estadoLote, etiquetaClave, nombreTercero, sumaMapa, type Mapa } from './estado'
import s from './flujo.module.css'

/** Formulario de recogida (REC): por fila y talla, recibido bueno, con defecto y faltante. */
export default function FormRecibo(props: { ctx: Ctx; proceso: Proceso; onGuardado: (r: Resultado) => void }) {
  const { ctx, proceso, onGuardado } = props
  const { orden, datos } = ctx
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const ep = est.procesos.find((p) => p.proceso === proceso)
  const conPoder = Object.entries(ep?.enPoder ?? {})
    .map(([id, mapa]) => ({ id, total: sumaMapa(mapa) }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total)
  const [terceroId, setTerceroId] = useState(conPoder[0]?.id ?? '')

  if (!ep || conPoder.length === 0) {
    return <p className="aviso">Nadie tiene piezas de este lote en {NOMBRE_PROCESO[proceso].toLowerCase()}. No hay nada por recibir.</p>
  }
  return (
    <>
      {conPoder.length > 1 && (
        <div className="panel">
          <label>
            ¿De quién se recibe?
            <select value={terceroId} onChange={(e) => setTerceroId(e.target.value)}>
              {conPoder.map((x) => (
                <option key={x.id} value={x.id}>{nombreTercero(datos.maestros, x.id)} — tiene {num(x.total)}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <ReciboDe key={terceroId} ctx={ctx} proceso={proceso} terceroId={terceroId} enPoder={ep.enPoder[terceroId] ?? {}}
        onGuardado={onGuardado} />
    </>
  )
}

function ReciboDe(props: {
  ctx: Ctx; proceso: Proceso; terceroId: string; enPoder: Mapa; onGuardado: (r: Resultado) => void
}) {
  const { ctx, proceso, terceroId, enPoder, onGuardado } = props
  const { orden, datos, tallas } = ctx
  const m = datos.maestros
  const nombre = nombreTercero(m, terceroId)
  const [fecha, setFecha] = useState(hoy())
  const [buenas, setBuenas] = useState<Mapa>(() => structuredClone(enPoder))
  const [defecto, setDefecto] = useState<Mapa>({})
  const [cierra, setCierra] = useState(false)

  const filas = Object.keys(enPoder)
  const get = (mp: Mapa, k: string, t: string) => mp[k]?.[t] ?? 0
  const set = (mp: Mapa, fn: (x: Mapa) => void, k: string, t: string, n: number) =>
    fn({ ...mp, [k]: { ...(mp[k] ?? {}), [t]: n } })

  const lineas: LineaRemision[] = []
  const respaldo: string[] = []
  let totB = 0, totD = 0, totF = 0
  const totPoder = sumaMapa(enPoder)
  for (const k of filas) {
    const { base, tono } = deClave(k)
    for (const t of tallas) {
      const b = get(buenas, k, t), d = get(defecto, k, t), p = get(enPoder, k, t)
      if (b + d > 0) lineas.push({ talla: t, base, ...(tono ? { tono } : {}), cantidad: b, ...(d ? { defecto: d } : {}) })
      if (b + d > p) respaldo.push(`${etiquetaClave(m, k)} talla ${t}: recibes ${b + d} y ${nombre} solo tiene ${p}.`)
      totB += b; totD += d; totF += Math.max(0, p - b - d)
    }
  }
  const total = totB + totD

  const borrador: Borrador = {
    movimiento: {
      kind: 'remision',
      input: {
        ordenCorteId: orden.id, tipo: 'RECIBO', proceso, terceroId, fecha, lineas,
        ...(cierra ? { cierraEnvio: true } : {}), registradoPor: '',
      },
    },
    total,
    titular: total === 0 && cierra
      ? `Vas a CERRAR la entrega de ${orden.codigoSatelite} con ${nombre}: ${num(totF)} piezas quedan como FALTANTE`
      : `Vas a RECIBIR ${num(total)} piezas de ${orden.codigoSatelite} de ${nombre}`,
    detalle: (
      <p>
        {NOMBRE_PROCESO[proceso]} · {fmtFecha(fecha)}<br />
        Buenas: <b>{num(totB)}</b> · Con defecto: <b>{num(totD)}</b>
        {totF > 0 && (cierra
          ? <><br /><b style={{ color: 'var(--bad)' }}>FALTANTE para reclamar: {num(totF)}</b></>
          : <><br />Quedan en poder de {nombre}: {num(totF)}</>)}
      </p>
    ),
    errores: [],
    respaldo,
    permiteCero: cierra,
  }

  return (
    <>
      <div className="panel">
        <div className={s.campos}>
          <label>Se recibe de<input value={nombre} readOnly /></label>
          <label>Fecha de recibo<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoy())} /></label>
        </div>
        <p className="muted" style={{ margin: '8px 0 0' }}>
          {nombre} tiene {num(totPoder)} piezas. Ya viene lleno como si todo llegara bueno: corrige lo que llegó con
          defecto o lo que no llegó.
        </p>
      </div>

      {filas.map((k) => (
        <div className="panel" key={k}>
          <h3 style={{ margin: '0 0 8px' }}>{etiquetaClave(m, k)}</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Talla</th><th className="n">Tiene</th><th className="n">Buenas</th><th className="n">Defecto</th><th className="n">Falta</th></tr>
              </thead>
              <tbody>
                {tallas.filter((t) => get(enPoder, k, t) > 0 || get(buenas, k, t) > 0 || get(defecto, k, t) > 0).map((t) => {
                  const p = get(enPoder, k, t), b = get(buenas, k, t), d = get(defecto, k, t)
                  const f = p - b - d
                  return (
                    <tr key={t}>
                      <th scope="row" style={{ fontSize: 16 }}>{t}</th>
                      <td className="n">{p}</td>
                      <td className="n"><NumInput value={b} max={p - d} label={`Buenas talla ${t}`} onChange={(n) => set(buenas, setBuenas, k, t, n)} /></td>
                      <td className="n"><NumInput value={d} max={p - b} label={`Defecto talla ${t}`} onChange={(n) => set(defecto, setDefecto, k, t, n)} /></td>
                      <td className="n" style={{ color: f > 0 ? 'var(--bad)' : f < 0 ? 'var(--bad)' : undefined, fontWeight: 700 }}>
                        {f > 0 ? f : f < 0 ? `+${-f}` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <div className="panel">
        <label className={s.check}>
          <input type="checkbox" checked={cierra} onChange={(e) => setCierra(e.target.checked)} />
          <span>El taller cierra esta entrega (lo que falta queda como FALTANTE para reclamar)</span>
        </label>
        <p className={s.total} style={{ marginBottom: 0 }}>
          Recibes {num(total)} ({num(totB)} buenas + {num(totD)} con defecto)
        </p>
        {totF > 0 && (
          <p style={{ margin: '4px 0 0', color: cierra ? 'var(--bad)' : undefined, fontWeight: cierra ? 800 : 400 }}>
            {cierra
              ? `Quedan ${num(totF)} piezas como FALTANTE para reclamar a ${nombre}.`
              : `${nombre} sigue con ${num(totF)} piezas en su poder.`}
          </p>
        )}
      </div>
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}
