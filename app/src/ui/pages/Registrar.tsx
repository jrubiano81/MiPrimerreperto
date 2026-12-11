import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { PROCESOS, type Proceso } from '../../domain/types'
import { NOMBRE_PROCESO } from '../format'
import { useDatos } from '../hooks'
import { Exito } from '../flujo/comun'
import type { Ctx, Resultado } from '../flujo/textos'
import { tallasDe } from '../flujo/estado'
import FormCalidad from '../flujo/FormCalidad'
import FormEnvio from '../flujo/FormEnvio'
import FormIngreso from '../flujo/FormIngreso'
import FormRecibo from '../flujo/FormRecibo'
import FormReciboArreglo from '../flujo/FormReciboArreglo'
import s from '../flujo/flujo.module.css'

type Paso =
  | { tipo: 'envio' | 'recibo'; proceso: Proceso }
  | { tipo: 'calidad' }
  | { tipo: 'ingreso' }
  | { tipo: 'arreglo' }

function leerPaso(p?: string): Paso | null {
  if (p === 'calidad') return { tipo: 'calidad' }
  if (p === 'ingreso') return { tipo: 'ingreso' }
  if (p === 'arreglo') return { tipo: 'arreglo' }
  const m = /^(envio|recibo)-([A-Z]+)$/.exec(p ?? '')
  if (m && (PROCESOS as readonly string[]).includes(m[2])) return { tipo: m[1] as 'envio' | 'recibo', proceso: m[2] as Proceso }
  return null
}

const titulo = (p: Paso) =>
  p.tipo === 'envio' ? `Enviar a ${NOMBRE_PROCESO[p.proceso].toLowerCase()}`
    : p.tipo === 'recibo' ? `Recibir de ${NOMBRE_PROCESO[p.proceso].toLowerCase()}`
      : p.tipo === 'calidad' ? 'Revisar calidad'
        : p.tipo === 'arreglo' ? 'Recibir arreglo' : 'Ingresar a bodega'

export default function Registrar() {
  const { id, paso: pasoTxt } = useParams()
  const [query] = useSearchParams()
  const { datos, error } = useDatos()
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const paso = leerPaso(pasoTxt)

  if (error) return <section className="page"><p className="err">No se pudieron cargar los datos: {error}</p></section>
  if (!datos) return <section className="page"><p className="muted">Cargando…</p></section>
  const orden = datos.ordenes.find((o) => o.id === id)
  if (!orden) {
    return <section className="page"><h1>Lote no encontrado</h1><Link className="btn" to="/cortes">Ver órdenes de corte</Link></section>
  }
  const ref = datos.maestros.referencias.find((r) => r.cod === orden.referenciaCod)
  const ctx: Ctx = { datos, orden, ref, tallas: tallasDe(orden, ref) }

  if (resultado) return <Exito r={resultado} ctx={ctx} />

  let cuerpo
  if (!paso) cuerpo = <p className="err">No reconozco este movimiento ({pasoTxt}).</p>
  else if (orden.anulada) cuerpo = <p className="err">Esta orden está ANULADA: no se le pueden registrar movimientos.</p>
  else if ((paso.tipo === 'envio' || paso.tipo === 'recibo') && !orden.ruta.includes(paso.proceso)) {
    cuerpo = <p className="err">Este lote no pasa por {NOMBRE_PROCESO[paso.proceso].toLowerCase()} (no está en su ruta).</p>
  } else if (paso.tipo === 'envio') cuerpo = <FormEnvio key={pasoTxt} ctx={ctx} proceso={paso.proceso} onGuardado={setResultado} />
  else if (paso.tipo === 'recibo') cuerpo = <FormRecibo key={pasoTxt} ctx={ctx} proceso={paso.proceso} onGuardado={setResultado} />
  else if (paso.tipo === 'arreglo') cuerpo = <FormReciboArreglo ctx={ctx} inicial={query.get('de') ?? undefined} onGuardado={setResultado} />
  else if (paso.tipo === 'calidad') cuerpo = <FormCalidad ctx={ctx} onGuardado={setResultado} />
  else cuerpo = <FormIngreso ctx={ctx} onGuardado={setResultado} />

  return (
    <section className="page">
      <Link to={`/lotes/${orden.id}`} className="muted" style={{ display: 'inline-block', padding: '8px 0' }}>← Volver al lote</Link>
      <div className={s.cabecera}>
        <div>
          <h1 style={{ marginBottom: 0 }}>{paso ? titulo(paso) : 'Registrar'}</h1>
          <span className="muted">{ref ? `${ref.nombre} (${ref.cod})` : orden.referenciaCod} · Orden N° {orden.numero}</span>
        </div>
        <p className={s.codigoGrande} style={{ fontSize: 44 }}>{orden.codigoSatelite}</p>
      </div>
      <div style={{ marginTop: 12 }}>{cuerpo}</div>
    </section>
  )
}
