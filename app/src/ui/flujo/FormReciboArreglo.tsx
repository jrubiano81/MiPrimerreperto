import { useState } from 'react'
import type { LineaRemision } from '../../domain/types'
import { fecha as fmtFecha, hoy, money, NOMBRE_PROCESO, num } from '../format'
import { NumInput, PieGuardar } from './comun'
import { motivosArreglo, nombreMotivo, type Borrador, type Ctx, type Resultado } from './textos'
import { estadoLote, nombreTercero, nombreTono, sumaMapa, type EstadoArreglo, type Mapa } from './estado'
import s from './flujo.module.css'

/**
 * Recibo de ARREGLO: lo que devuelve un tercero de lo que calidad le mandó a arreglar.
 * Se guarda como RECIBO con `arreglo: true` y vuelve a quedar pendiente de calidad.
 */
export default function FormReciboArreglo(props: { ctx: Ctx; inicial?: string; onGuardado: (r: Resultado) => void }) {
  const { ctx, inicial, onGuardado } = props
  const { orden, datos } = ctx
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const conPoder = est.arreglos.filter((a) => sumaMapa(a.enPoder) > 0).sort((a, b) => sumaMapa(b.enPoder) - sumaMapa(a.enPoder))
  const [key, setKey] = useState(conPoder.find((a) => a.key === inicial)?.key ?? conPoder[0]?.key ?? '')

  const sel = conPoder.find((a) => a.key === key)
  if (!sel) {
    return <p className="aviso">Ningún tercero tiene prendas de este lote en arreglo. No hay nada por recibir.</p>
  }
  return (
    <>
      <div className="panel">
        <label>
          ¿Quién devuelve el arreglo?
          <select value={key} onChange={(e) => setKey(e.target.value)}>
            {conPoder.map((a) => (
              <option key={a.key} value={a.key}>
                {nombreTercero(datos.maestros, a.terceroId)} · {NOMBRE_PROCESO[a.proceso]} — tiene {num(sumaMapa(a.enPoder))}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ReciboArreglo key={key} ctx={ctx} arreglo={sel} onGuardado={onGuardado} />
    </>
  )
}

function ReciboArreglo(props: { ctx: Ctx; arreglo: EstadoArreglo; onGuardado: (r: Resultado) => void }) {
  const { ctx, arreglo, onGuardado } = props
  const { orden, datos, tallas, ref } = ctx
  const m = datos.maestros
  const { terceroId, proceso, enPoder } = arreglo
  const nombre = nombreTercero(m, terceroId)
  const [fecha, setFecha] = useState(hoy())
  const [buenas, setBuenas] = useState<Mapa>(() => structuredClone(enPoder))
  const [defecto, setDefecto] = useState<Mapa>({})
  const [cierra, setCierra] = useState(false)
  const motivos = motivosArreglo(datos.inspecciones, orden.id, proceso, terceroId)

  const filas = Object.keys(enPoder)
  const get = (mp: Mapa, k: string, t: string) => mp[k]?.[t] ?? 0
  const set = (mp: Mapa, fn: (x: Mapa) => void, k: string, t: string, n: number) =>
    fn({ ...mp, [k]: { ...(mp[k] ?? {}), [t]: n } })

  const lineas: LineaRemision[] = []
  const errores: string[] = []
  let totB = 0, totD = 0, totF = 0
  const totPoder = sumaMapa(enPoder)
  for (const k of filas) {
    for (const t of tallas) {
      const b = get(buenas, k, t), d = get(defecto, k, t), p = get(enPoder, k, t)
      if (b + d > 0) lineas.push({ talla: t, ...(k ? { tono: k } : {}), cantidad: b, ...(d ? { defecto: d } : {}) })
      // Nunca se recibe más de lo que el tercero tiene (regla 4): se muestra siempre.
      if (b + d > p) errores.push(`${nombreTono(m, k)} talla ${t}: recibes ${b + d} y ${nombre} solo tiene ${p} en arreglo.`)
      totB += b; totD += d; totF += Math.max(0, p - b - d)
    }
  }
  const total = totB + totD
  const precioMayor = ref?.precioMayor ?? 0
  const cobro = totF * precioMayor
  const notaCobro = cierra && totF > 0
    ? `*No devolvió ${totF}: se le ${totF === 1 ? 'cobra' : 'cobran'} a precio por mayor${precioMayor ? ` = ${money(cobro)}` : ''}.*`
    : undefined

  const borrador: Borrador = {
    movimiento: {
      kind: 'remision',
      input: {
        ordenCorteId: orden.id, tipo: 'RECIBO', proceso, terceroId, fecha, lineas, arreglo: true,
        ...(cierra ? { cierraEnvio: true } : {}), registradoPor: '',
      },
    },
    total,
    titular: total === 0 && cierra
      ? `Vas a CERRAR el arreglo de ${orden.codigoSatelite} con ${nombre}: ${num(totF)} ${totF === 1 ? 'prenda queda como FALTANTE y se cobra' : 'prendas quedan como FALTANTE y se cobran'}`
      : `Vas a RECIBIR ${num(total)} prendas de ARREGLO de ${orden.codigoSatelite} de ${nombre}`,
    detalle: (
      <div>
        <p style={{ margin: '0 0 6px' }}>
          Arreglo de {NOMBRE_PROCESO[proceso].toLowerCase()} · {fmtFecha(fecha)}<br />
          Arregladas: <b>{num(totB)}</b> · Siguen con defecto: <b>{num(totD)}</b><br />
          Todo lo recibido vuelve a pasar por CALIDAD.
        </p>
        {totF > 0 && (cierra
          ? <p style={{ margin: 0, color: 'var(--bad)', fontWeight: 800 }}>
            {nombre} cierra el arreglo: {totF === 1 ? '1 prenda queda FALTANTE y se le cobra' : `${num(totF)} prendas quedan FALTANTES y se le cobran`} a precio por mayor
            {precioMayor ? `: ${num(totF)} × ${money(precioMayor)} = ${money(cobro)}` : ''}.
          </p>
          : <p style={{ margin: 0 }}>Quedan en poder de {nombre}: {num(totF)}</p>)}
      </div>
    ),
    errores,
    permiteCero: cierra,
    notas: notaCobro ? [notaCobro] : undefined,
  }

  return (
    <>
      <div className="panel">
        <div className={s.campos}>
          <label>Devuelve<input value={`${nombre} · ${NOMBRE_PROCESO[proceso]}`} readOnly /></label>
          <label>Fecha de recibo<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoy())} /></label>
        </div>
        <p className="muted" style={{ margin: '8px 0 0' }}>
          {nombre} tiene {num(totPoder)} prendas en arreglo{motivos.length ? ` (${motivos.map(nombreMotivo).join(', ')})` : ''}
          {arreglo.fechaEstimadaRegreso ? `, debían volver el ${fmtFecha(arreglo.fechaEstimadaRegreso)}` : ''}. Ya viene lleno
          como si todo volviera arreglado: corrige lo que sigue con defecto o lo que no devolvió.
        </p>
      </div>

      {filas.map((k) => (
        <div className="panel" key={k}>
          <h3 style={{ margin: '0 0 8px' }}>{nombreTono(m, k)}{k && <span className="muted"> ({k})</span>}</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Talla</th><th className="n">Tiene</th><th className="n">Arregladas</th><th className="n">Con defecto</th><th className="n">No vuelven</th></tr>
              </thead>
              <tbody>
                {tallas.filter((t) => get(enPoder, k, t) > 0).map((t) => {
                  const p = get(enPoder, k, t), b = get(buenas, k, t), d = get(defecto, k, t)
                  const f = p - b - d
                  return (
                    <tr key={t}>
                      <th scope="row" style={{ fontSize: 16 }}>{t}</th>
                      <td className="n">{p}</td>
                      <td className="n"><NumInput value={b} max={p} label={`Arregladas ${k} talla ${t}`} onChange={(n) => set(buenas, setBuenas, k, t, n)} /></td>
                      <td className="n"><NumInput value={d} max={p - b} label={`Con defecto ${k} talla ${t}`} onChange={(n) => set(defecto, setDefecto, k, t, n)} /></td>
                      <td className="n" style={{ color: f !== 0 ? 'var(--bad)' : undefined, fontWeight: 700 }}>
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
          <span>
            {nombre} cierra el arreglo: lo que no devuelva queda FALTANTE y se le cobra a precio por mayor
            {precioMayor ? ` (${money(precioMayor)} c/u)` : ''}
          </span>
        </label>
        <p className={s.total} style={{ marginBottom: 0 }}>
          Recibes {num(total)} ({num(totB)} arregladas + {num(totD)} con defecto)
        </p>
        {totF > 0 && (
          <p style={{ margin: '4px 0 0', color: cierra ? 'var(--bad)' : undefined, fontWeight: cierra ? 800 : 400 }}>
            {cierra
              ? `${totF === 1 ? '1 prenda queda FALTANTE' : `${num(totF)} prendas quedan FALTANTES`}: cobro a ${nombre}${precioMayor ? ` por ${money(cobro)}` : ''}.`
              : `${nombre} sigue con ${num(totF)} prendas en arreglo.`}
          </p>
        )}
      </div>
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}
