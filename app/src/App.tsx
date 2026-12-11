import { lazy, Suspense } from 'react'
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import Pendiente from './ui/pages/Pendiente'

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
 */
const p = (f: () => Promise<{ default: React.ComponentType }>) => lazy(f)
const paginas = import.meta.glob('./ui/pages/*.tsx')
const pagina = (nombre: string, titulo: string) => {
  const f = paginas[`./ui/pages/${nombre}.tsx`] as undefined | (() => Promise<{ default: React.ComponentType }>)
  const C = f ? p(f) : () => <Pendiente titulo={titulo} />
  return <C />
}

const MENU: [string, string][] = [
  ['/', 'Tablero'], ['/cortes', 'Cortes'], ['/satelites', 'Satélites'], ['/reportes', 'Reportes'],
  ['/inventario', 'Inventario'], ['/etiquetas', 'Etiquetas'], ['/pagos', 'Pagos'], ['/referencias', 'Referencias'],
  ['/maestros', 'Maestros'],
]

export default function App() {
  return (
    <BrowserRouter>
      <div className="app">
        <header className="top">
          <div className="brand">DF<small>Producción</small></div>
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
              <Route path="*" element={<Pendiente titulo="No encontrado" />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </BrowserRouter>
  )
}
