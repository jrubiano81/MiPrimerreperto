import { useState } from 'react'
import { skuInventario } from '../../domain/inventario'
import type { LineaSku, Maestros, Sku } from '../../domain/types'
import { num } from '../format'
import { nombrePrenda, type Prenda } from './stock'
import s from './inventario.module.css'

/** Lista de prendas con − / cantidad / +. Si trae `stock`, muestra lo que hay al lado y avisa si no alcanza. */
export function ListaPrendas(props: {
  lineas: LineaSku[]
  maestros: Maestros
  onCambiar: (p: Prenda, cantidad: number) => void
  stock?: Map<Sku, number>
  textoStock?: string
}) {
  if (props.lineas.length === 0) return <p className="muted" style={{ margin: '8px 0' }}>Todavía no hay prendas.</p>
  return (
    <div className={s.lineas}>
      {props.lineas.map((l) => {
        const hay = props.stock?.get(l.sku) ?? 0
        const corto = props.stock && l.cantidad > hay
        return (
          <div key={l.sku} className={s.linea}>
            <div>
              <b>{nombrePrenda(l, props.maestros)}</b>
              <div className={`codigo ${s.peq}`}>{l.sku}</div>
              {props.stock && (
                <div className={corto ? s.rojo : s.peq}>
                  {props.textoStock ?? 'Hay'}: {num(hay)}{corto ? ' · no alcanza' : ''}
                </div>
              )}
            </div>
            <div className={s.contador}>
              <button type="button" className="btn" aria-label="Quitar una" onClick={() => props.onCambiar(l, l.cantidad - 1)}>−</button>
              <input
                type="number" inputMode="numeric" min={0} value={l.cantidad} aria-label={`Cantidad de ${l.sku}`}
                onChange={(e) => props.onCambiar(l, Number(e.target.value))}
              />
              <button type="button" className="btn" aria-label="Sumar una" onClick={() => props.onCambiar(l, l.cantidad + 1)}>+</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Agregar prendas sin escanear: referencia, talla, tono, calidad y cantidad. */
export function AgregarPorReferencia(props: {
  maestros: Maestros
  onAgregar: (p: Prenda, cantidad: number) => void
  /** Solo estas referencias (conteo por referencias). */
  referencias?: string[]
}) {
  const refs = props.maestros.referencias.filter((r) => r.activo !== false && (!props.referencias?.length || props.referencias.includes(r.cod)))
  const tonos = props.maestros.tonos.filter((t) => t.activo !== false)
  const [refCod, setRefCod] = useState('')
  const [talla, setTalla] = useState('')
  const [tono, setTono] = useState('')
  const [calidad, setCalidad] = useState<'PRIMERA' | 'SEGUNDA'>('PRIMERA')
  const [cantidad, setCantidad] = useState('1')
  const ref = refs.find((r) => r.cod === refCod)
  const q = Math.floor(Number(cantidad))
  const listo = !!ref && !!talla && q > 0

  const agregar = () => {
    if (!ref || !listo) return
    props.onAgregar({ sku: skuInventario(ref.categoria, ref.cod, talla, tono, calidad), referenciaCod: ref.cod, talla, tono, calidad }, q)
    setCantidad('1')
  }

  return (
    <div className="panel">
      <div className={s.grid2}>
        <label>Referencia
          <select value={refCod} onChange={(e) => { setRefCod(e.target.value); setTalla('') }}>
            <option value="">Escoge…</option>
            {refs.map((r) => <option key={r.cod} value={r.cod}>{r.nombre} ({r.cod})</option>)}
          </select>
        </label>
        <label>Talla
          <select value={talla} onChange={(e) => setTalla(e.target.value)} disabled={!ref}>
            <option value="">Escoge…</option>
            {ref?.tallas.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Tono
          <select value={tono} onChange={(e) => setTono(e.target.value)}>
            <option value="">Sin tono</option>
            {tonos.map((t) => <option key={t.cod} value={t.cod}>{t.nombre}</option>)}
          </select>
        </label>
        <label>Calidad
          <select value={calidad} onChange={(e) => setCalidad(e.target.value as 'PRIMERA' | 'SEGUNDA')}>
            <option value="PRIMERA">Primera</option>
            <option value="SEGUNDA">Segunda</option>
          </select>
        </label>
        <label>Cantidad
          <input type="number" inputMode="numeric" min={1} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </label>
      </div>
      <button type="button" className="btn primary" disabled={!listo} onClick={agregar}>Agregar</button>
    </div>
  )
}
