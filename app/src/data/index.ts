import type { Repo } from './repo'

/**
 * Elige la capa de datos: Supabase si hay VITE_SUPABASE_URL, si no, local.
 * Se guarda la PROMESA (no la instancia) para que dos llamadas seguidas antes de que termine el import
 * reciban el mismo repo; si no, la suscripción quedaba en una instancia y las escrituras en otra.
 */
let instancia: Promise<Repo> | null = null
export function getRepo(): Promise<Repo> {
  instancia ??= (async (): Promise<Repo> => {
    if (import.meta.env.VITE_SUPABASE_URL) {
      const [{ SupabaseRepo }, { RepoConCola }] = await Promise.all([import('./supabaseRepo'), import('./offline')])
      // v4: la cola guarda copia de los datos y deja vender sin señal; el SupabaseRepo queda en `.interno` (sesión).
      return new RepoConCola(new SupabaseRepo(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''))
    }
    const { LocalRepo } = await import('./localRepo')
    return new LocalRepo()
  })()
  return instancia
}
export type { Repo } from './repo'
export { RepoError } from './repo'
