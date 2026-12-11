import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import CurvaGrid from '../components/CurvaGrid'
import { RepoError } from '../../data/repo'
import { formatearCodigoSatelite, siguienteConsecutivoSatelite } from '../../domain/consecutivo'
import { puedeReasignarSatelite } from '../../domain/validaciones'
import type { AvanceProceso, BalanceLote, OrdenCorte, Proceso, Talla } from '../../domain/types'
import { fecha, hoy, money, NOMBRE_PROCESO, num } from '../format'
import { useDatos, useUsuario, type Datos } from '../hooks'
import ConsumoTela from '../cortes/ConsumoTela'
import { insumosDelLote } from '../flujo/envio'
import { agrupar, MOTIVOS, motivosArreglo, nombreBodega, nombreMotivo } from '../flujo/textos'
import {
  balanceSeguro, CHIP_ESTADO, clave, curvaTexto, diasAtraso, estadoLote, etiquetaClave, linkWhatsApp, NOMBRE_ESTADO,
  nombreTercero, nombreTono, sumaCurva, sumaMapa, tallasDe, type EstadoLote,
} from '../flujo/estado'
import s from '../flujo/flujo.module.css'

const verboEnvio = (p: Proceso) => `Enviar a ${NOMBRE_PROCESO[p].toLowerCase()}`
const verboRecibo = (p: Proceso) => `Recibir de ${NOMBRE_PROCESO[p].toLowerCase()}`
const NOMBRE_ETAPA: Record<string, string> = {
  ...NOMBRE_PROCESO, CORTE: 'Corte', CALIDAD: 'Calidad', ARREGLO: 'En arreglo', BODEGA: 'Bodega',
}

export default function Lote() {
  const { id } = useParams()
  const { datos, error } = useDatos()
  if (error) return <section className="page"><p className="err">No se pudieron cargar los datos: {error}</p></section>
  if (!datos) return <section className="page"><p className="muted">Cargando…</p></section>
  const orden = datos.ordenes.find((o) => o.id === id)
  if (!orden) {
    return (
      <section className="page">
        <h1>Lote no encontrado</h1>
        <Link className="btn" to="/cortes">Ver órdenes de corte</Link>
      </section>
    )
  }
  return <DetalleLote key={orden.id} datos={datos} orden={orden} />
}

function DetalleLote({ datos, orden }: { datos: Datos; orden: OrdenCorte }) {
  const m = datos.maestros
  const ref = m.referencias.find((r) => r.cod === orden.referenciaCod)
  const tallas = tallasDe(orden, ref)
  const est = estadoLote(orden, datos.remisiones, datos.inspecciones, datos.ingresos)
  const { balance, deDomain } = balanceSeguro(orden, datos.remisiones, datos.inspecciones, datos.ingresos, hoy(), est, datos.maestros.terceros)
  const estado = orden.anulada ? 'ANULADO' : balance.estado
  const anulada = !!orden.anulada
  const reemplazo = orden.anulada?.reemplazadaPorId ? datos.ordenes.find((o) => o.id === orden.anulada?.reemplazadaPorId) : undefined

  return (
    <section className="page">
      <Link to="/cortes" className="muted no-print" style={{ display: 'inline-block', padding: '8px 0' }}>← Órdenes de corte</Link>

      {orden.anulada && (
        <div className={s.anulada}>
          <b style={{ fontSize: 20 }}>ORDEN ANULADA</b> · {fecha(orden.anulada.fecha)} · por {orden.anulada.por}
          <p style={{ margin: '6px 0' }}>Motivo: {orden.anulada.motivo}</p>
          <p style={{ margin: 0 }}>El código {orden.codigoSatelite} no se vuelve a usar.</p>
          {orden.anulada.reemplazadaPorId && (
            <p style={{ margin: '8px 0 0' }}>
              La reemplazó:{' '}
              <Link to={`/lotes/${orden.anulada.reemplazadaPorId}`} className="codigo" style={{ fontSize: 20 }}>
                {reemplazo?.codigoSatelite ?? 'ver lote nuevo'}
              </Link>
              {reemplazo && ` (${nombreTercero(m, reemplazo.sateliteId)})`}
            </p>
          )}
        </div>
      )}

      <div className="panel">
        <div className={s.cabecera}>
          <p className={s.codigoGrande} style={anulada ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>
            {orden.codigoSatelite}
          </p>
          <span className={CHIP_ESTADO[estado] ?? 'chip'} style={{ fontSize: 16, padding: '4px 14px' }}>{NOMBRE_ESTADO[estado] ?? estado}</span>
        </div>
        <div className={s.datos}>
          <div><small>Orden N°</small><b>{orden.numero}</b></div>
          <div><small>Referencia</small><b>{ref ? `${ref.nombre} (${ref.cod})` : orden.referenciaCod}</b></div>
          <div><small>Satélite</small><b>{nombreTercero(m, orden.sateliteId)}</b></div>
          <div><small>Fecha</small><b>{fecha(orden.fechaCorte ?? orden.fecha)}</b></div>
          <div><small>Total cortado</small><b style={{ fontSize: 20 }}>{num(balance.cortado)}</b></div>
          {!anulada && (
            <div><small>Etapa</small><b style={{ color: balance.etapaActual === 'ARREGLO' ? 'var(--copper)' : undefined }}>
              {NOMBRE_ETAPA[balance.etapaActual] ?? balance.etapaActual}
            </b></div>
          )}
          {balance.faltanteTotal > 0 && (
            <div><small>Faltante para reclamar</small><b style={{ color: 'var(--bad)', fontSize: 20 }}>{num(balance.faltanteTotal)}</b></div>
          )}
        </div>
        {orden.observaciones && <p className="muted" style={{ marginBottom: 0 }}>Obs: {orden.observaciones}</p>}
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>¿Dónde va el lote?</h2>
        {!deDomain && <p className="muted" style={{ marginTop: 0 }}>(Cálculo provisional mientras se termina el módulo de balance.)</p>}
        <LineaTiempo orden={orden} datos={datos} balance={balance} est={est} anulada={anulada} />
      </div>

      {est.bajasPorTercero.length + balance.arreglos.filter((a) => a.faltante > 0).length
        + balance.procesos.filter((p) => p.faltante > 0 && p.terceroId).length > 0 && (
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Cobros a terceros</h2>
          <Cobros datos={datos} orden={orden} balance={balance} est={est} />
        </div>
      )}

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Curva cortada</h2>
        <CurvaGrid tallas={tallas} filas={[{ key: 'c', label: 'Cortado' }]} valores={{ c: orden.curva ?? {} }} soloLectura />
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Tela usada</h2>
        <ConsumoTela orden={orden} datos={datos} />
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Insumos</h2>
        <InsumosLote datos={datos} orden={orden} />
      </div>

      <Acciones datos={datos} orden={orden} balance={balance} est={est} tallas={tallas} />

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Historial</h2>
        <Historial datos={datos} orden={orden} tallas={tallas} />
      </div>
    </section>
  )
}

// ---------- Línea de tiempo ----------

function Paso(props: { titulo: ReactNode; estado: 'pend' | 'activo' | 'listo' | 'atrasado'; children: ReactNode }) {
  const cls = { pend: '', activo: s.activo, listo: s.listo, atrasado: s.atrasado }[props.estado]
  return (
    <li className={s.paso}>
      <span className={`${s.punto} ${cls}`} aria-hidden />
      <div className={s.pasoTitulo}>{props.titulo}</div>
      {props.children}
    </li>
  )
}

function Boton(props: { to: string; activo: boolean; children: ReactNode; principal?: boolean }) {
  return props.activo
    ? <Link className={`btn ${props.principal ? 'primary' : ''}`} to={props.to}>{props.children}</Link>
    : <button className="btn" disabled style={{ opacity: 0.45 }}>{props.children}</button>
}

function LineaTiempo(props: { orden: OrdenCorte; datos: Datos; balance: BalanceLote; est: EstadoLote; anulada: boolean }) {
  const { orden, datos, balance, est, anulada } = props
  const m = datos.maestros
  const urlBase = `/lotes/${orden.id}/registrar`
  const pendIngreso = sumaMapa(est.pendienteIngreso.PRIMERA) + sumaMapa(est.pendienteIngreso.SEGUNDA)
  const planeado = (p: Proceso) =>
    p === 'CONFECCION' ? orden.sateliteId : orden.tercerosPlaneados?.[p] ?? (p === 'GARRA' ? orden.sateliteId : undefined)

  const pasos = orden.ruta.map((p, i) => {
    const a: AvanceProceso = balance.procesos.find((x) => x.proceso === p) ?? {
      proceso: p, enviado: 0, recibido: 0, defecto: 0, faltante: 0, enPoder: 0, disponibleParaEnviar: 0, atrasado: false,
    }
    const ep = est.procesos[i]
    const terceros = ep?.terceros.length ? ep.terceros : a.terceroId ? [a.terceroId] : []
    const estadoPaso = a.atrasado ? 'atrasado' as const
      : a.enPoder > 0 ? 'activo' as const
        : a.enviado > 0 && a.disponibleParaEnviar === 0 ? 'listo' as const
          : a.enviado > 0 ? 'activo' as const : 'pend' as const
    return (
      <Paso key={p} estado={estadoPaso} titulo={<>
        <span>{i + 1}. {NOMBRE_PROCESO[p]}</span>
        <span className="muted" style={{ fontWeight: 400 }}>
          {terceros.length ? terceros.map((t) => nombreTercero(m, t)).join(', ') : planeado(p) ? `Planeado: ${nombreTercero(m, planeado(p))}` : 'Sin tercero aún'}
        </span>
        {a.atrasado && <span className={s.atrasadoTxt}>ATRASADO</span>}
      </>}>
        <div className={s.cifras}>
          <span>Enviado <b>{num(a.enviado)}</b></span>
          <span>Recibido <b>{num(a.recibido)}</b></span>
          {a.defecto > 0 && <span>Defecto <b>{num(a.defecto)}</b></span>}
          {a.faltante > 0 && <span style={{ color: 'var(--bad)' }}>Faltante <b>{num(a.faltante)}</b></span>}
          <span>En poder <b>{num(a.enPoder)}</b></span>
          {a.disponibleParaEnviar > 0 && <span style={{ color: 'var(--copper)' }}>Por enviar <b>{num(a.disponibleParaEnviar)}</b></span>}
          {a.diasEnTercero !== undefined && <span>{a.diasEnTercero} días</span>}
          {a.fechaEstimadaRegreso && a.enPoder > 0 && (
            <span style={{ color: a.atrasado ? 'var(--bad)' : undefined }}>Debía volver {fecha(a.fechaEstimadaRegreso)}</span>
          )}
        </div>
        {!anulada && (
          <div className={s.acciones}>
            <Boton to={`${urlBase}/envio-${p}`} activo={a.disponibleParaEnviar > 0} principal={a.disponibleParaEnviar > 0 && a.enPoder === 0}>
              {verboEnvio(p)}
            </Boton>
            <Boton to={`${urlBase}/recibo-${p}`} activo={a.enPoder > 0} principal={a.enPoder > 0}>{verboRecibo(p)}</Boton>
          </div>
        )}
      </Paso>
    )
  })

  const revisado = balance.primera + balance.segunda + est.arreglo + balance.bajas
  const hayArreglos = balance.arreglos.length > 0 || balance.arregloPorEnviar > 0
  const volvioArreglo = balance.arreglos.reduce((a, x) => a + x.recibido, 0)
  const hoyTxt = hoy()
  return (
    <ol className={s.linea}>
      {pasos}
      <Paso
        estado={balance.pendienteCalidad > 0 ? 'activo' : revisado > 0 ? 'listo' : 'pend'}
        titulo={<span>{orden.ruta.length + 1}. Calidad <span className="muted" style={{ fontWeight: 400 }}>(sede)</span></span>}
      >
        <div className={s.cifras}>
          <span>Por revisar <b>{num(balance.pendienteCalidad)}</b></span>
          <span style={{ color: 'var(--ok)' }}>1ra <b>{num(balance.primera)}</b></span>
          <span style={{ color: balance.segunda ? 'var(--bad)' : undefined }}>2da <b>{num(balance.segunda)}</b></span>
          {est.arreglo > 0 && <span style={{ color: 'var(--copper)' }}>A arreglo <b>{num(est.arreglo)}</b></span>}
          {balance.bajas > 0 && <span style={{ color: 'var(--bad)' }}>Dañadas <b>{num(balance.bajas)}</b></span>}
        </div>
        {volvioArreglo > 0 && balance.pendienteCalidad > 0 && (
          <p className="muted" style={{ margin: '0 0 8px' }}>Volvieron {num(volvioArreglo)} de arreglo: hay que revisarlas otra vez.</p>
        )}
        {!anulada && (
          <div className={s.acciones}>
            <Boton to={`${urlBase}/calidad`} activo={balance.pendienteCalidad > 0} principal>
              {balance.pendienteCalidad > 0 ? `Pasar a calidad (${num(balance.pendienteCalidad)})` : 'Pasar a calidad'}
            </Boton>
          </div>
        )}
      </Paso>
      {hayArreglos && (
        <Paso
          estado={balance.arreglos.some((a) => a.atrasado) ? 'atrasado' : balance.enArreglo + balance.arregloPorEnviar > 0 ? 'activo' : 'listo'}
          titulo={<>
            <span>{orden.ruta.length + 2}. Arreglos</span>
            <span className="muted" style={{ fontWeight: 400 }}>vuelven a calidad · no se pagan</span>
            {balance.arreglos.some((a) => a.atrasado) && <span className={s.atrasadoTxt}>ATRASADO</span>}
          </>}
        >
          {balance.arregloPorEnviar > 0 && (
            <p className={s.aviso} style={{ margin: '6px 0' }}>{num(balance.arregloPorEnviar)} marcadas para arreglo aún sin remisión de envío.</p>
          )}
          {balance.arreglos.map((a) => {
            const key = `${a.proceso}|${a.terceroId}`
            const mot = motivosArreglo(datos.inspecciones, orden.id, a.proceso, a.terceroId)
            const atraso = a.enPoder > 0 ? diasAtraso(a.fechaEstimadaRegreso, hoyTxt) : 0
            return (
              <div key={key} style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
                <div className={s.pasoTitulo} style={{ fontSize: 16 }}>
                  <span>{nombreTercero(m, a.terceroId)}</span>
                  <span className="muted" style={{ fontWeight: 400 }}>
                    {NOMBRE_PROCESO[a.proceso]}{mot.length ? ` · ${mot.map(nombreMotivo).join(', ')}` : ''}
                  </span>
                  {a.atrasado && <span className={s.atrasadoTxt}>ATRASADO{atraso ? ` ${atraso} d` : ''}</span>}
                </div>
                <div className={s.cifras}>
                  <span>Enviado <b>{num(a.enviado)}</b></span>
                  <span>Devuelto <b>{num(a.recibido)}</b></span>
                  <span>En poder <b>{num(a.enPoder)}</b></span>
                  {a.faltante > 0 && <span style={{ color: 'var(--bad)' }}>Faltante <b>{num(a.faltante)}</b> (se cobra)</span>}
                  {a.fechaEstimadaRegreso && a.enPoder > 0 && (
                    <span style={{ color: a.atrasado ? 'var(--bad)' : undefined }}>Debía volver {fecha(a.fechaEstimadaRegreso)}</span>
                  )}
                </div>
                {!anulada && a.enPoder > 0 && (
                  <div className={s.acciones}>
                    <Boton to={`${urlBase}/arreglo?de=${encodeURIComponent(key)}`} activo principal>Recibir arreglo</Boton>
                  </div>
                )}
              </div>
            )
          })}
        </Paso>
      )}
      <Paso
        estado={pendIngreso > 0 ? 'activo' : balance.ingresado > 0 ? 'listo' : 'pend'}
        titulo={<span>{orden.ruta.length + (hayArreglos ? 3 : 2)}. Bodega</span>}
      >
        <div className={s.cifras}>
          <span>Ingresado <b>{num(balance.ingresado)}</b></span>
          <span>Por ingresar <b>{num(pendIngreso)}</b></span>
        </div>
        {!anulada && (
          <div className={s.acciones}>
            <Boton to={`${urlBase}/ingreso`} activo={pendIngreso > 0} principal>Ingresar a bodega</Boton>
          </div>
        )}
      </Paso>
    </ol>
  )
}

// ---------- Dañadas y cobros ----------

/** Lo que se le cobra a cada tercero a precio por mayor: dañadas, faltantes y lo que no devolvió de arreglo. */
function Cobros(props: { datos: Datos; orden: OrdenCorte; balance: BalanceLote; est: EstadoLote }) {
  const { datos, orden, balance, est } = props
  const m = datos.maestros
  const pm = m.referencias.find((r) => r.cod === orden.referenciaCod)?.precioMayor ?? 0
  const filas = [
    ...est.bajasPorTercero.map((b) => ({
      key: `b${b.proceso}|${b.terceroId}`, terceroId: b.terceroId, proceso: b.proceso, cantidad: b.cantidad,
      que: `Dañadas${b.motivos.length ? ` (${b.motivos.map(nombreMotivo).join(', ')})` : ''}`,
    })),
    // Faltantes normales (envíos cerrados sin devolver todo): también se cobran a precio por mayor, como en Pagos.
    ...balance.procesos.filter((p) => p.faltante > 0 && p.terceroId).map((p) => ({
      key: `f${p.proceso}|${p.terceroId}`, terceroId: p.terceroId!, proceso: p.proceso, cantidad: p.faltante,
      que: 'Faltante (no lo devolvió)',
    })),
    ...balance.arreglos.filter((a) => a.faltante > 0).map((a) => ({
      key: `a${a.proceso}|${a.terceroId}`, terceroId: a.terceroId, proceso: a.proceso, cantidad: a.faltante,
      que: 'No devolvió del arreglo',
    })),
  ]
  const total = filas.reduce((a, f) => a + f.cantidad, 0)
  return (
    <>
      <div className="scroll">
        <table>
          <thead><tr><th>Responsable</th><th>Qué</th><th className="n">Prendas</th><th className="n">Cobro</th></tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.key}>
                <td>{nombreTercero(m, f.terceroId)}<br /><span className="muted" style={{ fontSize: 13 }}>{NOMBRE_PROCESO[f.proceso]}</span></td>
                <td>{f.que}</td>
                <td className="n">{num(f.cantidad)}</td>
                <td className="n" style={{ color: 'var(--bad)', fontWeight: 800 }}>{pm ? money(f.cantidad * pm) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ margin: '8px 0 0' }}>
        Total a cobrar: <b>{num(total)}</b> prendas{pm ? <> × {money(pm)} (precio por mayor) = <b style={{ color: 'var(--bad)' }}>{money(total * pm)}</b></> : ' (la referencia no tiene precio por mayor)'}
      </p>
    </>
  )
}

// ---------- Insumos ----------

const NOMBRE_ENTREGA: Record<string, string> = { CONFECCION: 'Con el corte', GARRA: 'Con la garra', ACABADO: 'En acabados', TINTORERIA: 'Tintorería' }

function InsumosLote({ datos, orden }: { datos: Datos; orden: OrdenCorte }) {
  const { filas, manuales } = insumosDelLote(orden, datos.remisiones, datos.maestros)
  if (filas.length === 0 && manuales.length === 0) {
    return <p className="muted" style={{ margin: 0 }}>
      {orden.insumosRequeridos ? 'La ficha técnica no pide insumos para esta orden.' : 'Esta orden no tiene ficha técnica y aún no se han entregado insumos.'}
    </p>
  }
  const pendientes = filas.filter((f) => f.pendiente > 0)
  const u = (x: string) => (x === 'und' ? '' : ` ${x}`)
  return (
    <>
      {filas.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Insumo</th><th className="n">Pide</th><th className="n">Entregado</th><th className="n">Falta</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.insumoId}>
                  <td>
                    {f.nombre}<br />
                    <span className="muted" style={{ fontSize: 13 }}>{f.seEntregaEn ? NOMBRE_ENTREGA[f.seEntregaEn] : 'Fuera de la ficha'}</span>
                  </td>
                  <td className="n">{num(f.requerido)}{u(f.unidad)}</td>
                  <td className="n">{num(f.entregado)}{u(f.unidad)}</td>
                  <td className="n" style={f.pendiente > 0 ? { color: 'var(--copper)', fontWeight: 800 } : { color: 'var(--ok)' }}>
                    {f.pendiente > 0 ? `${num(f.pendiente)}${u(f.unidad)}` : '✓'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filas.length > 0 && (
        <p style={{ margin: '8px 0 0' }} className={pendientes.length ? undefined : 'muted'}>
          {pendientes.length
            ? <>Faltan por entregar <b>{pendientes.length}</b> insumo{pendientes.length === 1 ? '' : 's'}: se proponen solos en el próximo envío.</>
            : 'Todos los insumos de la ficha ya se entregaron.'}
        </p>
      )}
      {manuales.length > 0 && (
        <p style={{ margin: '8px 0 0' }}>
          <span className="muted">Entregados a mano (sin inventario): </span>
          {manuales.map((i) => `${i.insumo}${i.detalle ? ' ' + i.detalle : ''} ${num(i.cantidad)}`).join(' · ')}
        </p>
      )}
    </>
  )
}

// ---------- Acciones ----------

function textoLote(datos: Datos, orden: OrdenCorte, balance: BalanceLote, tallas: Talla[]) {
  const m = datos.maestros
  const ref = m.referencias.find((r) => r.cod === orden.referenciaCod)
  const l: string[] = [
    `*Lote ${orden.codigoSatelite}* — Orden N° ${orden.numero}`,
    `${ref ? `${ref.nombre} (${ref.cod})` : orden.referenciaCod} · Satélite: ${nombreTercero(m, orden.sateliteId)}`,
    `Corte: ${fecha(orden.fechaCorte ?? orden.fecha)} · *${balance.cortado} piezas*`,
    `Estado: ${NOMBRE_ESTADO[orden.anulada ? 'ANULADO' : balance.estado] ?? balance.estado}`,
  ]
  if (sumaCurva(orden.curva) > 0) l.push(`Curva: ${curvaTexto(tallas, orden.curva)} = ${sumaCurva(orden.curva)}`)
  l.push('')
  for (const a of balance.procesos) {
    if (a.enviado === 0 && a.disponibleParaEnviar === 0) continue
    let t = `${NOMBRE_PROCESO[a.proceso]}${a.terceroId ? ` (${nombreTercero(m, a.terceroId)})` : ''}: enviado ${a.enviado}, recibido ${a.recibido}`
    if (a.enPoder) t += `, en poder ${a.enPoder}`
    if (a.faltante) t += `, faltante ${a.faltante}`
    if (a.atrasado) t += ' — ATRASADO'
    l.push(t)
  }
  if (balance.pendienteCalidad || balance.primera || balance.segunda) {
    l.push(`Calidad: 1ra ${balance.primera} · 2da ${balance.segunda} · por revisar ${balance.pendienteCalidad}`)
  }
  for (const a of balance.arreglos) {
    let t = `Arreglo ${NOMBRE_PROCESO[a.proceso].toLowerCase()} (${nombreTercero(m, a.terceroId)}): enviado ${a.enviado}, devuelto ${a.recibido}`
    if (a.enPoder) t += `, en poder ${a.enPoder}`
    if (a.faltante) t += `, faltante ${a.faltante} (se cobra)`
    if (a.atrasado) t += ' — ATRASADO'
    l.push(t)
  }
  if (balance.bajas) l.push(`Dañadas: ${balance.bajas} (se cobran al responsable)`)
  if (balance.ingresado) l.push(`Bodega: ingresado ${balance.ingresado}`)
  if (orden.anulada) l.push('', `ANULADA: ${orden.anulada.motivo}`)
  return l.join('\n')
}

function Acciones(props: { datos: Datos; orden: OrdenCorte; balance: BalanceLote; est: EstadoLote; tallas: Talla[] }) {
  const { datos, orden, balance, tallas } = props
  const [abierto, setAbierto] = useState<'ninguno' | 'satelite' | 'anular'>('ninguno')
  let puedeCambiar = false
  try {
    puedeCambiar = puedeReasignarSatelite(orden, datos.remisiones.filter((r) => r.ordenCorteId === orden.id))
  } catch {
    puedeCambiar = !datos.remisiones.some((r) => r.ordenCorteId === orden.id && r.tipo === 'ENVIO' && r.proceso === 'CONFECCION')
  }
  return (
    <div className="panel no-print">
      <div className={s.acciones}>
        <a className={`btn ${s.verde}`} href={linkWhatsApp(textoLote(datos, orden, balance, tallas))} target="_blank" rel="noreferrer">
          Compartir por WhatsApp
        </a>
        <Link className="btn" to={`/cortes/${orden.id}/imprimir`}>Imprimir orden</Link>
        {datos.ingresos.some((g) => g.ordenCorteId === orden.id) && (
          <Link className="btn" to={`/etiquetas?lote=${encodeURIComponent(orden.id)}`}>Etiquetas del lote</Link>
        )}
        {!orden.anulada && puedeCambiar && (
          <button className="btn" onClick={() => setAbierto(abierto === 'satelite' ? 'ninguno' : 'satelite')}>Cambiar satélite</button>
        )}
        {!orden.anulada && !datos.remisiones.some((r) => r.ordenCorteId === orden.id) && (
          <button className="btn danger" onClick={() => setAbierto(abierto === 'anular' ? 'ninguno' : 'anular')}>Anular orden</button>
        )}
      </div>
      {abierto === 'satelite' && <CambiarSatelite datos={datos} orden={orden} onCerrar={() => setAbierto('ninguno')} />}
      {abierto === 'anular' && <Anular datos={datos} orden={orden} onCerrar={() => setAbierto('ninguno')} />}
    </div>
  )
}

function QuienCampo(props: { valor: string; onChange: (v: string) => void }) {
  return (
    <label>
      ¿Quién hace el cambio?
      <input value={props.valor} onChange={(e) => props.onChange(e.target.value)} placeholder="Tu nombre"
        style={!props.valor.trim() ? { borderColor: 'var(--bad)' } : undefined} />
    </label>
  )
}

const mensajeError = (e: unknown) =>
  e instanceof RepoError ? e.errores.map((x) => x.mensaje).join('\n') : e instanceof Error ? e.message : String(e)

function CambiarSatelite(props: { datos: Datos; orden: OrdenCorte; onCerrar: () => void }) {
  const { datos, orden, onCerrar } = props
  const navigate = useNavigate()
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [nuevo, setNuevo] = useState('')
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const satelites = datos.maestros.terceros.filter((t) => t.tipo === 'SATELITE' && t.activo && t.id !== orden.sateliteId)
  const sat = satelites.find((t) => t.id === nuevo)
  let codigoNuevo = ''
  if (sat?.prefijo) {
    try {
      codigoNuevo = formatearCodigoSatelite(sat.prefijo, siguienteConsecutivoSatelite(datos.ordenes, sat.id))
    } catch { codigoNuevo = `${sat.prefijo}…` }
  }
  const listo = !!nuevo && motivo.trim().length >= 3 && !!quien.trim()

  async function cambiar() {
    setEnviando(true); setErr(null)
    try {
      const n = await datos.repo.reasignarSatelite(orden.id, nuevo, motivo.trim(), quien.trim())
      setUsuario(quien.trim())
      navigate(`/lotes/${n.id}`)
    } catch (e) {
      setErr(mensajeError(e))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>Cambiar de satélite</h3>
      <p className={s.aviso}>
        Ojo: el código <b>{orden.codigoSatelite}</b> queda ANULADO y no se vuelve a usar. El lote se crea de nuevo con el
        siguiente código del satélite nuevo{codigoNuevo && <> (<b>{codigoNuevo}</b>)</>}. Hay que reimprimir la orden y el rótulo.
      </p>
      <div className={s.campos}>
        <label>
          Nuevo satélite
          <select value={nuevo} onChange={(e) => setNuevo(e.target.value)}>
            <option value="">— Elegir —</option>
            {satelites.map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.prefijo ? ` (${t.prefijo})` : ''}</option>)}
          </select>
        </label>
        <label>
          Motivo del cambio
          <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: el satélite no tiene cupo" />
        </label>
        <QuienCampo valor={quien} onChange={setQuien} />
      </div>
      {err && <p className="err">{err}</p>}
      <div className={s.acciones} style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!listo || enviando} onClick={() => void cambiar()}>
          {enviando ? 'Cambiando…' : codigoNuevo ? `Cambiar: ${orden.codigoSatelite} → ${codigoNuevo}` : 'Cambiar satélite'}
        </button>
        <button className="btn" onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  )
}

function Anular(props: { datos: Datos; orden: OrdenCorte; onCerrar: () => void }) {
  const { datos, orden, onCerrar } = props
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [motivo, setMotivo] = useState('')
  const [seguro, setSeguro] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const listo = motivo.trim().length >= 3 && !!quien.trim()

  async function anular() {
    setEnviando(true); setErr(null)
    try {
      await datos.repo.anularOrdenCorte(orden.id, motivo.trim(), quien.trim())
      setUsuario(quien.trim())
      onCerrar()
    } catch (e) {
      setErr(mensajeError(e)); setSeguro(false)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <h3 style={{ marginTop: 0, color: 'var(--bad)' }}>Anular la orden {orden.codigoSatelite}</h3>
      <p className="muted">La orden queda en el historial y el código {orden.codigoSatelite} NO se vuelve a usar.</p>
      <div className={s.campos}>
        <label>
          Motivo (obligatorio)
          <textarea rows={2} value={motivo} onChange={(e) => { setMotivo(e.target.value); setSeguro(false) }} placeholder="¿Por qué se anula?" />
        </label>
        <QuienCampo valor={quien} onChange={setQuien} />
      </div>
      {err && <p className="err">{err}</p>}
      {!seguro ? (
        <div className={s.acciones} style={{ marginTop: 12 }}>
          <button className="btn danger" disabled={!listo} onClick={() => setSeguro(true)}>Anular orden</button>
          <button className="btn" onClick={onCerrar}>Cancelar</button>
        </div>
      ) : (
        <div className={s.anulada} style={{ marginTop: 12 }}>
          <b style={{ fontSize: 18 }}>¿Seguro? Vas a ANULAR {orden.codigoSatelite}. Esto no se puede deshacer.</b>
          <div className={s.acciones} style={{ marginTop: 10 }}>
            <button className="btn" style={{ background: 'var(--bad)', color: '#fff', borderColor: 'var(--bad)' }}
              disabled={enviando} onClick={() => void anular()}>
              {enviando ? 'Anulando…' : 'SÍ, ANULAR'}
            </button>
            <button className="btn" disabled={enviando} onClick={() => setSeguro(false)}>No, dejarla</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------- Historial ----------

function Historial(props: { datos: Datos; orden: OrdenCorte; tallas: Talla[] }) {
  const { datos, orden, tallas } = props
  const m = datos.maestros
  type Item = { cuando: string; key: string; nodo: ReactNode }
  const items: Item[] = []

  for (const r of datos.remisiones.filter((x) => x.ordenCorteId === orden.id)) {
    const buenas = r.lineas.reduce((a, l) => a + l.cantidad, 0)
    const def = r.lineas.reduce((a, l) => a + (l.defecto ?? 0), 0)
    const valores = agrupar(r.lineas, (l) => clave(l.tono), (l) => l.talla, (l) => l.cantidad)
    const valoresDef = agrupar(r.lineas.filter((l) => l.defecto), (l) => clave(l.tono), (l) => l.talla, (l) => l.defecto ?? 0)
    const envio = r.tipo === 'ENVIO'
    items.push({
      cuando: r.creadoEn || r.fecha, key: `r${r.id}`,
      nodo: (
        <details>
          <summary>
            <span className={envio ? 'chip cu' : 'chip ok'}>{r.arreglo ? (envio ? 'Arreglo: envío' : 'Arreglo: recibo') : envio ? 'Envío' : 'Recibo'}</span>
            <b>{NOMBRE_PROCESO[r.proceso]}</b>
            <span>{envio ? 'a' : 'de'} {nombreTercero(m, r.terceroId)}</span>
            <b>{num(buenas)}{def ? ` + ${num(def)} def.` : ''}</b>
            <span className="muted">{fecha(r.fecha)} · N° {r.numero}</span>
            {r.cierraEnvio && <span className="chip bad">{r.arreglo ? 'Cierra arreglo' : 'Cierra entrega'}</span>}
          </summary>
          <div style={{ paddingTop: 8 }}>
            <CurvaGrid tallas={tallas} soloLectura valores={valores}
              filas={Object.keys(valores).map((k) => ({ key: k, label: etiquetaClave(m, k) }))} />
            {def > 0 && (
              <>
                <p className="muted" style={{ margin: '8px 0 4px' }}>Con defecto:</p>
                <CurvaGrid tallas={tallas} soloLectura valores={valoresDef}
                  filas={Object.keys(valoresDef).map((k) => ({ key: k, label: etiquetaClave(m, k) }))} />
              </>
            )}
            {r.fechaEstimadaRegreso && <p style={{ margin: '8px 0 0' }}>Debe volver: {fecha(r.fechaEstimadaRegreso)}</p>}
            {r.insumos && r.insumos.length > 0 && (
              <p style={{ margin: '8px 0 0' }}>Insumos: {r.insumos.map((i) => `${i.insumo}${i.detalle ? ' ' + i.detalle : ''} ${i.cantidad}`).join(' · ')}</p>
            )}
            {r.observaciones && <p style={{ margin: '8px 0 0' }}>Obs: {r.observaciones}</p>}
            <p className="muted" style={{ margin: '8px 0 0' }}>Registró: {r.registradoPor}</p>
          </div>
        </details>
      ),
    })
  }

  for (const i of datos.inspecciones.filter((x) => x.ordenCorteId === orden.id)) {
    const p = i.lineas.reduce((a, l) => a + l.primera, 0)
    const sg = i.lineas.reduce((a, l) => a + l.segunda, 0)
    const ar = i.lineas.reduce((a, l) => a + (l.arreglo ?? 0), 0)
    const bj = i.lineas.reduce((a, l) => a + (l.baja ?? 0), 0)
    const mot = MOTIVOS.filter(([c]) => (i.motivos[c] ?? 0) > 0)
    items.push({
      cuando: i.creadoEn || i.fecha, key: `i${i.id}`,
      nodo: (
        <details>
          <summary>
            <span className="chip">Calidad</span>
            <span>1ra <b>{num(p)}</b> · 2da <b>{num(sg)}</b>{ar > 0 && <> · arreglo <b>{num(ar)}</b></>}{bj > 0 && <> · dañadas <b>{num(bj)}</b></>}</span>
            <span className="muted">{fecha(i.fecha)}</span>
          </summary>
          <div style={{ paddingTop: 8 }}>
            {(() => {
              const v = agrupar(i.lineas, (l) => l.tono, (l) => l.talla, (l) => l.segunda)
              const vp = agrupar(i.lineas, (l) => l.tono, (l) => l.talla, (l) => l.primera)
              const filas = Object.keys(vp).map((k) => ({ key: k, label: `1ra ${nombreTono(m, k)}` }))
              const filasS = Object.keys(v).filter((k) => sumaCurva(v[k]) > 0).map((k) => ({ key: `s-${k}`, label: `2da ${nombreTono(m, k)}` }))
              const valores = { ...vp, ...Object.fromEntries(Object.entries(v).map(([k, c]) => [`s-${k}`, c])) }
              return <CurvaGrid tallas={tallas} soloLectura valores={valores} filas={[...filas, ...filasS]} />
            })()}
            {mot.length > 0 && <p style={{ margin: '8px 0 0' }}>Motivos: {mot.map(([c, n]) => `${n} ${i.motivos[c]}`).join(' · ')}</p>}
            {i.responsableId && <p style={{ margin: '8px 0 0' }}>Responsable de la segunda: {nombreTercero(m, i.responsableId)}</p>}
            {(i.destinos ?? []).map((d, j) => {
              const n = d.lineas.reduce((a, l) => a + l.cantidad, 0)
              return (
                <p key={j} style={{ margin: '8px 0 0', color: d.tipo === 'BAJA' ? 'var(--bad)' : undefined }}>
                  {d.tipo === 'ARREGLO' ? 'Arreglo' : 'Dañadas'}: <b>{num(n)}</b> · {nombreTercero(m, d.terceroId)} ({NOMBRE_PROCESO[d.proceso].toLowerCase()}
                  {d.motivo ? `, ${nombreMotivo(d.motivo)}` : ''}) · {curvaTexto(tallas, agrupar(d.lineas, () => 'x', (l) => l.talla, (l) => l.cantidad).x ?? {})}
                </p>
              )
            })}
            {i.observaciones && <p style={{ margin: '8px 0 0' }}>Obs: {i.observaciones}</p>}
            <p className="muted" style={{ margin: '8px 0 0' }}>Revisó: {i.revisadoPor}</p>
          </div>
        </details>
      ),
    })
  }

  for (const g of datos.ingresos.filter((x) => x.ordenCorteId === orden.id)) {
    const tot = g.lineas.reduce((a, l) => a + l.cantidad, 0)
    const v = agrupar(g.lineas, (l) => `${l.calidad === 'PRIMERA' ? '1ra' : '2da'}|${l.tono}`, (l) => l.talla, (l) => l.cantidad)
    items.push({
      cuando: g.creadoEn || g.fecha, key: `g${g.id}`,
      nodo: (
        <details>
          <summary>
            <span className="chip ok">Bodega</span>
            <span>{nombreBodega(g.bodega)}</span>
            <b>{num(tot)}</b>
            <span className="muted">{fecha(g.fecha)}</span>
          </summary>
          <div style={{ paddingTop: 8 }}>
            <CurvaGrid tallas={tallas} soloLectura valores={v}
              filas={Object.keys(v).map((k) => { const [c, t] = k.split('|'); return { key: k, label: `${c} ${nombreTono(m, t)}` } })} />
            <p className="muted" style={{ margin: '8px 0 0' }}>Registró: {g.registradoPor}</p>
          </div>
        </details>
      ),
    })
  }

  items.push({
    cuando: orden.creadoEn || orden.fecha, key: 'corte',
    nodo: (
      <div className={s.cifras} style={{ margin: 0 }}>
        <span className="chip">Corte</span>
        <span>Orden creada · <b>{num(sumaCurva(orden.curva))}</b> piezas</span>
        <span className="muted">{fecha(orden.fecha)} · {orden.creadoPor}</span>
      </div>
    ),
  })

  items.sort((a, b) => (a.cuando < b.cuando ? 1 : a.cuando > b.cuando ? -1 : 0))
  return <ul className={s.hist}>{items.map((x) => <li key={x.key}>{x.nodo}</li>)}</ul>
}
