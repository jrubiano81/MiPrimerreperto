import { useState } from 'react'
import { normalizarTelefono, saldosCartera } from '../../domain/cartera'
import { linkWhatsapp } from '../../domain/ventas'
import type { AbonoCartera, Cliente, MedioPago, SaldoCliente } from '../../domain/types'
import { fecha as fechaLarga, hoy, money, NOMBRE_MEDIO_PAGO, nuevoId } from '../format'
import { useCajaLocal, useDatos, useSesion, useUsuario, type Datos } from '../hooks'
import { CampoPlata, Confirmar, Pagina, Pestanas } from '../pos/comun'
import { recordatorioTexto } from '../pos/textos'
import { buscarClientes, intentar, prendas, telefonoBonito, textoError } from '../pos/util'
import s from '../pos/pos.module.css'

type Pestana = 'CLIENTES' | 'CARTERA'
const PESTANAS: [Pestana, string][] = [['CLIENTES', 'Clientes'], ['CARTERA', 'Cartera']]

export default function Clientes() {
  const { datos, error } = useDatos()
  const [pestana, setPestana] = useState<Pestana>('CLIENTES')
  if (error || !datos) return <Pagina titulo="Clientes" error={error} />
  const [saldos, errSaldos] = intentar(() => saldosCartera(datos.clientes, datos.ventas, datos.abonos, hoy()), [] as SaldoCliente[])
  return (
    <section className="page">
      <h1>Clientes</h1>
      <Pestanas opciones={PESTANAS} valor={pestana} onChange={setPestana} />
      {errSaldos && <p className="err">No se pudo calcular la cartera: {errSaldos}</p>}
      {pestana === 'CLIENTES' ? <TabClientes datos={datos} saldos={saldos} /> : <TabCartera datos={datos} saldos={saldos} />}
    </section>
  )
}

// ---------- Clientes ----------

function TabClientes({ datos, saldos }: { datos: Datos; saldos: SaldoCliente[] }) {
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<string | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const lista = buscarClientes(datos.clientes, q).sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre))
  return (
    <>
      <div className={s.fila} style={{ marginBottom: 10 }}>
        <input aria-label="Buscar cliente" placeholder="Buscar por nombre, celular o cédula" value={q}
          onChange={(e) => setQ(e.target.value)} style={{ flex: 1, fontSize: 18 }} />
        <button type="button" className={`btn primary ${s.big}`} onClick={() => { setNuevo(true); setAbierto(null) }}>+ Nuevo</button>
      </div>
      {nuevo && <FormCliente datos={datos} onListo={(c) => { setNuevo(false); setAbierto(c.id) }} onCancelar={() => setNuevo(false)} />}
      <div className={s.lista}>
        {lista.map((c) => {
          const sal = saldos.find((x) => x.clienteId === c.id)
          return (
            <div key={c.id}>
              <button type="button" className={`${s.tarjeta} ${abierto === c.id ? s.abierta : ''} ${c.activo ? '' : s.anulada}`}
                onClick={() => setAbierto(abierto === c.id ? null : c.id)} aria-expanded={abierto === c.id}>
                <span>
                  <b>{c.nombre}</b> {!c.activo && <span className="chip">inactivo</span>}<br />
                  <span className={s.peq}>{telefonoBonito(c.telefono) || 'Sin celular'}{c.ciudad ? ` · ${c.ciudad}` : ''} · {c.tipo === 'MAYORISTA' ? 'Mayorista' : 'Detal'}</span>
                </span>
                <span className={s.der}>
                  {c.credito && <span className="chip ok">crédito</span>}
                  {sal && sal.debe > 0 && <><br /><b style={sal.vencido > 0 ? { color: 'var(--bad)' } : undefined}>debe {money(sal.debe)}</b></>}
                </span>
              </button>
              {abierto === c.id && <DetalleCliente datos={datos} cliente={c} saldo={sal} />}
            </div>
          )
        })}
        {!lista.length && <p className="muted">{q ? 'No hay clientes con esa búsqueda.' : 'Todavía no hay clientes.'}</p>}
      </div>
    </>
  )
}

function DetalleCliente({ datos, cliente, saldo }: { datos: Datos; cliente: Cliente; saldo?: SaldoCliente }) {
  const [editando, setEditando] = useState(false)
  const compras = datos.ventas.filter((v) => v.clienteId === cliente.id).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
  const vigentes = compras.filter((v) => !v.anulada)
  const totalComprado = vigentes.reduce((a, v) => a + v.total, 0)
  if (editando) return <FormCliente datos={datos} cliente={cliente} onListo={() => setEditando(false)} onCancelar={() => setEditando(false)} />
  return (
    <div className="panel" style={{ marginTop: 4 }}>
      <div className={s.filaEntre}>
        <div className={s.peq}>
          {cliente.documento && <>Doc. {cliente.documento} · </>}
          {cliente.credito ? <>Crédito: cupo {money(cliente.credito.cupo)} a {cliente.credito.plazoDias} días</> : 'Sin crédito'}
        </div>
        <button type="button" className="btn" onClick={() => setEditando(true)}>Editar</button>
      </div>
      {cliente.notas && <p className={s.peq}>{cliente.notas}</p>}
      {saldo && (
        <div className={saldo.vencido > 0 ? s.aviso : s.ok}>
          Debe {money(saldo.debe)} · disponible {money(saldo.disponible)}
          {saldo.vencido > 0 && <> · <b>vencido {money(saldo.vencido)} ({saldo.diasMora} días)</b></>}
        </div>
      )}
      <h3 style={{ marginBottom: 6 }}>Compras ({vigentes.length}) · {money(totalComprado)}</h3>
      {compras.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>Venta</th><th>Fecha</th><th className="n">Prendas</th><th className="n">Total</th></tr></thead>
            <tbody>
              {compras.slice(0, 30).map((v) => (
                <tr key={v.id} style={v.anulada ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
                  <td className="codigo" style={{ whiteSpace: 'nowrap' }}>{v.codigo}</td>
                  <td>{fechaLarga(v.fecha)}</td>
                  <td className="n">{prendas(v).lleva - prendas(v).devuelve}</td>
                  <td className="n">{money(v.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">Todavía no ha comprado.</p>}
    </div>
  )
}

function FormCliente(props: { datos: Datos; cliente?: Cliente; onListo: (c: Cliente) => void; onCancelar: () => void }) {
  const c0 = props.cliente
  const [nombre, setNombre] = useState(c0?.nombre ?? '')
  const [tel, setTel] = useState(c0?.telefono ? telefonoBonito(c0.telefono) : '')
  const [tipo, setTipo] = useState<Cliente['tipo']>(c0?.tipo ?? 'DETAL')
  const [documento, setDocumento] = useState(c0?.documento ?? '')
  const [ciudad, setCiudad] = useState(c0?.ciudad ?? '')
  const [notas, setNotas] = useState(c0?.notas ?? '')
  const [activo, setActivo] = useState(c0?.activo ?? true)
  const { esAdmin } = useSesion()
  const [conCredito, setConCredito] = useState(!!c0?.credito)
  const [cupo, setCupo] = useState(c0?.credito?.cupo ?? 0)
  const [plazo, setPlazo] = useState(String(c0?.credito?.plazoDias ?? 15))
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    setErr('')
    const [norm] = intentar(() => (tel.trim() ? normalizarTelefono(tel) : null), null)
    if (tel.trim() && !norm) { setErr('El celular debe tener 10 dígitos (ej. 300 123 4567).'); return }
    const c: Cliente = {
      id: c0?.id ?? nuevoId(), nombre: nombre.trim(), tipo, activo, creadoEn: c0?.creadoEn ?? new Date().toISOString(),
    }
    if (norm) c.telefono = norm
    if (documento.trim()) c.documento = documento.trim()
    if (ciudad.trim()) c.ciudad = ciudad.trim()
    if (notas.trim()) c.notas = notas.trim()
    if (conCredito) c.credito = { cupo, plazoDias: Number(plazo) || 0 }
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
    <div className="panel" style={{ marginTop: 4 }}>
      <h3 style={{ marginTop: 0 }}>{c0 ? `Editar ${c0.nombre}` : 'Cliente nuevo'}</h3>
      <div className={s.grid2}>
        <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus={!c0} /></label>
        <label>Celular (WhatsApp)<input value={tel} inputMode="tel" placeholder="300 123 4567" onChange={(e) => setTel(e.target.value)} /></label>
        <label>Cédula o NIT<input value={documento} inputMode="numeric" onChange={(e) => setDocumento(e.target.value)} /></label>
        <label>Ciudad<input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="Bogotá, Ibagué…" /></label>
      </div>
      <div className={s.chips} role="group" aria-label="Tipo de cliente">
        <button type="button" className={s.chipG} aria-pressed={tipo === 'DETAL'} onClick={() => setTipo('DETAL')}>Detal</button>
        <button type="button" className={s.chipG} aria-pressed={tipo === 'MAYORISTA'} onClick={() => setTipo('MAYORISTA')}>Mayorista</button>
      </div>
      <label>Notas<input value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
      {c0 && <label className={s.check}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>}
      {esAdmin && <div className={s.admin}>
        <b>Crédito · Solo administrador</b>
        <label className={s.check}><input type="checkbox" checked={conCredito} onChange={(e) => setConCredito(e.target.checked)} /> Se le puede fiar</label>
        {conCredito && (
          <div className={s.grid2}>
            <CampoPlata etiqueta="Cupo" valor={cupo} onChange={setCupo} />
            <label>Plazo (días)<input value={plazo} inputMode="numeric" onChange={(e) => setPlazo(e.target.value.replace(/\D/g, ''))} /></label>
          </div>
        )}
      </div>}
      {err && <p className="err">{err}</p>}
      <div className={s.fila}>
        <button type="button" className={`btn primary ${s.big}`} disabled={!nombre.trim() || guardando} onClick={() => void guardar()}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className={`btn ${s.big}`} onClick={props.onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}

// ---------- Cartera ----------

function TabCartera({ datos, saldos }: { datos: Datos; saldos: SaldoCliente[] }) {
  const [abierto, setAbierto] = useState<string | null>(null)
  const [todos, setTodos] = useState(false)
  const lista = saldos.filter((x) => todos || x.debe > 0)
  const debe = saldos.reduce((a, x) => a + Math.max(0, x.debe), 0)
  const vencido = saldos.reduce((a, x) => a + x.vencido, 0)
  return (
    <>
      <div className={s.resumen}>
        <div className={`${s.dato} ${s.destacado}`}><small>Nos deben</small><b>{money(debe)}</b></div>
        <div className={s.dato}><small>Vencido</small><b style={vencido ? { color: 'var(--bad)' } : undefined}>{money(vencido)}</b></div>
        <div className={s.dato}><small>Clientes que deben</small><b>{saldos.filter((x) => x.debe > 0).length}</b></div>
      </div>
      <label className={s.check}><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver también los que están al día</label>
      <div className={s.lista}>
        {lista.map((sal) => {
          const c = datos.clientes.find((x) => x.id === sal.clienteId)
          if (!c) return null
          return (
            <div key={sal.clienteId}>
              <button type="button" className={`${s.tarjeta} ${abierto === c.id ? s.abierta : ''}`} onClick={() => setAbierto(abierto === c.id ? null : c.id)} aria-expanded={abierto === c.id}>
                <span>
                  <b>{c.nombre}</b><br />
                  <span className={s.peq}>Cupo {money(sal.cupo)} · disponible {money(sal.disponible)}</span>
                </span>
                <span className={s.der}>
                  <span className={s.grande}>{money(sal.debe)}</span><br />
                  {sal.vencido > 0 ? <span className="chip bad">vencido {money(sal.vencido)} · {sal.diasMora} días</span>
                    : sal.debe > 0 ? <span className="chip ok">al día</span> : sal.debe < 0 ? <span className="chip">a favor</span> : null}
                </span>
              </button>
              {abierto === c.id && <DetalleCartera datos={datos} cliente={c} saldo={sal} />}
            </div>
          )
        })}
        {!lista.length && <p className="muted">Nadie debe. ¡Bien!</p>}
      </div>
    </>
  )
}

const MEDIOS_ABONO: Exclude<MedioPago, 'CREDITO'>[] = ['EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE']

function DetalleCartera({ datos, cliente, saldo }: { datos: Datos; cliente: Cliente; saldo: SaldoCliente }) {
  const [usuario] = useUsuario()
  const [prefijo] = useCajaLocal()
  const [medio, setMedio] = useState<Exclude<MedioPago, 'CREDITO'>>('EFECTIVO')
  const [valor, setValor] = useState(0)
  const [referencia, setReferencia] = useState('')
  const [enCaja, setEnCaja] = useState(!!prefijo)
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const abonos = datos.abonos.filter((a) => a.clienteId === cliente.id).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
  const [link] = intentar(() => linkWhatsapp(recordatorioTexto(cliente, saldo), cliente.telefono), '')

  const guardar = async () => {
    setGuardando(true)
    setErr('')
    try {
      const a: Omit<AbonoCartera, 'sincronizadoEn'> = {
        id: nuevoId(), clienteId: cliente.id, fecha: hoy(), valor, medio, registradoPor: usuario || 'Sin nombre',
        creadoEn: new Date().toISOString(),
      }
      if (referencia.trim() && medio !== 'EFECTIVO') a.referencia = referencia.trim()
      if (enCaja && prefijo) a.cajaPrefijo = prefijo
      const g = await datos.repo.registrarAbono(a)
      setOk(`Abono de ${money(g.valor)} guardado${g.sincronizadoEn ? '' : ' en el celular (se sube cuando haya señal)'}.`)
      setValor(0)
      setReferencia('')
      setConfirmar(false)
    } catch (e) {
      setErr(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="panel" style={{ marginTop: 4 }}>
      {saldo.pendientes.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>Venta</th><th>Fecha</th><th>Vence</th><th className="n">Saldo</th></tr></thead>
            <tbody>
              {saldo.pendientes.map((p) => (
                <tr key={p.ventaId}>
                  <td className="codigo" style={{ whiteSpace: 'nowrap' }}>{p.codigo}</td>
                  <td>{fechaLarga(p.fecha)}</td>
                  <td style={p.vence < hoy() ? { color: 'var(--bad)', fontWeight: 700 } : undefined}>{fechaLarga(p.vence)}</td>
                  <td className="n">{money(p.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {link && saldo.debe > 0 && (
        <a className={`btn ${s.big} ${s.ancho} ${s.verde}`} href={link} target="_blank" rel="noreferrer"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', margin: '10px 0' }}>
          Recordar por WhatsApp
        </a>
      )}

      <h3 style={{ marginBottom: 6 }}>Registrar abono</h3>
      <div className={s.chips} role="group" aria-label="Medio del abono">
        {MEDIOS_ABONO.map((m) => (
          <button key={m} type="button" className={s.chipG} aria-pressed={medio === m} onClick={() => setMedio(m)}>{NOMBRE_MEDIO_PAGO[m]}</button>
        ))}
      </div>
      <CampoPlata etiqueta="Valor del abono" valor={valor} onChange={setValor} grande />
      {saldo.debe > 0 && <button type="button" className={s.link} onClick={() => setValor(saldo.debe)}>Paga todo ({money(saldo.debe)})</button>}
      {valor > saldo.debe && saldo.debe >= 0 && valor > 0 && <div className={s.aviso}>Abona más de lo que debe: queda saldo a favor de {money(valor - saldo.debe)}.</div>}
      {medio !== 'EFECTIVO' && (
        <label style={{ marginTop: 6 }}>Referencia o últimos dígitos (opcional)<input value={referencia} inputMode="numeric" onChange={(e) => setReferencia(e.target.value)} /></label>
      )}
      {prefijo
        ? <label className={s.check}><input type="checkbox" checked={enCaja} onChange={(e) => setEnCaja(e.target.checked)} /> Lo recibo en esta caja ({prefijo}): entra al cuadre</label>
        : <p className={s.peq}>Este celular no tiene caja: el abono queda como recibido en la oficina.</p>}
      {err && <p className="err">{err}</p>}
      {ok && <div className={s.ok}>{ok}</div>}
      <button type="button" className={`btn primary ${s.big} ${s.ancho}`} style={{ marginTop: 8 }} disabled={valor <= 0} onClick={() => { setOk(''); setConfirmar(true) }}>
        Guardar abono
      </button>

      {abonos.length > 0 && (
        <>
          <h3 style={{ marginBottom: 6 }}>Abonos</h3>
          <div className="scroll">
            <table>
              <tbody>
                {abonos.slice(0, 20).map((a) => (
                  <tr key={a.id}>
                    <td>{fechaLarga(a.fecha)}<div className={s.peq}>{NOMBRE_MEDIO_PAGO[a.medio]}{a.cajaPrefijo ? ` · caja ${a.cajaPrefijo}` : ' · oficina'}{!a.sincronizadoEn ? ' · por subir' : ''}</div></td>
                    <td className="n"><b>{money(a.valor)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {confirmar && (
        <Confirmar
          texto={`Vas a registrar un abono de ${money(valor)} de ${cliente.nombre}`}
          detalle={<p className={s.peq} style={{ fontSize: 16 }}>{NOMBRE_MEDIO_PAGO[medio]}{enCaja && prefijo ? ` · entra a la caja ${prefijo}` : ''}. Queda debiendo {money(saldo.debe - valor)}.</p>}
          si="SÍ, GUARDAR ABONO" guardando={guardando} onSi={() => void guardar()} onNo={() => setConfirmar(false)}
        />
      )}
    </div>
  )
}

