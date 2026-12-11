import { useEffect, useState } from 'react'
import { getRepo } from '../../data'
import type { EstadoSync as Estado } from '../../domain/types'

/** Chip en el encabezado: 'Sin señal · 3 por subir'. No se muestra si hay señal y no hay nada en cola. */
export default function EstadoSync() {
  const [e, setE] = useState<Estado | null>(null)
  useEffect(() => {
    let vivo = true
    const leer = () => void getRepo().then((r) => { if (vivo) setE(r.estadoSync()) })
    const subir = () => void getRepo().then((r) => r.sincronizar()).then((x) => { if (vivo) setE(x) })
    leer()
    const t = setInterval(leer, 5000)
    window.addEventListener('online', subir)
    window.addEventListener('offline', leer)
    return () => { vivo = false; clearInterval(t); window.removeEventListener('online', subir); window.removeEventListener('offline', leer) }
  }, [])
  if (!e || (e.enLinea && e.pendientes === 0 && !e.error)) return null
  const texto = !e.enLinea
    ? `Sin señal${e.pendientes ? ` · ${e.pendientes} por subir` : ''}`
    : e.error ? `No se pudo subir: ${e.error}` : `Subiendo ${e.pendientes}…`
  return (
    <button type="button" className={`chip ${e.enLinea && !e.error ? 'cu' : 'bad'}`} title={e.error ?? texto}
      onClick={() => void getRepo().then((r) => r.sincronizar()).then(setE)}>
      {texto}
    </button>
  )
}
