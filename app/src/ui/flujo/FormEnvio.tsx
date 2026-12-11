import { useState } from 'react'
import CurvaGrid from '../components/CurvaGrid'
import type { InsumoEntregado, LineaRemision, Proceso } from '../../domain/types'
import { fecha as fmtFecha, hoy, NOMBRE_PROCESO, num } from '../format'
import { NumInput, PieGuardar } from './comun'
import {
  DIAS_DEFECTO, insumoEntregado, insumosConfeccionManual, insumosDelLote, llevaInsumos, propuestaInsumos, stockInsumos,
  tercerosPara, tieneFicha, type ProcesoInsumos,
} from './envio'
import type { Borrador, Ctx, Resultado } from './textos'
import { deClave, estadoLote, etiquetaClave, sumaCurva, sumaMapa, sumarDias, type Mapa } from './estado'
import s from './flujo.module.css'

/** Formulario de envío (ENT para confección, TIN para tintorería, y garra/acabados). */
export default function FormEnvio(props: { ctx: Ctx; proceso: Proceso; onGuardado: (r: Resultado) => void }) {
  const { ctx, proceso, onGuardado } = props
  const { orden, datos, tallas } = ctx
  const m = datos.maestros
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const ep = est.procesos.find((p) => p.proceso === proceso)
  const disponible = ep?.disponible ?? {}
  const esTinto = proceso === 'TINTORERIA'
  /** Tintorería: lo disponible por talla (sin tono), que se reparte en tonos. */
  const dispTinto = disponible[''] ?? {}
  const tonos = m.tonos.filter((t) => t.activo !== false)

  const { lista, sugerido } = tercerosPara(ctx, proceso)
  const [terceroId, setTerceroId] = useState(sugerido ?? '')
  const ter = m.terceros.find((t) => t.id === terceroId)
  const [fecha, setFecha] = useState(hoy())
  const [regresoManual, setRegresoManual] = useState<string | null>(null)
  const regreso = regresoManual ?? sumarDias(fecha, ter?.diasEstimados ?? DIAS_DEFECTO[proceso])

  // Confección, garra y acabados: filas = lo disponible (por tono), precargado. Tintorería: filas = tonos, en blanco.
  const [valores, setValores] = useState<Mapa>(() => (esTinto ? {} : structuredClone(disponible)))

  // Líneas de la remisión
  const lineas: LineaRemision[] = []
  const errores: string[] = []
  /** Pasarse de lo disponible: lo bloquea el dominio; esto solo se muestra si el dominio no responde. */
  const respaldo: string[] = []
  if (esTinto) {
    for (const t of tallas) {
      let suma = 0
      for (const tono of tonos) {
        const n = valores[tono.cod]?.[t] ?? 0
        if (n > 0) { lineas.push({ talla: t, tono: tono.cod, cantidad: n }); suma += n }
      }
      const max = dispTinto[t] ?? 0
      if (suma > max) respaldo.push(`Talla ${t}: repartiste ${suma} en tonos y solo hay ${max}.`)
    }
  } else {
    for (const [k, c] of Object.entries(valores)) {
      const { tono } = deClave(k)
      for (const t of tallas) {
        const n = c[t] ?? 0
        if (n <= 0) continue
        lineas.push({ talla: t, ...(tono ? { tono } : {}), cantidad: n })
        const max = disponible[k]?.[t] ?? 0
        if (n > max) respaldo.push(`${etiquetaClave(m, k)} talla ${t}: escribiste ${n} y solo hay ${max}.`)
      }
    }
  }
  const total = lineas.reduce((a, l) => a + l.cantidad, 0)
  const curvaEnvio: Record<string, number> = {}
  for (const l of lineas) curvaEnvio[l.talla] = (curvaEnvio[l.talla] ?? 0) + l.cantidad
  const claveCurva = JSON.stringify(curvaEnvio)
  if (!terceroId) errores.push(`Elige a quién se le manda (${NOMBRE_PROCESO[proceso].toLowerCase()}).`)
  if (regreso < fecha) errores.push('La fecha de regreso no puede ser antes de la fecha de envío.')

  // Insumos: con ficha técnica se proponen solos (y descuentan inventario); órdenes viejas: a mano como antes.
  const modoInsumos: 'ficha' | 'manual' | null =
    llevaInsumos(proceso) && tieneFicha(orden) ? 'ficha' : proceso === 'CONFECCION' ? 'manual' : null
  const [ajuste, setAjuste] = useState<{ total: string; cant: Record<string, number> }>({ total: '', cant: {} })
  const [extras, setExtras] = useState<Record<string, number>>({})
  const [insumosManual, setInsumosManual] = useState<InsumoEntregado[] | null>(null)

  let filasFicha: FilaFicha[] = []
  let propuestaLista = true
  if (modoInsumos === 'ficha') {
    const prop = propuestaInsumos(orden, proceso as ProcesoInsumos, total, datos.remisiones, m, curvaEnvio)
    propuestaLista = prop !== null
    const vigentes = ajuste.total === claveCurva ? ajuste.cant : {}
    filasFicha = (prop ?? []).map((p) => ({
      insumoId: p.insumoId, nombre: p.nombre, propuesto: p.cantidad, cantidad: vigentes[p.insumoId] ?? p.cantidad, extra: false,
    }))
    for (const [id, c] of Object.entries(extras)) {
      if (filasFicha.some((f) => f.insumoId === id)) continue
      filasFicha.push({ insumoId: id, nombre: m.insumos.find((i) => i.id === id)?.nombre ?? id, propuesto: 0, cantidad: c, extra: true })
    }
  }
  const insumos: InsumoEntregado[] | undefined =
    modoInsumos === 'ficha'
      ? filasFicha.filter((f) => f.cantidad > 0).map((f) => insumoEntregado(m, f.insumoId, f.cantidad, f.nombre))
      : modoInsumos === 'manual'
        ? (insumosManual ?? insumosConfeccionManual(valores, ctx)).filter((i) => i.insumo.trim() && i.cantidad > 0)
        : undefined
  const stock = modoInsumos === 'ficha' ? stockInsumos(datos) : null
  const negativos = (insumos ?? []).filter((i) => {
    const st = i.insumoId ? stock?.get(i.insumoId) : undefined
    return st !== undefined && st.saldo - i.cantidad < 0
  })

  const borrador: Borrador = {
    movimiento: {
      kind: 'remision',
      input: {
        ordenCorteId: orden.id, tipo: 'ENVIO', proceso, terceroId, fecha, fechaEstimadaRegreso: regreso,
        lineas, ...(insumos && insumos.length ? { insumos } : {}),
        registradoPor: '',
      },
    },
    total,
    titular: `Vas a ENVIAR ${num(total)} piezas de ${orden.codigoSatelite} a ${ter?.nombre ?? '…'}`,
    detalle: (
      <>
        <p>
          {NOMBRE_PROCESO[proceso]} · sale {fmtFecha(fecha)} · debe volver el <b>{fmtFecha(regreso)}</b>
          {esTinto && lineas.length > 0 && <><br />Tonos: {resumenTonos(lineas, m.tonos)}</>}
        </p>
        {insumos && insumos.length > 0 && (
          <p>
            <b>Insumos que se entregan:</b><br />
            {insumos.map((i) => `${i.insumo}${i.detalle && !i.insumo.includes(i.detalle) ? ' ' + i.detalle : ''}: ${num(i.cantidad)}`).join(' · ')}
          </p>
        )}
        {negativos.length > 0 && (
          <p style={{ color: 'var(--bad)', fontWeight: 700 }}>
            Ojo: en bodega no alcanza {negativos.map((i) => i.insumo).join(', ')}. El inventario quedará en negativo.
          </p>
        )}
      </>
    ),
    errores,
    respaldo,
  }

  const totalDisponible = sumaMapa(disponible)
  if (totalDisponible === 0) {
    return <p className="aviso">No hay piezas disponibles para enviar a {NOMBRE_PROCESO[proceso].toLowerCase()}.</p>
  }

  return (
    <>
      <div className="panel">
        <div className={s.campos}>
          {proceso === 'CONFECCION' ? (
            <label>Satélite<input value={ter?.nombre ?? '—'} readOnly /></label>
          ) : (
            <label>
              {esTinto ? 'Tintorería' : proceso === 'ACABADO' ? 'Taller de acabados' : 'Satélite que pone la garra'}
              <select value={terceroId} onChange={(e) => { setTerceroId(e.target.value); setRegresoManual(null) }}>
                <option value="">— Elegir —</option>
                {lista.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}{t.id === sugerido ? ' (planeado)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>Fecha de envío<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoy())} /></label>
          <label>
            Debe volver el
            <input type="date" value={regreso} onChange={(e) => setRegresoManual(e.target.value || null)} />
          </label>
        </div>
        {ter?.diasEstimados !== undefined && regresoManual === null && (
          <p className="muted" style={{ margin: '8px 0 0' }}>Calculado con los {ter.diasEstimados} días que se demora {ter.nombre}.</p>
        )}
      </div>

      {esTinto ? (
        <div className={`panel ${s.seccion}`}>
          <h3>Reparte en tonos <span className="muted">· disponible {num(sumaCurva(dispTinto))}</span></h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Escribe en la fila del TONO que se va a hacer cuántas piezas de cada talla. Por talla no puedes pasar lo
            disponible. Lo que no repartas queda para otro envío.
          </p>
          {tonos.length === 0 ? (
            <p className="err">No hay tonos activos. Créalos en Maestros.</p>
          ) : (
            <CurvaGrid
              tallas={tallas}
              filas={tonos.map((t) => ({ key: t.cod, label: `${t.nombre} (${t.cod})` }))}
              valores={valores}
              maxColumna={dispTinto}
              onChange={setValores}
            />
          )}
          <div className={s.acciones} style={{ marginTop: 8 }}>
            <select
              aria-label="Mandar todo a un tono"
              value=""
              onChange={(e) => e.target.value && setValores({ [e.target.value]: { ...dispTinto } })}
            >
              <option value="">Mandar TODO lo disponible a un tono…</option>
              {tonos.map((t) => <option key={t.cod} value={t.cod}>{t.nombre}</option>)}
            </select>
            <button className="btn" onClick={() => setValores({})}>Borrar todo</button>
          </div>
        </div>
      ) : (
        <div className="panel">
          <h3 style={{ margin: '0 0 8px' }}>Piezas que se envían</h3>
          <p className="muted" style={{ marginTop: 0 }}>Ya viene lleno con todo lo disponible. Corrige si se manda menos.</p>
          <CurvaGrid
            tallas={tallas}
            filas={Object.keys(disponible).map((k) => ({ key: k, label: etiquetaClave(m, k), max: disponible[k] }))}
            valores={valores}
            onChange={setValores}
          />
          <div className={s.acciones} style={{ marginTop: 8 }}>
            <button className="btn" onClick={() => setValores(structuredClone(disponible))}>Llenar con todo lo disponible</button>
            <button className="btn" onClick={() => setValores({})}>Dejar en ceros</button>
          </div>
        </div>
      )}

      {modoInsumos === 'ficha' && (
        <InsumosFicha
          ctx={ctx} proceso={proceso as ProcesoInsumos} total={total} filas={filasFicha} propuestaLista={propuestaLista}
          stock={stock} ajustado={ajuste.total === claveCurva && Object.keys(ajuste.cant).length > 0}
          onCantidad={(f, n) => {
            if (f.extra) setExtras({ ...extras, [f.insumoId]: n })
            else setAjuste({ total: claveCurva, cant: { ...(ajuste.total === claveCurva ? ajuste.cant : {}), [f.insumoId]: n } })
          }}
          onQuitar={(f) => {
            if (f.extra) { const x = { ...extras }; delete x[f.insumoId]; setExtras(x) } else {
              setAjuste({ total: claveCurva, cant: { ...(ajuste.total === claveCurva ? ajuste.cant : {}), [f.insumoId]: 0 } })
            }
          }}
          onAgregar={(id) => setExtras({ ...extras, [id]: 0 })}
          onRecalcular={() => setAjuste({ total: '', cant: {} })}
        />
      )}

      {modoInsumos === 'manual' && (
        <InsumosManuales
          ctx={ctx}
          insumos={insumosManual ?? insumosConfeccionManual(valores, ctx)}
          editados={insumosManual !== null}
          onChange={setInsumosManual}
        />
      )}

      <p className={s.total}>Total a enviar: {num(total)} de {num(totalDisponible)} disponibles</p>
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}

function resumenTonos(lineas: LineaRemision[], tonos: { cod: string; nombre: string }[]) {
  const por = new Map<string, number>()
  for (const l of lineas) por.set(l.tono ?? '', (por.get(l.tono ?? '') ?? 0) + l.cantidad)
  return [...por.entries()].map(([t, n]) => `${tonos.find((x) => x.cod === t)?.nombre ?? t} ${num(n)}`).join(' · ')
}

interface FilaFicha {
  insumoId: string
  nombre: string
  propuesto: number
  cantidad: number
  /** Agregado a mano (no viene de la ficha para este envío). */
  extra: boolean
}

/** Insumos propuestos por la ficha técnica, editables, con el saldo en bodega al lado. */
function InsumosFicha(props: {
  ctx: Ctx; proceso: ProcesoInsumos; total: number; filas: FilaFicha[]; propuestaLista: boolean
  stock: ReturnType<typeof stockInsumos>; ajustado: boolean
  onCantidad: (f: FilaFicha, n: number) => void; onQuitar: (f: FilaFicha) => void
  onAgregar: (insumoId: string) => void; onRecalcular: () => void
}) {
  const { ctx, proceso, total, filas, propuestaLista, stock, ajustado } = props
  const m = ctx.datos.maestros
  const pendLote = new Map(insumosDelLote(ctx.orden, ctx.datos.remisiones, m).filas.map((f) => [f.insumoId, f]))
  const otros = m.insumos.filter((i) => i.activo && !filas.some((f) => f.insumoId === i.id))
  const unidad = (id: string) => m.insumos.find((i) => i.id === id)?.unidad ?? 'und'
  const hayNegativo = filas.some((f) => {
    const st = stock?.get(f.insumoId)
    return st !== undefined && f.cantidad > 0 && st.saldo - f.cantidad < 0
  })
  return (
    <div className="panel">
      <h3 style={{ margin: '0 0 8px' }}>Insumos que se entregan ({NOMBRE_PROCESO[proceso].toLowerCase()})</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Calculados solos con la ficha técnica para las {num(total)} piezas de este envío. Si cambias las piezas se
        recalculan. Puedes corregirlos: lo que entregues se descuenta del inventario.
      </p>
      {!propuestaLista && <p className="err">El cálculo de insumos aún no está disponible. Agrégalos a mano.</p>}
      {propuestaLista && filas.length === 0 && (
        <p className="muted">La ficha no pide insumos para {NOMBRE_PROCESO[proceso].toLowerCase()} (o ya se entregaron todos).</p>
      )}
      {filas.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Insumo</th><th className="n">Entregas</th><th className="n">Bodega → queda</th><th></th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const st = stock?.get(f.insumoId)
                const queda = st ? st.saldo - f.cantidad : undefined
                const p = pendLote.get(f.insumoId)
                return (
                  <tr key={f.insumoId}>
                    <td style={{ minWidth: 120 }}>
                      {f.nombre}
                      {f.extra && <span className="muted"> (agregado)</span>}
                      <br />
                      <span className="muted" style={{ fontSize: 13 }}>
                        {!f.extra && f.cantidad !== f.propuesto ? `calculado ${num(f.propuesto)} · ` : ''}
                        {p ? `falta en el lote ${num(p.pendiente)}` : 'fuera de la ficha'}
                      </span>
                    </td>
                    <td className="n"><NumInput value={f.cantidad} label={`Cantidad ${f.nombre}`} onChange={(n) => props.onCantidad(f, n)} /></td>
                    <td className="n" style={{ whiteSpace: 'nowrap' }}>
                      {st ? <>
                        {num(st.saldo)} → <b style={queda !== undefined && queda < 0 ? { color: 'var(--bad)' } : undefined}>{num(queda ?? 0)}</b>
                        {unidad(f.insumoId) !== 'und' && <span className="muted"> {unidad(f.insumoId)}</span>}
                        {queda !== undefined && queda < 0 && <><br /><span style={{ color: 'var(--bad)', fontWeight: 800, fontSize: 13 }}>NO ALCANZA</span></>}
                      </> : '—'}
                    </td>
                    <td>
                      <button className="btn danger" aria-label={`Quitar ${f.nombre}`} onClick={() => props.onQuitar(f)}>✕</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {hayNegativo && (
        <p className="err" style={{ marginBottom: 0 }}>
          En bodega no alcanza para algunos insumos: el inventario quedará en NEGATIVO. Puedes guardar igual, pero avisa
          para comprar o revisar el conteo.
        </p>
      )}
      {!stock && filas.length > 0 && <p className="muted">El saldo de inventario aún no está disponible.</p>}
      <div className={s.acciones} style={{ marginTop: 8 }}>
        {otros.length > 0 && (
          <select aria-label="Agregar otro insumo" style={{ minWidth: 0 }} value="" onChange={(e) => e.target.value && props.onAgregar(e.target.value)}>
            <option value="">+ Agregar otro insumo del inventario…</option>
            {otros.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
        )}
        {ajustado && <button className="btn" onClick={props.onRecalcular}>Volver a lo calculado</button>}
      </div>
    </div>
  )
}

/** Órdenes viejas sin ficha técnica: insumos escritos a mano (no descuentan inventario). */
function InsumosManuales(props: {
  ctx: Ctx; insumos: InsumoEntregado[]; editados: boolean; onChange: (v: InsumoEntregado[] | null) => void
}) {
  const { ctx, insumos, editados, onChange } = props
  return (
    <div className="panel">
      <h3 style={{ margin: '0 0 8px' }}>Insumos que se entregan al taller</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Esta orden no tiene ficha técnica: los insumos se escriben a mano y no descuentan del inventario.{' '}
        {editados ? 'Editados a mano.' : 'Sugeridos con la curva. Puedes corregirlos.'}
        {ctx.ref?.categoria === 'CH' && ' Chaqueta: sin cremalleras.'}
      </p>
      <div className="scroll">
        <table>
          <thead><tr><th>Insumo</th><th>Detalle</th><th className="n">Cant.</th><th></th></tr></thead>
          <tbody>
            {insumos.map((i, idx) => {
              const set = (cambio: Partial<InsumoEntregado>) => onChange(insumos.map((x, j) => (j === idx ? { ...x, ...cambio } : x)))
              return (
                <tr key={idx}>
                  <td><input value={i.insumo} onChange={(e) => set({ insumo: e.target.value })} style={{ minWidth: 150 }} aria-label="Insumo" /></td>
                  <td><input value={i.detalle ?? ''} onChange={(e) => set({ detalle: e.target.value || undefined })} style={{ width: 110 }} aria-label="Detalle" /></td>
                  <td className="n"><NumInput value={i.cantidad} onChange={(n) => set({ cantidad: n })} label={`Cantidad ${i.insumo}`} /></td>
                  <td>
                    <button className="btn danger" aria-label={`Quitar ${i.insumo}`} onClick={() => onChange(insumos.filter((_, j) => j !== idx))}>✕</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className={s.acciones} style={{ marginTop: 8 }}>
        <button className="btn" onClick={() => onChange([...insumos, { insumo: '', cantidad: 0 }])}>+ Otro insumo</button>
        {editados && <button className="btn" onClick={() => onChange(null)}>Recalcular con la curva</button>}
      </div>
    </div>
  )
}
