import type { Repo } from './repo'

/** Elige la capa de datos: Supabase si hay VITE_SUPABASE_URL, si no, local. */
let instancia: Repo | null = null
export async function getRepo(): Promise<Repo> {
  if (instancia) return instancia
  let repo: Repo
  if (import.meta.env.VITE_SUPABASE_URL) {
    const { SupabaseRepo } = await import('./supabaseRepo')
    repo = new SupabaseRepo(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY ?? '')
  } else {
    const { LocalRepo } = await import('./localRepo')
    repo = new LocalRepo()
  }
  instancia = repo
  return repo
}
export type { Repo } from './repo'
export { RepoError } from './repo'
