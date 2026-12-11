import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ConsumoRollo, OrdenCorte } from '../../domain/types'
import { useUsuario, type Datos } from '../hooks'
import { fecha, metros, num } from '../format'
import { infoTelas, rollosDeTela, saldosSeguro, telaEstimadaSegura } from './materiales'
import { decimal, leerNumero, textoError, totalDe } from './util'
import s from './cortes.module.css'

const r2 = (v: number) => Math.round(v * 100) / 100

/**
 * Registrar de qué rollos salió la tela de una orden (dueño: cortes).
 * Lo usa ui/pages/Lote.tsx (flujo) en la sección "Tela usada". Contrato fijo: default export, props { orden, datos }.
 */
export default function ConsumoTela({ orden, datos }: { orden: OrdenCorte; datos: Datos }) {
  const { maestros } = datos
  const [usuario, setUsuario] = useUsuario()
  const [editando, setEditando] = useState(false)
  const [telaElegida, setTelaElegida] = useState('')
  /** rolloId → metros escritos. */
  const [valores, setValores] = useState<Record<string, string>>({})
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)

  const saldos = useMemo(() => saldosSeguro(datos), [datos])
  const ref = maestros.referencias.find((r) => r.cod === orden.referenciaCod)
  const telaId = orden.telaId ?? (telaElegida || ref?.telaIds?.[0] || '')
  const tela = maestros.telas.find((t) => t.id === telaId)
  const info = infoTelas(datos).get(telaId)
  const piezas = totalDe(orden.curva)
  const estimada = telaEstimadaSegura(ref, piezas, info?.anchoPromedioM, orden.trazo)
  const actual = orden.consumoTela ?? []
  const actualDe = (id: string) => actual.find((c) => c.rolloId === id)?.metros ?? 0
  /** Lo que el rollo tendría si se deshace el consumo actual de esta orden. */
  const disponibleDe = (id: string) => r2((saldos.get(id) ?? 0) + actualDe(id))
  const rollos = rollosDeTela(datos, telaId).filter((r) => disponibleDe(r.id) > 0.005 || actualDe(r.id) > 0)

  const consumos: ConsumoRollo[] = Object.entries(valores)
    .map(([rolloId, v]) => ({ rolloId, metros: r2(leerNumero(v) ?? 0) }))
    .filter((c) => c.metros > 0)
  const total = r2(consumos.reduce((a, c) => a + c.metros, 0))
  const negativos = consumos
    .map((c) => ({ c, rollo: datos.rollos.find((r) => r.id === c.rolloId), queda: r2(disponibleDe(c.rolloId) - c.metros) }))
    .filter((x) => x.queda < 0)
  const malos = Object.values(valores).some((v) => v.trim() && (leerNumero(v) === undefined || (leerNumero(v) ?? 0) < 0))

  function empezar() {
    setValores(Object.fromEntries(actual.map((c) => [c.rolloId, decimal(c.metros)])))
    setEditando(true)
    setError(null)
    setHecho(null)
  }

  /** Llena los rollos en orden (el primero que entró, primero que sale) hasta completar lo estimado. */
  function repartir() {
    let falta = r2(estimada?.porTrazo ?? estimada?.porConsumo ?? 0)
    const v: Record<string, string> = {}
    for (const r of rollos) {
      if (falta <= 0) break
      const saca = r2(Math.min(disponibleDe(r.id), falta))
      if (saca <= 0) continue
      v[r.id] = decimal(saca)
      falta = r2(falta - saca)
    }
    setValores(v)
  }

  function revisar() {
    setError(null)
    if (malos) { setError('Revisa los metros: escribe números como 12,5.'); return }
    if (!usuario.trim()) { setError('Escribe tu nombre (quién registra).'); return }
    if (!consumos.length && !actual.length) { setError('Escribe los metros de al menos un rollo.'); return }
    setConfirmando(true)
  }

  async function guardar() {
    setGuardando(true)
    try {
      await datos.repo.registrarConsumoCorte(orden.id, consumos, usuario.trim())
      setHecho(consumos.length ? `Listo: se descontaron ${metros(total)} de ${consumos.length} rollo${consumos.length === 1 ? '' : 's'}.` : 'Listo: se quitó el consumo de tela.')
      setConfirmando(false)
      setEditando(false)
    } catch (e) {
      setError(textoError(e))
    } finally {
      setGuardando(false)
    }
  }

  const codigoRollo = (id: string) => datos.rollos.find((r) => r.id === id)?.codigo ?? '—'

  return (
    <div>
      <div className={s.datosTela} style={{ marginTop: 0 }}>
        <div><span>Tela</span><b style={{ fontSize: 16 }}>{tela?.nombre ?? 'Sin tela'}</b><small>{tela?.color ?? ''}</small></div>
        <div><span>Usada</span><b>{orden.telaUsada !== undefined ? `${decimal(orden.telaUsada)} ${orden.unidadTela}` : '—'}</b>
          <small>{actual.length ? `de ${actual.length} rollo${actual.length === 1 ? '' : 's'}` : 'sin rollos'}</small></div>
        <div><span>Estimada ({num(piezas)} pzs)</span><b>{estimada?.porConsumo != null ? metros(estimada.porConsumo) : '—'}</b>
          <small>{estimada?.porTrazo != null ? `por trazo ${metros(estimada.porTrazo)}` : 'por consumo'}</small></div>
      </div>
      {hecho && <p className={s.ok}>{hecho}</p>}

      {!editando && actual.length > 0 && (
        <div className="scroll" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Rollo</th><th>Partida</th><th className="n">Ancho</th><th className="n">Metros</th><th className="n">Saldo hoy</th></tr></thead>
            <tbody>
              {actual.map((c) => {
                const r = datos.rollos.find((x) => x.id === c.rolloId)
                const saldo = saldos.get(c.rolloId) ?? 0
                return (
                  <tr key={c.rolloId}>
                    <td><b className="codigo">{r?.codigo ?? '—'}</b></td>
                    <td>{r?.partida ?? ''}</td>
                    <td className="n">{r ? decimal(r.anchoM) : ''}</td>
                    <td className="n">{decimal(c.metros)}</td>
                    <td className="n" style={{ color: saldo < 0 ? 'var(--bad)' : undefined }}>{decimal(saldo)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {!editando && !orden.anulada && (
        <div className={s.acciones}>
          <button type="button" className={`btn ${actual.length ? '' : 'primary'}`} onClick={empezar}>
            {actual.length ? 'Cambiar rollos usados' : 'Anotar de qué rollos salió la tela'}
          </button>
        </div>
      )}

      {editando && (
        <div style={{ marginTop: 12 }}>
          {!orden.telaId && (
            <label style={{ marginBottom: 10 }}>
              Tela de la orden
              <select value={telaId} onChange={(e) => { setTelaElegida(e.target.value); setValores({}) }}>
                <option value="">— Elige la tela —</option>
                {maestros.telas.filter((t) => t.activo).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </label>
          )}
          {!telaId ? (
            <p className="muted">Elige la tela para ver sus rollos.</p>
          ) : rollos.length === 0 ? (
            <p className={s.aviso}>
              No hay rollos con saldo de {tela?.nombre}. Registra la entrada de rollos en <Link to="/inventario">Inventario</Link>.
            </p>
          ) : (
            <>
              <p className="muted" style={{ margin: '0 0 4px', fontSize: 14 }}>Escribe cuántos metros salieron de cada rollo.</p>
              {rollos.map((r) => {
                const v = valores[r.id] ?? ''
                const m = leerNumero(v) ?? 0
                const queda = r2(disponibleDe(r.id) - m)
                return (
                  <div key={r.id} className={s.filaRollo}>
                    <b className="codigo">{r.codigo}</b>
                    <div style={{ minWidth: 0 }}>
                      <div>Saldo <b>{metros(disponibleDe(r.id))}</b> · ancho {decimal(r.anchoM)} m</div>
                      <small className="muted">
                        {r.partida ? `Partida ${r.partida} · ` : ''}{r.factura ? `${r.factura} · ` : ''}entró {fecha(r.fechaEntrada)}
                      </small>
                      {m > 0 && queda < 0 && <div className={s.negativo}>Quedaría con {decimal(queda)} m</div>}
                    </div>
                    <input
                      inputMode="decimal" aria-label={`Metros del rollo ${r.codigo}`} value={v} placeholder="0"
                      onChange={(e) => setValores({ ...valores, [r.id]: e.target.value })}
                    />
                  </div>
                )
              })}
              <div className={s.estimada}>
                <div>Total: <b>{metros(total)}</b> en {consumos.length} rollo{consumos.length === 1 ? '' : 's'}</div>
                <div className="muted">
                  Estimado por consumo {estimada?.porConsumo != null ? metros(estimada.porConsumo) : '—'}
                  {estimada?.porTrazo != null ? ` · por trazo ${metros(estimada.porTrazo)}` : ''}
                  {estimada?.porConsumo != null && total > 0
                    ? ` · diferencia ${total >= estimada.porConsumo ? '+' : ''}${decimal(r2(total - estimada.porConsumo))} m`
                    : ''}
                </div>
              </div>
              {negativos.map(({ rollo, queda }) => (
                <p key={rollo?.id} className={s.aviso} style={{ margin: '8px 0 0' }}>
                  El rollo {rollo?.codigo} quedaría con {decimal(queda)} m: se estaría anotando más tela de la que traía el rollo. Revisa los metros.
                  Se guarda igual y queda a la vista en el kardex.
                </p>
              ))}
            </>
          )}
          {!usuario.trim() && (
            <label style={{ marginTop: 10 }}>
              Tu nombre (quién registra)
              <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Ej. Julián" autoComplete="name" />
            </label>
          )}
          {error && !confirmando && <p className="err" role="alert">{error}</p>}
          <div className={s.acciones}>
            {rollos.length > 0 && estimada && (estimada.porTrazo ?? estimada.porConsumo) != null && (
              <button type="button" className="btn" onClick={repartir}>Repartir lo estimado</button>
            )}
            <button type="button" className="btn primary" onClick={revisar}>Revisar y guardar</button>
            <button type="button" className="btn" onClick={() => { setEditando(false); setError(null) }}>Cancelar</button>
          </div>
        </div>
      )}

      {confirmando && (
        <div className={s.confirmar} role="dialog" aria-modal="true" aria-labelledby="confirmar-tela">
          <div className={s.confirmarCaja}>
            <p id="confirmar-tela" className={s.confirmarTexto}>
              {consumos.length ? (
                <>Vas a DESCONTAR <b>{metros(total)}</b> de {tela?.nombre ?? 'tela'} ({consumos.length} rollo{consumos.length === 1 ? '' : 's'}) para <b className="codigo">{orden.codigoSatelite}</b></>
              ) : (
                <>Vas a QUITAR el consumo de tela de <b className="codigo">{orden.codigoSatelite}</b> (los rollos recuperan sus metros)</>
              )}
            </p>
            {consumos.length > 0 && (
              <p className="muted" style={{ margin: 0 }}>
                {consumos.map((c) => `${codigoRollo(c.rolloId)}: ${decimal(c.metros)} m`).join(' · ')}
                {actual.length ? <><br />Reemplaza lo anotado antes ({decimal(orden.telaUsada)} m).</> : null}
              </p>
            )}
            {negativos.length > 0 && (
              <p className="err" style={{ margin: 0 }}>
                {negativos.map((x) => `${x.rollo?.codigo} queda en ${decimal(x.queda)} m`).join(' · ')}
              </p>
            )}
            {error && <p className="err" role="alert">{error}</p>}
            <button type="button" className={`btn ${s.verde}`} onClick={() => void guardar()} disabled={guardando}>
              {guardando ? 'Guardando…' : 'SÍ, GUARDAR'}
            </button>
            <button type="button" className="btn" onClick={() => { setConfirmando(false); setError(null) }} disabled={guardando}>
              Volver a revisar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
