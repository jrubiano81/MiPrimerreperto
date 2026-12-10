import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { RepoError } from '../../data/repo'
import { validarIngreso, validarInspeccion, validarRemision } from '../../domain/validaciones'
import type {
  Curva, ErrorValidacion, Maestros, NuevaInspeccion, NuevaRemision, NuevoIngreso, OrdenCorte, Referencia, Talla,
} from '../../domain/types'
import { fecha, NOMBRE_PROCESO, num } from '../format'
import type { Datos } from '../hooks'
import { useUsuario } from '../hooks'
import { clave, curvaTexto, etiquetaClave, linkWhatsApp, nombreTercero, nombreTono, tercero } from './estado'
import s from './flujo.module.css'

export type Movimiento =
  | { kind: 'remision'; input: NuevaRemision }
  | { kind: 'inspeccion'; input: NuevaInspeccion }
  | { kind: 'ingreso'; input: NuevoIngreso }

/** Lo que arma cada formulario. El pie común le pone quién registra y las observaciones. */
export interface Borrador {
  movimiento: Movimiento
  total: number
  /** "Vas a ENVIAR 238 piezas de WA014 a Tintorería California" */
  titular: string
  detalle?: ReactNode
  /** Errores que el formulario ya detecta (además de domain). Siempre se muestran. */
  errores: string[]
  /** Errores de respaldo (ej. pasarse de lo disponible): solo se muestran si domain aún no valida. */
  respaldo?: string[]
}

export interface Ctx {
  datos: Datos
  orden: OrdenCorte
  ref?: Referencia
  tallas: Talla[]
}

export interface Resultado {
  movimiento: Movimiento
  titular: string
  numero?: number
}

/** Campo numérico grande para el dedo. */
export function NumInput(props: { value: number; onChange: (n: number) => void; max?: number; label: string }) {
  const { value, onChange, max, label } = props
  const mal = max !== undefined && value > max
  return (
    <input
      className={`${s.num} ${mal ? s.mal : ''}`}
      inputMode="numeric"
      aria-label={label}
      value={value || ''}
      placeholder="0"
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0)))}
    />
  )
}

function validar(mov: Movimiento, ctx: Ctx): ErrorValidacion[] | null {
  const { datos, orden } = ctx
  try {
    if (mov.kind === 'remision') return validarRemision(mov.input, orden, datos.remisiones, datos.maestros)
    if (mov.kind === 'inspeccion') {
      return validarInspeccion(mov.input, orden, datos.remisiones, datos.inspecciones)
    }
    return validarIngreso(mov.input, orden, datos.inspecciones, datos.ingresos)
  } catch {
    return null // domain aún no listo: se usan las reglas de respaldo y el repo valida al guardar
  }
}

/** Pie común de todos los formularios: quién registra, observaciones, errores, confirmación grande y guardado. */
export function PieGuardar(props: { ctx: Ctx; borrador: Borrador; onGuardado: (r: Resultado) => void }) {
  const { ctx, borrador, onGuardado } = props
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [obs, setObs] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [errGuardar, setErrGuardar] = useState<string | null>(null)

  const mov = completar(borrador.movimiento, quien.trim(), obs.trim())
  const deDomain = validar(mov, ctx)
  const errores = [...new Set([
    ...borrador.errores,
    ...(borrador.total <= 0 ? ['Escribe al menos una cantidad mayor a 0.'] : []),
    ...(deDomain ? deDomain.map((e) => e.mensaje) : (borrador.respaldo ?? [])),
  ])]
  const faltaQuien = !quien.trim()

  async function guardar() {
    setGuardando(true)
    setErrGuardar(null)
    try {
      const repo = ctx.datos.repo
      let numero: number | undefined
      if (mov.kind === 'remision') numero = (await repo.registrarRemision(mov.input)).numero
      else if (mov.kind === 'inspeccion') await repo.registrarInspeccion(mov.input)
      else await repo.registrarIngreso(mov.input)
      setUsuario(quien.trim())
      onGuardado({ movimiento: mov, titular: borrador.titular, numero })
    } catch (e) {
      setErrGuardar(e instanceof RepoError ? e.errores.map((x) => x.mensaje).join('\n') : e instanceof Error ? e.message : String(e))
      setConfirmando(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <>
      <div className="panel">
        <div className={s.campos}>
          <label>
            ¿Quién registra?
            <input value={quien} onChange={(e) => setQuien(e.target.value)} placeholder="Tu nombre" autoComplete="name"
              style={faltaQuien ? { borderColor: 'var(--bad)' } : undefined} />
          </label>
          {mov.kind !== 'ingreso' && (
            <label>
              Observaciones
              <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" />
            </label>
          )}
        </div>
      </div>
      {errores.length > 0 && <p className="err">{errores.join('\n')}</p>}
      {errGuardar && <p className="err">No se pudo guardar:{'\n'}{errGuardar}</p>}
      <button
        className={`btn primary ${s.guardar}`}
        disabled={errores.length > 0 || faltaQuien || guardando}
        onClick={() => setConfirmando(true)}
      >
        {faltaQuien ? 'Escribe tu nombre para guardar' : `Revisar y guardar (${num(borrador.total)} piezas)`}
      </button>
      {confirmando && (
        <div className={s.velo} role="dialog" aria-modal="true">
          <div className={s.caja}>
            <h2>{borrador.titular}</h2>
            {borrador.detalle}
            <p className="muted">Registra: {quien}</p>
            <button className={`btn ${s.btnSi} ${s.verde}`} disabled={guardando} onClick={() => void guardar()}>
              {guardando ? 'Guardando…' : 'SÍ, GUARDAR'}
            </button>
            <button className={`btn ${s.btnNo}`} disabled={guardando} onClick={() => setConfirmando(false)}>
              No, quiero corregir
            </button>
          </div>
        </div>
      )}
    </>
  )
}

function completar(m: Movimiento, quien: string, obs: string): Movimiento {
  const o = obs || undefined
  if (m.kind === 'remision') return { kind: 'remision', input: { ...m.input, registradoPor: quien, observaciones: o } }
  if (m.kind === 'inspeccion') return { kind: 'inspeccion', input: { ...m.input, revisadoPor: quien, observaciones: o } }
  return { kind: 'ingreso', input: { ...m.input, registradoPor: quien } }
}

/** Agrupa líneas (fila → curva) para mostrar o mandar por WhatsApp. */
export function agrupar<T>(lineas: T[], fila: (l: T) => string, talla: (l: T) => Talla, n: (l: T) => number) {
  const r: Record<string, Curva> = {}
  for (const l of lineas) {
    const c = (r[fila(l)] ??= {})
    c[talla(l)] = (c[talla(l)] ?? 0) + n(l)
  }
  return r
}

const NOMBRE_BODEGA: Record<string, string> = {
  BODEGA: 'Bodega principal', 'MADRUGON-1': 'Madrugón 1', 'MADRUGON-2': 'Madrugón 2',
}
export const BODEGAS = Object.keys(NOMBRE_BODEGA)
export const nombreBodega = (b: string) => NOMBRE_BODEGA[b] ?? b

/** Texto de WhatsApp del movimiento guardado (remisión para el tercero, o resumen interno). */
export function textoMovimiento(r: Resultado, ctx: Ctx): { texto: string; telefono?: string } {
  const { orden, tallas, ref, datos } = ctx
  const m: Maestros = datos.maestros
  const refTxt = ref ? `${ref.nombre} (${ref.cod})` : orden.referenciaCod
  const lineas: string[] = []
  const mov = r.movimiento
  if (mov.kind === 'remision') {
    const x = mov.input
    const t = tercero(m, x.terceroId)
    const envio = x.tipo === 'ENVIO'
    lineas.push(`*DF Jeans — ${envio ? 'Remisión de envío' : 'Constancia de recibo'}${r.numero ? ` N° ${r.numero}` : ''}*`)
    lineas.push(`Lote: *${orden.codigoSatelite}* · ${refTxt}`)
    lineas.push(`Proceso: ${NOMBRE_PROCESO[x.proceso]}`)
    lineas.push(`${envio ? 'Para' : 'De'}: ${t?.nombre ?? '—'}`)
    lineas.push(`Fecha: ${fecha(x.fecha)}`)
    if (x.fechaEstimadaRegreso) lineas.push(`Regreso: *${fecha(x.fechaEstimadaRegreso)}*`)
    lineas.push('', envio ? 'Curva enviada:' : 'Curva recibida (buenas):')
    const g = agrupar(x.lineas, (l) => clave(l.base, l.tono), (l) => l.talla, (l) => l.cantidad)
    for (const [k, c] of Object.entries(g)) {
      const tot = Object.values(c).reduce((a, b) => a + b, 0)
      if (tot > 0) lineas.push(`${etiquetaClave(m, k)}: ${curvaTexto(tallas, c)} = ${tot}`)
    }
    const total = x.lineas.reduce((a, l) => a + l.cantidad, 0)
    if (!envio) {
      const def = x.lineas.reduce((a, l) => a + (l.defecto ?? 0), 0)
      if (def > 0) {
        const gd = agrupar(x.lineas, (l) => clave(l.base, l.tono), (l) => l.talla, (l) => l.defecto ?? 0)
        lineas.push('Con defecto:')
        for (const [k, c] of Object.entries(gd)) {
          const tot = Object.values(c).reduce((a, b) => a + b, 0)
          if (tot > 0) lineas.push(`${etiquetaClave(m, k)}: ${curvaTexto(tallas, c)} = ${tot}`)
        }
      }
      lineas.push(`*Total: ${total} buenas${def ? ` + ${def} con defecto` : ''}*`)
      if (x.cierraEnvio) lineas.push('El taller cierra esta entrega: lo que falta queda como FALTANTE.')
    } else {
      lineas.push(`*Total: ${total} piezas*`)
    }
    if (x.insumos?.length) {
      lineas.push('', 'Insumos entregados:')
      for (const i of x.insumos) if (i.cantidad > 0) lineas.push(`- ${i.insumo}${i.detalle ? ` ${i.detalle}` : ''}: ${i.cantidad}`)
    }
    if (x.observaciones) lineas.push('', `Obs: ${x.observaciones}`)
    lineas.push('', `Registró: ${x.registradoPor}`)
    return { texto: lineas.join('\n'), telefono: t?.telefono }
  }
  if (mov.kind === 'inspeccion') {
    const x = mov.input
    const p = x.lineas.reduce((a, l) => a + l.primera, 0)
    const sg = x.lineas.reduce((a, l) => a + l.segunda, 0)
    lineas.push(`*DF Jeans — Calidad lote ${orden.codigoSatelite}*`, `${refTxt} · ${fecha(x.fecha)}`)
    lineas.push(`Revisadas: ${p + sg} · Primera: *${p}* · Segunda: *${sg}*`)
    const mot = Object.entries(x.motivos).filter(([, n]) => (n ?? 0) > 0)
    if (mot.length) lineas.push(`Motivos: ${mot.map(([k, n]) => `${MOTIVOS.find((z) => z[0] === k)?.[1] ?? k} ${n}`).join(', ')}`)
    if (x.responsableId) lineas.push(`Responsable de la segunda: ${nombreTercero(m, x.responsableId)}`)
    if (x.observaciones) lineas.push(`Obs: ${x.observaciones}`)
    lineas.push(`Revisó: ${x.revisadoPor}`)
    return { texto: lineas.join('\n') }
  }
  const x = mov.input
  lineas.push(`*DF Jeans — Ingreso a ${nombreBodega(x.bodega)}*`, `Lote ${orden.codigoSatelite} · ${refTxt} · ${fecha(x.fecha)}`)
  for (const cal of ['PRIMERA', 'SEGUNDA'] as const) {
    const g = agrupar(x.lineas.filter((l) => l.calidad === cal), (l) => l.tono, (l) => l.talla, (l) => l.cantidad)
    for (const [k, c] of Object.entries(g)) {
      const tot = Object.values(c).reduce((a, b) => a + b, 0)
      if (tot > 0) lineas.push(`${cal === 'PRIMERA' ? '1ra' : '2da'} ${nombreTono(m, k)}: ${curvaTexto(tallas, c)} = ${tot}`)
    }
  }
  lineas.push(`*Total: ${x.lineas.reduce((a, l) => a + l.cantidad, 0)} piezas*`, `Registró: ${x.registradoPor}`)
  return { texto: lineas.join('\n') }
}

export const MOTIVOS = [
  ['COSTURA', 'Costura'], ['MANCHA', 'Mancha'], ['TONO', 'Tono'], ['TALLA', 'Talla mala'], ['GARRA', 'Garra'],
  ['BOTON', 'Botón'], ['CREMALLERA', 'Cremallera'], ['OTRO', 'Otro'],
] as const

/** Pantalla de éxito tras guardar. */
export function Exito(props: { r: Resultado; ctx: Ctx }) {
  const { r, ctx } = props
  const { texto, telefono } = textoMovimiento(r, ctx)
  const esRemision = r.movimiento.kind === 'remision'
  return (
    <section className="page">
      <div className={`panel ${s.exito}`}>
        <div className={s.ok} aria-hidden>✓</div>
        <h1>Guardado</h1>
        <p style={{ fontSize: 18 }}>{r.titular.replace(/^Vas a /, 'Se registró: ')}</p>
        <pre style={{ textAlign: 'left', whiteSpace: 'pre-wrap', background: 'var(--zero)', padding: 12, borderRadius: 6, fontSize: 14 }}>{texto}</pre>
        <div className={s.acciones}>
          <a className={`btn ${s.verde}`} href={linkWhatsApp(texto, telefono)} target="_blank" rel="noreferrer">
            {esRemision ? 'Enviar remisión por WhatsApp' : 'Compartir por WhatsApp'}
          </a>
          <Link className="btn primary" to={`/lotes/${ctx.orden.id}`}>Volver al lote</Link>
        </div>
        {esRemision && !telefono && <p className="muted">Este tercero no tiene teléfono guardado: WhatsApp te deja elegir el contacto.</p>}
      </div>
    </section>
  )
}
