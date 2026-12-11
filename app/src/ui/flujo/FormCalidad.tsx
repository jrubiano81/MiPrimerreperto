import { useState } from 'react'
import type { Curva, DestinoCalidad, LineaCalidad, MotivoRechazo, Proceso } from '../../domain/types'
import { fecha as fmtFecha, hoy, money, NOMBRE_PROCESO, num } from '../format'
import { NumInput, PieGuardar } from './comun'
import { MOTIVOS, nombreMotivo, type Borrador, type Ctx, type Resultado } from './textos'
import { estadoLote, nombreTercero, nombreTono, sumaCurva, sumaMapa } from './estado'
import s from './flujo.module.css'

type PorTono = Record<string, Curva>
type Col = 'primera' | 'segunda' | 'arreglo' | 'baja'
type TipoDestino = DestinoCalidad['tipo']

/** Fila de "¿De quién es?": a quién va el arreglo o a quién se le cobra la dañada. */
interface DestinoUI {
  id: string
  tipo: TipoDestino
  motivo: MotivoRechazo
  proceso: Proceso
  terceroId: string
  /** Toma sola lo que falte por asignar de su tipo (hasta que el usuario la edite). */
  auto: boolean
  cant: PorTono
}

const COLS: { col: Col; nombre: string; color?: string }[] = [
  { col: 'primera', nombre: '1ra', color: 'var(--ok)' },
  { col: 'segunda', nombre: '2da' },
  { col: 'arreglo', nombre: 'Arreglo', color: 'var(--copper)' },
  { col: 'baja', nombre: 'Dañada', color: 'var(--bad)' },
]
const NOMBRE_TIPO: Record<TipoDestino, string> = { ARREGLO: 'Arreglo', BAJA: 'Dañada' }
/** Motivos que son culpa de la tintorería; el resto se le atribuye a la confección. */
const MOTIVOS_TINTORERIA: MotivoRechazo[] = ['TONO', 'MANCHA']

const get = (mp: PorTono, k: string, t: string) => mp[k]?.[t] ?? 0
const conValor = (mp: PorTono, k: string, t: string, n: number): PorTono => ({ ...mp, [k]: { ...(mp[k] ?? {}), [t]: n } })

/** Control de calidad (CAL): por talla y tono, primera / segunda / arreglo / dañada, y de quién es lo malo. */
export default function FormCalidad(props: { ctx: Ctx; onGuardado: (r: Resultado) => void }) {
  const { ctx, onGuardado } = props
  const { orden, datos, tallas, ref } = ctx
  const m = datos.maestros
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const pend = est.pendienteCalidad
  const [fecha, setFecha] = useState(hoy())
  const [vals, setVals] = useState<Record<Col, PorTono>>(() => ({ primera: structuredClone(pend), segunda: {}, arreglo: {}, baja: {} }))
  const [motivosSeg, setMotivosSeg] = useState<Partial<Record<MotivoRechazo, number>>>({})
  const [responsableId, setResponsableId] = useState(orden.sateliteId)
  const [destinos, setDestinos] = useState<DestinoUI[]>([])

  // Quién tuvo el lote en cada proceso (normal, sin arreglos): solo a ellos se les puede atribuir.
  const opciones = est.procesos
    .map((p) => ({
      proceso: p.proceso,
      // La confección de un lote la hace su satélite (si la hubo con otro, igual se le atribuye al del lote).
      terceros: p.proceso === 'CONFECCION' && p.terceros.includes(orden.sateliteId) ? [orden.sateliteId] : p.terceros,
    }))
    .filter((p) => p.terceros.length > 0)
  const tocaron = [...new Set([orden.sateliteId, ...opciones.flatMap((o) => o.terceros)])]
  const recibidoDe = (proceso: Proceso, terceroId: string) => datos.remisiones
    .filter((r) => r.ordenCorteId === orden.id && !r.arreglo && r.tipo === 'RECIBO' && r.proceso === proceso && r.terceroId === terceroId)
    .reduce((a, r) => a + r.lineas.reduce((b, l) => b + l.cantidad + (l.defecto ?? 0), 0), 0)
  /** Propuesta: costura/garra/botón/cremallera/talla → satélite de confección; tono/mancha → la tintorería que lo lavó. */
  function propuesta(motivo: MotivoRechazo): { proceso: Proceso; terceroId: string } {
    const quiero: Proceso = MOTIVOS_TINTORERIA.includes(motivo) ? 'TINTORERIA' : 'CONFECCION'
    const op = opciones.find((o) => o.proceso === quiero) ?? opciones[0]
    if (!op) return { proceso: quiero, terceroId: quiero === 'CONFECCION' ? orden.sateliteId : '' }
    const terceroId = op.proceso === 'CONFECCION' && op.terceros.includes(orden.sateliteId)
      ? orden.sateliteId
      : [...op.terceros].sort((a, b) => recibidoDe(op.proceso, b) - recibidoDe(op.proceso, a))[0]
    return { proceso: op.proceso, terceroId }
  }
  const nuevoDestino = (tipo: TipoDestino, auto: boolean, id: string): DestinoUI =>
    ({ id, tipo, motivo: 'COSTURA', ...propuesta('COSTURA'), auto, cant: {} })

  const tonos = Object.keys(pend)
  if (tonos.length === 0) {
    return <p className="aviso">No hay piezas esperando revisión de calidad en este lote.</p>
  }

  // ---- Cuadro principal ----
  function cambiar(col: Col, k: string, t: string, n: number) {
    const v = { ...vals, [col]: conValor(vals[col], k, t, n) }
    if (col !== 'primera') {
      // Lo que se marca como 2da/arreglo/dañada sale de la primera (y vuelve a ella si se quita).
      const delta = n - get(vals[col], k, t)
      v.primera = conValor(vals.primera, k, t, Math.max(0, get(vals.primera, k, t) - delta))
    }
    setVals(v)
  }
  const tot: Record<Col, number> = { primera: 0, segunda: 0, arreglo: 0, baja: 0 }
  const lineas: LineaCalidad[] = []
  const respaldo: string[] = []
  let totR = 0
  for (const k of tonos) {
    for (const t of tallas) {
      const [p, sg, ar, bj] = COLS.map((c) => get(vals[c.col], k, t))
      const r = p + sg + ar + bj
      const pe = get(pend, k, t)
      if (r > pe) respaldo.push(`${nombreTono(m, k)} talla ${t}: revisas ${r} y solo hay ${pe} por revisar.`)
      if (r > 0) lineas.push({ talla: t, tono: k, revisado: r, primera: p, segunda: sg, ...(ar ? { arreglo: ar } : {}), ...(bj ? { baja: bj } : {}) })
      tot.primera += p; tot.segunda += sg; tot.arreglo += ar; tot.baja += bj; totR += r
    }
  }
  const totPend = sumaMapa(pend)

  // ---- Destinos: arreglo y dañadas por responsable ----
  const tiposActivos = (['ARREGLO', 'BAJA'] as const).filter((tp) => tot[tp === 'ARREGLO' ? 'arreglo' : 'baja'] > 0)
  const colDe = (tp: TipoDestino): PorTono => vals[tp === 'ARREGLO' ? 'arreglo' : 'baja']
  const efectivos: DestinoUI[] = destinos.map((d) => ({ ...d }))
  for (const tp of tiposActivos) if (!efectivos.some((d) => d.tipo === tp)) efectivos.push(nuevoDestino(tp, true, `auto-${tp}`))
  for (const tp of tiposActivos) {
    const fijos = efectivos.filter((d) => d.tipo === tp && !d.auto)
    const autos = efectivos.filter((d) => d.tipo === tp && d.auto)
    autos.forEach((d, i) => {
      d.cant = {}
      if (i > 0) return
      for (const [k, c] of Object.entries(colDe(tp))) {
        for (const [t, n] of Object.entries(c)) {
          const resto = n - fijos.reduce((a, f) => a + get(f.cant, k, t), 0)
          if (resto > 0) d.cant = conValor(d.cant, k, t, resto)
        }
      }
    })
  }
  const visibles = efectivos.filter((d) => tiposActivos.includes(d.tipo as never))
  const editar = (id: string, cambio: (d: DestinoUI) => DestinoUI) =>
    setDestinos(efectivos.map((d) => (d.id === id ? cambio(d) : d)))
  const agregar = (tp: TipoDestino) =>
    setDestinos([...efectivos, nuevoDestino(tp, false, `d${Date.now()}`)])
  const quitar = (id: string) => setDestinos(efectivos.filter((d) => d.id !== id))

  const cuadre = (tp: TipoDestino) => {
    let faltan = 0, sobran = 0
    const col = colDe(tp)
    const ds = visibles.filter((d) => d.tipo === tp)
    const celdas = new Set<string>()
    for (const [k, c] of Object.entries(col)) for (const t of Object.keys(c)) celdas.add(`${k}\u0000${t}`)
    for (const d of ds) for (const [k, c] of Object.entries(d.cant)) for (const t of Object.keys(c)) celdas.add(`${k}\u0000${t}`)
    for (const cel of celdas) {
      const [k, t] = cel.split('\u0000')
      const diff = get(col, k, t) - ds.reduce((a, d) => a + get(d.cant, k, t), 0)
      if (diff > 0) faltan += diff
      else sobran -= diff
    }
    return { faltan, sobran }
  }

  const errores: string[] = []
  for (const tp of tiposActivos) {
    const { faltan, sobran } = cuadre(tp)
    const que = tp === 'ARREGLO' ? 'de arreglo' : 'dañadas'
    if (faltan > 0) errores.push(`Faltan ${faltan} ${que} por asignar a un responsable.`)
    if (sobran > 0) errores.push(`Sobran ${sobran} ${que}: asignaste más de las que marcaste.`)
  }
  for (const d of visibles) if (!d.terceroId) errores.push(`Escoge el responsable de ${NOMBRE_TIPO[d.tipo].toLowerCase()} (${NOMBRE_PROCESO[d.proceso].toLowerCase()}).`)
  if (tiposActivos.length > 0 && opciones.length === 0) errores.push('Ningún tercero ha tenido este lote: no hay a quién atribuir el arreglo o la dañada.')

  const destinosInput: DestinoCalidad[] = []
  for (const d of visibles) {
    const ls: DestinoCalidad['lineas'] = []
    for (const k of tonos) for (const t of tallas) { const n = get(d.cant, k, t); if (n > 0) ls.push({ talla: t, tono: k, cantidad: n }) }
    if (ls.length) destinosInput.push({ tipo: d.tipo, terceroId: d.terceroId, proceso: d.proceso, lineas: ls, motivo: d.motivo })
  }
  // Motivos: los de la segunda (a mano) + los de cada destino.
  const motivos: Partial<Record<MotivoRechazo, number>> = {}
  for (const [c, n] of Object.entries(motivosSeg)) if ((n ?? 0) > 0 && tot.segunda > 0) motivos[c as MotivoRechazo] = n
  for (const d of destinosInput) if (d.motivo) motivos[d.motivo] = (motivos[d.motivo] ?? 0) + d.lineas.reduce((a, l) => a + l.cantidad, 0)
  const totMotSeg = Object.values(motivosSeg).reduce((a, n) => a + (n ?? 0), 0)

  // Resumen para la confirmación: "40 a arreglo (25 Wilkin, 15 California)"
  const porTercero = (tp: TipoDestino) => {
    const r = new Map<string, number>()
    for (const d of destinosInput.filter((x) => x.tipo === tp)) r.set(d.terceroId, (r.get(d.terceroId) ?? 0) + d.lineas.reduce((a, l) => a + l.cantidad, 0))
    return [...r.entries()]
  }
  const precioMayor = ref?.precioMayor ?? 0
  const partes = [`${num(tot.primera)} primera`, `${num(tot.segunda)} segunda`]
  if (tot.arreglo > 0) partes.push(`${num(tot.arreglo)} a arreglo (${porTercero('ARREGLO').map(([id, n]) => `${num(n)} ${nombreTercero(m, id)}`).join(', ')})`)
  if (tot.baja > 0) partes.push(`${num(tot.baja)} dañada${tot.baja === 1 ? '' : 's'} (cobro a ${porTercero('BAJA').map(([id, n]) => `${nombreTercero(m, id)}${precioMayor ? ` ${money(n * precioMayor)}` : ''}`).join(', ')})`)

  const borrador: Borrador = {
    movimiento: {
      kind: 'inspeccion',
      input: {
        ordenCorteId: orden.id, fecha, lineas, motivos,
        ...(tot.segunda > 0 && responsableId ? { responsableId } : {}),
        ...(destinosInput.length ? { destinos: destinosInput } : {}),
        revisadoPor: '',
      },
    },
    total: totR,
    titular: `Vas a guardar calidad de ${orden.codigoSatelite}: ${partes.join(', ')}`,
    detalle: (
      <div>
        <p style={{ margin: '0 0 6px' }}>{fmtFecha(fecha)} · Revisadas <b>{num(totR)}</b>{totPend > totR && <> · quedan {num(totPend - totR)} por revisar</>}</p>
        {tot.segunda > 0 && <p style={{ margin: '0 0 6px' }}>Segunda atribuida a: <b>{nombreTercero(m, responsableId)}</b></p>}
        {destinosInput.map((d, i) => {
          const n = d.lineas.reduce((a, l) => a + l.cantidad, 0)
          return (
            <p key={i} style={{ margin: '0 0 6px', color: d.tipo === 'BAJA' ? 'var(--bad)' : undefined }}>
              {d.tipo === 'ARREGLO'
                ? <>Arreglo: <b>{num(n)}</b> vuelven a <b>{nombreTercero(m, d.terceroId)}</b> ({NOMBRE_PROCESO[d.proceso].toLowerCase()}, {nombreMotivo(d.motivo)}). No se le paga otra vez.</>
                : <>Dañadas: <b>{num(n)}</b> se le cobran a <b>{nombreTercero(m, d.terceroId)}</b>{precioMayor ? <> a precio por mayor: <b>{money(n * precioMayor)}</b></> : null} ({nombreMotivo(d.motivo)})</>}
            </p>
          )
        })}
        {tot.arreglo > 0 && <p className="muted" style={{ margin: 0 }}>Se crean solas las remisiones de arreglo para mandar por WhatsApp.</p>}
      </div>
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
          Hay <b>{num(totPend)}</b> piezas por revisar. Ya viene todo como PRIMERA: escribe cuántas salieron de segunda, para
          arreglo o dañadas y se descuentan solas de la primera.
        </p>
      </div>

      {tonos.map((k) => (
        <div className="panel" key={k}>
          <h3 style={{ margin: '0 0 8px' }}>{nombreTono(m, k)}{k && <span className="muted"> ({k})</span>}</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Talla</th><th className="n">Por revisar</th>
                  {COLS.map((c) => <th key={c.col} className="n" style={{ color: c.color }}>{c.nombre}</th>)}
                  <th className="n">Revisado</th>
                </tr>
              </thead>
              <tbody>
                {tallas.filter((t) => get(pend, k, t) > 0 || COLS.some((c) => get(vals[c.col], k, t) > 0)).map((t) => {
                  const p = get(pend, k, t)
                  const r = COLS.reduce((a, c) => a + get(vals[c.col], k, t), 0)
                  return (
                    <tr key={t}>
                      <th scope="row" style={{ fontSize: 16 }}>{t}</th>
                      <td className="n">{p}</td>
                      {COLS.map((c) => (
                        <td key={c.col} className="n">
                          <NumInput value={get(vals[c.col], k, t)} max={c.col === 'primera' ? p : undefined}
                            label={`${c.nombre} ${k} talla ${t}`} onChange={(n) => cambiar(c.col, k, t, n)} />
                        </td>
                      ))}
                      <td className="n" style={{ fontWeight: 800, color: r > p ? 'var(--bad)' : undefined }}>
                        {r}{r < p && <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}><br />faltan {p - r}</span>}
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
        <p className={s.total} style={{ margin: 0 }}>
          Revisadas {num(totR)} de {num(totPend)} · <span style={{ color: 'var(--ok)' }}>1ra {num(tot.primera)}</span> ·{' '}
          2da {num(tot.segunda)}
          {tot.arreglo > 0 && <> · <span style={{ color: 'var(--copper)' }}>Arreglo {num(tot.arreglo)}</span></>}
          {tot.baja > 0 && <> · <span style={{ color: 'var(--bad)' }}>Dañadas {num(tot.baja)}</span></>}
        </p>
        {totPend > totR && <p className="muted" style={{ margin: '4px 0 0' }}>Quedan {num(totPend - totR)} pendientes de calidad para otra revisión.</p>}
      </div>

      {tiposActivos.length > 0 && (
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>¿De quién es?</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            El arreglo vuelve al tercero que lo dañó (no se le paga otra vez) y regresa a calidad. Las dañadas se le cobran al
            responsable a precio por mayor{precioMayor ? ` (${money(precioMayor)} c/u)` : ''}. Puedes repartir entre varios.
          </p>
          {tiposActivos.map((tp) => {
            const { faltan, sobran } = cuadre(tp)
            const col = colDe(tp)
            const filas = tonos.filter((k) => sumaCurva(col[k]) > 0 || visibles.some((d) => d.tipo === tp && sumaCurva(d.cant[k]) > 0))
            const cols = tallas.filter((t) => filas.some((k) => get(col, k, t) > 0 || visibles.some((d) => d.tipo === tp && get(d.cant, k, t) > 0)))
            return (
              <div key={tp} className={s.seccion} style={{ marginBottom: 16 }}>
                <h3 style={{ color: tp === 'BAJA' ? 'var(--bad)' : 'var(--copper)' }}>
                  {tp === 'ARREGLO' ? `Arreglo (${num(tot.arreglo)})` : `Dañadas (${num(tot.baja)})`}
                </h3>
                {visibles.filter((d) => d.tipo === tp).map((d) => {
                  const op = opciones.find((o) => o.proceso === d.proceso)
                  const n = sumaMapa(d.cant)
                  return (
                    <div key={d.id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 10, marginBottom: 10 }}>
                      <div className={s.campos}>
                        <label>
                          Motivo
                          <select value={d.motivo} onChange={(e) => {
                            const motivo = e.target.value as MotivoRechazo
                            editar(d.id, (x) => ({ ...x, motivo, ...propuesta(motivo) }))
                          }}>
                            {MOTIVOS.map(([c, nombre]) => <option key={c} value={c}>{nombre}</option>)}
                          </select>
                        </label>
                        <label>
                          Proceso donde se dañó
                          <select value={d.proceso} onChange={(e) => {
                            const proceso = e.target.value as Proceso
                            const o = opciones.find((x) => x.proceso === proceso)
                            editar(d.id, (x) => ({ ...x, proceso, terceroId: o?.terceros.includes(x.terceroId) ? x.terceroId : o?.terceros[0] ?? '' }))
                          }}>
                            {opciones.map((o) => <option key={o.proceso} value={o.proceso}>{NOMBRE_PROCESO[o.proceso]}</option>)}
                          </select>
                        </label>
                        <label>
                          {tp === 'ARREGLO' ? 'Se le devuelve a' : 'Se le cobra a'}
                          <select value={d.terceroId} onChange={(e) => editar(d.id, (x) => ({ ...x, terceroId: e.target.value }))}
                            style={!d.terceroId ? { borderColor: 'var(--bad)' } : undefined}>
                            {!d.terceroId && <option value="">— Escoger —</option>}
                            {(op?.terceros ?? []).map((id) => <option key={id} value={id}>{nombreTercero(m, id)}</option>)}
                          </select>
                        </label>
                      </div>
                      <div className="scroll" style={{ marginTop: 8 }}>
                        <table>
                          <thead><tr><th>Tono</th>{cols.map((t) => <th key={t} className="n">{t}</th>)}<th className="n">Total</th></tr></thead>
                          <tbody>
                            {filas.map((k) => (
                              <tr key={k}>
                                <th scope="row">{nombreTono(m, k)}</th>
                                {cols.map((t) => (
                                  <td key={t} className="n">
                                    {get(col, k, t) > 0 || get(d.cant, k, t) > 0
                                      ? <NumInput value={get(d.cant, k, t)} max={get(col, k, t)} label={`${NOMBRE_TIPO[tp]} ${nombreTercero(m, d.terceroId)} ${k} talla ${t}`}
                                        onChange={(v) => editar(d.id, (x) => ({ ...x, auto: false, cant: conValor(x.cant, k, t, v) }))} />
                                      : <span className="muted">—</span>}
                                  </td>
                                ))}
                                <td className="n" style={{ fontWeight: 800 }}>{sumaCurva(d.cant[k])}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                        <span>
                          <b>{num(n)}</b> {tp === 'ARREGLO' ? `a arreglo con ${nombreTercero(m, d.terceroId)}` : `dañadas, cobro a ${nombreTercero(m, d.terceroId)}`}
                          {tp === 'BAJA' && precioMayor > 0 && <b style={{ color: 'var(--bad)' }}> {money(n * precioMayor)}</b>}
                          {d.auto && <span className="muted"> (toma lo que falte)</span>}
                        </span>
                        {visibles.filter((x) => x.tipo === tp).length > 1 && (
                          <button className="btn" onClick={() => quitar(d.id)}>Quitar</button>
                        )}
                      </div>
                    </div>
                  )
                })}
                <p style={{ margin: '4px 0 8px', fontWeight: 800, color: faltan || sobran ? 'var(--bad)' : 'var(--ok)' }}>
                  {faltan > 0 ? `Faltan ${num(faltan)} por asignar` : sobran > 0 ? `Sobran ${num(sobran)}: asignaste de más` : '✓ Cuadra'}
                </p>
                <button className="btn" onClick={() => agregar(tp)}>+ Repartir con otro responsable</button>
              </div>
            )
          })}
        </div>
      )}

      {tot.segunda > 0 && (
        <div className="panel">
          <h3 style={{ margin: '0 0 8px' }}>¿Por qué salió segunda?</h3>
          <div className={s.motivos}>
            {MOTIVOS.map(([cod, nombre]) => (
              <label key={cod} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', color: 'var(--ink)', fontSize: 15 }}>
                {nombre}
                <NumInput value={motivosSeg[cod] ?? 0} label={`Motivo segunda ${nombre}`} onChange={(n) => setMotivosSeg({ ...motivosSeg, [cod]: n })} />
              </label>
            ))}
          </div>
          {totMotSeg !== tot.segunda && (
            <p className={s.aviso} style={{ marginBottom: 0 }}>
              Los motivos suman {num(totMotSeg)} y la segunda es {num(tot.segunda)}. Revisa que cuadren.
            </p>
          )}
          <label style={{ marginTop: 12 }}>
            ¿A quién se le atribuye la segunda?
            <select value={responsableId} onChange={(e) => setResponsableId(e.target.value)}>
              <option value="">Sin responsable (no es culpa de un tercero)</option>
              {tocaron.map((id) => <option key={id} value={id}>{nombreTercero(m, id)}</option>)}
            </select>
          </label>
        </div>
      )}
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}
