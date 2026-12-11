import { useState } from 'react'
import { skuDe } from '../../domain/sku'
import type { Curva, LineaIngreso, Talla } from '../../domain/types'
import { fecha as fmtFecha, hoy, num } from '../format'
import { NumInput, PieGuardar } from './comun'
import { BODEGAS, nombreBodega, type Borrador, type Ctx, type Resultado } from './textos'
import { estadoLote, nombreTono } from './estado'
import s from './flujo.module.css'

type PorTono = Record<string, Curva>

/** Ingreso a inventario (INV): por talla y tono, primera y segunda pendientes, con su SKU. */
export default function FormIngreso(props: { ctx: Ctx; onGuardado: (r: Resultado) => void }) {
  const { ctx, onGuardado } = props
  const { orden, datos, tallas, ref } = ctx
  const m = datos.maestros
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const pendP = est.pendienteIngreso.PRIMERA, pendS = est.pendienteIngreso.SEGUNDA
  const [fecha, setFecha] = useState(hoy())
  const [bodega, setBodega] = useState('BODEGA')
  const [prim, setPrim] = useState<PorTono>(() => structuredClone(pendP))
  const [seg, setSeg] = useState<PorTono>(() => structuredClone(pendS))

  const tonos = [...new Set([...Object.keys(pendP), ...Object.keys(pendS)])]
  if (tonos.length === 0) {
    return <p className="aviso">No hay piezas revisadas pendientes de ingresar a bodega.</p>
  }
  const get = (mp: PorTono, k: string, t: string) => mp[k]?.[t] ?? 0
  const set = (mp: PorTono, fn: (x: PorTono) => void, k: string, t: string, n: number) =>
    fn({ ...mp, [k]: { ...(mp[k] ?? {}), [t]: n } })
  const sku = (t: Talla, tono: string) => {
    if (!ref) return `${orden.referenciaCod}-${t}-${tono}`
    try { return skuDe(ref, t, tono) } catch { return `${ref.categoria}-${ref.cod}-${t}-${tono}` }
  }

  const lineas: LineaIngreso[] = []
  const respaldo: string[] = []
  let totP = 0, totS = 0
  for (const k of tonos) {
    for (const t of tallas) {
      const p = get(prim, k, t), sg = get(seg, k, t)
      if (p > 0) lineas.push({ talla: t, tono: k, cantidad: p, calidad: 'PRIMERA' })
      if (sg > 0) lineas.push({ talla: t, tono: k, cantidad: sg, calidad: 'SEGUNDA' })
      if (p > get(pendP, k, t)) respaldo.push(`${nombreTono(m, k)} talla ${t}: ingresas ${p} de primera y solo hay ${get(pendP, k, t)}.`)
      if (sg > get(pendS, k, t)) respaldo.push(`${nombreTono(m, k)} talla ${t}: ingresas ${sg} de segunda y solo hay ${get(pendS, k, t)}.`)
      totP += p; totS += sg
    }
  }
  const total = totP + totS
  const borrador: Borrador = {
    movimiento: { kind: 'ingreso', input: { ordenCorteId: orden.id, fecha, bodega, lineas, registradoPor: '' } },
    total,
    titular: `Vas a INGRESAR ${num(total)} piezas de ${orden.codigoSatelite} a ${nombreBodega(bodega)}`,
    detalle: <p>{fmtFecha(fecha)} · Primera: <b>{num(totP)}</b> · Segunda: <b>{num(totS)}</b> (entra marcada como segunda)</p>,
    errores: [],
    respaldo,
  }

  return (
    <>
      <div className="panel">
        <div className={s.campos}>
          <label>
            Bodega
            <select value={bodega} onChange={(e) => setBodega(e.target.value)}>
              {BODEGAS.map((b) => <option key={b} value={b}>{nombreBodega(b)}</option>)}
            </select>
          </label>
          <label>Fecha de ingreso<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoy())} /></label>
        </div>
        <p className="muted" style={{ margin: '8px 0 0' }}>
          Ya viene lleno con todo lo revisado que falta por ingresar. Al guardar, cada SKU nuevo recibe su código de barras.
        </p>
      </div>

      {tonos.map((k) => (
        <div className="panel" key={k}>
          <h3 style={{ margin: '0 0 8px' }}>{nombreTono(m, k)}{k && <span className="muted"> ({k})</span>}</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>SKU</th><th className="n">1ra</th><th className="n">2da</th></tr></thead>
              <tbody>
                {tallas.filter((t) => get(pendP, k, t) + get(pendS, k, t) + get(prim, k, t) + get(seg, k, t) > 0).map((t) => (
                  <tr key={t}>
                    <th scope="row">
                      <span className="codigo" style={{ fontSize: 15 }}>{sku(t, k)}</span>
                      <br /><span className="muted">Talla {t} · hay {get(pendP, k, t)} 1ra + {get(pendS, k, t)} 2da</span>
                      {get(pendS, k, t) + get(seg, k, t) > 0 && <><br /><span className="muted">2da: {sku(t, k)}-2DA</span></>}
                    </th>
                    <td className="n"><NumInput value={get(prim, k, t)} max={get(pendP, k, t)} label={`Primera ${k} talla ${t}`} onChange={(n) => set(prim, setPrim, k, t, n)} /></td>
                    <td className="n"><NumInput value={get(seg, k, t)} max={get(pendS, k, t)} label={`Segunda ${k} talla ${t}`} onChange={(n) => set(seg, setSeg, k, t, n)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <p className={s.total}>Total a ingresar: {num(total)} ({num(totP)} 1ra + {num(totS)} 2da)</p>
      <PieGuardar ctx={ctx} borrador={borrador} onGuardado={onGuardado} />
    </>
  )
}
