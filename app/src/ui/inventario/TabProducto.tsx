import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BODEGAS, type StockProducto } from '../../domain/types'
import { num } from '../format'
import type { Datos } from '../hooks'
import { skusParam } from './etiquetas'
import s from './inventario.module.css'

const nombreBodega = (id: string) => BODEGAS.find((b) => b.id === id)?.nombre ?? id

export function TabProducto({ datos, stock }: { datos: Datos; stock: StockProducto[] }) {
  const [ref, setRef] = useState('')
  const [tono, setTono] = useState('')
  const [talla, setTalla] = useState('')
  const [bodega, setBodega] = useState('')
  const [calidad, setCalidad] = useState('')
  const { referencias, tonos } = datos.maestros
  const refPorCod = new Map(referencias.map((r) => [r.cod, r]))
  const nombreTono = (c: string) => tonos.find((t) => t.cod === c)?.nombre ?? c

  const ordenTalla = (r: string, t: string) => {
    const i = refPorCod.get(r)?.tallas.indexOf(t) ?? -1
    return i < 0 ? 99 : i
  }
  const filas = stock
    .filter((x) => (!ref || x.referenciaCod === ref) && (!tono || x.tono === tono) && (!talla || x.talla === talla)
      && (!bodega || x.bodega === bodega) && (!calidad || x.calidad === calidad))
    .sort((a, b) => a.referenciaCod.localeCompare(b.referenciaCod) || ordenTalla(a.referenciaCod, a.talla) - ordenTalla(b.referenciaCod, b.talla)
      || a.tono.localeCompare(b.tono) || a.calidad.localeCompare(b.calidad) || a.bodega.localeCompare(b.bodega))

  const total = filas.reduce((a, x) => a + x.cantidad, 0)
  const primera = filas.filter((x) => x.calidad === 'PRIMERA').reduce((a, x) => a + x.cantidad, 0)
  const porSku = new Map<string, number>()
  for (const x of filas) if (x.cantidad > 0) porSku.set(x.sku, (porSku.get(x.sku) ?? 0) + x.cantidad)

  const refsCon = [...new Set(stock.map((x) => x.referenciaCod))].sort()
  const tonosCon = [...new Set(stock.map((x) => x.tono))].sort()
  const tallasCon = [...new Set(stock.filter((x) => !ref || x.referenciaCod === ref).map((x) => x.talla))]
    .sort((a, b) => (Number(a) || 1000 + ['S', 'M', 'L', 'XL'].indexOf(a)) - (Number(b) || 1000 + ['S', 'M', 'L', 'XL'].indexOf(b)))

  return (
    <>
      <div className={s.filtros}>
        <label>Referencia
          <select value={ref} onChange={(e) => { setRef(e.target.value); setTalla('') }}>
            <option value="">Todas</option>
            {refsCon.map((c) => <option key={c} value={c}>{refPorCod.get(c)?.nombre ?? c}</option>)}
          </select>
        </label>
        <label>Tono
          <select value={tono} onChange={(e) => setTono(e.target.value)}>
            <option value="">Todos</option>
            {tonosCon.map((c) => <option key={c} value={c}>{nombreTono(c)}</option>)}
          </select>
        </label>
        <label>Talla
          <select value={talla} onChange={(e) => setTalla(e.target.value)}>
            <option value="">Todas</option>
            {tallasCon.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Bodega
          <select value={bodega} onChange={(e) => setBodega(e.target.value)}>
            <option value="">Todas</option>
            {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </label>
        <label>Calidad
          <select value={calidad} onChange={(e) => setCalidad(e.target.value)}>
            <option value="">Primera y segunda</option>
            <option value="PRIMERA">Solo primera</option>
            <option value="SEGUNDA">Solo segunda</option>
          </select>
        </label>
      </div>

      <div className={s.resumen}>
        <div className={s.dato}><small>Prendas</small><b>{num(total)}</b></div>
        <div className={s.dato}><small>Primera</small><b>{num(primera)}</b></div>
        <div className={s.dato}><small>Segunda</small><b>{num(total - primera)}</b></div>
        <div className={s.dato}><small>SKUs</small><b>{num(porSku.size)}</b></div>
      </div>

      <div className={s.acciones}>
        {porSku.size > 0 && (
          <Link className="btn primary" to={`/etiquetas?skus=${skusParam(porSku)}`}>
            Imprimir etiquetas de lo filtrado ({num(total)})
          </Link>
        )}
        <Link className="btn" to="/etiquetas">Etiquetas a mano</Link>
      </div>

      {filas.length === 0 ? (
        <p className="panel muted">{stock.length === 0 ? 'Aún no ha entrado producto terminado a bodega.' : 'Nada con esos filtros.'}</p>
      ) : (
        <div className="panel scroll" style={{ padding: 8 }}>
          <table>
            <thead>
              <tr>
                <th>SKU</th><th>Referencia</th><th>Talla</th><th>Tono</th><th>Calidad</th><th>Bodega</th>
                <th className="n">Cant.</th><th>Código de barras</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((x) => (
                <tr key={`${x.sku}|${x.bodega}`}>
                  <td className="codigo" style={{ whiteSpace: 'nowrap' }}>{x.sku}</td>
                  <td>{refPorCod.get(x.referenciaCod)?.nombre ?? x.referenciaCod}</td>
                  <td>{x.talla}</td>
                  <td>{nombreTono(x.tono)}</td>
                  <td>{x.calidad === 'PRIMERA' ? <span className="chip ok">1ra</span> : <span className="chip cu">2da</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{nombreBodega(x.bodega)}</td>
                  <td className={`n ${x.cantidad < 0 ? s.rojo : ''}`}><b>{num(x.cantidad)}</b></td>
                  <td style={{ fontFamily: 'monospace' }}>{x.codigoBarras ?? <span className="muted">sin código</span>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th colSpan={6}>Total</th><th className="n">{num(total)}</th><th></th></tr></tfoot>
          </table>
        </div>
      )}
    </>
  )
}
