import { useEffect, useState, type ReactNode } from 'react'
import { num } from '../format'
import { plata } from './util'
import s from './pos.module.css'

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

/** Confirmación grande antes de guardar ("Vas a cobrar $210.000 a Andrea · 5 prendas"). */
export function Confirmar(props: {
  texto: ReactNode
  detalle?: ReactNode
  guardando: boolean
  si?: string
  peligro?: boolean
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
        <button
          type="button" className={`btn ${s.big} ${props.peligro ? s.rojoBtn : s.verde}`}
          disabled={props.guardando} onClick={props.onSi}
        >{props.guardando ? 'Guardando…' : (props.si ?? 'SÍ, GUARDAR')}</button>
        <button type="button" className={`btn ${s.big}`} disabled={props.guardando} onClick={props.onNo}>No, volver</button>
      </div>
    </div>
  )
}

/** Campo de plata: teclado numérico y puntos de mil mientras escribe. */
export function CampoPlata(props: {
  etiqueta: ReactNode
  valor: number
  onChange: (v: number) => void
  grande?: boolean
  autoFocus?: boolean
  placeholder?: string
}) {
  const [texto, setTexto] = useState(props.valor ? num(props.valor) : '')
  // Si el valor cambia desde afuera (botón de billete, "todo"), se refleja.
  useEffect(() => {
    if (plata(texto) !== props.valor) setTexto(props.valor ? num(props.valor) : '')
  }, [props.valor])
  return (
    <label>
      {props.etiqueta}
      <input
        type="text" inputMode="numeric" autoComplete="off" autoFocus={props.autoFocus}
        placeholder={props.placeholder ?? '$ 0'}
        style={props.grande ? { fontSize: 24, fontWeight: 800, minHeight: 56 } : undefined}
        value={texto ? `$ ${texto}` : ''}
        onChange={(e) => {
          const v = plata(e.target.value)
          setTexto(v ? num(v) : '')
          props.onChange(v)
        }}
      />
    </label>
  )
}

/** Si el celular aún no sabe quién vende, lo pregunta una vez. */
export function PedirUsuario(props: { usuario: string; setUsuario: (v: string) => void }) {
  const [t, setT] = useState('')
  if (props.usuario.trim()) return null
  return (
    <div className="panel">
      <b>¿Quién está vendiendo en este celular?</b>
      <div className={s.fila} style={{ marginTop: 8 }}>
        <input aria-label="Su nombre" placeholder="Su nombre" value={t} onChange={(e) => setT(e.target.value)} style={{ flex: 1 }} />
        <button type="button" className="btn primary" disabled={!t.trim()} onClick={() => props.setUsuario(t.trim())}>Listo</button>
      </div>
    </div>
  )
}

export function Pagina(props: { titulo: string; children?: ReactNode; error?: string | null }) {
  return (
    <section className="page">
      <h1>{props.titulo}</h1>
      {props.error ? <p className="err">{props.error}</p> : props.children ?? <p className="muted">Cargando…</p>}
    </section>
  )
}
