/* ERP DF Jeans — service worker (v4): la app abre sin internet (en el Madrugón la señal va y viene).
 *
 * - Guarda al instalar: '/', '/index.html' y los íconos. Si el build trae el manifiesto de Vite
 *   (vite.config: build.manifest = true → /.vite/manifest.json), guarda TAMBIÉN todos los archivos de la app, así
 *   abre sin señal hasta una pantalla que nunca se había abierto.
 * - /assets/* (archivos de Vite con hash en el nombre: nunca cambian): primero la copia, si no hay, la red.
 * - Navegación (abrir la app o una ruta): primero la red (con espera corta); sin señal, el index.html guardado.
 * - NUNCA guarda llamadas a Supabase (otro origen) ni nada que no sea GET: los datos los maneja data/offline.ts.
 * - Al cambiar VERSION se borran las copias viejas.
 */
const VERSION = 'v4.4'
const CACHE = `df-erp-${VERSION}`
const BASICOS = [
  '/', '/index.html', '/favicon.svg', '/icons.svg', '/manifest.webmanifest',
  '/iconos/icono-192.png', '/iconos/icono-512.png', '/iconos/icono-maskable-192.png', '/iconos/icono-maskable-512.png',
  '/iconos/apple-touch-icon.png',
]
/** Con señal débil fetch se queda colgado: después de esto se abre la copia. */
const ESPERA_NAVEGACION_MS = 4000

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    // Uno por uno: si un ícono falta, lo demás igual se guarda.
    await Promise.all(BASICOS.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)))
    await guardarArchivosDelManifiesto(cache)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    const nombres = await caches.keys()
    await Promise.all(nombres.filter((n) => n.startsWith('df-erp-') && n !== CACHE).map((n) => caches.delete(n)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (evento) => {
  const req = evento.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Supabase y cualquier otro origen: directo a la red, sin copia.
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/sw.js') return

  if (req.mode === 'navigate') {
    evento.respondWith(navegacion(req))
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    evento.respondWith(primeroLaCopia(req))
    return
  }
  // Íconos y demás archivos públicos: red, y si no hay señal, la copia.
  evento.respondWith(primeroLaRed(req))
})

/** Abre la app: red con espera corta; si falla o tarda, el index.html guardado. */
async function navegacion(req) {
  const cache = await caches.open(CACHE)
  try {
    const resp = await conEspera(fetch(req), ESPERA_NAVEGACION_MS)
    if (resp.ok) {
      // Toda ruta de la app es el mismo index.html (la app de una sola página).
      await cache.put('/index.html', resp.clone())
      return resp
    }
    return (await cache.match('/index.html')) || resp
  } catch {
    return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error()
  }
}

async function primeroLaCopia(req) {
  const cache = await caches.open(CACHE)
  const guardada = await cache.match(req)
  if (guardada) return guardada
  const resp = await fetch(req)
  if (resp.ok) await cache.put(req, resp.clone())
  return resp
}

async function primeroLaRed(req) {
  const cache = await caches.open(CACHE)
  try {
    const resp = await fetch(req)
    if (resp.ok) await cache.put(req, resp.clone())
    return resp
  } catch {
    return (await cache.match(req)) || Response.error()
  }
}

function conEspera(promesa, ms) {
  return new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error('sin respuesta')), ms)
    promesa.then((r) => { clearTimeout(t); ok(r) }, (e) => { clearTimeout(t); mal(e) })
  })
}

/** Si existe /.vite/manifest.json (build.manifest = true), guarda todos los JS y CSS de la app. */
async function guardarArchivosDelManifiesto(cache) {
  try {
    const resp = await fetch('/.vite/manifest.json', { cache: 'no-store' })
    if (!resp.ok) return
    const manifiesto = await resp.json()
    const archivos = new Set()
    for (const entrada of Object.values(manifiesto)) {
      if (entrada.file) archivos.add('/' + entrada.file)
      for (const css of entrada.css || []) archivos.add('/' + css)
      for (const otro of entrada.assets || []) archivos.add('/' + otro)
    }
    await Promise.all([...archivos].map((url) => cache.add(url).catch(() => undefined)))
  } catch {
    /* sin manifiesto: las pantallas se guardan a medida que se abren con señal */
  }
}
