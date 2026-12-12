import { useEffect, useState } from 'react'
import { esAviso, validarTraslado } from '../../domain/inventario'
import { siguienteCodigoTraslado } from '../../domain/ventas'
import { BODEGAS, type Caja, type LineaSku, type NuevoTraslado, type StockProducto, type Traslado } from '../../domain/types'
import { hoy, nombreBodega, nuevoId, num } from '../format'
import { contadorCaja, useUsuario, type Datos } from '../hooks'
import { Confirmar } from './comun'
import { avisoLectura, Escaner } from './Escaner'
import { AgregarPorReferencia, ListaPrendas } from './prendas'
import { fijarLinea, nombrePrenda, resolverCodigo, stockDe, sumarLinea, totalPrendas } from './stock'
import { textoError } from './util'
import s from './inventario.module.css'

const CLAVE_BORRADOR = 'df-traslado-borrador'

interface Borrador { destino: string; lineas: LineaSku[]; observaciones: string }

function cargarBorrador(): Borrador {
  try {
    const b = JSON.parse(localStorage.getItem(CLAVE_BORRADOR) ?? 'null') as Borrador | null
    if (b && Array.isArray(b.lineas)) return { destino: b.destino ?? '', lineas: b.lineas, observaciones: b.observaciones ?? '' }
  } catch { /* borrador dañado */ }
  return { destino: '', lineas: [], observaciones: '' }
}

/** Armar y enviar un traslado desde el sitio de la caja de este celular. */
export function NuevoTrasladoForm(props: {
  datos: Datos
  caja: Caja
  stock: StockProducto[]
  onListo: (t: Traslado) => void
  onCancelar: () => void
}) {
  const { datos, caja, stock } = props
  const origen = caja.bodega
  const [b, setB] = useState<Borrador>(cargarBorrador)
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [mensaje, setMensaje] = useState<{ texto: string; ok: boolean } | null>(null)
  const [porRef, setPorRef] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(b)) }, [b])

  const hayOrigen = stockDe(stock, origen)
  const destinos = BODEGAS.filter((x) => x.id !== origen)
  const total = totalPrendas(b.lineas)
  const cortos = b.lineas.filter((l) => l.cantidad > (hayOrigen.get(l.sku) ?? 0))

  const leer = (texto: string) => {
    const p = resolverCodigo(texto, datos.codigos, datos.maestros, stock)
    if (!p) { avisoLectura(false); setMensaje({ texto: `No reconozco "${texto}". Revisa el código o agrégala por referencia.`, ok: false }); return }
    avisoLectura(true)
    const nuevo = (b.lineas.find((l) => l.sku === p.sku)?.cantidad ?? 0) + 1
    setB((x) => ({ ...x, lineas: sumarLinea(x.lineas, p, 1) }))
    setMensaje({ texto: `+1 ${nombrePrenda(p, datos.maestros)} (van ${num(nuevo)})`, ok: true })
  }

  const borrador = (): NuevoTraslado => ({
    id: nuevoId(), codigo: '', cajaPrefijo: caja.prefijo, consecutivo: 0, fecha: hoy(), origen, destino: b.destino,
    lineas: b.lineas.filter((l) => l.cantidad > 0), enviadoPor: quien.trim(),
    ...(b.observaciones.trim() ? { observaciones: b.observaciones.trim() } : {}), creadoEn: new Date().toISOString(),
  })

  const revisar = () => {
    setError('')
    const faltan: string[] = []
    if (!b.destino) faltan.push('Escoge adónde va.')
    if (total <= 0) faltan.push('Agrega prendas.')
    if (!quien.trim()) faltan.push('Escribe quién envía.')
    if (faltan.length) { setError(faltan.join('\n')); return }
    // Código provisional solo para validar; el de verdad se saca al guardar.
    const prov = siguienteCodigoTraslado(caja, contadorCaja(caja.prefijo, 'traslados').actual, 0)
    const errs = validarTraslado({ ...borrador(), ...prov }, datos.maestros, stock).filter((e) => !esAviso(e))
    if (errs.length) { setError(errs.map((e) => e.mensaje).join('\n')); return }
    setConfirmar(true)
  }

  const guardar = async () => {
    setGuardando(true)
    setError('')
    try {
      const cont = contadorCaja(caja.prefijo, 'traslados')
      let ultimo = 0
      try { ultimo = (await datos.repo.ultimosConsecutivos(caja.prefijo)).traslados } catch { /* sin señal: vale el contador del celular */ }
      const { consecutivo, codigo } = siguienteCodigoTraslado(caja, cont.actual, ultimo)
      const t = await datos.repo.crearTraslado({ ...borrador(), codigo, consecutivo })
      cont.usar(t.consecutivo)
      if (quien.trim() !== usuario) setUsuario(quien.trim())
      localStorage.removeItem(CLAVE_BORRADOR)
      setConfirmar(false)
      props.onListo(t)
    } catch (e) {
      setError(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div>
      <h2 className={s.formTitulo}>Nuevo traslado</h2>
      <div className="panel">
        <p style={{ margin: '0 0 8px' }}>Sale de <b>{nombreBodega(origen)}</b> (caja {caja.prefijo})</p>
        <div className={s.grid2}>
          <label>Va para
            <select value={b.destino} onChange={(e) => setB({ ...b, destino: e.target.value })}>
              <option value="">Escoge…</option>
              {destinos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          </label>
          <label>Quién envía<input value={quien} onChange={(e) => setQuien(e.target.value)} /></label>
        </div>
      </div>

      <div className="panel">
        <b>Escanea cada prenda</b>
        <Escaner onLeer={leer} mensaje={mensaje} pausaMismo={900} />
        <button type="button" className="btn" onClick={() => setPorRef(!porRef)}>
          {porRef ? 'Ocultar agregar por referencia' : 'Agregar por referencia / talla / tono'}
        </button>
      </div>
      {porRef && (
        <AgregarPorReferencia
          maestros={datos.maestros}
          onAgregar={(p, q) => { setB((x) => ({ ...x, lineas: sumarLinea(x.lineas, p, q) })); setMensaje({ texto: `+${q} ${nombrePrenda(p, datos.maestros)}`, ok: true }) }}
        />
      )}

      <div className="panel">
        <div className={s.cabecera} style={{ marginBottom: 4 }}>
          <b>Prendas: {num(total)}</b>
          {b.lineas.length > 0 && (
            <button type="button" className="btn danger" onClick={() => { if (confirm('¿Borrar toda la lista?')) setB({ ...b, lineas: [] }) }}>Vaciar</button>
          )}
        </div>
        {cortos.length > 0 && (
          <p className={s.aviso}>
            Ojo: en {nombreBodega(origen)} el sistema no ve suficiente de {num(cortos.length)} SKU{cortos.length === 1 ? '' : 's'}.
            Se puede mandar igual; luego revisa con un conteo.
          </p>
        )}
        <ListaPrendas
          lineas={b.lineas} maestros={datos.maestros} stock={hayOrigen} textoStock={`Hay en ${nombreBodega(origen)}`}
          onCambiar={(p, q) => setB((x) => ({ ...x, lineas: fijarLinea(x.lineas, p, q) }))}
        />
        <label style={{ marginTop: 10 }}>Nota (opcional)
          <input value={b.observaciones} onChange={(e) => setB({ ...b, observaciones: e.target.value })} placeholder="Ej: va en 2 bultos" />
        </label>
      </div>

      {error && <p className="err">{error}</p>}
      <div className={s.botones}>
        <button type="button" className="btn primary" style={{ minHeight: 56, fontSize: 18 }} onClick={revisar} disabled={guardando}>
          Enviar {num(total)} prendas
        </button>
        <button type="button" className="btn" onClick={props.onCancelar}>Volver (la lista queda guardada)</button>
      </div>

      {confirmar && (
        <Confirmar
          texto={<>Vas a mandar <b>{num(total)} prendas</b> de <b>{nombreBodega(origen)}</b> a <b>{nombreBodega(b.destino)}</b>.</>}
          detalle={
            <div className={s.peq}>
              {b.lineas.length} SKU{b.lineas.length === 1 ? '' : 's'}. Salen del stock de {nombreBodega(origen)} ya mismo y
              entran a {nombreBodega(b.destino)} cuando allá lo reciban.
              {cortos.length > 0 && <div className={s.rojo}>Hay {cortos.length} SKU{cortos.length === 1 ? '' : 's'} sin stock suficiente en el sistema.</div>}
            </div>
          }
          guardando={guardando} onSi={() => void guardar()} onNo={() => setConfirmar(false)}
        />
      )}
    </div>
  )
}
