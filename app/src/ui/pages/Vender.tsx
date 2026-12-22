import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { linkWhatsapp, parseSku, porDevolver, reciboTexto, revisarDevolucion, siguienteCodigoVenta } from '../../domain/ventas'
import type { Caja, Cliente, NuevaVenta, PagoVenta, Venta } from '../../domain/types'
import { hoy, money, nombreBodega, nuevoId } from '../format'
import { contadorCaja, useCajaLocal, useDatos, useSesion, useUsuario, type Datos } from '../hooks'
import { BuscarManual } from '../pos/BuscarManual'
import {
  agregar, cambiarCantidad, carritoVacio, conOrigen, cuenta, editar, esCambioMayor, lineasVenta, nombrePrenda, precioPagadoEn, quitar, regla,
  segundasSinPrecio, setMayorManual, total as totalCarrito, type Carrito, type Prenda,
} from '../pos/carrito'
import { CarritoLista } from '../pos/CarritoLista'
import { ClienteSelector } from '../pos/ClienteSelector'
import { Cobro } from '../pos/Cobro'
import { Pagina, PedirUsuario } from '../pos/comun'
import { Escaner } from '../pos/Escaner'
import { conTiempo, intentar, nPrendas, saldoDe, skuDeCodigo, stockSitio, textoError } from '../pos/util'
import s from '../pos/pos.module.css'

export default function Vender() {
  const { datos, error } = useDatos()
  const [prefijo] = useCajaLocal()
  const [usuario, setUsuario] = useUsuario()
  if (error || !datos) return <Pagina titulo="Vender" error={error} />
  const caja = datos.maestros.cajas?.find((c) => c.prefijo === prefijo && c.activo)
  if (!caja) {
    return (
      <Pagina titulo="Vender">
        <div className="panel">
          <p style={{ marginTop: 0 }}>Este celular todavía no tiene caja. Escójala una sola vez y queda guardada.</p>
          <Link className={`btn primary ${s.big}`} to="/caja" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Escoger caja</Link>
        </div>
      </Pagina>
    )
  }
  if (!usuario.trim()) return <Pagina titulo="Vender"><PedirUsuario usuario={usuario} setUsuario={setUsuario} /></Pagina>
  return <PantallaVender datos={datos} caja={caja} usuario={usuario} />
}

type Paso = 'CARRITO' | 'COBRO' | 'FIN'

function PantallaVender({ datos, caja, usuario }: { datos: Datos; caja: Caja; usuario: string }) {
  const { maestros } = datos
  // Dic 2026: sin rebajas. El precio y el "por mayor a mano" solo los cambia un administrador.
  const { esAdmin } = useSesion()
  const [params, setParams] = useSearchParams()
  const cambioId = params.get('cambio') ?? undefined
  const ventaOrigenParam = cambioId ? datos.ventas.find((v) => v.id === cambioId) : undefined

  const [carrito, setCarrito] = useState<Carrito>(() => conOrigen(carritoVacio(), ventaOrigenParam, maestros))
  const [paso, setPaso] = useState<Paso>('CARRITO')
  const [devolviendo, setDevolviendo] = useState(!!cambioId)
  const [origenId, setOrigenId] = useState<string | undefined>(cambioId)
  const [clienteId, setClienteId] = useState<string | undefined>(ventaOrigenParam?.clienteId)
  const [clienteNuevo, setClienteNuevo] = useState<Cliente>()
  const [manual, setManual] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [errGuardar, setErrGuardar] = useState('')
  const [hecha, setHecha] = useState<Venta | null>(null)
  const [codigoOrigen, setCodigoOrigen] = useState('')
  // Mismo id si se reintenta guardar la misma venta: así no se duplica.
  const idVenta = useRef(nuevoId())

  const origen = origenId ? datos.ventas.find((v) => v.id === origenId) : undefined
  const clientes = clienteNuevo && !datos.clientes.some((c) => c.id === clienteNuevo.id) ? [...datos.clientes, clienteNuevo] : datos.clientes
  const cliente = clientes.find((c) => c.id === clienteId)

  const [stock, errStock] = useMemo(() => intentar(() => stockSitio(datos, caja.bodega), new Map<string, number>()), [datos, caja.bodega])
  const [saldo] = intentar(() => saldoDe(clienteId, { ...datos, clientes }, hoy()), undefined)

  const items = carrito.items
  const total = totalCarrito(items)
  const c = cuenta(items)
  const [r, errRegla] = intentar(() => regla(items, maestros), { mayor: false, motivo: '', faltan: 0 })
  const sinPrecio2da = segundasSinPrecio(items, maestros)
  const enCambio = devolviendo || !!origen || items.some((i) => i.cantidad < 0)

  const quedan = origen ? porDevolver(origen, datos.ventas) : undefined
  const errDevolucion = origen ? revisarDevolucion(lineasVenta(items), origen, datos.ventas) : []
  const porCambio = esCambioMayor(carrito)
  const cajaCerrada = datos.cierres.some((x) => x.cajaPrefijo === caja.prefijo && x.fecha === hoy())

  const cambiarCarrito = (f: (c: Carrito) => Carrito) => {
    try { setCarrito(f(carrito)) } catch (e) { setMsg({ ok: false, texto: textoError(e) }) }
  }

  const agregarPrenda = (p: Prenda, signo: 1 | -1 = devolviendo ? -1 : 1) => {
    cambiarCarrito((x) => agregar(x, p, maestros, signo, signo < 0 ? precioPagadoEn(origen, p.sku) : undefined))
    const yaLleva = items.filter((i) => i.sku === p.sku && i.cantidad > 0).reduce((a, i) => a + i.cantidad, 0)
    const hay = stock.get(p.sku) ?? 0
    const nombre = nombrePrenda(p, maestros)
    if (signo < 0) setMsg({ ok: true, texto: `Devuelve: ${nombre}` })
    else if (yaLleva + 1 > hay) setMsg({ ok: false, texto: `${nombre}: no hay en el sistema en ${nombreBodega(caja.bodega)}. Se vende igual.` })
    else setMsg({ ok: true, texto: `Agregada: ${nombre}` })
  }

  const alEscanear = (codigo: string) => {
    const sku = skuDeCodigo(codigo, datos.codigos)
    if (!sku) { setMsg({ ok: false, texto: `No conozco el código ${codigo}. Búsquela a mano.` }); return }
    const [p, err] = intentar(() => parseSku(sku, maestros), null)
    if (!p) { setMsg({ ok: false, texto: err ? `No se pudo leer ${sku}: ${err}` : `El código ${codigo} (${sku}) no es de una referencia del catálogo.` }); return }
    agregarPrenda(p)
  }

  const nueva = () => {
    setCarrito(carritoVacio())
    setPaso('CARRITO')
    setDevolviendo(false)
    setOrigenId(undefined)
    setClienteId(undefined)
    setMsg(null)
    setErrGuardar('')
    setHecha(null)
    setCodigoOrigen('')
    idVenta.current = nuevoId()
    if (params.has('cambio')) setParams({}, { replace: true })
  }

  const guardar = async (pagos: PagoVenta[], efectivoRecibido?: number) => {
    setGuardando(true)
    setErrGuardar('')
    try {
      let ultimo = 0
      // Con señal se pregunta el último guardado (por si el celular perdió su contador); sin señal, solo el contador.
      if (navigator.onLine) {
        try { ultimo = (await conTiempo(datos.repo.ultimosConsecutivos(caja.prefijo), 3000)).ventas } catch { /* sin señal */ }
      }
      const cont = contadorCaja(caja.prefijo, 'ventas')
      const { consecutivo, codigo } = siguienteCodigoVenta(caja, cont.actual, ultimo)
      const v: NuevaVenta = {
        id: idVenta.current, codigo, cajaPrefijo: caja.prefijo, consecutivo, bodega: caja.bodega, fecha: hoy(),
        tipoPrecio: carrito.tipo, lineas: lineasVenta(items), pagos, total, vendedor: usuario,
        creadoEn: new Date().toISOString(),
      }
      if (carrito.tipo === 'MAYOR' && !r.mayor && !porCambio) v.mayorManual = true
      if (clienteId) v.clienteId = clienteId
      if (efectivoRecibido) v.efectivoRecibido = efectivoRecibido
      if (origen) v.ventaOrigenId = origen.id
      const g = await datos.repo.registrarVenta(v)
      cont.usar(g.consecutivo)
      setHecha(g)
      setPaso('FIN')
    } catch (e) {
      setErrGuardar(textoError(e))
    } finally {
      setGuardando(false)
    }
  }

  if (paso === 'FIN' && hecha) return <Fin venta={hecha} datos={datos} cliente={cliente} clientes={clientes} onNueva={nueva} />

  if (paso === 'COBRO') {
    return (
      <section className="page">
        <h1>Cobrar</h1>
        <Cobro
          total={total} prendas={c.lleva} cliente={cliente} saldo={saldo} guardando={guardando} error={errGuardar}
          onVolver={() => { setErrGuardar(''); setPaso('CARRITO') }} onGuardar={(p, rec) => void guardar(p, rec)}
        />
      </section>
    )
  }

  const textoPrecio = carrito.tipo === 'MAYOR'
    ? r.mayor ? `Precio por mayor: ${r.motivo}` : porCambio ? 'Precio por mayor: es cambio de una venta por mayor' : 'Precio por mayor (marcado a mano)'
    : `Detal · ${r.motivo ? r.motivo[0].toLowerCase() + r.motivo.slice(1) : `faltan ${r.faltan} prendas para precio por mayor`}`

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1>{enCambio ? 'Cambio o devolución' : 'Vender'}</h1>
        <span className="chip">{caja.prefijo} · {nombreBodega(caja.bodega)}</span>
      </div>

      {cajaCerrada && (
        <div className={s.aviso}>La caja {caja.prefijo} ya se cerró hoy. Si vende ahora, esta venta no queda en ese cuadre.</div>
      )}

      {enCambio && (
        <div className="panel" style={{ borderColor: 'var(--bad)' }}>
          {origen ? (
            <>
              <div className={s.filaEntre}>
                <div><div className={s.peq}>Venta original</div><b className="codigo">{origen.codigo}</b> · {origen.fecha} · {money(origen.total)}</div>
              </div>
              <div className={s.peq} style={{ marginTop: 6 }}>Toque lo que devuelve (o escanéelo):</div>
              <div className={s.chips}>
                {origen.lineas.filter((l) => l.cantidad > 0).map((l) => (
                  <button key={l.sku} type="button" className={s.chipG} disabled={(quedan?.get(l.sku)?.cantidad ?? 0) <= 0} onClick={() => agregarPrenda(l, -1)}>
                    {nombrePrenda(l, maestros)}
                    <small>{(quedan?.get(l.sku)?.cantidad ?? 0) <= 0 ? 'ya la devolvió' : `x${quedan?.get(l.sku)?.cantidad} · ${money(l.precio)} c/u`}</small>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className={s.fila}>
              <input aria-label="Código de la venta original" placeholder={`Venta original (ej. ${caja.prefijo}-0012), opcional`}
                value={codigoOrigen} onChange={(e) => setCodigoOrigen(e.target.value)} style={{ flex: 1 }} />
              <button type="button" className="btn" onClick={() => {
                const v = datos.ventas.find((x) => x.codigo.toUpperCase() === codigoOrigen.trim().toUpperCase())
                if (!v) { setMsg({ ok: false, texto: `No encontré la venta ${codigoOrigen}.` }); return }
                setOrigenId(v.id)
                cambiarCarrito((x) => conOrigen(x, v, maestros))
                if (v.clienteId && !clienteId) setClienteId(v.clienteId)
              }}>Buscar</button>
            </div>
          )}
          <div className={s.chips} role="group" aria-label="Qué está escaneando">
            <button type="button" className={s.chipG} aria-pressed={devolviendo} onClick={() => setDevolviendo(true)}>Escaneo lo que DEVUELVE</button>
            <button type="button" className={s.chipG} aria-pressed={!devolviendo} onClick={() => setDevolviendo(false)}>Escaneo lo que SE LLEVA</button>
          </div>
        </div>
      )}

      <div className="panel">
        <Escaner onCodigo={alEscanear} etiqueta={devolviendo ? 'Escanee lo que devuelve' : 'Escanee o escriba el código'} />
        {msg && <div className={msg.ok ? s.ok : s.aviso} role="status">{msg.texto}</div>}
        <div className={s.fila} style={{ marginTop: 8 }}>
          <button type="button" className={`btn ${s.big}`} style={{ flex: 1 }} onClick={() => setManual(!manual)}>Buscar a mano</button>
          {!devolviendo && (
            <button type="button" className={`btn ${s.big}`} style={{ flex: 1 }} onClick={() => setDevolviendo(true)}>Devolución</button>
          )}
          {devolviendo && !origen && !items.some((i) => i.cantidad < 0) && (
            <button type="button" className={`btn ${s.big}`} style={{ flex: 1 }} onClick={() => { setDevolviendo(false); if (params.has('cambio')) setParams({}, { replace: true }) }}>Cancelar devolución</button>
          )}
        </div>
      </div>

      {manual && <BuscarManual maestros={maestros} stock={stock} onPrenda={(p) => agregarPrenda(p)} onCerrar={() => setManual(false)} />}
      {errStock && <p className={s.aviso}>No se pudo calcular el stock: {errStock}</p>}

      <ClienteSelector datos={datos} clienteId={clienteId} saldo={saldo} extra={clienteNuevo}
        onChange={(id, nuevo) => { setClienteId(id); if (nuevo) setClienteNuevo(nuevo) }} />

      {c.lleva > 0 && (
        <div className="panel">
          <div className={carrito.tipo === 'MAYOR' ? s.mayor : s.detal} role="status" aria-label="Tipo de precio">{textoPrecio}</div>
          {esAdmin && (
            <label className={s.switch}>
              <input type="checkbox" checked={carrito.tipo === 'MAYOR'} disabled={r.mayor || porCambio}
                onChange={(e) => cambiarCarrito((x) => setMayorManual(x, e.target.checked, maestros))} />
              Cobrar al por mayor (administrador)
            </label>
          )}
          {carrito.aviso && <div className={s.aviso}>{carrito.aviso}</div>}
          {sinPrecio2da.length > 0 && <div className={s.aviso}>Falta el precio de segunda ({sinPrecio2da.join(', ')}): se cobra a precio por mayor.</div>}
          {errRegla && <p className="err">{errRegla}</p>}
        </div>
      )}

      {items.length === 0 && <p className="muted" style={{ textAlign: 'center' }}>Escanee la primera prenda para empezar.</p>}
      {errDevolucion.map((e) => <p key={e} className="err">{e}</p>)}
      <CarritoLista
        items={items} maestros={maestros} stock={stock} bodega={caja.bodega} puedeCambiarPrecio={esAdmin} conOrigen={!!origen}
        onCantidad={(k, d) => cambiarCarrito((x) => cambiarCantidad(x, k, d, maestros))}
        onQuitar={(k) => cambiarCarrito((x) => quitar(x, k, maestros))}
        onEditar={(k, cambios) => cambiarCarrito((x) => editar(x, k, cambios))}
      />

      {items.length > 0 && (
        <div className={s.barra}>
          <div>
            <div className={s.peq}>{nPrendas(c.lleva)}{c.devuelve ? ` · devuelve ${c.devuelve}` : ''}{c.rebajas ? ` · rebaja ${money(c.rebajas)}` : ''}</div>
            <div className={s.grande} aria-label="Total">{total < 0 ? `Devolver ${money(-total)}` : money(total)}</div>
          </div>
          <button type="button" className={`btn ${s.big} ${s.verde}`} disabled={errDevolucion.length > 0} onClick={() => { setErrGuardar(''); setPaso('COBRO') }}>
            {total < 0 ? 'Devolver' : total === 0 ? 'Terminar' : 'Cobrar'}
          </button>
        </div>
      )}
      {items.length > 0 && (
        <button type="button" className={`btn danger ${s.ancho}`} style={{ marginTop: 8 }} onClick={() => { if (confirm('¿Vaciar la venta?')) nueva() }}>Vaciar</button>
      )}
    </section>
  )
}

/** Pantalla final: código, total, vueltas, recibo por WhatsApp. */
function Fin({ venta, datos, cliente, clientes, onNueva }: { venta: Venta; datos: Datos; cliente?: Cliente; clientes: Cliente[]; onNueva: () => void }) {
  const efectivo = venta.pagos.filter((p) => p.medio === 'EFECTIVO').reduce((a, p) => a + p.valor, 0)
  const vueltas = venta.efectivoRecibido && efectivo > 0 ? Math.max(0, venta.efectivoRecibido - efectivo) : 0
  const [saldoDespues] = intentar(() => saldoDe(cliente?.id, { ...datos, clientes }, hoy(), [venta]), undefined)
  const [link, errLink] = intentar(() => linkWhatsapp(reciboTexto(venta, datos.maestros, cliente, saldoDespues), cliente?.telefono), '')
  return (
    <section className="page">
      <div className={`panel ${s.fin}`}>
        <div className={s.ok} style={{ fontSize: 20 }}>{venta.total < 0 ? 'Devolución guardada' : 'Venta guardada'}</div>
        <div className="codigo" style={{ fontSize: 30 }}>{venta.codigo}</div>
        <div className={s.peq}>{venta.total < 0 ? 'Se devolvió' : 'Total'}</div>
        <div className={s.enorme}>{money(Math.abs(venta.total))}</div>
        {vueltas > 0 && <div className={s.vueltas} style={{ marginTop: 10 }}><div>Vueltas</div><div className={s.enorme}>{money(vueltas)}</div></div>}
        {!venta.sincronizadoEn && <div className={s.aviso}>Guardada en el celular. Se sube sola cuando haya señal.</div>}
        {saldoDespues && saldoDespues.debe > 0 && <p>{cliente?.nombre} queda debiendo <b>{money(saldoDespues.debe)}</b>.</p>}
      </div>
      {link
        ? <a className={`btn ${s.big} ${s.ancho} ${s.verde}`} href={link} target="_blank" rel="noreferrer"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', marginBottom: 10 }}>
          Mandar recibo por WhatsApp</a>
        : errLink && <p className="err">No se pudo armar el recibo: {errLink}</p>}
      <button type="button" className={`btn primary ${s.big} ${s.ancho}`} onClick={onNueva} autoFocus>Nueva venta</button>
    </section>
  )
}
