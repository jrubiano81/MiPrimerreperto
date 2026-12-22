import { useCallback, useEffect, useRef, useState } from 'react'
import { getRepo, RepoError, type Repo } from '../data'
import type {
  AbonoCartera, CierreCaja, Cliente, CodigoBarras, ConteoFisico, IngresoBodega, InspeccionCalidad, Maestros,
  MovimientoCaja, MovimientoMaterial, MovimientoProducto, OrdenCorte, Remision, RolloTela, Traslado, Venta,
} from '../domain/types'

/** Todo lo que necesita una pantalla de producción, cargado y vivo (se recarga al cambiar datos). */
export interface Datos {
  repo: Repo
  maestros: Maestros
  ordenes: OrdenCorte[]
  remisiones: Remision[]
  inspecciones: InspeccionCalidad[]
  ingresos: IngresoBodega[]
  rollos: RolloTela[]
  movimientos: MovimientoMaterial[]
  codigos: CodigoBarras[]
  // v4 punto de venta
  clientes: Cliente[]
  ventas: Venta[]
  abonos: AbonoCartera[]
  movimientosCaja: MovimientoCaja[]
  cierres: CierreCaja[]
  traslados: Traslado[]
  conteos: ConteoFisico[]
  /** Kardex de producto terminado (conteos y traslados). Stock = stockProducto(ingresos, ordenes, maestros, codigos, ventas, movProducto). */
  movProducto: MovimientoProducto[]
}

export function useDatos(): { datos: Datos | null; error: string | null; recargar: () => void } {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const hayDatos = useRef(false)
  const traer = useCallback(async () => {
    try {
      const repo = await getRepo()
      const [maestros, ordenes, remisiones, inspecciones, ingresos, rollos, movimientos, codigos,
        clientes, ventas, abonos, movimientosCaja, cierres, traslados, conteos, movProducto] = await Promise.all([
        repo.getMaestros(),
        repo.listarOrdenesCorte({ incluirAnuladas: true }),
        repo.listarRemisiones(),
        repo.listarInspecciones(),
        repo.listarIngresos(),
        repo.listarRollos(),
        repo.listarMovimientosMaterial(),
        repo.listarCodigosBarras(),
        repo.listarClientes(),
        repo.listarVentas(),
        repo.listarAbonos(),
        repo.listarMovimientosCaja(),
        repo.listarCierresCaja(),
        repo.listarTraslados(),
        repo.listarConteos(),
        repo.listarMovimientosProducto(),
      ])
      setDatos({
        repo, maestros, ordenes, remisiones, inspecciones, ingresos, rollos, movimientos, codigos,
        clientes, ventas, abonos, movimientosCaja, cierres, traslados, conteos, movProducto,
      })
      hayDatos.current = true
      setError(null)
    } catch (e) {
      // La sesión se acabó de verdad (no es falta de señal): se vuelve a la pantalla de entrar.
      if (e instanceof RepoError && e.errores.some((x) => x.campo === 'sesion')) sesionCambio()
      // Si ya había datos en pantalla se dejan: una recarga que falla no puede tumbar la venta que se está haciendo.
      if (!hayDatos.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  // Una carga a la vez: si llegan avisos mientras carga, se hace UNA más al terminar. Así no se cruzan respuestas viejas
  // con nuevas ni se baja todo varias veces seguidas con datos del celular.
  const turno = useRef({ cargando: false, otra: false })
  const cargar = useCallback(async () => {
    const t = turno.current
    if (t.cargando) { t.otra = true; return }
    t.cargando = true
    do {
      t.otra = false
      await traer()
    } while (t.otra)
    t.cargando = false
  }, [traer])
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

/**
 * Caja de ESTE celular (v4): se escoge una vez en la pantalla de la caja y queda guardada en el navegador.
 * También guarda los contadores locales de ventas y traslados para armar códigos sin internet.
 */
export function useCajaLocal(): [string, (prefijo: string) => void] {
  const [c, setC] = useState(() => localStorage.getItem('df-caja') ?? '')
  return [c, (v) => { localStorage.setItem('df-caja', v); setC(v) }]
}

/** Contador local de la caja (ventas | traslados). `usar(n)` lo deja en n después de guardar un documento. */
export function contadorCaja(prefijo: string, tipo: 'ventas' | 'traslados'): { actual: number; usar: (n: number) => void } {
  const k = `df-contador-${prefijo}-${tipo}`
  const actual = Number(localStorage.getItem(k) ?? 0) || 0
  return { actual, usar: (n) => localStorage.setItem(k, String(Math.max(n, Number(localStorage.getItem(k) ?? 0) || 0))) }
}

// ---------- Sesión y rol (dic 2026) ----------

/** Lo que la app sabe de quién usa el celular. En modo local (sin nube) no hay usuarios: todo el que usa es admin. */
export interface Sesion {
  modo: 'local' | 'nube'
  cargando: boolean
  usuario: { id: string; email: string; nombre: string; rol: string | null } | null
  esAdmin: boolean
}

interface ConSesion {
  iniciarSesion(email: string, clave: string): Promise<void>
  cerrarSesion(): Promise<void>
  usuarioActual(): Promise<Sesion['usuario']>
}

/** El SupabaseRepo (directo o dentro de la cola sin señal), o null en modo local. */
export async function repoNube(): Promise<ConSesion | null> {
  const r = (await getRepo()) as Repo & { interno?: unknown }
  const n = (r.interno ?? r) as Partial<ConSesion>
  return typeof n.usuarioActual === 'function' ? (n as ConSesion) : null
}

const CLAVE_SESION = 'df-sesion'
const ESPERA_SESION_MS = 6000
const oyentesSesion = new Set<() => void>()
/** Avisa a todas las pantallas que la sesión cambió (entrar / salir). */
export function sesionCambio() { oyentesSesion.forEach((f) => f()) }

async function leerSesion(): Promise<Sesion> {
  const nube = await repoNube()
  if (!nube) {
    const nombre = localStorage.getItem('df-usuario') ?? ''
    return { modo: 'local', cargando: false, usuario: { id: 'local', email: '', nombre, rol: 'admin' }, esAdmin: true }
  }
  let usuario: Sesion['usuario'] = null
  try {
    if (!navigator.onLine) throw new Error('Sin señal')
    usuario = await Promise.race([
      nube.usuarioActual(),
      new Promise<never>((_, mal) => { setTimeout(() => mal(new Error('Sin respuesta')), ESPERA_SESION_MS) }),
    ])
  } catch {
    // Sin señal (o señal muy mala) no se puede renovar la sesión ni leer el rol: se sigue con quien ya había entrado en
    // este celular, para que la caja pueda vender. La nube igual revisa el permiso cuando suba cada venta.
    usuario = JSON.parse(localStorage.getItem(CLAVE_SESION) ?? 'null') as Sesion['usuario']
  }
  if (usuario?.rol) {
    localStorage.setItem(CLAVE_SESION, JSON.stringify(usuario))
    if (usuario.nombre) localStorage.setItem('df-usuario', usuario.nombre)
  } else localStorage.removeItem(CLAVE_SESION) // salió, o el administrador le quitó el permiso
  return { modo: 'nube', cargando: false, usuario, esAdmin: usuario?.rol === 'admin' }
}

export function useSesion(): Sesion & { recargar: () => void } {
  const [s, setS] = useState<Sesion>({ modo: 'local', cargando: true, usuario: null, esAdmin: false })
  const cargar = useCallback(() => { void leerSesion().then(setS) }, [])
  useEffect(() => {
    cargar()
    oyentesSesion.add(cargar)
    // Si arrancó sin señal, al volver se confirma el rol con la nube.
    window.addEventListener('online', cargar)
    return () => { oyentesSesion.delete(cargar); window.removeEventListener('online', cargar) }
  }, [cargar])
  return { ...s, recargar: cargar }
}
