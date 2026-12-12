import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { num } from '../format'
import s from './reportes.module.css'

/** Mensaje mientras carga o si falla la carga de datos. */
export function Estado({ titulo, error }: { titulo: string; error: string | null }) {
  return (
    <section className="page">
      <h1>{titulo}</h1>
      {error ? <p className="err">No se pudieron cargar los datos: {error}</p> : <p className="muted">Cargando…</p>}
    </section>
  )
}

/** Aviso cuando un cálculo no se pudo hacer (por ejemplo, porque aún está en construcción). */
export function AvisoCalculo({ error }: { error: string | null }) {
  if (!error) return null
  const enConstruccion = error === 'TODO' || /pendiente/i.test(error)
  return (
    <p className={s.aviso}>
      {enConstruccion
        ? 'Algunos cálculos todavía están en construcción; las cifras pueden salir en cero.'
        : `No se pudo calcular todo: ${error}`}
    </p>
  )
}

export function Kpi(props: { valor: ReactNode; texto: string; nota?: string; alerta?: boolean; cobre?: boolean; to?: string }) {
  const cls = [s.kpi, props.alerta ? s.kpiAlerta : '', props.cobre ? s.kpiCobre : ''].join(' ')
  const cuerpo = (
    <>
      <b>{typeof props.valor === 'number' ? num(props.valor) : props.valor}</b>
      <span>{props.texto}</span>
      {props.nota && <small>{props.nota}</small>}
    </>
  )
  return props.to ? <Link className={cls} to={props.to}>{cuerpo}</Link> : <div className={cls}>{cuerpo}</div>
}

/**
 * Barra horizontal. `valor` sobre `maximo` (si no hay máximo, la barra va vacía).
 * Pasa de azul a cobre al 80 % y a rojo cuando se pasa del 100 %.
 */
export function Barra({ nombre, valor, maximo, texto, colorPorCarga }: {
  nombre: ReactNode; valor: number; maximo: number; texto: ReactNode; colorPorCarga?: boolean
}) {
  const p = maximo > 0 ? valor / maximo : 0
  const color = colorPorCarga ? (p > 1 ? s.barraLlena : p >= 0.8 ? s.barraMedia : '') : ''
  return (
    <div className={s.barraFila}>
      <div className={s.barraNombre}>{nombre}</div>
      <div className={s.barraPista} role="img" aria-label={`${num(valor)} de ${num(maximo)}`}>
        <div className={`${s.barraRelleno} ${color}`} style={{ width: `${Math.min(100, p * 100)}%` }} />
      </div>
      <div className={s.barraTexto}>{texto}</div>
    </div>
  )
}

/** Selector de rango de fechas (desde / hasta). */
export function Rango({ desde, hasta, onDesde, onHasta }: {
  desde: string; hasta: string; onDesde: (v: string) => void; onHasta: (v: string) => void
}) {
  return (
    <>
      <label>Desde<input type="date" value={desde} onChange={(e) => onDesde(e.target.value)} /></label>
      <label>Hasta<input type="date" value={hasta} onChange={(e) => onHasta(e.target.value)} /></label>
    </>
  )
}

export function Segmento<T extends string>({ valor, opciones, onCambio }: {
  valor: T; opciones: [T, string][]; onCambio: (v: T) => void
}) {
  return (
    <div className={s.segmento} role="group">
      {opciones.map(([v, t]) => (
        <button key={v} type="button" className={v === valor ? s.on : ''} aria-pressed={v === valor} onClick={() => onCambio(v)}>
          {t}
        </button>
      ))}
    </div>
  )
}
