import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { saldoRollos } from '../../domain/materiales'
import type { NuevoRollo, RolloTela, StockMaterial } from '../../domain/types'
import { fecha, hoy, metros, money, num } from '../format'
import { useUsuario, type Datos } from '../hooks'
import { Confirmar } from './comun'
import { dec, decimal, intentar, textoError } from './util'
import s from './inventario.module.css'

/** onCambio: recarga los datos después de guardar (por si el aviso del repo no llega). */
export function TabTelas({ datos, stock, onCambio }: { datos: Datos; stock: StockMaterial[]; onCambio: () => void }) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const [entrada, setEntrada] = useState<{ telaId?: string } | null>(null)
  const [hecho, setHecho] = useState<RolloTela[] | null>(null)
  const [saldos, errSaldos] = intentar(() => saldoRollos(datos.rollos, datos.movimientos), new Map<string, number>())

  const telas = stock.filter((x) => x.material === 'TELA')

  return (
    <>
      {hecho && (
        <div className={`panel ${s.ok}`}>
          <b>Listo: {hecho.length} rollo{hecho.length === 1 ? '' : 's'} ingresado{hecho.length === 1 ? '' : 's'}</b>{' '}
          ({hecho[0]?.codigo}{hecho.length > 1 ? ` – ${hecho[hecho.length - 1].codigo}` : ''}) ·{' '}
          {metros(hecho.reduce((a, r) => a + r.metros, 0))}
          <div className={s.acciones}>
            <Link className="btn primary" to={`/etiquetas?rollos=${hecho.map((r) => r.id).join(',')}`}>
              Imprimir rótulos de los rollos
            </Link>
            <button type="button" className="btn" onClick={() => setHecho(null)}>Cerrar</button>
          </div>
        </div>
      )}

      {entrada ? (
        <EntradaTela
          datos={datos}
          telaInicial={entrada.telaId}
          onCancelar={() => setEntrada(null)}
          onListo={(r) => { setEntrada(null); setHecho(r); setAbierta(r[0]?.telaId ?? null); onCambio() }}
        />
      ) : (
        <div className={s.acciones}>
          <button type="button" className="btn primary" onClick={() => { setHecho(null); setEntrada({ telaId: abierta ?? undefined }) }}>
            + Entrada de tela
          </button>
        </div>
      )}

      {errSaldos && <p className="err">Saldo por rollo aún no disponible: {errSaldos}</p>}
      {telas.length === 0 && <p className="muted panel">No hay telas activas. Créalas en Maestros → Telas.</p>}

      <div className={s.lista}>
        {telas.map((t) => {
          const tela = datos.maestros.telas.find((x) => x.id === t.materialId)
          const rollos = datos.rollos.filter((r) => r.telaId === t.materialId)
          const negativos = rollos.filter((r) => (saldos.get(r.id) ?? 0) < -0.005).length
          const alerta = t.bajoMinimo || t.saldo < 0 || negativos > 0
          const open = abierta === t.materialId
          return (
            <div key={t.materialId}>
              <button
                type="button"
                className={`${s.fila} ${open ? s.abierta : ''} ${alerta ? s.alertaFila : ''}`}
                aria-expanded={open}
                onClick={() => setAbierta(open ? null : t.materialId)}
              >
                <div>
                  <b>{t.nombre}</b>{tela?.color ? <span className="muted"> · {tela.color}</span> : null}
                  <div className={s.peq}>
                    {num(t.rollosConSaldo ?? 0)} rollo{t.rollosConSaldo === 1 ? '' : 's'} ·{' '}
                    ancho prom. <b>{t.anchoPromedioM ? metros(t.anchoPromedioM) : '—'}</b>
                    {tela?.anchoM ? ` (nominal ${metros(tela.anchoM)})` : ''} · {money(t.valor)}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                    {t.bajoMinimo && <span className="chip bad">Bajo mínimo ({metros(t.stockMinimo ?? 0)})</span>}
                    {negativos > 0 && <span className="chip bad">{negativos} rollo{negativos === 1 ? '' : 's'} en negativo</span>}
                  </div>
                </div>
                <div className={s.filaDer}>
                  <div className={`${s.grande} ${t.saldo < 0 ? s.rojo : ''}`}>{metros(t.saldo)}</div>
                  <div className={s.peq}>{open ? 'Cerrar ▲' : 'Ver rollos ▼'}</div>
                </div>
              </button>
              {open && (
                <DetalleTela
                  rollos={rollos} saldos={saldos} datos={datos} onCambio={onCambio}
                  onEntrada={() => { setHecho(null); setEntrada({ telaId: t.materialId }) }}
                />
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

function DetalleTela(props: {
  rollos: RolloTela[]; saldos: Map<string, number>; onEntrada: () => void; datos: Datos; onCambio: () => void
}) {
  const [todos, setTodos] = useState(false)
  const [usuario] = useUsuario()
  const [errAcabo, setErrAcabo] = useState<string | null>(null)
  /**
   * "Se acabó": el rollo se terminó en la mesa pero el sistema todavía le ve metros. Esa diferencia es lo que el
   * proveedor despachó de menos: se deja en el kardex como AJUSTE negativo para que el saldo quede en 0.
   */
  async function seAcabo(r: RolloTela, saldo: number) {
    const ok = window.confirm(
      `Vas a CERRAR el rollo ${r.codigo}: el sistema le ve ${dec(saldo)} m que ya no están.\n` +
      `Queda como faltante del proveedor${r.factura ? ` (factura ${r.factura})` : ''}. ¿Seguro?`,
    )
    if (!ok) return
    setErrAcabo(null)
    try {
      await props.datos.repo.registrarMovimientoMaterial({
        fecha: hoy(), tipo: 'AJUSTE', material: 'TELA', materialId: r.telaId, rolloId: r.id,
        cantidad: -Math.round(saldo * 100) / 100, documento: r.factura,
        observaciones: `Rollo ${r.codigo} terminado: faltaron ${dec(saldo)} m frente a lo facturado`,
        registradoPor: usuario.trim() || 'Sin nombre',
      })
      props.onCambio()
    } catch (e) {
      setErrAcabo(textoError(e))
    }
  }
  const ordenados = [...props.rollos].sort((a, b) => b.codigo.localeCompare(a.codigo))
  const visibles = todos ? ordenados : ordenados.filter((r) => Math.abs(props.saldos.get(r.id) ?? r.metros) > 0.005)
  const hayNegativos = visibles.some((r) => (props.saldos.get(r.id) ?? 0) < -0.005)
  return (
    <div className="panel" style={{ marginTop: 6 }}>
      <div className={s.acciones} style={{ marginTop: 0 }}>
        <label className={s.check}>
          <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver también los agotados
        </label>
        {visibles.length > 0 && (
          <Link className="btn" to={`/etiquetas?rollos=${visibles.map((r) => r.id).join(',')}`}>Rótulos ({visibles.length})</Link>
        )}
        <button type="button" className="btn" onClick={props.onEntrada}>+ Entrada de esta tela</button>
      </div>
      {hayNegativos && (
        <p className={s.aviso}>Los rollos en rojo quedaron con saldo negativo: <b>se anotó más tela de la que traía el rollo</b>.
          Revisa el consumo anotado en la orden, o el rollo traía más metros de los facturados.</p>
      )}
      <p className="muted" style={{ fontSize: 13 }}>Si un rollo se terminó en la mesa y aquí todavía tiene metros, toca
        <b> Se acabó</b>: esa diferencia es lo que el proveedor despachó de menos.</p>
      {errAcabo && <p className="err">{errAcabo}</p>}
      {visibles.length === 0 ? <p className="muted">No hay rollos {todos ? '' : 'con saldo '}de esta tela.</p> : (
        <div className="scroll">
          <table className={s.tabla}>
            <thead>
              <tr>
                <th>Rollo</th><th>Entrada</th><th>Proveedor</th><th>Factura</th><th>Partida</th>
                <th className="n">Ancho</th><th className="n">Metros ini.</th><th className="n">Saldo</th><th></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((r) => {
                const saldo = props.saldos.get(r.id) ?? r.metros
                const neg = saldo < -0.005
                return (
                  <tr key={r.id} className={neg ? s.rojoFila : ''}>
                    <td className="codigo">{r.codigo}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fecha(r.fechaEntrada)}</td>
                    <td>{r.proveedor ?? ''}</td>
                    <td>{r.factura ?? ''}</td>
                    <td>{r.partida ?? ''}</td>
                    <td className="n">{dec(r.anchoM)}</td>
                    <td className="n">{dec(r.metros)}</td>
                    <td className={`n ${neg ? s.rojo : ''}`}>
                      {dec(saldo)}{neg && <div style={{ fontSize: 12, fontWeight: 400, whiteSpace: 'normal' }}>revisa el consumo</div>}
                    </td>
                    <td>
                      {saldo > 0.005 && (
                        <button type="button" className="btn" onClick={() => void seAcabo(r, saldo)}>Se acabó</button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Entrada de tela

interface FilaRollo { metros: string; ancho: string }

function EntradaTela(props: {
  datos: Datos
  telaInicial?: string
  onCancelar: () => void
  onListo: (r: RolloTela[]) => void
}) {
  const { datos } = props
  const telas = datos.maestros.telas.filter((t) => t.activo)
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [telaId, setTelaId] = useState(props.telaInicial ?? '')
  const tela = telas.find((t) => t.id === telaId)
  const [f, setF] = useState(hoy())
  const [proveedor, setProveedor] = useState(tela?.proveedor ?? '')
  const [factura, setFactura] = useState('')
  const [partida, setPartida] = useState('')
  const [costo, setCosto] = useState(tela?.precioMetro ? String(tela.precioMetro) : '')
  const [filas, setFilas] = useState<FilaRollo[]>([{ metros: '', ancho: '' }, { metros: '', ancho: '' }, { metros: '', ancho: '' }])
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const enfocar = useRef<number | null>(null)

  useEffect(() => {
    if (enfocar.current === null) return
    const el = document.querySelector<HTMLInputElement>(`[data-rollo-metros="${enfocar.current}"]`)
    el?.focus()
    enfocar.current = null
  }, [filas.length])

  function elegirTela(id: string) {
    setTelaId(id)
    const t = telas.find((x) => x.id === id)
    if (t?.proveedor && !proveedor) setProveedor(t.proveedor)
    if (t?.precioMetro) setCosto(String(t.precioMetro))
  }

  function agregar(n: number) {
    setFilas((fs) => {
      const ancho = [...fs].reverse().find((x) => x.ancho.trim())?.ancho ?? ''
      enfocar.current = fs.length
      return [...fs, ...Array.from({ length: n }, () => ({ metros: '', ancho }))]
    })
  }
  const cambiar = (i: number, campo: keyof FilaRollo, v: string) =>
    setFilas((fs) => fs.map((x, j) => (j === i ? { ...x, [campo]: v.replace(/[^\d.,]/g, '') } : x)))
  const quitar = (i: number) => setFilas((fs) => (fs.length > 1 ? fs.filter((_, j) => j !== i) : fs))

  // Validación
  const usadas = filas.map((x, i) => ({ ...x, i })).filter((x) => x.metros.trim() || x.ancho.trim())
  const errores: string[] = []
  if (!telaId) errores.push('Elige la tela.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) errores.push('Escribe la fecha de entrada.')
  if (usadas.length === 0) errores.push('Escribe al menos un rollo (metros y ancho).')
  for (const x of usadas) {
    const m = decimal(x.metros)
    const a = decimal(x.ancho)
    if (!(m > 0)) errores.push(`Rollo ${x.i + 1}: escribe los metros.`)
    if (!(a > 0)) errores.push(`Rollo ${x.i + 1}: escribe el ancho medido.`)
    else if (a < 0.5 || a > 3.5) errores.push(`Rollo ${x.i + 1}: el ancho ${dec(a)} m no parece real (va en metros, ej. 1,52).`)
  }
  if (!quien.trim()) errores.push('Escribe quién registra.')
  const totalM = usadas.reduce((a, x) => a + (decimal(x.metros) || 0), 0)
  const anchoProm = totalM > 0 ? usadas.reduce((a, x) => a + (decimal(x.metros) || 0) * (decimal(x.ancho) || 0), 0) / totalM : 0
  const costoMetro = Math.round(Number(costo.replace(/\D/g, '')) || 0)

  async function guardar() {
    setGuardando(true)
    setErr(null)
    try {
      const nuevos: NuevoRollo[] = usadas.map((x) => ({
        telaId,
        fechaEntrada: f,
        proveedor: proveedor.trim() || undefined,
        factura: factura.trim() || undefined,
        partida: partida.trim() || undefined,
        metros: Math.round(decimal(x.metros) * 100) / 100,
        anchoM: Math.round(decimal(x.ancho) * 1000) / 1000,
        costoMetro: costoMetro || undefined,
        registradoPor: quien.trim(),
      }))
      const r = await datos.repo.registrarRollos(nuevos)
      setUsuario(quien.trim())
      props.onListo(r)
    } catch (e) {
      setErr(textoError(e))
      setConfirmando(false)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="panel">
      <h2 className={s.formTitulo}>Entrada de tela</h2>
      <div className={s.grid2}>
        <label>Tela
          <select value={telaId} onChange={(e) => elegirTela(e.target.value)}>
            <option value="">— Elige —</option>
            {telas.map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.color ? ` · ${t.color}` : ''}</option>)}
          </select>
        </label>
        <label>Fecha de entrada<input type="date" value={f} onChange={(e) => setF(e.target.value)} /></label>
        <label>Proveedor<input value={proveedor} onChange={(e) => setProveedor(e.target.value)} placeholder="Invertex" /></label>
        <label>Factura<input value={factura} onChange={(e) => setFactura(e.target.value)} placeholder="FV-1234" /></label>
        <label>Partida<input value={partida} onChange={(e) => setPartida(e.target.value)} placeholder="Lote de tintura" /></label>
        <label>Costo por metro<input inputMode="numeric" value={costo} onChange={(e) => setCosto(e.target.value.replace(/\D/g, ''))} placeholder="12600" /></label>
      </div>

      <p className="muted" style={{ margin: '4px 0' }}>
        Un renglón por rollo. Mide el ancho en bodega (ej. 1,52). Enter en el ancho agrega otro rollo.
      </p>
      <table className={s.rollos}>
        <thead><tr><th></th><th className="n">Metros</th><th className="n">Ancho medido (m)</th><th></th></tr></thead>
        <tbody>
          {filas.map((x, i) => (
            <tr key={i}>
              <td className={s.numFila}>{i + 1}</td>
              <td>
                <input
                  data-rollo-metros={i} inputMode="decimal" aria-label={`Metros del rollo ${i + 1}`}
                  value={x.metros} placeholder="52,3" onChange={(e) => cambiar(i, 'metros', e.target.value)}
                />
              </td>
              <td>
                <input
                  inputMode="decimal" aria-label={`Ancho del rollo ${i + 1}`}
                  value={x.ancho} placeholder={tela?.anchoM ? dec(tela.anchoM) : '1,50'}
                  onChange={(e) => cambiar(i, 'ancho', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (i === filas.length - 1) agregar(1)
                      else document.querySelector<HTMLInputElement>(`[data-rollo-metros="${i + 1}"]`)?.focus()
                    }
                  }}
                />
              </td>
              <td><button type="button" className={s.quitar} aria-label={`Quitar rollo ${i + 1}`} onClick={() => quitar(i)}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={s.acciones}>
        <button type="button" className="btn" onClick={() => agregar(1)}>+ 1 rollo</button>
        <button type="button" className="btn" onClick={() => agregar(5)}>+ 5 rollos</button>
      </div>
      <div className={s.total}>
        {usadas.length} rollo{usadas.length === 1 ? '' : 's'} · {metros(totalM)}
        {anchoProm > 0 && <span className="muted" style={{ fontWeight: 400 }}> · ancho prom. {metros(anchoProm)}</span>}
        {costoMetro > 0 && totalM > 0 && <span className="muted" style={{ fontWeight: 400 }}> · {money(totalM * costoMetro)}</span>}
      </div>

      <label style={{ maxWidth: 320 }}>Quién registra<input value={quien} onChange={(e) => setQuien(e.target.value)} /></label>

      {err && <p className="err" style={{ marginTop: 10 }}>{err}</p>}
      {errores.length > 0 && usadas.length > 0 && <p className="err" style={{ marginTop: 10 }}>{errores.join('\n')}</p>}

      <div className={s.acciones}>
        <button type="button" className="btn primary" disabled={errores.length > 0} onClick={() => setConfirmando(true)}>Guardar entrada</button>
        <button type="button" className="btn" onClick={props.onCancelar}>Cancelar</button>
      </div>

      {confirmando && (
        <Confirmar
          texto={<>Vas a <b>INGRESAR {usadas.length} rollo{usadas.length === 1 ? '' : 's'} · {metros(totalM)}</b> de <b>{tela?.nombre}</b>{proveedor.trim() ? <> de {proveedor.trim()}</> : null}{factura.trim() ? <> (factura {factura.trim()})</> : null}</>}
          detalle={<p className="muted" style={{ margin: 0 }}>Ancho promedio {metros(anchoProm)}{costoMetro ? ` · ${money(costoMetro)}/m · total ${money(totalM * costoMetro)}` : ''} · {fecha(f)}</p>}
          guardando={guardando}
          onSi={() => void guardar()}
          onNo={() => setConfirmando(false)}
        />
      )}
    </div>
  )
}
