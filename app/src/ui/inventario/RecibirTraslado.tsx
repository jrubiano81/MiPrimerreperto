import { useEffect, useState } from 'react'
import type { LineaSku, StockProducto, Traslado } from '../../domain/types'
import { nombreBodega, num } from '../format'
import { useUsuario, type Datos } from '../hooks'
import { Confirmar } from './comun'
import { avisoLectura, Escaner } from './Escaner'
import {
  compararRecepcion, nombrePrenda, recibidoParaGuardar, resolverCodigo, sumarLinea, totalPrendas, type FilaRecepcion,
} from './stock'
import { textoError } from './util'
import s from './inventario.module.css'

const clave = (id: string) => `df-recibir-${id}`

const CLASE: Record<FilaRecepcion['estado'], string> = { COMPLETO: s.lineaOk, FALTA: s.lineaFalta, SOBRA: s.lineaSobra }

/** Recibir un traslado en el destino: escanear lo que llega y comparar contra lo enviado. */
export function RecibirTraslado(props: { datos: Datos; traslado: Traslado; stock: StockProducto[]; onListo: (t: Traslado) => void; onCancelar: () => void }) {
  const { datos, traslado: t, stock } = props
  const [leido, setLeido] = useState<LineaSku[]>(() => {
    try { return (JSON.parse(localStorage.getItem(clave(t.id)) ?? '[]') as LineaSku[]) ?? [] } catch { return [] }
  })
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [mensaje, setMensaje] = useState<{ texto: string; ok: boolean } | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { localStorage.setItem(clave(t.id), JSON.stringify(leido)) }, [leido, t.id])

  const filas = compararRecepcion(t.lineas, leido)
  const enviado = totalPrendas(t.lineas)
  const recibido = recibidoParaGuardar(t.lineas, leido)
  const llego = totalPrendas(recibido)
  const faltan = filas.filter((f) => f.estado === 'FALTA').reduce((a, f) => a + f.enviado - f.llego, 0)
  const sobran = filas.filter((f) => f.estado === 'SOBRA').reduce((a, f) => a + f.llego - f.enviado, 0)

  const leer = (texto: string) => {
    const p = resolverCodigo(texto, datos.codigos, datos.maestros, stock)
    if (!p) { avisoLectura(false); setMensaje({ texto: `No reconozco "${texto}".`, ok: false }); return }
    const env = t.lineas.find((l) => l.sku === p.sku)?.cantidad ?? 0
    const ya = (leido.find((l) => l.sku === p.sku)?.cantidad ?? 0) + 1
    const ok = ya <= env
    avisoLectura(ok)
    setLeido((x) => sumarLinea(x, p, 1))
    setMensaje({
      texto: env === 0
        ? `${nombrePrenda(p, datos.maestros)} NO venía en este traslado.`
        : `${nombrePrenda(p, datos.maestros)}: ${num(ya)} de ${num(env)}${ya > env ? ' · SOBRA' : ya === env ? ' · completo' : ''}`,
      ok,
    })
  }

  const guardar = async () => {
    setGuardando(true)
    setError('')
    try {
      const r = await datos.repo.recibirTraslado(t.id, recibido, quien.trim())
      if (quien.trim() !== usuario) setUsuario(quien.trim())
      localStorage.removeItem(clave(t.id))
      setConfirmar(false)
      props.onListo(r)
    } catch (e) {
      setError(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div>
      <h2 className={s.formTitulo}>Recibir <span className="codigo">{t.codigo}</span></h2>
      <p className="muted" style={{ marginTop: 0 }}>
        De {nombreBodega(t.origen)} a {nombreBodega(t.destino)} · {num(enviado)} prendas enviadas por {t.enviadoPor}
      </p>

      <div className="panel">
        <b>Escanea lo que llegó</b>
        <Escaner onLeer={leer} mensaje={mensaje} pausaMismo={900} />
        <div className={s.botones}>
          <button type="button" className="btn" onClick={() => { setLeido(t.lineas.map((l) => ({ ...l }))); setMensaje({ texto: 'Marcado: llegó todo completo.', ok: true }) }}>
            Llegó todo completo
          </button>
          {leido.length > 0 && (
            <button type="button" className="btn danger" onClick={() => { if (confirm('¿Empezar a contar de nuevo?')) setLeido([]) }}>Empezar de nuevo</button>
          )}
        </div>
      </div>

      <div className={s.resumen}>
        <div className={s.dato}><small>Llegaron</small><b>{num(llego)} / {num(enviado)}</b></div>
        <div className={`${s.dato} ${faltan ? s.alerta : ''}`}><small style={{ color: 'inherit' }}>Faltan</small><b>{num(faltan)}</b></div>
        <div className={s.dato}><small>Sobran</small><b>{num(sobran)}</b></div>
      </div>

      <div className="panel">
        <div className={s.lineas}>
          {filas.map((f) => (
            <div key={f.sku} className={`${s.linea} ${CLASE[f.estado]}`}>
              <div>
                <b>{nombrePrenda(f, datos.maestros)}</b>
                <div className={`codigo ${s.peq}`}>{f.sku}</div>
                <div className={s.peq}>
                  {f.estado === 'COMPLETO' ? 'Completo' : f.estado === 'FALTA' ? `Faltan ${num(f.enviado - f.llego)}` : f.enviado === 0 ? 'No venía en el traslado' : `Sobran ${num(f.llego - f.enviado)}`}
                </div>
              </div>
              <div className={s.grande}>{num(f.llego)}<span className={s.peq}> / {num(f.enviado)}</span></div>
            </div>
          ))}
        </div>
      </div>

      <label>Quién recibe<input value={quien} onChange={(e) => setQuien(e.target.value)} /></label>
      {error && <p className="err">{error}</p>}
      <div className={s.botones} style={{ marginTop: 12 }}>
        <button
          type="button" className="btn primary" style={{ minHeight: 56, fontSize: 18 }}
          disabled={guardando || !quien.trim()} onClick={() => { setError(''); setConfirmar(true) }}
        >
          Recibir {num(llego)} prendas
        </button>
        <button type="button" className="btn" onClick={props.onCancelar}>Volver (lo escaneado queda guardado)</button>
      </div>

      {confirmar && (
        <Confirmar
          texto={<>Vas a recibir <b>{num(llego)} de {num(enviado)} prendas</b> en <b>{nombreBodega(t.destino)}</b>.</>}
          detalle={
            <div className={s.peq} style={{ color: 'var(--ink)' }}>
              {faltan === 0 && sobran === 0 && <p className={s.ok} style={{ margin: 0 }}>Llegó todo completo.</p>}
              {faltan > 0 && (
                <div className={s.rojo}>
                  Faltan {num(faltan)} prendas: quedan como diferencia del traslado (no vuelven solas a {nombreBodega(t.origen)}).
                  <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                    {filas.filter((f) => f.estado === 'FALTA').map((f) => (
                      <li key={f.sku}>{nombrePrenda(f, datos.maestros)}: faltan {num(f.enviado - f.llego)}</li>
                    ))}
                  </ul>
                </div>
              )}
              {sobran > 0 && <p className={s.aviso}>Sobran {num(sobran)} prendas que no venían o pasan de lo enviado: NO se suman. Revísalas y hazles otro traslado o un conteo.</p>}
            </div>
          }
          guardando={guardando} onSi={() => void guardar()} onNo={() => setConfirmar(false)}
        />
      )}
    </div>
  )
}
