import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BODEGAS, type StockProducto } from '../../domain/types'
import { fecha, nombreBodega, num } from '../format'
import type { Datos } from '../hooks'
import { skusParam } from './etiquetas'
import { enTransito } from '../../domain/inventario'
import { kardexSku, totalesPorSitio } from './stock'
import s from './inventario.module.css'

export function TabProducto({ datos, stock }: { datos: Datos; stock: StockProducto[] }) {
  const [ref, setRef] = useState('')
  const [tono, setTono] = useState('')
  const [talla, setTalla] = useState('')
  const [bodega, setBodega] = useState('')
  const [calidad, setCalidad] = useState('')
  const [abierta, setAbierta] = useState('')
  const { referencias, tonos } = datos.maestros
  const refPorCod = new Map(referencias.map((r) => [r.cod, r]))
  const nombreTono = (c: string) => (c ? tonos.find((t) => t.cod === c)?.nombre ?? c : 'Sin tono')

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

  // Totales por sitio con los filtros de prenda (sin el de sitio) para comparar sitios.
  const sinSitio = stock.filter((x) => (!ref || x.referenciaCod === ref) && (!tono || x.tono === tono) && (!talla || x.talla === talla)
    && (!calidad || x.calidad === calidad))
  const porSitio = totalesPorSitio(sinSitio)
  const camino = enTransito(datos.traslados)
  const prendasCamino = camino.reduce((a, t) => a + t.prendas, 0)

  const refsCon = [...new Set(stock.map((x) => x.referenciaCod))].sort()
  const tonosCon = [...new Set(stock.map((x) => x.tono))].sort()
  const tallasCon = [...new Set(stock.filter((x) => !ref || x.referenciaCod === ref).map((x) => x.talla))]
    .sort((a, b) => (Number(a) || 1000 + ['S', 'M', 'L', 'XL'].indexOf(a)) - (Number(b) || 1000 + ['S', 'M', 'L', 'XL'].indexOf(b)))

  return (
    <>
      <div className={s.filtros}>
        <label>Sitio
          <select value={bodega} onChange={(e) => setBodega(e.target.value)}>
            <option value="">Todos</option>
            {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </label>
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
        <label>Calidad
          <select value={calidad} onChange={(e) => setCalidad(e.target.value)}>
            <option value="">Primera y segunda</option>
            <option value="PRIMERA">Solo primera</option>
            <option value="SEGUNDA">Solo segunda</option>
          </select>
        </label>
      </div>

      <div className={s.resumen}>
        {BODEGAS.map((b) => {
          const t = porSitio.get(b.id) ?? { primera: 0, segunda: 0 }
          return (
            <button
              key={b.id} type="button" className={`${s.dato} ${bodega === b.id ? s.sel : ''}`}
              style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => setBodega(bodega === b.id ? '' : b.id)}
            >
              <small style={{ color: 'inherit' }}>{b.nombre}</small>
              <b>{num(t.primera + t.segunda)}</b>
              {t.segunda !== 0 && <small style={{ color: 'inherit' }}>{num(t.segunda)} de segunda</small>}
            </button>
          )
        })}
        <Link to="/traslados" className={s.dato} style={{ textDecoration: 'none', color: 'inherit' }}>
          <small>En camino</small><b>{num(prendasCamino)}</b>
          {camino.length > 0 && <small>{num(camino.length)} traslado{camino.length === 1 ? '' : 's'}</small>}
        </Link>
      </div>

      {camino.length > 0 && (
        <div className="panel" style={{ padding: 10 }}>
          <b>En camino</b>
          {camino.map((t) => (
            <div key={t.trasladoId} className={s.peq} style={{ color: 'var(--ink)' }}>
              <span className="codigo">{t.codigo}</span> · {num(t.prendas)} prendas de {nombreBodega(t.origen)} a {nombreBodega(t.destino)}
            </div>
          ))}
        </div>
      )}

      <div className={s.resumen}>
        <div className={s.dato}><small>Prendas (filtro)</small><b>{num(total)}</b></div>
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

      {abierta && (() => {
        const [skuAb, bodAb] = abierta.split('|')
        return (
          <div className={s.confirmar} role="dialog" aria-modal="true" onClick={() => setAbierta('')}>
            <div className={s.confirmarCaja} onClick={(e) => e.stopPropagation()}>
              <KardexSku datos={datos} sku={skuAb} bodega={bodAb} />
              <button type="button" className="btn" onClick={() => setAbierta('')}>Cerrar</button>
            </div>
          </div>
        )
      })()}

      {filas.length === 0 ? (
        <p className="panel muted">{stock.length === 0 ? 'Aún no hay producto terminado.' : 'Nada con esos filtros.'}</p>
      ) : (
        <div className="panel scroll" style={{ padding: 8 }}>
          <p className={s.peq} style={{ margin: '0 0 6px' }}>Toca una fila para ver sus movimientos.</p>
          <table className={s.tabla}>
            <thead>
              <tr>
                <th>Prenda</th><th className="n">Cant.</th><th>Calidad</th><th>Sitio</th><th>Código de barras</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((x) => {
                const k = `${x.sku}|${x.bodega}`
                const ab = abierta === k
                return (
                    <tr key={k} className={s.filaClic} onClick={() => setAbierta(ab ? '' : k)} aria-expanded={ab}>
                      <td className="envuelve">
                        <b>{refPorCod.get(x.referenciaCod)?.nombre ?? x.referenciaCod} T{x.talla}</b> · {nombreTono(x.tono)}
                        <div className={`codigo ${s.peq}`}>{x.sku}</div>
                      </td>
                      <td className={`n ${x.cantidad < 0 ? s.rojo : ''}`}><b>{num(x.cantidad)}</b></td>
                      <td>{x.calidad === 'PRIMERA' ? <span className="chip ok">1ra</span> : <span className="chip cu">2da</span>}</td>
                      <td>{nombreBodega(x.bodega)}</td>
                      <td style={{ fontFamily: 'monospace' }}>{x.codigoBarras ?? <span className="muted">sin código</span>}</td>
                    </tr>
                )
              })}
            </tbody>
            <tfoot><tr><th>Total</th><th className="n">{num(total)}</th><th colSpan={3}></th></tr></tfoot>
          </table>
        </div>
      )}
    </>
  )
}

function KardexSku({ datos, sku, bodega }: { datos: Datos; sku: string; bodega: string }) {
  const filas = kardexSku(sku, datos, bodega)
  const saldos = filas.reduce<number[]>((a, f) => [...a, (a.at(-1) ?? 0) + f.cantidad], [])
  const saldo = saldos.at(-1) ?? 0
  if (filas.length === 0) return <p className="muted" style={{ margin: 0 }}>Sin movimientos de {sku} en {nombreBodega(bodega)}.</p>
  return (
    <div>
      <b>Movimientos de <span className="codigo">{sku}</span></b>
      <div className={s.peq}>{nombreBodega(bodega)}</div>
      <div className="scroll">
      <table className={s.tabla} style={{ marginTop: 4 }}>
        <thead><tr><th>Fecha</th><th>Movimiento</th><th>Documento</th><th className="n">Cant.</th><th className="n">Saldo</th></tr></thead>
        <tbody>
          {filas.map((f, i) => {
            return (
              <tr key={i}>
                <td>{fecha(f.fecha)}</td>
                <td className="envuelve">{f.concepto}</td>
                <td>{f.documento}</td>
                <td className={`n ${f.cantidad < 0 ? s.rojo : ''}`}>{f.cantidad > 0 ? '+' : ''}{num(f.cantidad)}</td>
                <td className="n"><b>{num(saldos[i])}</b></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
      <p className={s.peq} style={{ margin: '6px 0 0' }}>Saldo hoy: <b>{num(saldo)}</b></p>
    </div>
  )
}
