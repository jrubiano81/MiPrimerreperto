import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RepoError } from '../../data/repo'
import { skusDeIngreso } from '../../domain/inventario'
import { validarIngreso, validarInspeccion, validarRemision } from '../../domain/validaciones'
import type { CodigoBarras, ErrorValidacion, IngresoBodega, Sku } from '../../domain/types'
import { num } from '../format'
import { useUsuario } from '../hooks'
import { linkWhatsApp } from './estado'
import { textoMovimiento, type Borrador, type Ctx, type Movimiento, type Resultado } from './textos'
import s from './flujo.module.css'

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
    ...(borrador.total <= 0 && !borrador.permiteCero ? ['Escribe al menos una cantidad mayor a 0.'] : []),
    ...(deDomain ? deDomain.map((e) => e.mensaje) : (borrador.respaldo ?? [])),
  ])]
  const faltaQuien = !quien.trim()

  async function guardar() {
    setGuardando(true)
    setErrGuardar(null)
    try {
      const repo = ctx.datos.repo
      let numero: number | undefined
      let ingreso: IngresoBodega | undefined
      let codigos: CodigoBarras[] | undefined
      if (mov.kind === 'remision') numero = (await repo.registrarRemision(mov.input)).numero
      else if (mov.kind === 'inspeccion') await repo.registrarInspeccion(mov.input)
      else {
        ingreso = await repo.registrarIngreso(mov.input)
        codigos = await codigosDeIngreso(ingreso, ctx)
      }
      setUsuario(quien.trim())
      onGuardado({ movimiento: mov, titular: borrador.titular, numero, ingreso, codigos })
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
      {errores.length > 0 && <p className="err">{[...new Set(errores.map((e) => e.replace(/\.$/, '')))].join('.\n') + '.'}</p>}
      {errGuardar && <p className="err">No se pudo guardar:{'\n'}{errGuardar}</p>}
      <button
        className={`btn primary ${s.guardar}`}
        disabled={errores.length > 0 || faltaQuien || guardando}
        onClick={() => setConfirmando(true)}
      >
        {faltaQuien ? 'Escribe tu nombre para guardar' : borrador.total > 0 ? `Revisar y guardar (${num(borrador.total)} piezas)` : 'Revisar y guardar'}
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

/** SKUs del ingreso (con el dominio; si no está listo, se arman aquí con la misma regla). */
export function skusIngreso(ingreso: IngresoBodega, ctx: Ctx): Sku[] {
  try {
    return skusDeIngreso(ingreso, ctx.orden, ctx.datos.maestros)
  } catch {
    const pre = ctx.ref ? `${ctx.ref.categoria}-${ctx.ref.cod}` : ctx.orden.referenciaCod
    return [...new Set(ingreso.lineas.map((l) => `${pre}-${l.talla}-${l.tono}${l.calidad === 'SEGUNDA' ? '-2DA' : ''}`))]
  }
}

/** Códigos de barras del ingreso recién guardado. El repo ya los asignó; pedirlos de nuevo no cambia ninguno. */
async function codigosDeIngreso(ingreso: IngresoBodega, ctx: Ctx): Promise<CodigoBarras[] | undefined> {
  const skus = skusIngreso(ingreso, ctx)
  try {
    const cs = await ctx.datos.repo.asignarCodigosBarras(skus)
    return skus.map((k) => cs.find((c) => c.sku === k)).filter((c): c is CodigoBarras => !!c)
  } catch {
    return undefined
  }
}

function completar(m: Movimiento, quien: string, obs: string): Movimiento {
  const o = obs || undefined
  if (m.kind === 'remision') return { kind: 'remision', input: { ...m.input, registradoPor: quien, observaciones: o } }
  if (m.kind === 'inspeccion') return { kind: 'inspeccion', input: { ...m.input, revisadoPor: quien, observaciones: o } }
  return { kind: 'ingreso', input: { ...m.input, registradoPor: quien } }
}

export function Exito(props: { r: Resultado; ctx: Ctx }) {
  const { ctx } = props
  const r = conCodigos(props.r, ctx)
  const { texto, telefono } = textoMovimiento(r, ctx)
  const esRemision = r.movimiento.kind === 'remision'
  return (
    <section className="page">
      <div className={`panel ${s.exito}`}>
        <div className={s.ok} aria-hidden>✓</div>
        <h1>Guardado</h1>
        <p style={{ fontSize: 18 }}>{r.titular.replace(/^Vas a /, 'Se registró: ')}</p>
        {r.ingreso && <CodigosIngreso r={r} ctx={ctx} />}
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

/** Si el ingreso se guardó sin poder leer los códigos, se buscan en los datos ya recargados. */
function conCodigos(r: Resultado, ctx: Ctx): Resultado {
  if (!r.ingreso || r.codigos?.length) return r
  const skus = skusIngreso(r.ingreso, ctx)
  const codigos = skus.map((k) => ctx.datos.codigos.find((c) => c.sku === k)).filter((c): c is CodigoBarras => !!c)
  return codigos.length ? { ...r, codigos } : r
}

/** Códigos de barras asignados en el ingreso + botón grande para imprimir sus etiquetas. */
function CodigosIngreso(props: { r: Resultado; ctx: Ctx }) {
  const { r, ctx } = props
  const ingreso = r.ingreso!
  const skus = skusIngreso(ingreso, ctx)
  const cant = new Map<string, number>()
  for (const l of ingreso.lineas) {
    const k = skusIngreso({ ...ingreso, lineas: [l] }, ctx)[0]
    if (k) cant.set(k, (cant.get(k) ?? 0) + l.cantidad)
  }
  return (
    <div style={{ textAlign: 'left', margin: '12px 0' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>Códigos de barras</h2>
      <div className="scroll">
        <table>
          <thead><tr><th>SKU</th><th>Código</th><th className="n">Piezas</th></tr></thead>
          <tbody>
            {skus.map((k) => {
              const c = r.codigos?.find((x) => x.sku === k)
              return (
                <tr key={k}>
                  <td><span className="codigo" style={{ fontSize: 15 }}>{k}</span></td>
                  <td>{c ? <b style={{ fontFamily: 'monospace', fontSize: 16 }}>{c.codigo}</b> : <span className="muted">asignando…</span>}</td>
                  <td className="n">{num(cant.get(k) ?? 0)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Link className={`btn primary ${s.guardar}`} style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', textDecoration: 'none' }}
        to={`/etiquetas?ingreso=${encodeURIComponent(ingreso.id)}`}>
        Imprimir etiquetas de este ingreso
      </Link>
    </div>
  )
}
