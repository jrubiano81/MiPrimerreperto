import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { EstadoLote } from '../../domain/types'
import { useDatos } from '../hooks'
import { fecha, num } from '../format'
import {
  balanceSeguro, CHIP_ESTADO, NOMBRE_ESTADO, NOMBRE_ETAPA, textoError, totalDe,
} from '../cortes/util'
import s from '../cortes/cortes.module.css'

const ESTADOS: EstadoLote[] = ['CORTADO', 'EN_PROCESO', 'EN_CALIDAD', 'TERMINADO', 'ANULADO']

export default function Cortes() {
  const { datos, error } = useDatos()
  const [sateliteId, setSateliteId] = useState('')
  const [estado, setEstado] = useState<EstadoLote | ''>('')
  const [buscar, setBuscar] = useState('')
  const [verAnuladas, setVerAnuladas] = useState(false)

  const filas = useMemo(() => {
    if (!datos) return []
    const { maestros } = datos
    const q = buscar.trim().toUpperCase()
    return [...datos.ordenes]
      .sort((a, b) => b.numero - a.numero)
      .filter((o) => verAnuladas || estado === 'ANULADO' || !o.anulada)
      .filter((o) => !sateliteId || o.sateliteId === sateliteId)
      .filter((o) => !estado || o.estado === estado)
      .filter((o) => {
        if (!q) return true
        const ref = maestros.referencias.find((r) => r.cod === o.referenciaCod)
        return (
          o.codigoSatelite.toUpperCase().includes(q) ||
          o.referenciaCod.toUpperCase() === q ||
          (ref?.nombre.toUpperCase().includes(q) ?? false) ||
          String(o.numero) === q
        )
      })
      .map((o) => {
        const bal = o.anulada ? null : balanceSeguro(datos, o)
        const sat = maestros.terceros.find((t) => t.id === o.sateliteId)
        const ref = maestros.referencias.find((r) => r.cod === o.referenciaCod)
        let etapa = ''
        if (bal) {
          etapa = NOMBRE_ETAPA[bal.etapaActual]
          const p = bal.procesos.find((x) => x.proceso === bal.etapaActual)
          const ter = p?.terceroId ? maestros.terceros.find((t) => t.id === p.terceroId) : undefined
          if (ter) etapa += ` · ${ter.nombre}`
          if (p?.atrasado) etapa += ' · ATRASADO'
          const enArreglo = (bal.arreglos ?? []).filter((a) => a.enPoder > 0)
          if (bal.etapaActual === 'ARREGLO') {
            const nombres = [...new Set(enArreglo.map((a) => maestros.terceros.find((t) => t.id === a.terceroId)?.nombre ?? a.terceroId))]
            if (nombres.length) etapa += ` · ${nombres.join(', ')}`
            if (enArreglo.some((a) => a.atrasado)) etapa += ' · ATRASADO'
          } else if ((bal.enArreglo ?? 0) > 0) {
            etapa += ` · ${bal.enArreglo} en arreglo`
          }
        }
        const atrasado = (bal?.procesos.some((p) => p.atrasado && p.enPoder > 0) ?? false) ||
          (bal?.arreglos ?? []).some((a) => a.atrasado && a.enPoder > 0)
        return { o, bal, sat, ref, etapa, atrasado }
      })
  }, [datos, sateliteId, estado, buscar, verAnuladas])

  if (error) return <section className="page"><h1>Órdenes de corte</h1><p className="err">{textoError(error)}</p></section>
  if (!datos) return <section className="page"><h1>Órdenes de corte</h1><p className="muted">Cargando…</p></section>

  const satelites = datos.maestros.terceros.filter((t) => t.tipo === 'SATELITE')
  const totalPiezas = filas.reduce((acc, f) => acc + (f.o.anulada ? 0 : totalDe(f.o.curva)), 0)

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1>Órdenes de corte</h1>
        <Link to="/cortes/nueva" className={`btn primary ${s.btnGrande}`}>+ Nueva orden de corte</Link>
      </div>

      <div className="panel">
        <div className={s.filtros}>
          <label>
            Buscar
            <input
              type="search" placeholder="WA014, Skinny, SK…" value={buscar}
              onChange={(e) => setBuscar(e.target.value)} autoCapitalize="characters"
            />
          </label>
          <label>
            Satélite
            <select value={sateliteId} onChange={(e) => setSateliteId(e.target.value)}>
              <option value="">Todos</option>
              {satelites.map((t) => <option key={t.id} value={t.id}>{t.prefijo} · {t.nombre}</option>)}
            </select>
          </label>
          <label>
            Estado
            <select value={estado} onChange={(e) => setEstado(e.target.value as EstadoLote | '')}>
              <option value="">Todos</option>
              {ESTADOS.map((x) => <option key={x} value={x}>{NOMBRE_ESTADO[x]}</option>)}
            </select>
          </label>
          <label className={s.check}>
            <input type="checkbox" checked={verAnuladas} onChange={(e) => setVerAnuladas(e.target.checked)} />
            Mostrar anuladas
          </label>
        </div>
      </div>

      <p className="muted">
        {filas.length === 1 ? '1 orden' : `${num(filas.length)} órdenes`} · {num(totalPiezas)} piezas cortadas
      </p>

      {filas.length === 0 ? (
        <div className="panel">
          <p>No hay órdenes {datos.ordenes.length ? 'con esos filtros' : 'todavía'}.</p>
          {!datos.ordenes.length && (
            <p className="muted">Crea la primera con “Nueva orden de corte” o carga datos de ejemplo en Maestros.</p>
          )}
        </div>
      ) : (
        <div className={s.lista}>
          {filas.map(({ o, sat, ref, etapa, atrasado }) => (
            <Link key={o.id} to={`/lotes/${o.id}`} className={`${s.fila} ${o.anulada ? s.anulada : ''}`}>
              <div>
                <div className={`codigo ${s.codigoGrande}`}>{o.codigoSatelite}</div>
                <small className="muted">N.º {o.numero}</small>
              </div>
              <div className={s.filaCentro}>
                <b>{ref?.nombre ?? o.referenciaCod} <span className="muted">({o.referenciaCod})</span></b>
                <div className="muted">{sat?.nombre ?? 'Satélite desconocido'} · {fecha(o.fecha)}</div>
                {etapa && <div style={{ color: atrasado ? 'var(--bad)' : undefined }}>{etapa}</div>}
                {o.reemplazaAId && !o.anulada && (
                  <div className="muted">Reemplaza a {datos.ordenes.find((x) => x.id === o.reemplazaAId)?.codigoSatelite ?? 'otra orden'}</div>
                )}
                {o.anulada && (
                  <div className="muted">
                    Anulada: {o.anulada.motivo}
                    {o.anulada.reemplazadaPorId && (() => {
                      const r = datos.ordenes.find((x) => x.id === o.anulada?.reemplazadaPorId)
                      return r ? ` · ahora es ${r.codigoSatelite}` : ''
                    })()}
                  </div>
                )}
              </div>
              <div className={s.filaDerecha}>
                <span className={s.total}>{num(totalDe(o.curva))}</span>
                <span className={CHIP_ESTADO[o.estado]}>{NOMBRE_ESTADO[o.estado]}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
