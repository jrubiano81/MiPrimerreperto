import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import type { OrdenCorte, Proceso } from '../../domain/types'
import { useDatos } from '../hooks'
import { fecha, NOMBRE_PROCESO, num } from '../format'
import { decimal, totalDe } from '../cortes/util'
import { infoTelas } from '../cortes/materiales'
import s from '../cortes/cortes.module.css'

/** Dirección del lote en la app (lo que abre el QR del rótulo). */
function urlLote(id: string): string {
  return new URL(`lotes/${id}`, window.location.origin + import.meta.env.BASE_URL).toString()
}

function useQr(texto: string | null): string | null {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!texto) return
    let vivo = true
    // SVG: no necesita canvas y queda nítido al imprimir.
    QRCode.toString(texto, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      .then((svg) => { if (vivo) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`) })
      .catch(() => { if (vivo) setSrc(null) })
    return () => { vivo = false }
  }, [texto])
  return src
}

function Campo({ t, v }: { t: string; v: ReactNode }) {
  return <div className={s.campo}><span>{t}</span><b>{v || ' '}</b></div>
}

/** Tabla de la curva: piezas por talla. */
function TablaCurva({ orden, tallas }: { orden: OrdenCorte; tallas: string[] }) {
  const q = (t: string) => orden.curva[t] ?? 0
  return (
    <table className={s.hojaTabla}>
      <thead>
        <tr><th>Talla</th>{tallas.map((t) => <th key={t}>{t}</th>)}<th>Total</th></tr>
      </thead>
      <tbody>
        <tr>
          <td>Piezas</td>
          {tallas.map((t) => <td key={t}><b>{q(t) || ''}</b></td>)}
          <td><b>{num(totalDe(orden.curva))}</b></td>
        </tr>
      </tbody>
    </table>
  )
}

export default function ImprimirOrden() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { datos, error } = useDatos()
  const orden = datos?.ordenes.find((o) => o.id === id) ?? null
  const qr = useQr(orden ? urlLote(orden.id) : null)

  if (error) return <section className="page"><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><p className="muted">Cargando…</p></section>
  if (!orden) {
    return (
      <section className="page">
        <h1>Orden no encontrada</h1>
        <p><Link to="/cortes">Volver a órdenes de corte</Link></p>
      </section>
    )
  }

  const { maestros } = datos
  const ref = maestros.referencias.find((r) => r.cod === orden.referenciaCod)
  const sat = maestros.terceros.find((t) => t.id === orden.sateliteId)
  const tela = maestros.telas.find((t) => t.id === orden.telaId)
  const nombreTercero = (tid?: string) => maestros.terceros.find((t) => t.id === tid)?.nombre ?? ''
  const tallas = ref?.tallas ?? Object.keys(orden.curva)
  const total = totalDe(orden.curva)
  const anchoReal = orden.telaId ? infoTelas(datos).get(orden.telaId)?.anchoPromedioM : undefined
  const nombreInsumo = (id: string) => maestros.insumos.find((i) => i.id === id)?.nombre ?? id
  const unidadInsumo = (id: string) => maestros.insumos.find((i) => i.id === id)?.unidad ?? 'und'
  const requeridos = orden.insumosRequeridos ?? []
  const conCorte = requeridos.filter((x) => x.seEntregaEn === 'CONFECCION')
  const despues = requeridos.filter((x) => x.seEntregaEn !== 'CONFECCION')
  const rollosUsados = (orden.consumoTela ?? []).map((c) => ({ c, r: datos.rollos.find((x) => x.id === c.rolloId) }))
  const reemplazaA = orden.reemplazaAId ? datos.ordenes.find((o) => o.id === orden.reemplazaAId) : undefined
  const reemplazo = orden.anulada?.reemplazadaPorId ? datos.ordenes.find((o) => o.id === orden.anulada?.reemplazadaPorId) : undefined

  const rotulo = (
    <div className={s.rotulo}>
      <div>
        <div className={s.rotuloCodigo}>{orden.codigoSatelite}</div>
        <div><b>{ref?.nombre ?? orden.referenciaCod}</b> ({orden.referenciaCod})</div>
        <div>{sat?.nombre}</div>
        <div>Total: <b>{num(total)}</b> · N.º {orden.numero} · {fecha(orden.fechaCorte ?? orden.fecha)}</div>
      </div>
      {qr ? <img src={qr} alt={`QR del lote ${orden.codigoSatelite}`} /> : <div style={{ width: 120 }} />}
      <TablaCurva orden={orden} tallas={tallas} />
    </div>
  )

  return (
    <section className="page">
      <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button type="button" className={`btn primary ${s.btnGrande}`} onClick={() => window.print()}>Imprimir</button>
        <button type="button" className={`btn ${s.btnGrande}`} onClick={() => navigate(-1)}>Volver</button>
        <Link className={`btn ${s.btnGrande}`} to={`/lotes/${orden.id}`}>Ver el lote</Link>
        <Link className={`btn ${s.btnGrande}`} to="/cortes">Órdenes de corte</Link>
      </div>

      <div className={s.hoja}>
        {orden.anulada && (
          <div className={s.anuladaSello}>
            ANULADA · {orden.anulada.motivo}{reemplazo ? ` · reemplazada por ${reemplazo.codigoSatelite}` : ''}
          </div>
        )}
        <div className={s.hojaTitulo}>
          <div>
            <h1>DF · ORDEN DE PRODUCCIÓN · CORTE</h1>
            <div>N.º <b>{orden.numero}</b> · Fecha {fecha(orden.fecha)}</div>
            <div>Satélite: <b>{sat?.nombre ?? '—'}</b></div>
            {reemplazaA && <div>Reemplaza a la orden {reemplazaA.codigoSatelite} (anulada)</div>}
          </div>
          <div className={s.codigoHoja}>{orden.codigoSatelite}</div>
        </div>

        <div className={s.campos}>
          <Campo t="Colección" v={orden.coleccion} />
          <Campo t="Mercado" v={orden.mercado} />
          <Campo t="Ref" v={`${orden.referenciaCod} · ${ref?.nombre ?? ''}`} />
          <Campo t="Cantidad total" v={num(total)} />
          <Campo t="Descripción" v={orden.descripcion} />
          <Campo t="Fecha de corte" v={fecha(orden.fechaCorte)} />
        </div>

        <div className={s.seccion}>Curva por talla</div>
        <TablaCurva orden={orden} tallas={tallas} />

        <div className={s.seccion}>Tela y trazo</div>
        <div className={s.campos}>
          <Campo t="Tela" v={tela ? `${tela.nombre}${tela.color ? ` · ${tela.color}` : ''}` : ''} />
          <Campo t="Ancho promedio rollos" v={anchoReal ? `${decimal(anchoReal)} m` : ''} />
          <Campo t="Ancho trazo" v={orden.trazo.anchoM !== undefined ? `${decimal(orden.trazo.anchoM)} m` : ''} />
          <Campo t="Largo" v={orden.trazo.largoM !== undefined ? `${decimal(orden.trazo.largoM)} m` : ''} />
          <Campo t="Tendido (capas)" v={orden.trazo.capas} />
          <Campo t="Piezas trazadas" v={orden.trazo.piezasTrazadas} />
          <Campo t="Balaca" v={orden.trazo.balaca ? 'Sí' : 'No'} />
          <Campo t="Fecha de trazo" v={fecha(orden.trazo.fechaTrazo)} />
          <Campo t="Tela usada" v={orden.telaUsada !== undefined ? `${decimal(orden.telaUsada)} ${orden.unidadTela}` : ''} />
        </div>

        {rollosUsados.length > 0 && (
          <>
            <div className={s.seccion}>Rollos usados</div>
            <table className={s.hojaTabla}>
              <thead><tr><th>Rollo</th><th>Partida</th><th>Ancho</th><th>Metros</th></tr></thead>
              <tbody>
                {rollosUsados.map(({ c, r }) => (
                  <tr key={c.rolloId}>
                    <td><b>{r?.codigo ?? '—'}</b></td>
                    <td>{r?.partida ?? ''}</td>
                    <td>{r ? `${decimal(r.anchoM)} m` : ''}</td>
                    <td>{decimal(c.metros)} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <div className={s.seccion}>Insumos que se entregan al satélite con el corte (ENT)</div>
        {conCorte.length ? (
          <table className={s.hojaTabla}>
            <thead><tr><th>Insumo</th><th>Cantidad</th><th>Entregado</th></tr></thead>
            <tbody>
              {conCorte.map((x) => (
                <tr key={x.insumoId}>
                  <td>{nombreInsumo(x.insumoId)}</td>
                  <td><b>{num(x.cantidad)}</b> {unidadInsumo(x.insumoId)}</td>
                  <td style={{ minWidth: 90 }}></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className={s.campo}>La referencia no tiene ficha técnica: anota a mano lo que se entrega.</div>
        )}
        {despues.length > 0 && (
          <p style={{ fontSize: 12, margin: '0 0 10px' }}>
            Después (no van con el corte):{' '}
            {despues.map((x) => `${nombreInsumo(x.insumoId)} ${num(x.cantidad)} → ${NOMBRE_PROCESO[x.seEntregaEn as Proceso]}`).join(' · ')}
          </p>
        )}

        <div className={s.seccion}>Ruta</div>
        <div className={s.campos}>
          {orden.ruta.map((p) => (
            <Campo key={p} t={NOMBRE_PROCESO[p]} v={p === 'CONFECCION' ? sat?.nombre : nombreTercero(orden.tercerosPlaneados?.[p])} />
          ))}
        </div>

        <div className={s.seccion}>Observaciones</div>
        <div className={s.campo} style={{ minHeight: 60, whiteSpace: 'pre-line' }}>{orden.observaciones ?? ''}</div>

        <div className={s.firmas}>
          <div className={s.firma}>Cortó: {orden.cortadoPor ?? ''}</div>
          <div className={s.firma}>Revisó: {orden.revisadoPor ?? ''}</div>
        </div>

        <p className={s.corte}>- - - - - - Rótulos del lote: recortar por la línea punteada y pegar en el paquete - - - - - -</p>
        <div className={s.rotulos}>
          {rotulo}
          {rotulo}
        </div>
      </div>
    </section>
  )
}
