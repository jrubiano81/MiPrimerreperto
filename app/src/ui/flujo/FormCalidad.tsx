import { useState } from 'react'
import type { Curva, LineaCalidad, MotivoRechazo } from '../../domain/types'
import { fecha as fmtFecha, hoy, num } from '../format'
import { NumInput, PieGuardar } from './comun'
import { MOTIVOS, type Borrador, type Ctx, type Resultado } from './textos'
import { estadoLote, nombreTercero, nombreTono, sumaMapa } from './estado'
import s from './flujo.module.css'

type PorTono = Record<string, Curva>

/** Control de calidad (CAL): por talla y tono, revisado / 1ra / 2da, motivos y responsable. */
export default function FormCalidad(props: { ctx: Ctx; onGuardado: (r: Resultado) => void }) {
  const { ctx, onGuardado } = props
  const { orden, datos, tallas } = ctx
  const m = datos.maestros
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const pend = est.pendienteCalidad
  const [fecha, setFecha] = useState(hoy())
  const [revisado, setRevisado] = useState<PorTono>(() => structuredClone(pend))
  const [segunda, setSegunda] = useState<PorTono>({})
  const [motivos, setMotivos] = useState<Partial<Record<MotivoRechazo, number>>>({})
  // Terceros que tocaron el lote: a quién se le atribuye la segunda.
  const tocaron = [...new Set([orden.sateliteId, ...datos.remisiones.filter((r) => r.ordenCorteId === orden.id).map((r) => r.terceroId)])]
  const [responsableId, setResponsableId] = useState(orden.sateliteId)

  const tonos = Object.keys(pend)
  if (tonos.length === 0) {
    return <p className="aviso">No hay piezas esperando revisión de calidad en este lote.</p>
  }
  const get = (mp: PorTono, k: string, t: string) => mp[k]?.[t] ?? 0
  const set = (mp: PorTono, fn: (x: PorTono) => void, k: string, t: string, n: number) =>
    fn({ ...mp, [k]: { ...(mp[k] ?? {}), [t]: n } })

  const lineas: LineaCalidad[] = []
  const errores: string[] = []
  const respaldo: string[] = []
  let totR = 0, totP = 0, totS = 0
  for (const k of tonos) {
    for (const t of tallas) {
      const r = get(revisado, k, t), sg = get(segunda, k, t), p = get(pend, k, t)
      if (sg > r) errores.push(`${nombreTono(m, k)} talla ${t}: la segunda (${sg}) no puede ser más que lo revisado (${r}).`)
      if (r > p) respaldo.push(`${nombreTono(m, k)} talla ${t}: revisas ${r} y solo hay ${p} por revisar.`)
      const pr = Math.max(0, r - sg)
      if (r > 0) lineas.push({ talla: t, tono: k, revisado: r, primera: pr, segunda: Math.min(sg, r) })
      totR += r; totP += pr; totS += Math.min(sg, r)
    }
  }
  const totMotivos = Object.values(motivos).reduce((a, n) => a + (n ?? 0), 0)
  const motivosLimpios = Object.fromEntries(Object.entries(motivos).filter(([, n]) => (n ?? 0) > 0)) as Partial<Record<MotivoRechazo, number>>

  const borrador: Borrador = {
    movimiento: {
      kind: 'inspeccion',
      input: {
        ordenCorteId: orden.id, fecha, lineas, motivos: motivosLimpios,
        ...(totS > 0 && responsableId ? { responsableId } : {}), revisadoPor: '',
      },
    },
    total: totR,
    titular: `Vas a REVISAR ${num(totR)} piezas de ${orden.codigoSatelite}: ${num(totP)} de primera y ${num(totS)} de segunda`,
    detalle: (
      <p>
        {fmtFecha(fecha)}
        {totS > 0 && <><br />Segunda atribuida a: <b>{nombreTercero(m, responsableId)}</b></>}
        {totMotivos > 0 && <><br />Motivos: {MOTIVOS.filter(([c]) => (motivos[c] ?? 0) > 0).map(([c, n]) => `${n} ${motivos[c]}`).join(', ')}</>}
      </p>
    ),
    errores,
    respaldo,
  }

  return (
    <>
      <div className="panel">
        <div className={s.campos}>
          <label>Fecha de revisión<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoy())} /></label>
        </div>
        <p className="muted" style={{ margin: '8px 0 0' }}>
          Hay {num(sumaMapa(pend))} piezas por revisar. Escribe cuántas revisaste y cuántas salieron de SEGUNDA: la
          primera se calcula sola.
        </p>
      </div>

      {tonos.map((k) => (
        <div className="panel" key={k}>
          <h3 style={{ margin: '0 0 8px' }}>{nombreTono(m, k)}{k && <span className="muted"> ({k})</span>}</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Talla</th><th className="n">Por revisar</th><th className="n">Revisado</th><th className="n">2da</th><th className="n">1ra</th></tr>
              </thead>
              <tbody>
                {tallas.filter((t) => get(pend, k, t) > 0 || get(revisado, k, t) > 0).map((t) => {
                  const p = get(pend, k, t), r = get(revisado, k, t), sg = get(segunda, k, t)
                  return (
                    <tr key={t}>
                      <th scope="row" style={{ fontSize: 16 }}>{t}</th>
                      <td className="n">{p}</td>
                      <td className="n"><NumInput value={r} max={p} label={`Revisado ${k} talla ${t}`} onChange={(n) => set(revisado, setRevisado, k, t, n)} /></td>
                      <td className="n"><NumInput value={sg} max={r} label={`Segunda ${k} talla ${t}`} onChange={(n) => set(segunda, setSegunda, k, t, n)} /></td>
                      <td className="n" style={{ fontWeight: 800, color: 'var(--ok)', fontSize: 17 }}>{Math.max(0, r - sg)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <div className="panel">
        <p className={s.total} style={{ marginTop: 0 }}>
          Revisadas {num(totR)} · <span style={{ color: 'var(--ok)' }}>1ra {num(totP)}</span> ·{' '}
          <span style={{ color: totS ? 'var(--bad)' : undefined }}>2da {num(totS)}</span>
        </p>
        {totS > 0 && (
          <>
            <h3 style={{ margin: '12px 0 8px' }}>¿Por qué salió segunda?</h3>
            <div className={s.motivos}>
              {MOTIVOS.map(([cod, nombre]) => (
                <label key={cod} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', color: 'var(--ink)', fontSize: 15 }}>
                  {nombre}
                  <NumInput value={motivos[cod] ?? 0} label={`Motivo ${nombre}`} onChange={(n) => setMotivos({ ...motivos, [cod]: n })} />
                </label>
              ))}
            </div>
            {totMotivos !== totS && (
              <p className={s.aviso} style={{ marginBottom: 0 }}>
                Los motivos suman {num(totMotivos)} y la segunda es {num(totS)}. Revisa que cuadren.
              </p>
            )}
            <label style={{ marginTop: 12 }}>
              ¿A quién se le atribuye la segunda?
              <select value={responsableId} onChange={(e) => setResponsableId(e.target.value)}>
                <option value="">Sin responsable (no es culpa de un tercero)</option>
                {tocaron.map((id) => <option key={id} value={id}>{nombreTercero(m, id)}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}
