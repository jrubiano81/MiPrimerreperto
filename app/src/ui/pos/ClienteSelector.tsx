import { useState } from 'react'
import { normalizarTelefono } from '../../domain/cartera'
import type { Cliente, SaldoCliente } from '../../domain/types'
import { money, nuevoId } from '../format'
import type { Datos } from '../hooks'
import { buscarClientes, intentar, telefonoBonito, textoError } from './util'
import s from './pos.module.css'

/** Cliente opcional de la venta: buscar por celular o nombre, o crear rápido. */
export function ClienteSelector(props: {
  datos: Datos
  clienteId?: string
  saldo?: SaldoCliente
  /** Cliente recién creado que quizá aún no llega en `datos.clientes`. */
  extra?: Cliente
  onChange: (id: string | undefined, nuevo?: Cliente) => void
}) {
  const { datos } = props
  const [abierto, setAbierto] = useState(false)
  const [q, setQ] = useState('')
  const [creando, setCreando] = useState(false)
  const clientes = props.extra && !datos.clientes.some((c) => c.id === props.extra!.id) ? [...datos.clientes, props.extra] : datos.clientes
  const cliente = clientes.find((c) => c.id === props.clienteId)

  if (cliente && !abierto) {
    return (
      <div className="panel">
        <div className={s.filaEntre}>
          <div>
            <div className={s.peq}>Cliente</div>
            <b style={{ fontSize: 18 }}>{cliente.nombre}</b>{' '}
            <span className={`chip ${cliente.tipo === 'MAYORISTA' ? 'ok' : ''}`}>{cliente.tipo === 'MAYORISTA' ? 'Mayorista' : 'Detal'}</span>
            {cliente.telefono && <div className={s.peq}>{telefonoBonito(cliente.telefono)}</div>}
          </div>
          <button type="button" className="btn" onClick={() => props.onChange(undefined)}>Quitar</button>
        </div>
        {cliente.credito && (
          <div className={props.saldo && props.saldo.vencido > 0 ? s.aviso : s.ok}>
            Crédito: cupo disponible <b>{money(props.saldo?.disponible ?? cliente.credito.cupo)}</b>
            {props.saldo && props.saldo.debe > 0 && <> · debe {money(props.saldo.debe)}</>}
            {props.saldo && props.saldo.vencido > 0 && <> · <b>vencido {money(props.saldo.vencido)} ({props.saldo.diasMora} días)</b></>}
          </div>
        )}
      </div>
    )
  }

  if (!abierto) {
    return (
      <button type="button" className={`btn ${s.big} ${s.ancho}`} style={{ marginBottom: 12 }} onClick={() => setAbierto(true)}>
        + Cliente (opcional)
      </button>
    )
  }

  const activos = clientes.filter((c) => c.activo)
  const res = q.trim() ? buscarClientes(activos, q).slice(0, 8) : []
  return (
    <div className="panel">
      <div className={s.filaEntre}>
        <b>Cliente</b>
        <button type="button" className="btn" onClick={() => { setAbierto(false); setCreando(false) }}>Cerrar</button>
      </div>
      {!creando && (
        <>
          <input
            aria-label="Buscar cliente" placeholder="Celular o nombre" autoFocus value={q}
            onChange={(e) => setQ(e.target.value)} style={{ width: '100%', marginTop: 8, fontSize: 18 }}
          />
          <div className={s.lista} style={{ marginTop: 8 }}>
            {res.map((c) => (
              <button key={c.id} type="button" className={s.tarjeta} onClick={() => { props.onChange(c.id); setAbierto(false); setQ('') }}>
                <span><b>{c.nombre}</b><br /><span className={s.peq}>{telefonoBonito(c.telefono)} {c.ciudad ? `· ${c.ciudad}` : ''}</span></span>
                <span className={s.peq}>{c.tipo === 'MAYORISTA' ? 'Mayorista' : 'Detal'}{c.credito ? ' · crédito' : ''}</span>
              </button>
            ))}
            {q.trim() && !res.length && <p className="muted">No aparece. Créelo abajo.</p>}
          </div>
          <button type="button" className={`btn ${s.big} ${s.ancho}`} style={{ marginTop: 8 }} onClick={() => setCreando(true)}>
            + Cliente nuevo
          </button>
        </>
      )}
      {creando && (
        <ClienteRapido
          datos={datos} inicial={q}
          onListo={(c) => { props.onChange(c.id, c); setAbierto(false); setCreando(false); setQ('') }}
          onCancelar={() => setCreando(false)}
        />
      )}
    </div>
  )
}

/** Crear cliente rápido: nombre + celular (+ tipo). */
function ClienteRapido(props: { datos: Datos; inicial: string; onListo: (c: Cliente) => void; onCancelar: () => void }) {
  const esNumero = /^[\d\s+]+$/.test(props.inicial.trim())
  const [nombre, setNombre] = useState(esNumero ? '' : props.inicial.trim())
  const [tel, setTel] = useState(esNumero ? props.inicial.trim() : '')
  const [tipo, setTipo] = useState<Cliente['tipo']>('DETAL')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    setErr('')
    const [norm] = intentar(() => (tel.trim() ? normalizarTelefono(tel) : null), null)
    if (tel.trim() && !norm) { setErr('El celular debe tener 10 dígitos (ej. 300 123 4567).'); return }
    const c: Cliente = {
      id: nuevoId(), nombre: nombre.trim(), tipo, activo: true, creadoEn: new Date().toISOString(),
    }
    if (norm) c.telefono = norm
    setGuardando(true)
    try {
      props.onListo(await props.datos.repo.guardarCliente(c))
    } catch (e) {
      setErr(textoError(e))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className={s.col} style={{ marginTop: 8 }}>
      <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus={!nombre} /></label>
      <label>Celular (WhatsApp)<input value={tel} inputMode="tel" onChange={(e) => setTel(e.target.value)} placeholder="300 123 4567" /></label>
      <div className={s.chips}>
        <button type="button" className={s.chipG} aria-pressed={tipo === 'DETAL'} onClick={() => setTipo('DETAL')}>Detal</button>
        <button type="button" className={s.chipG} aria-pressed={tipo === 'MAYORISTA'} onClick={() => setTipo('MAYORISTA')}>Mayorista</button>
      </div>
      {err && <p className="err">{err}</p>}
      <div className={s.fila}>
        <button type="button" className={`btn primary ${s.big}`} disabled={!nombre.trim() || guardando} onClick={() => void guardar()}>
          {guardando ? 'Guardando…' : 'Guardar cliente'}
        </button>
        <button type="button" className={`btn ${s.big}`} onClick={props.onCancelar}>Volver</button>
      </div>
    </div>
  )
}
