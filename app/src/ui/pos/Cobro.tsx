import { useState } from 'react'
import type { Cliente, MedioPago, PagoVenta, SaldoCliente } from '../../domain/types'
import { money, NOMBRE_MEDIO_PAGO } from '../format'
import { CampoPlata, Confirmar } from './comun'
import { billetesSugeridos, faltaPorPagar, pagosIniciales, pagosVenta, puedeFiar, sumaPagos, vueltas, type PagoEdit } from './pagos'
import s from './pos.module.css'

const MEDIOS: MedioPago[] = ['EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE', 'CREDITO']
const CON_REFERENCIA: MedioPago[] = ['NEQUI', 'DAVIPLATA', 'LLAVE']

/**
 * Pantalla de pago: botones grandes por medio, pagos mixtos, recibido y vueltas, referencia de transferencias.
 * Arranca con todo en efectivo; tocar otro medio cuando un solo medio cubre todo pasa todo a ese medio.
 */
export function Cobro(props: {
  total: number
  prendas: number
  cliente?: Cliente
  saldo?: SaldoCliente
  error?: string
  guardando: boolean
  onVolver: () => void
  onGuardar: (pagos: PagoVenta[], efectivoRecibido?: number) => void
}) {
  const { total } = props
  const devolucion = total < 0
  const abs = Math.abs(total)
  // Devolución de un cliente que debe: primero se le descuenta de la cuenta y solo lo que sobre se le da en plata.
  const debe = Math.max(0, props.saldo?.debe ?? 0)
  const [pagos, setPagos] = useState<PagoEdit[]>(() => pagosIniciales(total, debe))
  const [recibido, setRecibido] = useState(0)
  const [confirmar, setConfirmar] = useState(false)

  const falta = faltaPorPagar(total, pagos)
  const credito = pagos.find((p) => p.medio === 'CREDITO')?.valor ?? 0
  const fiar = puedeFiar(props.cliente, props.saldo, Math.max(credito, 1))
  const fiarEsta = credito <= 0 ? { ok: true, motivo: '' }
    : devolucion ? { ok: credito <= debe, motivo: `Solo debe ${money(debe)}: lo demás se le devuelve en plata.` }
    : puedeFiar(props.cliente, props.saldo, credito)
  const efectivo = pagos.find((p) => p.medio === 'EFECTIVO')?.valor ?? 0
  const vuelto = vueltas(recibido, pagos)
  const recibidoCorto = !devolucion && efectivo > 0 && recibido > 0 && recibido < efectivo
  const listo = falta === 0 && fiarEsta.ok && !recibidoCorto

  const nombreMedio = (m: MedioPago) => (devolucion && m === 'CREDITO' ? 'Descontar de lo que debe' : NOMBRE_MEDIO_PAGO[m])

  const tocarMedio = (m: MedioPago) => {
    const ya = pagos.find((p) => p.medio === m)
    if (ya) { setPagos(pagos.filter((p) => p !== ya)); return }
    // Un solo medio que cubre todo → se pasa todo al medio nuevo (lo más común: "no, mejor por Nequi").
    if (pagos.length === 1 && pagos[0].valor === abs) { setPagos([{ medio: m, valor: abs, referencia: '' }]); return }
    setPagos([...pagos, { medio: m, valor: Math.max(0, falta), referencia: '' }])
  }
  const cambiar = (m: MedioPago, c: Partial<PagoEdit>) => setPagos(pagos.map((p) => (p.medio === m ? { ...p, ...c } : p)))

  const texto = devolucion
    ? `Vas a devolverle ${money(abs)}${props.cliente ? ` a ${props.cliente.nombre}` : ''}`
    : abs === 0
      ? `Vas a guardar el cambio${props.cliente ? ` de ${props.cliente.nombre}` : ''} (sin plata)`
      : `Vas a cobrar ${money(abs)}${props.cliente ? ` a ${props.cliente.nombre}` : ''} · ${props.prendas} ${props.prendas === 1 ? 'prenda' : 'prendas'}`

  return (
    <div>
      <div className={`panel ${s.fin}`} style={{ padding: 12 }}>
        <div className={s.peq}>{devolucion ? 'Devolver al cliente' : 'Total a cobrar'}</div>
        <div className={s.enorme}>{money(abs)}</div>
      </div>

      {abs > 0 && (
        <>
          <div className={s.medios} role="group" aria-label="Medio de pago">
            {MEDIOS.filter((m) => !(devolucion && m === 'CREDITO' && debe <= 0)).map((m) => {
              const sinCredito = m === 'CREDITO' && !devolucion && !fiar.ok && !pagos.some((p) => p.medio === 'CREDITO')
              return (
                <button key={m} type="button" className={s.medio} aria-pressed={pagos.some((p) => p.medio === m)}
                  disabled={sinCredito} onClick={() => tocarMedio(m)}>
                  {nombreMedio(m)}
                </button>
              )
            })}
          </div>
          {!devolucion && !fiar.ok && <p className={s.peq}>Crédito: {fiar.motivo}</p>}
          {pagos.length === 1 && <p className={s.peq}>Pago mixto: baje el valor y toque otro medio.</p>}

          {pagos.map((p) => (
            <div key={p.medio} className={s.pago}>
              <div className={s.filaEntre}>
                <b style={{ fontSize: 18 }}>{nombreMedio(p.medio)}</b>
                <div className={s.fila}>
                  {falta > 0 && <button type="button" className="btn" onClick={() => cambiar(p.medio, { valor: p.valor + falta })}>+ lo que falta</button>}
                  <button type="button" className="btn" aria-label={`Quitar ${NOMBRE_MEDIO_PAGO[p.medio]}`} onClick={() => tocarMedio(p.medio)}>✕</button>
                </div>
              </div>
              <CampoPlata etiqueta={devolucion ? 'Valor que devuelve' : 'Valor'} valor={p.valor} onChange={(v) => cambiar(p.medio, { valor: v })} grande />
              {CON_REFERENCIA.includes(p.medio) && (
                <label style={{ marginTop: 6 }}>Referencia o últimos dígitos (opcional)
                  <input value={p.referencia} inputMode="numeric" onChange={(e) => cambiar(p.medio, { referencia: e.target.value })} />
                </label>
              )}
              {p.medio === 'EFECTIVO' && !devolucion && p.valor > 0 && (
                <div style={{ marginTop: 8 }}>
                  <CampoPlata etiqueta="Recibido (con cuánto paga)" valor={recibido} onChange={setRecibido} grande />
                  <div className={s.billetes}>
                    {billetesSugeridos(p.valor).map((b) => (
                      <button key={b} type="button" className="btn" onClick={() => setRecibido(b)}>{money(b)}</button>
                    ))}
                  </div>
                  {recibido > 0 && (recibidoCorto
                    ? <div className={s.falta} style={{ marginTop: 8 }}><div className={s.peq}>Le falta entregar</div><div className={s.enorme}>{money(p.valor - recibido)}</div></div>
                    : <div className={s.vueltas} style={{ marginTop: 8 }}><div>Vueltas</div><div className={s.enorme}>{money(vuelto)}</div></div>)}
                </div>
              )}
              {p.medio === 'CREDITO' && !fiarEsta.ok && <p className="err" style={{ marginTop: 6 }}>{fiarEsta.motivo}</p>}
            </div>
          ))}

          {falta !== 0 && (
            <div className={s.falta}>
              {falta > 0 ? <>Falta asignar <b>{money(falta)}</b></> : <>Se pasó por <b>{money(-falta)}</b> (revise los valores)</>}
              <div className={s.peq}>Pagos: {money(sumaPagos(pagos))} de {money(abs)}</div>
            </div>
          )}
        </>
      )}

      {props.error && <p className="err">{props.error}</p>}
      <div className={s.barra}>
        <button type="button" className={`btn ${s.big}`} onClick={props.onVolver}>Volver</button>
        <button type="button" className={`btn ${s.big} ${s.verde}`} style={{ flex: 1 }} disabled={!listo} onClick={() => setConfirmar(true)}>
          {devolucion ? 'Devolver' : abs === 0 ? 'Guardar cambio' : 'Cobrar'} {abs > 0 && money(abs)}
        </button>
      </div>

      {confirmar && (
        <Confirmar
          texto={texto}
          detalle={
            <div className={s.peq} style={{ fontSize: 16 }}>
              {pagos.filter((p) => p.valor > 0).map((p) => <div key={p.medio}>{nombreMedio(p.medio)}: <b>{money(p.valor)}</b></div>)}
              {vuelto > 0 && <div>Vueltas: <b>{money(vuelto)}</b></div>}
              {props.error && <p className="err">{props.error}</p>}
            </div>
          }
          si={devolucion ? 'SÍ, DEVOLVER' : abs === 0 ? 'SÍ, GUARDAR' : 'SÍ, COBRAR'}
          guardando={props.guardando}
          onSi={() => props.onGuardar(pagosVenta(pagos, total), !devolucion && recibido > 0 && efectivo > 0 ? recibido : undefined)}
          onNo={() => setConfirmar(false)}
        />
      )}
    </div>
  )
}
