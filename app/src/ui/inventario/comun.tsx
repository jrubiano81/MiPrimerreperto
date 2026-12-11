import { useEffect, type ReactNode } from 'react'
import s from './inventario.module.css'

/** Pestañas horizontales con scroll en el celular. */
export function Pestanas<T extends string>(props: { opciones: [T, string][]; valor: T; onChange: (v: T) => void }) {
  return (
    <div className={s.tabs} role="tablist">
      {props.opciones.map(([v, t]) => (
        <button
          key={v} type="button" role="tab" aria-selected={props.valor === v}
          className={`${s.tab} ${props.valor === v ? s.activa : ''}`} onClick={() => props.onChange(v)}
        >{t}</button>
      ))}
    </div>
  )
}

/** Confirmación grande antes de guardar un movimiento de inventario. */
export function Confirmar(props: {
  texto: ReactNode
  detalle?: ReactNode
  guardando: boolean
  onSi: () => void
  onNo: () => void
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !props.guardando) props.onNo() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [props])
  return (
    <div className={s.confirmar} role="dialog" aria-modal="true">
      <div className={s.confirmarCaja}>
        <p className={s.confirmarTexto}>{props.texto}</p>
        {props.detalle}
        <button type="button" className={`btn ${s.verde}`} disabled={props.guardando} onClick={props.onSi}>
          {props.guardando ? 'Guardando…' : 'SÍ, GUARDAR'}
        </button>
        <button type="button" className="btn" disabled={props.guardando} onClick={props.onNo}>No, volver</button>
      </div>
    </div>
  )
}
