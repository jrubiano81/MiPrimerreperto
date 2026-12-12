import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BODEGAS, type ConteoFisico, type LineaSku, type StockProducto } from '../../domain/types'
import { fecha, nombreBodega, nuevoId, hoy, num } from '../format'
import { useCajaLocal, useDatos, useUsuario, type Datos } from '../hooks'
import { lineasConteo } from '../../domain/inventario'
import { Confirmar } from '../inventario/comun'
import { avisoLectura, Escaner } from '../inventario/Escaner'
import { AgregarPorReferencia, ListaPrendas } from '../inventario/prendas'
import {
  calcularStock, cargarAvance, fijarLinea, guardarAvance, nombrePrenda, ordenarDiferencias,
  resolverCodigo, resumenAjuste, sumarLinea, totalPrendas, type AvanceConteo,
} from '../inventario/stock'
import { intentar, textoError } from '../inventario/util'
import s from '../inventario/inventario.module.css'

export default function Conteo() {
  const { datos, error } = useDatos()
  const [avance, setAvanceState] = useState<AvanceConteo | null>(cargarAvance)
  const setAvance = (a: AvanceConteo | null | ((x: AvanceConteo) => AvanceConteo)) =>
    setAvanceState((prev) => {
      const nuevo = typeof a === 'function' ? (prev ? a(prev) : prev) : a
      guardarAvance(nuevo)
      return nuevo
    })
  const [hecho, setHecho] = useState<ConteoFisico | null>(null)

  if (error) return <section className="page"><h1>Conteo físico</h1><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><h1>Conteo físico</h1><p className="muted">Cargando…</p></section>
  const [stock, errStock] = intentar<StockProducto[]>(() => calcularStock(datos), [])

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1 style={{ margin: 0 }}>Conteo físico</h1>
        <Link className="btn" to="/inventario">Inventario</Link>
      </div>
      {errStock && <p className="err">No se pudo calcular el stock del sistema: {errStock}</p>}
      {hecho && (
        <p className={s.ok}>
          Conteo de {nombreBodega(hecho.bodega)} guardado. {resumenAjuste(hecho.lineas).skus} SKUs ajustados.
        </p>
      )}
      {avance
        ? <Contando datos={datos} stock={stock} avance={avance} setAvance={setAvance} onGuardado={(c) => { setHecho(c); setAvance(null) }} />
        : <Empezar datos={datos} onEmpezar={(a) => { setHecho(null); setAvance(a) }} />}
      {!avance && <Historial datos={datos} />}
    </section>
  )
}

function Empezar({ datos, onEmpezar }: { datos: Datos; onEmpezar: (a: AvanceConteo) => void }) {
  const [prefijo] = useCajaLocal()
  const sitioCaja = datos.maestros.cajas?.find((c) => c.prefijo === prefijo)?.bodega
  const [bodega, setBodega] = useState<string>(sitioCaja ?? BODEGAS[0].id)
  const [modo, setModo] = useState<'TODO' | 'REFERENCIAS'>('TODO')
  const [refs, setRefs] = useState<string[]>([])
  const sinConteosEn = (b: string) => !datos.conteos.some((c) => c.bodega === b)
  const sinConteos = sinConteosEn(bodega)
  const [inicial, setInicial] = useState(sinConteos)
  const referencias = datos.maestros.referencias.filter((r) => r.activo !== false)
  const listo = modo === 'TODO' || refs.length > 0

  return (
    <div className="panel">
      <h2 className={s.formTitulo}>Nuevo conteo</h2>
      <label>Sitio que vas a contar
        <select value={bodega} onChange={(e) => { setBodega(e.target.value); setInicial(sinConteosEn(e.target.value)) }}>
          {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </select>
      </label>
      <div className={s.botones} style={{ margin: '12px 0' }}>
        <label className={s.check}><input type="radio" checked={modo === 'TODO'} onChange={() => setModo('TODO')} /> Todo el sitio</label>
        <label className={s.check}><input type="radio" checked={modo === 'REFERENCIAS'} onChange={() => setModo('REFERENCIAS')} /> Solo algunas referencias</label>
      </div>
      {modo === 'TODO' && (
        <p className={s.aviso}>Todo lo que no cuentes queda en 0 en {nombreBodega(bodega)}.</p>
      )}
      {modo === 'REFERENCIAS' && (
        <div className={s.grid2}>
          {referencias.map((r) => (
            <label key={r.cod} className={s.check}>
              <input
                type="checkbox" checked={refs.includes(r.cod)}
                onChange={(e) => setRefs(e.target.checked ? [...refs, r.cod] : refs.filter((x) => x !== r.cod))}
              /> {r.nombre} ({r.cod})
            </label>
          ))}
        </div>
      )}
      <label className={s.check}>
        <input type="checkbox" checked={inicial} onChange={(e) => setInicial(e.target.checked)} />
        Primer conteo (inventario inicial)
      </label>
      {sinConteos
        ? <p className={s.peq} style={{ marginTop: 0 }}>{nombreBodega(bodega)} todavía no tiene conteos: este carga lo que ya había antes del sistema.</p>
        : inicial && <p className={s.aviso}>{nombreBodega(bodega)} ya tiene conteos. Marca "inventario inicial" solo si de verdad es la primera carga.</p>}
      <button
        type="button" className="btn primary" style={{ width: '100%', minHeight: 56, fontSize: 18, marginTop: 8 }} disabled={!listo}
        onClick={() => onEmpezar({ bodega, modo, referencias: modo === 'TODO' ? [] : refs, inicial, lineas: [], empezado: new Date().toISOString() })}
      >
        Empezar a contar
      </button>
    </div>
  )
}

function Contando(props: {
  datos: Datos
  stock: StockProducto[]
  avance: AvanceConteo
  setAvance: (a: AvanceConteo | null | ((x: AvanceConteo) => AvanceConteo)) => void
  onGuardado: (c: ConteoFisico) => void
}) {
  const { datos, stock, avance } = props
  const [mensaje, setMensaje] = useState<{ texto: string; ok: boolean } | null>(null)
  const [ultimos, setUltimos] = useState<LineaSku[]>([])
  const [porRef, setPorRef] = useState(false)
  const [revisar, setRevisar] = useState(false)
  const refs = avance.referencias
  const total = totalPrendas(avance.lineas)
  const cambiar = (f: (l: LineaSku[]) => LineaSku[]) => props.setAvance((a) => ({ ...a, lineas: f(a.lineas) }))

  const leer = (texto: string) => {
    const p = resolverCodigo(texto, datos.codigos, datos.maestros, stock)
    if (!p) { avisoLectura(false); setMensaje({ texto: `No reconozco "${texto}". Apártala y agrégala por referencia.`, ok: false }); return }
    if (refs.length && !refs.includes(p.referenciaCod)) {
      avisoLectura(false)
      setMensaje({ texto: `${nombrePrenda(p, datos.maestros)} no es de las referencias que estás contando.`, ok: false })
      return
    }
    avisoLectura(true)
    const van = (avance.lineas.find((l) => l.sku === p.sku)?.cantidad ?? 0) + 1
    cambiar((l) => sumarLinea(l, p, 1))
    setUltimos((u) => [{ ...p, cantidad: 1 }, ...u].slice(0, 5))
    setMensaje({ texto: `+1 ${nombrePrenda(p, datos.maestros)} · van ${num(van)}`, ok: true })
  }

  const deshacer = () => {
    const [u, ...resto] = ultimos
    if (!u) return
    cambiar((l) => sumarLinea(l, u, -1))
    setUltimos(resto)
    setMensaje({ texto: `Quitada 1 ${nombrePrenda(u, datos.maestros)}`, ok: true })
  }

  if (revisar) return <Revisar {...props} onVolver={() => setRevisar(false)} />

  return (
    <div>
      <div className="panel">
        <div className={s.cabecera} style={{ marginBottom: 4 }}>
          <div>
            <b>Contando {nombreBodega(avance.bodega)}</b>
            <div className={s.peq}>
              {refs.length ? `Solo: ${refs.join(', ')}` : 'Todo el sitio'}{avance.inicial ? ' · inventario inicial' : ''}
            </div>
          </div>
          <div className={s.grande2}>{num(total)}</div>
        </div>
        <Escaner onLeer={leer} mensaje={mensaje} pausaMismo={800} placeholder="Escanea o escribe el código + Enter" />
        <div className={s.botones}>
          {ultimos.length > 0 && <button type="button" className="btn" onClick={deshacer}>Deshacer última lectura</button>}
          <button type="button" className="btn" onClick={() => setPorRef(!porRef)}>
            {porRef ? 'Ocultar' : 'Escribir cantidad por referencia / talla / tono'}
          </button>
        </div>
        <p className={s.peq} style={{ marginBottom: 0 }}>El avance se guarda solo en este celular: si se cierra la app, sigue donde iba.</p>
      </div>
      {porRef && (
        <AgregarPorReferencia
          maestros={datos.maestros} referencias={refs}
          onAgregar={(p, q) => { cambiar((l) => sumarLinea(l, p, q)); setMensaje({ texto: `+${q} ${nombrePrenda(p, datos.maestros)}`, ok: true }) }}
        />
      )}

      <div className="panel">
        <b>Contado: {num(total)} prendas en {num(avance.lineas.length)} SKUs</b>
        <ListaPrendas lineas={avance.lineas} maestros={datos.maestros} onCambiar={(p, q) => cambiar((l) => fijarLinea(l, p, q))} />
      </div>

      <div className={s.botones}>
        <button type="button" className="btn primary" style={{ minHeight: 56, fontSize: 18 }} onClick={() => setRevisar(true)}>
          Terminar y ver diferencias
        </button>
        <button
          type="button" className="btn danger"
          onClick={() => { if (confirm('¿Botar este conteo? Se pierde lo contado.')) props.setAvance(null) }}
        >
          Cancelar conteo
        </button>
      </div>
    </div>
  )
}

function Revisar(props: {
  datos: Datos
  stock: StockProducto[]
  avance: AvanceConteo
  onGuardado: (c: ConteoFisico) => void
  onVolver: () => void
}) {
  const { datos, stock, avance } = props
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [iguales, setIguales] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const lineas = ordenarDiferencias(lineasConteo(avance.bodega, avance.lineas, stock, avance.referencias.length ? avance.referencias : undefined))
  const r = resumenAjuste(lineas)
  const distintas = lineas.filter((l) => l.contado !== l.sistema)
  const ver = iguales ? lineas : distintas
  const contado = lineas.reduce((a, l) => a + l.contado, 0)
  const sistema = lineas.reduce((a, l) => a + l.sistema, 0)

  const guardar = async () => {
    setGuardando(true)
    setError('')
    try {
      const c = await datos.repo.registrarConteo({
        id: nuevoId(), bodega: avance.bodega, fecha: hoy(),
        ...(avance.referencias.length ? { referencias: avance.referencias } : {}),
        ...(avance.inicial ? { inicial: true } : {}),
        lineas, registradoPor: quien.trim(), creadoEn: new Date().toISOString(),
      })
      if (quien.trim() !== usuario) setUsuario(quien.trim())
      setConfirmar(false)
      props.onGuardado(c)
    } catch (e) {
      setError(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div>
      <h2 className={s.formTitulo}>Diferencias en {nombreBodega(avance.bodega)}</h2>
      <div className={s.resumen}>
        <div className={s.dato}><small>Sistema</small><b>{num(sistema)}</b></div>
        <div className={s.dato}><small>Contado</small><b>{num(contado)}</b></div>
        <div className={s.dato}><small>Sobran (+)</small><b>{num(r.mas)}</b></div>
        <div className={`${s.dato} ${r.menos ? s.alerta : ''}`}><small style={{ color: 'inherit' }}>Faltan (−)</small><b>{num(r.menos)}</b></div>
      </div>
      {r.skus === 0 && <p className={s.ok}>Todo cuadra: lo contado es igual a lo que dice el sistema.</p>}

      <div className="panel scroll" style={{ padding: 8 }}>
        <table className={s.tabla}>
          <thead><tr><th>Prenda</th><th className="n">Sistema</th><th className="n">Contado</th><th className="n">Diferencia</th></tr></thead>
          <tbody>
            {ver.map((l) => {
              const d = l.contado - l.sistema
              return (
                <tr key={l.sku} className={d < 0 ? s.rojoFila : ''}>
                  <td className="envuelve"><b>{nombrePrenda(l, datos.maestros)}</b><div className={`codigo ${s.peq}`}>{l.sku}</div></td>
                  <td className="n">{num(l.sistema)}</td>
                  <td className="n"><b>{num(l.contado)}</b></td>
                  <td className={`n ${d < 0 ? s.rojo : ''}`}>{d > 0 ? '+' : ''}{num(d)}</td>
                </tr>
              )
            })}
            {ver.length === 0 && <tr><td colSpan={4} className="muted">Sin diferencias.</td></tr>}
          </tbody>
        </table>
        {lineas.length > distintas.length && (
          <button type="button" className={`btn ${s.mas}`} onClick={() => setIguales(!iguales)}>
            {iguales ? 'Ver solo las distintas' : `Ver también las ${num(lineas.length - distintas.length)} que cuadran`}
          </button>
        )}
      </div>

      <label>Quién contó<input value={quien} onChange={(e) => setQuien(e.target.value)} /></label>
      {error && <p className="err">{error}</p>}
      <div className={s.botones} style={{ marginTop: 12 }}>
        <button
          type="button" className="btn primary" style={{ minHeight: 56, fontSize: 18 }}
          disabled={guardando || !quien.trim() || lineas.length === 0} onClick={() => { setError(''); setConfirmar(true) }}
        >
          {avance.inicial ? 'Guardar inventario inicial' : r.skus ? `Guardar y ajustar ${num(r.skus)} SKUs` : 'Guardar conteo'}
        </button>
        <button type="button" className="btn" onClick={props.onVolver}>Volver a contar</button>
      </div>

      {confirmar && (
        <Confirmar
          texto={avance.inicial
            ? <>Vas a cargar el <b>inventario inicial</b> de {nombreBodega(avance.bodega)}: <b>{r.skus} SKUs</b>, +{num(r.mas)} y −{num(r.menos)} prendas.</>
            : r.skus
              ? <>Vas a ajustar <b>{num(r.skus)} SKUs</b> en {nombreBodega(avance.bodega)}: <b>+{num(r.mas)}</b> y <b>−{num(r.menos)}</b> prendas.</>
              : <>Vas a guardar el conteo de {nombreBodega(avance.bodega)} sin ajustes.</>}
          detalle={<p className={s.peq} style={{ margin: 0 }}>Después de guardar, el stock de {nombreBodega(avance.bodega)} queda igual a lo contado ({num(contado)} prendas{avance.referencias.length ? ' de esas referencias' : ''}).</p>}
          guardando={guardando} onSi={() => void guardar()} onNo={() => setConfirmar(false)}
        />
      )}
    </div>
  )
}

function Historial({ datos }: { datos: Datos }) {
  const [abierto, setAbierto] = useState('')
  const conteos = [...datos.conteos].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
  if (conteos.length === 0) return <p className="muted">Todavía no hay conteos.</p>
  return (
    <div>
      <h2 className={s.formTitulo}>Conteos anteriores</h2>
      {conteos.map((c) => {
        const r = resumenAjuste(c.lineas)
        const ab = abierto === c.id
        const dif = ordenarDiferencias(c.lineas).filter((l) => l.contado !== l.sistema)
        return (
          <div key={c.id}>
            <button type="button" className={`${s.tarjeta} ${ab ? s.abierta : ''}`} onClick={() => setAbierto(ab ? '' : c.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b>{nombreBodega(c.bodega)}</b>
                {c.inicial ? <span className="chip cu">Inventario inicial</span> : r.skus ? <span className="chip bad">{r.skus} ajustes</span> : <span className="chip ok">Cuadró</span>}
              </div>
              <div className={s.peq}>
                {fecha(c.fecha)} · {c.registradoPor} · {num(c.lineas.reduce((a, l) => a + l.contado, 0))} prendas contadas
                {c.referencias?.length ? ` · solo ${c.referencias.join(', ')}` : ''} · +{num(r.mas)} / −{num(r.menos)}
              </div>
            </button>
            {ab && (
              <div className="panel scroll" style={{ padding: 8 }}>
                {dif.length === 0 ? <p className="muted" style={{ margin: 0 }}>Sin diferencias.</p> : (
                  <table className={s.tabla}>
                    <thead><tr><th>Prenda</th><th className="n">Sistema</th><th className="n">Contado</th><th className="n">Dif.</th></tr></thead>
                    <tbody>
                      {dif.map((l) => (
                        <tr key={l.sku}>
                          <td className="envuelve"><b>{nombrePrenda(l, datos.maestros)}</b><div className={`codigo ${s.peq}`}>{l.sku}</div></td>
                          <td className="n">{num(l.sistema)}</td><td className="n">{num(l.contado)}</td>
                          <td className={`n ${l.contado < l.sistema ? s.rojo : ''}`}>{l.contado > l.sistema ? '+' : ''}{num(l.contado - l.sistema)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
