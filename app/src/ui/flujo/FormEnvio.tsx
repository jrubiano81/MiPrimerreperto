import { useState } from 'react'
import CurvaGrid from '../components/CurvaGrid'
import { TERCERO_DE_PROCESO } from '../../domain/types'
import type { Base, Curva, InsumoEntregado, LineaRemision, Proceso, Referencia, Tercero, Tono } from '../../domain/types'
import { fecha as fmtFecha, hoy, NOMBRE_BASE, NOMBRE_PROCESO, num } from '../format'
import { NumInput, PieGuardar, type Borrador, type Ctx, type Resultado } from './comun'
import {
  clave, deClave, estadoLote, etiquetaClave, sumaCurva, sumaMapa, sumarDias, type Mapa,
} from './estado'
import s from './flujo.module.css'

const DIAS_DEFECTO: Record<Proceso, number> = { CONFECCION: 15, TINTORERIA: 8, GARRA: 5, ACABADO: 5 }

/** Terceros activos que pueden hacer un proceso, con el planeado primero. */
export function tercerosPara(ctx: Ctx, proceso: Proceso): { lista: Tercero[]; sugerido?: string } {
  const { orden, datos } = ctx
  const tipo = TERCERO_DE_PROCESO[proceso]
  const lista = datos.maestros.terceros.filter((t) => t.tipo === tipo && (t.activo || t.id === orden.sateliteId))
  const planeado = proceso === 'CONFECCION' ? orden.sateliteId : orden.tercerosPlaneados?.[proceso]
  const sugerido = (planeado && lista.some((t) => t.id === planeado) ? planeado : undefined)
    ?? (proceso === 'GARRA' ? orden.sateliteId : undefined) ?? lista[0]?.id
  return { lista, sugerido }
}

/** Insumos del formulario ENT: cremalleras por largo y color, etiquetas, instrucciones de lavado y garras. */
export function insumosConfeccion(valores: Mapa, ref?: Referencia): InsumoEntregado[] {
  let total = 0
  const crem = new Map<string, number>()
  const tallasCh = ['S', 'M', 'L', 'XL']
  for (const [k, c] of Object.entries(valores)) {
    const { base } = deClave(k)
    for (const [t, n] of Object.entries(c)) {
      if (!n) continue
      total += n
      const chaqueta = ref?.categoria === 'CH' || tallasCh.includes(t.toUpperCase())
      if (chaqueta) continue
      const cm = Number(t) <= 10 ? 12 : 15
      const color = base === 'INDIGO' ? 'Azul' : base === 'NEGRO' ? 'Negra' : 'Color por definir (APT)'
      const key = `Cremallera ${cm} cm|${color}`
      crem.set(key, (crem.get(key) ?? 0) + n)
    }
  }
  const r: InsumoEntregado[] = [...crem.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, cantidad]) => { const [insumo, detalle] = k.split('|'); return { insumo, detalle, cantidad } })
  if (total > 0) {
    r.push({ insumo: 'Etiqueta de talla', cantidad: total })
    r.push({ insumo: 'Instrucciones de lavado', cantidad: total })
    r.push({ insumo: 'Garra', cantidad: total })
  }
  return r
}

function tonosDeBase(tonos: Tono[], base: Base): Tono[] {
  const r = tonos.filter((t) => t.bases.includes(base))
  return r.length ? r : tonos // APT sin tabla: por ahora cualquier tono
}

/** Formulario de envío (ENT para confección, TIN para tintorería, y garra/acabados). */
export default function FormEnvio(props: { ctx: Ctx; proceso: Proceso; onGuardado: (r: Resultado) => void }) {
  const { ctx, proceso, onGuardado } = props
  const { orden, datos, tallas, ref } = ctx
  const m = datos.maestros
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const ep = est.procesos.find((p) => p.proceso === proceso)
  const disponible = ep?.disponible ?? {}

  const { lista, sugerido } = tercerosPara(ctx, proceso)
  const [terceroId, setTerceroId] = useState(sugerido ?? '')
  const ter = m.terceros.find((t) => t.id === terceroId)
  const [fecha, setFecha] = useState(hoy())
  const [regresoManual, setRegresoManual] = useState<string | null>(null)
  const regreso = regresoManual ?? sumarDias(fecha, ter?.diasEstimados ?? DIAS_DEFECTO[proceso])

  // Confección, garra y acabados: filas = lo disponible, precargado. Tintorería: por base, filas = tonos.
  const [valores, setValores] = useState<Mapa>(() => (proceso === 'TINTORERIA' ? {} : structuredClone(disponible)))
  const [tinto, setTinto] = useState<Partial<Record<Base, Record<string, Curva>>>>({})
  const [insumosManual, setInsumosManual] = useState<InsumoEntregado[] | null>(null)

  const conInsumos = proceso === 'CONFECCION'
  const insumos = conInsumos ? (insumosManual ?? insumosConfeccion(valores, ref)) : undefined

  // Líneas de la remisión
  const lineas: LineaRemision[] = []
  const respaldo: string[] = []
  if (proceso === 'TINTORERIA') {
    for (const [b, porTono] of Object.entries(tinto) as [Base, Record<string, Curva>][]) {
      const max = disponible[clave(b)] ?? {}
      for (const t of tallas) {
        let suma = 0
        for (const [tono, c] of Object.entries(porTono)) {
          const n = c[t] ?? 0
          if (n > 0) { lineas.push({ talla: t, base: b, tono, cantidad: n }); suma += n }
        }
        if (suma > (max[t] ?? 0)) {
          respaldo.push(`${NOMBRE_BASE[b]} talla ${t}: repartiste ${suma} y solo hay ${max[t] ?? 0}.`)
        }
      }
    }
  } else {
    for (const [k, c] of Object.entries(valores)) {
      const { base, tono } = deClave(k)
      for (const t of tallas) {
        const n = c[t] ?? 0
        if (n <= 0) continue
        lineas.push({ talla: t, base, ...(tono ? { tono } : {}), cantidad: n })
        const max = disponible[k]?.[t] ?? 0
        if (n > max) respaldo.push(`${etiquetaClave(m, k)} talla ${t}: escribiste ${n} y solo hay ${max}.`)
      }
    }
  }
  const total = lineas.reduce((a, l) => a + l.cantidad, 0)
  const errores: string[] = []
  if (!terceroId) errores.push(`Elige a quién se le manda (${NOMBRE_PROCESO[proceso].toLowerCase()}).`)
  if (regreso < fecha) errores.push('La fecha de regreso no puede ser antes de la fecha de envío.')

  const borrador: Borrador = {
    movimiento: {
      kind: 'remision',
      input: {
        ordenCorteId: orden.id, tipo: 'ENVIO', proceso, terceroId, fecha, fechaEstimadaRegreso: regreso,
        lineas, ...(insumos ? { insumos: insumos.filter((i) => i.insumo.trim() && i.cantidad > 0) } : {}),
        registradoPor: '',
      },
    },
    total,
    titular: `Vas a ENVIAR ${num(total)} piezas de ${orden.codigoSatelite} a ${ter?.nombre ?? '…'}`,
    detalle: (
      <p>
        {NOMBRE_PROCESO[proceso]} · sale {fmtFecha(fecha)} · debe volver el <b>{fmtFecha(regreso)}</b>
        {insumos && insumos.length > 0 && <><br />Insumos: {insumos.filter((i) => i.cantidad > 0).map((i) => `${i.insumo}${i.detalle ? ' ' + i.detalle : ''} ${i.cantidad}`).join(' · ')}</>}
      </p>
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
              {proceso === 'TINTORERIA' ? 'Tintorería' : proceso === 'ACABADO' ? 'Taller de acabados' : 'Satélite que pone la garra'}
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

      {proceso === 'TINTORERIA' ? (
        <>
          <p className="muted">
            Escribe en la fila del TONO que se va a hacer cuántas piezas de cada talla. Lo que no repartas queda
            disponible para otro envío.
          </p>
          {(Object.keys(disponible) as string[]).map((k) => {
            const base = deClave(k).base
            const tonos = tonosDeBase(m.tonos, base)
            const max = disponible[k]
            return (
              <div className={`panel ${s.seccion}`} key={k}>
                <h3>Base {NOMBRE_BASE[base]} <span className="muted">· disponible {num(sumaCurva(max))}</span></h3>
                <CurvaGrid
                  tallas={tallas}
                  filas={tonos.map((t) => ({ key: t.cod, label: `${t.nombre} (${t.cod})` }))}
                  valores={tinto[base] ?? {}}
                  maxColumna={max}
                  onChange={(v) => setTinto({ ...tinto, [base]: v })}
                />
                <div className={s.acciones} style={{ marginTop: 8 }}>
                  <select
                    aria-label={`Mandar todo ${NOMBRE_BASE[base]} a un tono`}
                    value=""
                    onChange={(e) => e.target.value && setTinto({ ...tinto, [base]: { [e.target.value]: { ...max } } })}
                  >
                    <option value="">Mandar TODO lo disponible a un tono…</option>
                    {tonos.map((t) => <option key={t.cod} value={t.cod}>{t.nombre}</option>)}
                  </select>
                  <button className="btn" onClick={() => setTinto({ ...tinto, [base]: {} })}>Borrar {NOMBRE_BASE[base]}</button>
                </div>
              </div>
            )
          })}
        </>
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

      {conInsumos && insumos && (
        <div className="panel">
          <h3 style={{ margin: '0 0 8px' }}>Insumos que se entregan al taller</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            {insumosManual ? 'Editados a mano.' : 'Calculados solos con la curva. Puedes corregirlos.'}
            {ref?.categoria === 'CH' && ' Chaqueta: sin cremalleras.'}
          </p>
          <div className="scroll">
            <table>
              <thead><tr><th>Insumo</th><th>Detalle</th><th className="n">Cant.</th><th></th></tr></thead>
              <tbody>
                {insumos.map((i, idx) => {
                  const set = (cambio: Partial<InsumoEntregado>) =>
                    setInsumosManual(insumos.map((x, j) => (j === idx ? { ...x, ...cambio } : x)))
                  return (
                    <tr key={idx}>
                      <td><input value={i.insumo} onChange={(e) => set({ insumo: e.target.value })} style={{ minWidth: 150 }} aria-label="Insumo" /></td>
                      <td><input value={i.detalle ?? ''} onChange={(e) => set({ detalle: e.target.value || undefined })} style={{ width: 110 }} aria-label="Detalle" /></td>
                      <td className="n"><NumInput value={i.cantidad} onChange={(n) => set({ cantidad: n })} label={`Cantidad ${i.insumo}`} /></td>
                      <td>
                        <button className="btn danger" aria-label={`Quitar ${i.insumo}`}
                          onClick={() => setInsumosManual(insumos.filter((_, j) => j !== idx))}>✕</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className={s.acciones} style={{ marginTop: 8 }}>
            <button className="btn" onClick={() => setInsumosManual([...insumos, { insumo: '', cantidad: 0 }])}>+ Otro insumo</button>
            {insumosManual && <button className="btn" onClick={() => setInsumosManual(null)}>Recalcular con la curva</button>}
          </div>
        </div>
      )}

      <p className={s.total}>Total a enviar: {num(total)} de {num(totalDisponible)} disponibles</p>
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}
