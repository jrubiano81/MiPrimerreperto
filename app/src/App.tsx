import { lazy, Suspense } from 'react'
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import Pendiente from './ui/pages/Pendiente'
import EstadoSync from './ui/components/EstadoSync'
import Entrar, { UsuarioEncabezado } from './ui/components/Entrar'
import { useSesion } from './ui/hooks'

/*
 * Rutas y dueños (cada agente solo edita SUS páginas; este archivo lo edita el director):
 *  /                      Tablero de producción          → ui/pages/Tablero.tsx        (reportes)
 *  /cortes                Lista de órdenes de corte      → ui/pages/Cortes.tsx         (cortes)
 *  /cortes/nueva          Nueva orden de corte           → ui/pages/NuevaOrden.tsx     (cortes)
 *  /cortes/:id/imprimir   Orden impresa + rótulo de lote → ui/pages/ImprimirOrden.tsx  (cortes)
 *  /lotes/:id             Detalle y seguimiento del lote → ui/pages/Lote.tsx           (flujo)
 *  /lotes/:id/registrar/:paso  Formularios de movimiento → ui/pages/Registrar.tsx      (flujo)
 *  /satelites             Tablero de satélites           → ui/pages/Satelites.tsx      (reportes)
 *  /reportes              Cortes por satélite, tintorería→ ui/pages/Reportes.tsx       (reportes)
 *  /pagos                 Liquidación a terceros         → ui/pages/Pagos.tsx          (reportes)
 *  /maestros              Satélites, tintorerías, tonos… → ui/pages/Maestros.tsx       (cortes)
 *  /referencias           Referencias + ficha técnica    → ui/pages/Referencias.tsx    (cortes)
 *  /inventario            Telas, insumos, producto term. → ui/pages/Inventario.tsx     (inventario)
 *  /etiquetas             Etiquetas con código de barras→ ui/pages/Etiquetas.tsx      (inventario)
 *                         (?ingreso=<id> | ?lote=<id> | ?rollos=<id,id> | ?skus=SKU:cantidad,SKU:cantidad)
 *  — Punto de venta (v4) —
 *  /vender                Caja: escanear, precio mayor/detal, pagos, recibo → ui/pages/Vender.tsx  (pos)
 *                         (?cambio=<ventaId> abre un cambio/devolución de esa venta)
 *  /ventas                Ventas del día/rango, detalle, anular, cambios  → ui/pages/Ventas.tsx   (pos)
 *  /clientes              Clientes, crédito, cartera y abonos            → ui/pages/Clientes.tsx  (pos)
 *  /caja                  Escoger caja del celular, base, gastos, cierre → ui/pages/Caja.tsx      (pos)
 *  /traslados             Bodega ↔ puestos con escaneo, recibir          → ui/pages/Traslados.tsx (inventario)
 *  /conteo                Conteo físico con el celular / inventario inicial → ui/pages/Conteo.tsx (inventario)
 */
const p = (f: () => Promise<{ default: React.ComponentType }>) => lazy(f)
const paginas = import.meta.glob('./ui/pages/*.tsx')
// Cada pantalla se crea UNA vez: si se creara en cada dibujo, al cambiar la sesión se perdería lo escrito (el carrito).
const creadas = new Map<string, React.ComponentType>()
const pagina = (nombre: string, titulo: string) => {
  const ya = creadas.get(nombre)
  if (ya) {
    const Ya = ya
    return <Ya />
  }
  const f = paginas[`./ui/pages/${nombre}.tsx`] as undefined | (() => Promise<{ default: React.ComponentType }>)
  const C = f ? p(f) : () => <Pendiente titulo={titulo} />
  creadas.set(nombre, C)
  return <C />
}

const MENU: [string, string][] = [
  ['/vender', 'Vender'], ['/ventas', 'Ventas'], ['/clientes', 'Clientes'], ['/caja', 'Caja'],
  ['/', 'Tablero'], ['/cortes', 'Cortes'], ['/satelites', 'Satélites'], ['/reportes', 'Reportes'],
  ['/inventario', 'Inventario'], ['/etiquetas', 'Etiquetas'], ['/traslados', 'Traslados'], ['/conteo', 'Conteo'], ['/pagos', 'Pagos'], ['/referencias', 'Referencias'],
  ['/maestros', 'Maestros'],
]

export default function App() {
  const sesion = useSesion()
  // En la nube hay que entrar con usuario (y tener rol). En modo local no hay usuarios.
  if (sesion.cargando) return <p className="muted" style={{ padding: 16 }}>Cargando…</p>
  if (sesion.modo === 'nube' && !sesion.usuario?.rol) return <Entrar sesion={sesion} />
  return (
    <BrowserRouter>
      <div className="app">
        <header className="top">
          <div className="brand">DF<small>ERP</small></div>
          <EstadoSync />
          <UsuarioEncabezado sesion={sesion} />
          <nav>{MENU.map(([to, t]) => <NavLink key={to} to={to} end={to === '/'}>{t}</NavLink>)}</nav>
        </header>
        <main>
          <Suspense fallback={<p className="muted">Cargando…</p>}>
            <Routes>
              <Route path="/" element={pagina('Tablero', 'Tablero')} />
              <Route path="/cortes" element={pagina('Cortes', 'Órdenes de corte')} />
              <Route path="/cortes/nueva" element={pagina('NuevaOrden', 'Nueva orden de corte')} />
              <Route path="/cortes/:id/imprimir" element={pagina('ImprimirOrden', 'Imprimir orden')} />
              <Route path="/lotes/:id" element={pagina('Lote', 'Lote')} />
              <Route path="/lotes/:id/registrar/:paso" element={pagina('Registrar', 'Registrar movimiento')} />
              <Route path="/satelites" element={pagina('Satelites', 'Satélites')} />
              <Route path="/reportes" element={pagina('Reportes', 'Reportes')} />
              <Route path="/pagos" element={pagina('Pagos', 'Pagos a terceros')} />
              <Route path="/maestros" element={pagina('Maestros', 'Maestros')} />
              <Route path="/referencias" element={pagina('Referencias', 'Referencias')} />
              <Route path="/inventario" element={pagina('Inventario', 'Inventario')} />
              <Route path="/etiquetas" element={pagina('Etiquetas', 'Etiquetas')} />
              <Route path="/vender" element={pagina('Vender', 'Vender')} />
              <Route path="/ventas" element={pagina('Ventas', 'Ventas')} />
              <Route path="/clientes" element={pagina('Clientes', 'Clientes y cartera')} />
              <Route path="/caja" element={pagina('Caja', 'Caja')} />
              <Route path="/traslados" element={pagina('Traslados', 'Traslados')} />
              <Route path="/conteo" element={pagina('Conteo', 'Conteo físico')} />
              <Route path="*" element={<Pendiente titulo="No encontrado" />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </BrowserRouter>
  )
}
