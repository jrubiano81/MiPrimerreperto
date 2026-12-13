import { useState, type FormEvent } from 'react'
import { getRepo } from '../../data'
import { repoNube, sesionCambio, type Sesion } from '../hooks'

/** Pantalla para entrar con usuario (solo cuando la app usa la nube). También avisa si el usuario no tiene rol. */
export default function Entrar(props: { sesion: Sesion }) {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const sinRol = props.sesion.usuario && !props.sesion.usuario.rol

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setOcupado(true)
    setError(null)
    try {
      const nube = await repoNube()
      await nube?.iniciarSesion(email, clave)
      sesionCambio()
      // Baja de una vez catálogo, precios, clientes y stock para poder vender sin señal.
      const r = (await getRepo()) as { precargar?: () => Promise<void> }
      void r.precargar?.()
    } catch (x) {
      setError(!navigator.onLine
        ? 'Sin señal. Para entrar la primera vez se necesita internet; después la caja trabaja sin señal.'
        : x instanceof Error ? x.message : String(x))
    } finally {
      setOcupado(false)
    }
  }

  async function salir() {
    await (await repoNube())?.cerrarSesion()
    localStorage.removeItem('df-sesion')
    sesionCambio()
  }

  return (
    <div className="page" style={{ maxWidth: 420, margin: '24px auto' }}>
      <h1>DF Jeans</h1>
      {sinRol ? (
        <div className="panel">
          <p style={{ marginTop: 0 }}>
            Entraste como <b>{props.sesion.usuario!.email}</b>, pero tu usuario todavía no tiene permiso.
            Pídele al administrador que te asigne el rol (vendedor, bodega o producción).
          </p>
          <button type="button" className="btn" onClick={() => void salir()}>Salir</button>
        </div>
      ) : (
        <form className="panel" onSubmit={(e) => void entrar(e)} style={{ display: 'grid', gap: 12 }}>
          <label>Correo
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>Clave
            <input type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
          </label>
          {error && <p className="err">{error}</p>}
          <button type="submit" className="btn primary" disabled={ocupado} style={{ minHeight: 52 }}>
            {ocupado ? 'Entrando…' : 'Entrar'}
          </button>
          <p className="muted" style={{ margin: 0 }}>La sesión queda abierta en este celular, también sin señal.</p>
        </form>
      )}
    </div>
  )
}

/** Botón pequeño del encabezado con el nombre y "Salir" (solo en la nube). */
export function UsuarioEncabezado(props: { sesion: Sesion }) {
  if (props.sesion.modo !== 'nube' || !props.sesion.usuario) return null
  return (
    <button type="button" className="chip cu" title="Salir"
      onClick={() => {
        if (!confirm('¿Salir de este celular? Para volver a entrar se necesita internet.')) return
        void repoNube().then((n) => n?.cerrarSesion()).then(() => { localStorage.removeItem('df-sesion'); sesionCambio() })
      }}>
      {props.sesion.usuario.nombre || props.sesion.usuario.email} · Salir
    </button>
  )
}
