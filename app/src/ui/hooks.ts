import { useCallback, useEffect, useState } from 'react'
import { getRepo, type Repo } from '../data'
import type { IngresoBodega, InspeccionCalidad, Maestros, OrdenCorte, Remision } from '../domain/types'

/** Todo lo que necesita una pantalla de producción, cargado y vivo (se recarga al cambiar datos). */
export interface Datos {
  repo: Repo
  maestros: Maestros
  ordenes: OrdenCorte[]
  remisiones: Remision[]
  inspecciones: InspeccionCalidad[]
  ingresos: IngresoBodega[]
}

export function useDatos(): { datos: Datos | null; error: string | null; recargar: () => void } {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cargar = useCallback(async () => {
    try {
      const repo = await getRepo()
      const [maestros, ordenes, remisiones, inspecciones, ingresos] = await Promise.all([
        repo.getMaestros(),
        repo.listarOrdenesCorte({ incluirAnuladas: true }),
        repo.listarRemisiones(),
        repo.listarInspecciones(),
        repo.listarIngresos(),
      ])
      setDatos({ repo, maestros, ordenes, remisiones, inspecciones, ingresos })
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    let off: (() => void) | undefined
    void cargar()
    void getRepo().then((r) => { off = r.suscribir(() => void cargar()) })
    return () => off?.()
  }, [cargar])
  return { datos, error, recargar: () => void cargar() }
}

/** Nombre de quien registra (se guarda en el navegador hasta que haya usuarios). */
export function useUsuario(): [string, (v: string) => void] {
  const [u, setU] = useState(() => localStorage.getItem('df-usuario') ?? '')
  return [u, (v) => { localStorage.setItem('df-usuario', v); setU(v) }]
}
