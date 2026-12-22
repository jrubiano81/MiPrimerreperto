import { useState } from 'react'
import { Link } from 'react-router-dom'
import { linkWhatsapp, reciboTexto } from '../../domain/ventas'
import { BODEGAS, type Cliente, type Venta } from '../../domain/types'
import { fecha as fechaLarga, hoy, money, nombreBodega, NOMBRE_MEDIO_PAGO } from '../format'
import { useCajaLocal, useDatos, useSesion, useUsuario, type Datos } from '../hooks'
import { nombrePrenda } from '../pos/carrito'
import { Confirmar, Pagina } from '../pos/comun'
import { hora, intentar, nPrendas, prendas, saldoDe, textoError } from '../pos/util'
import s from '../pos/pos.module.css'

export default function Ventas() {
  const { datos, error } = useDatos()
  const [prefijo] = useCajaLocal()
  const [dia, setDia] = useState(hoy())
  const [donde, setDonde] = useState(() => (prefijo ? `C:${prefijo}` : ''))
  const [abierta, setAbierta] = useState<string | null>(null)

  if (error || !datos) return <Pagina titulo="Ventas" error={error} />
  const cajas = datos.maestros.cajas ?? []
  const lista = datos.ventas
    .filter((v) => v.fecha === dia)
    .filter((v) => !donde || (donde.startsWith('C:') ? v.cajaPrefijo === donde.slice(2) : v.bodega === donde.slice(2)))
    .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
  const vigentes = lista.filter((v) => !v.anulada)
  const totalDia = vigentes.reduce((a, v) => a + v.total, 0)
  const prendasDia = vigentes.reduce((a, v) => a + prendas(v).lleva - prendas(v).devuelve, 0)
  const porSubir = lista.filter((v) => !v.sincronizadoEn).length

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1>Ventas</h1>
        <Link className={`btn primary`} to="/vender" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Vender</Link>
      </div>
      <div className={s.grid2}>
        <label>Día<input type="date" value={dia} onChange={(e) => setDia(e.target.value || hoy())} /></label>
        <label>Caja o sitio
          <select value={donde} onChange={(e) => setDonde(e.target.value)}>
            <option value="">Todas</option>
            {cajas.map((c) => <option key={c.prefijo} value={`C:${c.prefijo}`}>Caja {c.prefijo} · {c.nombre}</option>)}
            {BODEGAS.map((b) => <option key={b.id} value={`B:${b.id}`}>{b.nombre}</option>)}
          </select>
        </label>
      </div>
      <div className={s.resumen}>
        <div className={s.dato}><small>Ventas</small><b>{vigentes.length}</b></div>
        <div className={s.dato}><small>Prendas</small><b>{prendasDia}</b></div>
        <div className={`${s.dato} ${s.destacado}`}><small>Total</small><b>{money(totalDia)}</b></div>
        {porSubir > 0 && <div className={s.dato}><small>Por subir</small><b>{porSubir}</b></div>}
      </div>

      <div className={s.lista}>
        {lista.map((v) => (
          <div key={v.id}>
            <FilaVenta v={v} datos={datos} abierta={abierta === v.id} onClick={() => setAbierta(abierta === v.id ? null : v.id)} />
            {abierta === v.id && <DetalleVenta v={v} datos={datos} />}
          </div>
        ))}
        {!lista.length && <p className="muted">No hay ventas el {fechaLarga(dia)}{donde ? ' en esta caja o sitio' : ''}.</p>}
      </div>
    </section>
  )
}

function FilaVenta({ v, datos, abierta, onClick }: { v: Venta; datos: Datos; abierta: boolean; onClick: () => void }) {
  const cliente = datos.clientes.find((c) => c.id === v.clienteId)
  const p = prendas(v)
  const medios = [...new Set(v.pagos.map((x) => NOMBRE_MEDIO_PAGO[x.medio]))].join(' + ')
  return (
    <button type="button" className={`${s.tarjeta} ${abierta ? s.abierta : ''} ${v.anulada ? s.anulada : ''}`} onClick={onClick} aria-expanded={abierta}>
      <span>
        <b className="codigo">{v.codigo}</b> <span className={s.peq}>{hora(v.creadoEn)}</span>{' '}
        {!v.sincronizadoEn && <span className="chip cu">por subir</span>}{' '}
        {v.anulada && <span className="chip bad">anulada</span>}{' '}
        {p.devuelve > 0 && <span className="chip bad">devolución</span>}
        <br />
        <span className={s.peq}>{cliente?.nombre ?? 'Sin cliente'} · {nPrendas(p.lleva)}{p.devuelve ? ` · devuelve ${p.devuelve}` : ''}{medios ? ` · ${medios}` : ''}</span>
      </span>
      <span className={`${s.grande} ${s.der}`}>{money(v.total)}<br /><span className={s.peq}>{v.tipoPrecio === 'MAYOR' ? 'Mayor' : 'Detal'}</span></span>
    </button>
  )
}

function DetalleVenta({ v, datos }: { v: Venta; datos: Datos }) {
  const [usuario] = useUsuario()
  const { esAdmin } = useSesion()
  const [anulando, setAnulando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const cliente: Cliente | undefined = datos.clientes.find((c) => c.id === v.clienteId)
  const origen = v.ventaOrigenId ? datos.ventas.find((x) => x.id === v.ventaOrigenId) : undefined
  const cambios = datos.ventas.filter((x) => x.ventaOrigenId === v.id)
  const [saldo] = intentar(() => saldoDe(cliente?.id, datos, hoy()), undefined)
  const [link] = intentar(() => linkWhatsapp(reciboTexto(v, datos.maestros, cliente, saldo), cliente?.telefono), '')
  const efectivo = v.pagos.filter((p) => p.medio === 'EFECTIVO').reduce((a, p) => a + p.valor, 0)

  const anular = async () => {
    setGuardando(true)
    setErr('')
    try {
      await datos.repo.anularVenta(v.id, motivo.trim(), usuario || 'Sin nombre')
      setConfirmar(false)
      setAnulando(false)
    } catch (e) {
      setErr(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="panel" style={{ marginTop: 4 }}>
      {v.anulada && <p className="err">Anulada el {fechaLarga(v.anulada.fecha)} por {v.anulada.por}: {v.anulada.motivo}</p>}
      <div className={s.peq}>
        {nombreBodega(v.bodega)} · Caja {v.cajaPrefijo} · vendió {v.vendedor} · {fechaLarga(v.fecha)} {hora(v.creadoEn)}
        {v.mayorManual ? ' · precio por mayor marcado a mano' : ''}
      </div>
      {cliente && <div style={{ marginTop: 4 }}>Cliente: <b>{cliente.nombre}</b></div>}
      {origen && <div className={s.peq}>Cambio de la venta {origen.codigo}</div>}
      {cambios.length > 0 && <div className={s.peq}>Tiene cambios: {cambios.map((x) => x.codigo).join(', ')}</div>}
      <div className="scroll" style={{ marginTop: 8 }}>
        <table>
          <thead><tr><th>Prenda</th><th className="n">Cant.</th><th className="n">Precio</th><th className="n">Valor</th></tr></thead>
          <tbody>
            {v.lineas.map((l, i) => (
              <tr key={i} style={l.cantidad < 0 ? { color: 'var(--bad)' } : undefined}>
                <td>
                  {l.cantidad < 0 ? 'Devuelve: ' : ''}{nombrePrenda(l, datos.maestros)}
                  {l.cantidad < 0 && <div className={s.peq}>{l.reingresa ? 'Buena (volvió al stock)' : 'Con defecto'}{l.motivoDevolucion ? ` · ${l.motivoDevolucion}` : ''}{l.loteCodigo ? ` · lote ${l.loteCodigo}` : ''}</div>}
                  {l.cantidad > 0 && l.precio < l.precioLista && <div className={s.rebaja}>Rebaja {money(l.precioLista - l.precio)} c/u</div>}
                </td>
                <td className="n">{l.cantidad}</td>
                <td className="n">{money(l.precio)}</td>
                <td className="n">{money(l.cantidad * l.precio)}</td>
              </tr>
            ))}
            <tr><th colSpan={3}>Total</th><th className="n" style={{ color: 'var(--ink)' }}>{money(v.total)}</th></tr>
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 8 }}>
        {v.pagos.map((p, i) => (
          <div key={i}>{NOMBRE_MEDIO_PAGO[p.medio]}: <b>{money(p.valor)}</b>{p.referencia ? <span className={s.peq}> · ref. {p.referencia}</span> : null}</div>
        ))}
        {v.efectivoRecibido && efectivo > 0 ? <div className={s.peq}>Recibió {money(v.efectivoRecibido)} · vueltas {money(Math.max(0, v.efectivoRecibido - efectivo))}</div> : null}
        {v.observaciones && <div className={s.peq}>{v.observaciones}</div>}
      </div>
      {!v.sincronizadoEn && <div className={s.aviso}>Guardada en el celular. Se sube sola cuando haya señal.</div>}

      <div className={s.col} style={{ marginTop: 10 }}>
        {link && (
          <a className={`btn ${s.big} ${s.verde}`} href={link} target="_blank" rel="noreferrer"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>Reenviar recibo por WhatsApp</a>
        )}
        {!v.anulada && (
          <Link className={`btn ${s.big}`} to={`/vender?cambio=${v.id}`}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>Cambio o devolución</Link>
        )}
        {esAdmin && !v.anulada && !anulando && <button type="button" className="btn danger" onClick={() => setAnulando(true)}>Anular venta</button>}
      </div>
      {anulando && (
        <div className={s.admin}>
          <b>Anular · Solo un administrador puede</b>
          <p className={s.peq} style={{ marginTop: 0 }}>La mercancía vuelve al sitio y los pagos salen del cuadre de la caja {v.cajaPrefijo}.
            Si es un cambio de talla o una devolución, mejor use "Cambio o devolución".</p>
          <label>Motivo<input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Se registró dos veces, error de precio…" /></label>
          {err && <p className="err">{err}</p>}
          <div className={s.fila} style={{ marginTop: 8 }}>
            <button type="button" className={`btn ${s.rojoBtn}`} disabled={!motivo.trim()} onClick={() => setConfirmar(true)}>Anular</button>
            <button type="button" className="btn" onClick={() => { setAnulando(false); setErr('') }}>Volver</button>
          </div>
        </div>
      )}
      {confirmar && (
        <Confirmar texto={`Vas a ANULAR la venta ${v.codigo} de ${money(v.total)}`} detalle={<p>Motivo: {motivo}</p>}
          si="SÍ, ANULAR" peligro guardando={guardando} onSi={() => void anular()} onNo={() => setConfirmar(false)} />
      )}
    </div>
  )
}
