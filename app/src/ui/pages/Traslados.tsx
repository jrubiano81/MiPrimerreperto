import { Link, useSearchParams } from 'react-router-dom'
import type { StockProducto, Traslado } from '../../domain/types'
import { fecha, nombreBodega, num } from '../format'
import { useCajaLocal, useDatos, type Datos } from '../hooks'
import { skusParam } from '../inventario/etiquetas'
import { NuevoTrasladoForm } from '../inventario/NuevoTraslado'
import { RecibirTraslado } from '../inventario/RecibirTraslado'
import { calcularStock, compararRecepcion, linkWhatsappTexto, nombrePrenda, textoRemisionTraslado, totalPrendas } from '../inventario/stock'
import { intentar } from '../inventario/util'
import s from '../inventario/inventario.module.css'

export default function Traslados() {
  const { datos, error } = useDatos()
  const [prefijo] = useCajaLocal()
  const [params, setParams] = useSearchParams()
  if (error) return <section className="page"><h1>Traslados</h1><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><h1>Traslados</h1><p className="muted">Cargando…</p></section>

  const [stock, errStock] = intentar<StockProducto[]>(() => calcularStock(datos), [])
  const caja = datos.maestros.cajas?.find((c) => c.prefijo === prefijo)
  const ir = (p: Record<string, string>) => setParams(p)
  const ver = params.get('ver'), recibir = params.get('recibir'), nuevo = params.get('nuevo')
  const porId = (id: string | null) => datos.traslados.find((t) => t.id === id)

  if (nuevo && caja) {
    return (
      <section className="page">
        <NuevoTrasladoForm datos={datos} caja={caja} stock={stock} onListo={(t) => ir({ ver: t.id })} onCancelar={() => ir({})} />
      </section>
    )
  }
  const tRecibir = porId(recibir)
  if (tRecibir && tRecibir.estado === 'EN_CAMINO') {
    return (
      <section className="page">
        <RecibirTraslado datos={datos} traslado={tRecibir} stock={stock} onListo={(t) => ir({ ver: t.id })} onCancelar={() => ir({})} />
      </section>
    )
  }
  const tVer = porId(ver)
  if (tVer) {
    return (
      <section className="page">
        <button type="button" className="btn" onClick={() => ir({})} style={{ marginBottom: 12 }}>← Traslados</button>
        <DetalleTraslado datos={datos} t={tVer} sitio={caja?.bodega} onRecibir={() => ir({ recibir: tVer.id })} />
      </section>
    )
  }

  const enCamino = datos.traslados.filter((t) => t.estado === 'EN_CAMINO').sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
  const paraMi = enCamino.filter((t) => caja && t.destino === caja.bodega)
  const otros = enCamino.filter((t) => !paraMi.includes(t))
  const recibidos = datos.traslados.filter((t) => t.estado === 'RECIBIDO')
    .sort((a, b) => (b.recibidoEn ?? b.creadoEn).localeCompare(a.recibidoEn ?? a.creadoEn)).slice(0, 40)

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1 style={{ margin: 0 }}>Traslados</h1>
        <Link className="btn" to="/inventario">Inventario</Link>
      </div>
      {errStock && <p className={s.aviso}>El stock por sitio aún no se puede calcular ({errStock}).</p>}

      {caja ? (
        <div className="panel">
          <p style={{ margin: '0 0 8px' }}>Este celular es la caja <b>{caja.prefijo}</b> · {nombreBodega(caja.bodega)}</p>
          <button type="button" className="btn primary" style={{ width: '100%', minHeight: 56, fontSize: 18 }} onClick={() => ir({ nuevo: '1' })}>
            Nuevo traslado desde {nombreBodega(caja.bodega)}
          </button>
        </div>
      ) : (
        <div className="panel">
          <p style={{ marginTop: 0 }}>
            {prefijo ? <>La caja <b>{prefijo}</b> de este celular no aparece en el sistema.</> : 'Este celular todavía no tiene caja.'}
            {' '}Para mandar mercancía, primero escoge la caja (así se sabe de qué sitio sale).
          </p>
          <Link className="btn primary" to="/caja" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Escoger caja</Link>
        </div>
      )}

      {paraMi.length > 0 && (
        <>
          <h2 className={s.formTitulo}>Por recibir en {nombreBodega(caja?.bodega)}</h2>
          {paraMi.map((t) => <TarjetaTraslado key={t.id} t={t} onClick={() => ir({ ver: t.id })} destacar />)}
        </>
      )}
      <h2 className={s.formTitulo}>En camino</h2>
      {otros.length === 0 && paraMi.length === 0 && <p className="muted">No hay traslados en camino.</p>}
      {otros.map((t) => <TarjetaTraslado key={t.id} t={t} onClick={() => ir({ ver: t.id })} />)}

      <h2 className={s.formTitulo} style={{ marginTop: 16 }}>Recibidos</h2>
      {recibidos.length === 0 && <p className="muted">Todavía no se ha recibido ningún traslado.</p>}
      {recibidos.map((t) => <TarjetaTraslado key={t.id} t={t} onClick={() => ir({ ver: t.id })} />)}
    </section>
  )
}

function faltantes(t: Traslado): number {
  if (!t.recibido) return 0
  return compararRecepcion(t.lineas, t.recibido).reduce((a, f) => a + Math.max(0, f.enviado - f.llego), 0)
}

function TarjetaTraslado({ t, onClick, destacar }: { t: Traslado; onClick: () => void; destacar?: boolean }) {
  const falta = faltantes(t)
  return (
    <button type="button" className={`${s.tarjeta} ${destacar ? s.abierta : ''}`} onClick={onClick}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span className="codigo">{t.codigo}</span>
        {t.estado === 'EN_CAMINO'
          ? <span className="chip cu">En camino</span>
          : falta > 0 ? <span className="chip bad">Faltaron {num(falta)}</span> : <span className="chip ok">Recibido</span>}
      </div>
      <div><b>{num(totalPrendas(t.lineas))} prendas</b> · {nombreBodega(t.origen)} → {nombreBodega(t.destino)}</div>
      <div className={s.peq}>{fecha(t.fecha)} · envió {t.enviadoPor}{t.recibidoPor ? ` · recibió ${t.recibidoPor}` : ''}</div>
    </button>
  )
}

function DetalleTraslado({ datos, t, sitio, onRecibir }: { datos: Datos; t: Traslado; sitio?: string; onRecibir: () => void }) {
  const texto = textoRemisionTraslado(t, datos.maestros)
  const filas = t.recibido ? compararRecepcion(t.lineas, t.recibido) : null
  const etiquetas = new Map(t.lineas.map((l) => [l.sku, l.cantidad]))
  const falta = faltantes(t)
  return (
    <div>
      <h1 style={{ marginTop: 0 }}>Traslado <span className="codigo">{t.codigo}</span></h1>
      <p style={{ marginTop: 0 }}>
        {t.estado === 'EN_CAMINO' ? <span className="chip cu">En camino</span> : <span className="chip ok">Recibido</span>}{' '}
        {fecha(t.fecha)} · <b>{nombreBodega(t.origen)} → {nombreBodega(t.destino)}</b>
      </p>
      <p className="muted" style={{ marginTop: 0 }}>
        Envió {t.enviadoPor}{t.recibidoPor ? ` · recibió ${t.recibidoPor} el ${fecha(t.recibidoEn)}` : ''}
        {t.observaciones ? ` · Nota: ${t.observaciones}` : ''}
      </p>

      <div className={s.botones} style={{ marginBottom: 12 }}>
        {t.estado === 'EN_CAMINO' && (
          <button type="button" className={`btn ${sitio === t.destino ? 'primary' : ''}`} style={{ minHeight: 56, fontSize: 18 }} onClick={onRecibir}>
            Recibir en {nombreBodega(t.destino)}
          </button>
        )}
        <a className="btn" href={linkWhatsappTexto(texto)} target="_blank" rel="noreferrer">Mandar remisión por WhatsApp</a>
        <Link className="btn" to={`/etiquetas?skus=${skusParam(etiquetas)}`}>Etiquetas de este traslado</Link>
      </div>

      {falta > 0 && <p className="err">No llegaron {num(falta)} prendas (quedan como diferencia del traslado).</p>}

      <div className="panel scroll" style={{ padding: 8 }}>
        <table className={s.tabla}>
          <thead><tr><th>Prenda</th><th className="n">Envió</th>{filas && <th className="n">Llegó</th>}</tr></thead>
          <tbody>
            {(filas ?? t.lineas.map((l) => ({ ...l, enviado: l.cantidad, llego: l.cantidad, estado: 'COMPLETO' as const }))).map((f) => (
              <tr key={f.sku} className={filas && f.estado !== 'COMPLETO' ? s.rojoFila : ''}>
                <td className="envuelve"><b>{nombrePrenda(f, datos.maestros)}</b><div className={`codigo ${s.peq}`}>{f.sku}</div></td>
                <td className="n">{num(f.enviado)}</td>
                {filas && <td className="n"><b>{num(f.llego)}</b></td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>Total</th><th className="n">{num(totalPrendas(t.lineas))}</th>
              {t.recibido && <th className="n">{num(totalPrendas(t.recibido))}</th>}
            </tr>
          </tfoot>
        </table>
      </div>
      <details>
        <summary className="muted" style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>Ver texto de la remisión</summary>
        <pre style={{ whiteSpace: 'pre-wrap', background: 'var(--zero)', padding: 10, borderRadius: 6 }}>{texto}</pre>
      </details>
    </div>
  )
}
