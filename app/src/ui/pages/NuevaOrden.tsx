import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { validarOrdenCorte } from '../../domain/validaciones'
import type { Categoria, Curva, NuevaOrdenCorte, Proceso, StockMaterial, Tela, Tercero, Trazo } from '../../domain/types'
import CurvaGrid from '../components/CurvaGrid'
import { useDatos, useUsuario } from '../hooks'
import { hoy, metros, NOMBRE_PROCESO, num } from '../format'
import { balanceSeguro, decimal, leerEntero, leerNumero, siguienteCodigo, textoError, totalDe } from '../cortes/util'
import { infoTelas, insumosSeguro, stockPorId, telaEstimadaSegura, type InfoTela } from '../cortes/materiales'
import s from '../cortes/cortes.module.css'

const CATEGORIAS: Record<Categoria, string> = { PT: 'Pantalones', FA: 'Faldas', SH: 'Shorts', CH: 'Chaquetas' }
const MERCADOS = ['Mayorista', 'Detal', 'Madrugón']
/** Clave de la única fila de la cuadrícula de curva (la curva es solo por talla). */
const FILA = 'curva'

function Paso({ n, titulo }: { n: number; titulo: string }) {
  return <h2 className={s.paso}><span className={s.pasoNum}>{n}</span>{titulo}</h2>
}

export default function NuevaOrden() {
  const { datos, error: errorCarga } = useDatos()
  const [usuario, setUsuario] = useUsuario()
  const navigate = useNavigate()

  // 1–2
  const [refCod, setRefCod] = useState('')
  const [sateliteId, setSateliteId] = useState('')
  // 3
  const [curva, setCurva] = useState<Curva>({})
  // 4
  const [telaId, setTelaId] = useState('')
  const [telaUsada, setTelaUsada] = useState('')
  const [unidadTela, setUnidadTela] = useState<'m' | 'kg'>('m')
  const [ancho, setAncho] = useState('')
  const [largo, setLargo] = useState('')
  const [capas, setCapas] = useState('')
  const [piezasTrazadas, setPiezasTrazadas] = useState('')
  const [balaca, setBalaca] = useState(false)
  const [fechaTrazo, setFechaTrazo] = useState('')
  const [fechaOrden, setFechaOrden] = useState(hoy())
  const [fechaCorte, setFechaCorte] = useState(hoy())
  const [coleccion, setColeccion] = useState('')
  const [mercado, setMercado] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [observaciones, setObservaciones] = useState('')
  const [cortadoPor, setCortadoPor] = useState('')
  const [revisadoPor, setRevisadoPor] = useState('')
  // 5
  const [garra, setGarra] = useState(false)
  const [tintoreriaId, setTintoreriaId] = useState<string | null>(null)
  const [acabadosId, setAcabadosId] = useState<string | null>(null)

  const [errores, setErrores] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)

  const ref = datos?.maestros.referencias.find((r) => r.cod === refCod)
  const sat = datos?.maestros.terceros.find((t) => t.id === sateliteId)
  const total = totalDe(curva)

  // Carga actual de cada satélite: lo que tiene en su poder y lo cortado que aún no le han enviado.
  const carga = useMemo(() => {
    const m = new Map<string, { enPoder: number; porEnviar: number }>()
    if (!datos) return m
    for (const o of datos.ordenes) {
      if (o.anulada) continue
      const bal = balanceSeguro(datos, o)
      if (!bal) continue
      for (const p of bal.procesos) {
        if (!p.terceroId || p.enPoder <= 0) continue
        const x = m.get(p.terceroId) ?? { enPoder: 0, porEnviar: 0 }
        x.enPoder += p.enPoder
        m.set(p.terceroId, x)
      }
      // Los arreglos también los tiene el taller en su poder.
      for (const a of bal.arreglos ?? []) {
        if (a.enPoder <= 0) continue
        const x = m.get(a.terceroId) ?? { enPoder: 0, porEnviar: 0 }
        x.enPoder += a.enPoder
        m.set(a.terceroId, x)
      }
      const conf = bal.procesos.find((p) => p.proceso === 'CONFECCION')
      if (conf && conf.disponibleParaEnviar > 0) {
        const x = m.get(o.sateliteId) ?? { enPoder: 0, porEnviar: 0 }
        x.porEnviar += conf.disponibleParaEnviar
        m.set(o.sateliteId, x)
      }
    }
    return m
  }, [datos])

  const telasInfo = useMemo(() => (datos ? infoTelas(datos) : new Map<string, InfoTela>()), [datos])
  const stock = useMemo(() => (datos ? stockPorId(datos) : new Map<string, StockMaterial>()), [datos])

  if (errorCarga) return <section className="page"><h1>Nueva orden de corte</h1><p className="err">{errorCarga}</p></section>
  if (!datos) return <section className="page"><h1>Nueva orden de corte</h1><p className="muted">Cargando…</p></section>

  const { maestros } = datos
  const referencias = maestros.referencias.filter((r) => r.activo)
  const esChaqueta = ref?.categoria === 'CH'
  const satelitesActivos = maestros.terceros.filter((t) => t.tipo === 'SATELITE' && t.activo)
  const sugerido = (t: Tercero) => esChaqueta && /chaquet/i.test(t.notas ?? '')
  const menosCarga = !esChaqueta && satelitesActivos.length > 1
    ? [...satelitesActivos].sort((a, b) => cargaDe(a) - cargaDe(b))[0]?.id
    : undefined
  function cargaDe(t: Tercero) {
    const c = carga.get(t.id)
    return (c?.enPoder ?? 0) + (c?.porEnviar ?? 0)
  }
  const satelites = [...satelitesActivos].sort((a, b) => Number(sugerido(b)) - Number(sugerido(a)))

  const telasActivas = maestros.telas.filter((t) => t.activo || t.id === telaId)
  const sugeridas = (ref?.telaIds ?? []).map((id) => telasActivas.find((t) => t.id === id)).filter((t): t is Tela => !!t)
  const otrasTelas = telasActivas.filter((t) => !sugeridas.includes(t))
  const tela = maestros.telas.find((t) => t.id === telaId)
  const info = telaId ? telasInfo.get(telaId) : undefined
  const textoTela = (t: Tela) => {
    const i = telasInfo.get(t.id)
    const partes = [t.nombre, t.color]
    if (i?.rollos) partes.push(`${metros(i.metros)} en ${i.rollos} rollo${i.rollos === 1 ? '' : 's'}`)
    else partes.push('sin rollos en bodega')
    return partes.filter(Boolean).join(' · ')
  }
  const largoN = leerNumero(largo)
  const capasN = leerEntero(capas)
  const estimada = telaEstimadaSegura(ref, total, info?.anchoPromedioM, { largoM: largoN, capas: capasN })
  const sinFicha = !!ref && !(ref.ficha?.length)
  const insumos = insumosSeguro(ref, curva, telaId || undefined, datos)
  const filasInsumos = (insumos ?? []).map((x) => {
    const ins = maestros.insumos.find((i) => i.id === x.insumoId)
    const st = stock.get(x.insumoId)
    const disponible = st?.disponible
    return { ...x, nombre: ins?.nombre ?? x.insumoId, unidad: ins?.unidad ?? 'und', disponible, falta: disponible !== undefined && disponible < x.cantidad }
  })
  const faltantes = filasInsumos.filter((x) => x.falta)
  const tintorerias = maestros.terceros.filter((t) => t.tipo === 'TINTORERIA' && t.activo)
  const acabados = maestros.terceros.filter((t) => t.tipo === 'ACABADOS' && t.activo)
  const tinSel = tintoreriaId ?? tintorerias[0]?.id ?? ''
  const acabSel = acabadosId ?? acabados[0]?.id ?? ''
  const codigo = sat ? siguienteCodigo(datos.ordenes, sat) : ''

  function cambiarReferencia(cod: string) {
    setRefCod(cod)
    const nueva = maestros.referencias.find((r) => r.cod === cod)
    if (!nueva) return
    // Conserva lo escrito en las tallas que siguen existiendo.
    setCurva(Object.fromEntries(Object.entries(curva).filter(([t]) => nueva.tallas.includes(t))))
    // Si aún no hay tela y la referencia sugiere una sola, se propone esa.
    if (!telaId && nueva.telaIds?.length === 1) elegirTela(nueva.telaIds[0])
  }

  function elegirTela(id: string) {
    setTelaId(id)
    // El ancho del trazo arranca con el ancho promedio REAL de los rollos (o el nominal si no hay rollos).
    const t = maestros.telas.find((x) => x.id === id)
    const real = telasInfo.get(id)?.anchoPromedioM
    const a = real ?? t?.anchoM
    if (a && !ancho) setAncho(decimal(Math.round(a * 100) / 100))
  }

  function armar(): NuevaOrdenCorte {
    const c: Curva = Object.fromEntries(Object.entries(curva).filter(([, q]) => q > 0))
    const trazo: Trazo = {}
    const a = leerNumero(ancho); if (a !== undefined) trazo.anchoM = a
    const l = leerNumero(largo); if (l !== undefined) trazo.largoM = l
    const cp = leerEntero(capas); if (cp !== undefined) trazo.capas = cp
    const pz = leerEntero(piezasTrazadas); if (pz !== undefined) trazo.piezasTrazadas = pz
    if (fechaTrazo) trazo.fechaTrazo = fechaTrazo
    trazo.balaca = balaca
    const ruta: Proceso[] = garra ? ['CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO'] : ['CONFECCION', 'TINTORERIA', 'ACABADO']
    const planeados: Partial<Record<Proceso, string>> = {}
    if (tinSel) planeados.TINTORERIA = tinSel
    if (acabSel) planeados.ACABADO = acabSel
    if (garra && sateliteId) planeados.GARRA = sateliteId
    const t = (v: string) => v.trim() || undefined
    return {
      sateliteId,
      fecha: fechaOrden || hoy(),
      referenciaCod: refCod,
      coleccion: t(coleccion),
      mercado: t(mercado),
      descripcion: t(descripcion),
      curva: c,
      telaId: telaId || undefined,
      telaUsada: leerNumero(telaUsada),
      unidadTela,
      trazo,
      fechaCorte: fechaCorte || undefined,
      ruta,
      tercerosPlaneados: planeados,
      cortadoPor: t(cortadoPor),
      revisadoPor: t(revisadoPor),
      observaciones: t(observaciones),
      creadoPor: usuario.trim(),
    }
  }

  function revisar() {
    const faltan: string[] = []
    if (!refCod) faltan.push('Elige la referencia (paso 1).')
    if (!sateliteId) faltan.push('Elige el satélite (paso 2).')
    if (total <= 0) faltan.push('Escribe la curva: cuántas piezas por talla (paso 3).')
    if (!usuario.trim()) faltan.push('Escribe tu nombre (quién registra).')
    if (faltan.length) { setErrores(faltan.map((x) => `• ${x}`).join('\n')); return }
    try {
      const v = validarOrdenCorte(armar(), maestros)
      if (v.length) { setErrores(v.map((x) => `• ${x.mensaje}`).join('\n')); return }
    } catch {
      /* si la regla aún no está lista, el repo valida al guardar */
    }
    setErrores(null)
    setConfirmando(true)
  }

  async function crear() {
    setGuardando(true)
    try {
      const o = await datos!.repo.crearOrdenCorte(armar())
      navigate(`/cortes/${o.id}/imprimir`)
    } catch (e) {
      setErrores(textoError(e))
      setGuardando(false)
    }
  }

  return (
    <section className="page">
      <p className="no-print"><Link to="/cortes">← Órdenes de corte</Link></p>
      <h1>Nueva orden de corte</h1>

      {/* 1. Referencia */}
      <div className="panel">
        <Paso n={1} titulo="Referencia" />
        <label>
          ¿Qué se va a cortar?
          <select value={refCod} onChange={(e) => cambiarReferencia(e.target.value)}>
            <option value="">— Elige la referencia —</option>
            {(Object.keys(CATEGORIAS) as Categoria[]).map((cat) => {
              const rs = referencias.filter((r) => r.categoria === cat)
              return rs.length ? (
                <optgroup key={cat} label={CATEGORIAS[cat]}>
                  {rs.map((r) => <option key={r.cod} value={r.cod}>{r.nombre} ({r.cod}) · tallas {r.tallas.join(', ')}</option>)}
                </optgroup>
              ) : null
            })}
          </select>
        </label>
      </div>

      {/* 2. Satélite */}
      <div className="panel">
        <Paso n={2} titulo="Satélite que la va a confeccionar" />
        {satelites.length === 0 && <p className="err">No hay satélites activos. Créalos en Maestros.</p>}
        <div className={s.tarjetas}>
          {satelites.map((t) => {
            const c = carga.get(t.id)
            return (
              <button
                type="button" key={t.id} className={`${s.tarjeta} ${t.id === sateliteId ? s.sel : ''}`}
                onClick={() => setSateliteId(t.id)} aria-pressed={t.id === sateliteId}
              >
                <span className={`codigo ${s.codigoGrande}`}>{t.prefijo}</span>
                <b>{t.nombre}</b>
                <small>En su poder: {num(c?.enPoder ?? 0)}{c?.porEnviar ? ` · por enviarle: ${num(c.porEnviar)}` : ''}</small>
                <span className={s.queda}>Quedará como {siguienteCodigo(datos.ordenes, t)}</span>
                {sugerido(t) && <span className="chip ok">Sugerido para chaquetas</span>}
                {menosCarga === t.id && <span className="chip">Menos carga</span>}
              </button>
            )
          })}
        </div>
      </div>

      {/* 3. Curva */}
      <div className="panel">
        <Paso n={3} titulo="Curva: piezas por talla" />
        {!ref ? (
          <p className="muted">Primero elige la referencia para ver sus tallas.</p>
        ) : (
          <>
            <p className="muted" style={{ marginTop: 0 }}>El color de partida lo da la tela; el tono se decide en tintorería.</p>
            <CurvaGrid
              tallas={ref.tallas}
              filas={[{ key: FILA, label: 'Piezas' }]}
              valores={{ [FILA]: curva }}
              onChange={(v) => setCurva(v[FILA] ?? {})}
            />
          </>
        )}
      </div>

      {/* 4. Tela, trazo y datos */}
      <div className="panel">
        <Paso n={4} titulo="Tela, trazo y datos del corte" />
        <div className={s.grid2}>
          <label style={{ gridColumn: '1 / -1' }}>
            Tela
            <select value={telaId} onChange={(e) => elegirTela(e.target.value)}>
              <option value="">— Sin elegir —</option>
              {sugeridas.length > 0 && (
                <optgroup label={`Sugeridas para ${ref?.nombre ?? 'la referencia'}`}>
                  {sugeridas.map((t) => <option key={t.id} value={t.id}>{textoTela(t)}</option>)}
                </optgroup>
              )}
              <optgroup label={sugeridas.length ? 'Otras telas' : 'Telas'}>
                {otrasTelas.map((t) => <option key={t.id} value={t.id}>{textoTela(t)}</option>)}
              </optgroup>
            </select>
          </label>
        </div>
        {tela && (
          <div className={s.datosTela}>
            <div><span>Ancho promedio real</span><b>{info?.anchoPromedioM ? metros(info.anchoPromedioM) : '—'}</b>
              <small>{info?.anchoPromedioM ? `nominal ${tela.anchoM ? metros(tela.anchoM) : '—'}` : `sin rollos medidos · nominal ${tela.anchoM ? metros(tela.anchoM) : '—'}`}</small></div>
            <div><span>Metros disponibles</span><b>{metros(info?.metros ?? 0)}</b><small>{tela.color ?? ''}</small></div>
            <div><span>Rollos con saldo</span><b>{num(info?.rollos ?? 0)}</b><small><Link to="/inventario">Ver inventario</Link></small></div>
          </div>
        )}
        {ref && total > 0 && (
          <div className={s.estimada}>
            <b>Tela estimada para {num(total)} piezas</b>
            <div>
              Por consumo: <b>{estimada?.porConsumo != null ? metros(estimada.porConsumo) : '—'}</b>
              {estimada?.consumoAjustadoM != null && (
                <small className="muted"> ({decimal(estimada.consumoAjustadoM, 3)} m por prenda{ref.anchoConsumoM && info?.anchoPromedioM ? `, ajustado del ancho ${decimal(ref.anchoConsumoM)} al ${decimal(info.anchoPromedioM)}` : ''})</small>
              )}
              {!ref.consumoTelaM && <small className="muted"> (la referencia no tiene consumo: ponlo en <Link to="/referencias">Referencias</Link>)</small>}
            </div>
            <div>Por trazo (largo × capas): <b>{estimada?.porTrazo != null ? metros(estimada.porTrazo) : '—'}</b></div>
            {tela && info && estimada?.porConsumo != null && estimada.porConsumo > info.metros && (
              <p className="err" style={{ margin: '6px 0 0' }}>
                En bodega hay {metros(info.metros)} de {tela.nombre}: no alcanza para lo estimado.
              </p>
            )}
          </div>
        )}
        <div className={s.grid2} style={{ marginTop: 12 }}>
          <label>
            Unidad de la tela
            <select value={unidadTela} onChange={(e) => setUnidadTela(e.target.value as 'm' | 'kg')}>
              <option value="m">Metros (m)</option>
              <option value="kg">Kilos (kg)</option>
            </select>
          </label>
          <label>
            Tela usada ({unidadTela})
            <input
              inputMode="decimal" value={telaUsada}
              placeholder={estimada?.porConsumo != null && unidadTela === 'm' ? `Estimado ${decimal(estimada.porConsumo)}` : ''}
              onChange={(e) => setTelaUsada(e.target.value)}
            />
          </label>
        </div>
        <p className="muted" style={{ fontSize: 14 }}>
          De qué rollos salió la tela se anota después en el lote (“Tela usada”): eso la descuenta del inventario.
        </p>

        <h3 style={{ margin: '16px 0 8px' }}>Trazo</h3>
        <div className={s.grid2}>
          <label>Ancho (m)<input inputMode="decimal" value={ancho} onChange={(e) => setAncho(e.target.value)} /></label>
          <label>Largo (m)<input inputMode="decimal" value={largo} onChange={(e) => setLargo(e.target.value)} /></label>
          <label>Tendido (capas)<input inputMode="numeric" value={capas} onChange={(e) => setCapas(e.target.value)} /></label>
          <label>Piezas trazadas<input inputMode="numeric" value={piezasTrazadas} onChange={(e) => setPiezasTrazadas(e.target.value)} /></label>
          <label>Fecha de trazo<input type="date" value={fechaTrazo} onChange={(e) => setFechaTrazo(e.target.value)} /></label>
          <label className={s.check}>
            <input type="checkbox" checked={balaca} onChange={(e) => setBalaca(e.target.checked)} /> Lleva balaca
          </label>
        </div>

        <h3 style={{ margin: '16px 0 8px' }}>Datos de la orden</h3>
        <div className={s.grid2}>
          <label>Fecha de la orden<input type="date" value={fechaOrden} onChange={(e) => setFechaOrden(e.target.value)} /></label>
          <label>Fecha de corte<input type="date" value={fechaCorte} onChange={(e) => setFechaCorte(e.target.value)} /></label>
          <label>Colección<input value={coleccion} onChange={(e) => setColeccion(e.target.value)} /></label>
          <label>
            Mercado
            <input list="mercados" value={mercado} onChange={(e) => setMercado(e.target.value)} />
            <datalist id="mercados">{MERCADOS.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          <label>Cortó<input value={cortadoPor} onChange={(e) => setCortadoPor(e.target.value)} /></label>
          <label>Revisó<input value={revisadoPor} onChange={(e) => setRevisadoPor(e.target.value)} /></label>
          <label style={{ gridColumn: '1 / -1' }}>Descripción<input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} /></label>
          <label style={{ gridColumn: '1 / -1' }}>
            Observaciones
            <textarea rows={3} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
          </label>
        </div>
      </div>

      {/* Insumos de la ficha técnica */}
      {ref && (
        <div className="panel">
          <h2 className={s.paso}><span className={s.pasoNum}>✓</span>Insumos que lleva (ficha técnica)</h2>
          {sinFicha ? (
            <p className={s.aviso}>
              {ref.nombre} no tiene ficha técnica: la orden no calculará cremalleras, botones ni etiquetas.{' '}
              <Link to="/referencias">Arma la ficha en Referencias</Link>.
            </p>
          ) : insumos === null ? (
            <p className="muted">No se pudieron calcular los insumos ahora; se calculan al guardar la orden.</p>
          ) : total === 0 ? (
            <p className="muted">Escribe la curva para ver cuántos insumos lleva.</p>
          ) : (
            <>
              {!telaId && <p className={s.aviso}>Elige la tela: las cremalleras salen azules o negras según la tela.</p>}
              <div className="scroll">
                <table>
                  <thead>
                    <tr><th>Insumo</th><th>Se entrega en</th><th className="n">Cantidad</th><th className="n">Disponible</th></tr>
                  </thead>
                  <tbody>
                    {filasInsumos.map((x) => (
                      <tr key={x.insumoId} style={{ color: x.falta ? 'var(--bad)' : undefined }}>
                        <td>{x.nombre}</td>
                        <td>{NOMBRE_PROCESO[x.seEntregaEn]}</td>
                        <td className="n"><b>{num(x.cantidad)}</b> <small>{x.unidad}</small></td>
                        <td className="n">{x.disponible === undefined ? '—' : num(x.disponible)}{x.falta ? ' ⚠' : ''}</td>
                      </tr>
                    ))}
                    {filasInsumos.length === 0 && <tr><td colSpan={4} className="muted">Con esta curva y tela la ficha no pide insumos.</td></tr>}
                  </tbody>
                </table>
              </div>
              {faltantes.length > 0 && (
                <p className="err" role="status">
                  Falta stock de: {faltantes.map((x) => `${x.nombre} (necesitas ${num(x.cantidad)}, hay ${num(Math.max(0, x.disponible ?? 0))})`).join('; ')}.
                  {'\n'}Puedes crear la orden igual; compra antes de enviarle el corte al satélite.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* 5. Ruta */}
      <div className="panel">
        <Paso n={5} titulo="Ruta del lote" />
        <div className={s.ruta}>
          <span className={s.rutaPaso}>Confección{sat ? ` · ${sat.prefijo}` : ''}</span>→
          <span className={s.rutaPaso}>Tintorería</span>→
          {garra && <><span className={`${s.rutaPaso} ${s.op}`}>Garra{sat ? ` · ${sat.prefijo}` : ''}</span>→</>}
          <span className={s.rutaPaso}>Acabados</span>→
          <span className={s.rutaPaso}>Calidad</span>
        </div>
        <div className={s.grid2} style={{ marginTop: 12 }}>
          <label className={s.check} style={{ gridColumn: '1 / -1' }}>
            <input type="checkbox" checked={garra} onChange={(e) => setGarra(e.target.checked)} />
            El satélite pone la garra después de tintorería
          </label>
          <label>
            Tintorería planeada
            <select value={tinSel} onChange={(e) => setTintoreriaId(e.target.value)}>
              <option value="">— Sin definir —</option>
              {tintorerias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
          <label>
            Acabados planeado
            <select value={acabSel} onChange={(e) => setAcabadosId(e.target.value)}>
              <option value="">— Sin definir —</option>
              {acabados.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
        </div>
      </div>

      {!usuario.trim() && (
        <div className="panel">
          <label>
            Tu nombre (quién registra la orden)
            <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Ej. Julián" autoComplete="name" />
          </label>
        </div>
      )}

      {errores && !confirmando && <p className="err" role="alert">{errores}</p>}

      <div className={s.barra}>
        <div>
          <div className={`codigo ${s.codigoGrande}`}>{codigo || '—'}</div>
          <small className="muted">{num(total)} piezas{ref ? ` · ${ref.nombre}` : ''}</small>
        </div>
        <button type="button" className={`btn primary ${s.btnGrande}`} onClick={revisar}>Revisar y crear</button>
      </div>

      {confirmando && sat && ref && (
        <div className={s.confirmar} role="dialog" aria-modal="true" aria-labelledby="confirmar-texto">
          <div className={s.confirmarCaja}>
            <p id="confirmar-texto" className={s.confirmarTexto}>
              Vas a crear la orden <b className="codigo">{codigo}</b> · {ref.nombre} · <b>{num(total)} piezas</b> para <b>{sat.nombre}</b>
            </p>
            <p className="muted" style={{ margin: 0 }}>
              {ref.tallas.filter((t) => (curva[t] ?? 0) > 0).map((t) => `T${t}: ${num(curva[t])}`).join(' · ')}
              <br />Tela: {tela?.nombre ?? 'sin elegir'}
              {' · '}Ruta: Confección → Tintorería{garra ? ' → Garra' : ''} → Acabados
            </p>
            {faltantes.length > 0 && (
              <p className="err" style={{ margin: 0 }}>
                Ojo: falta stock de {faltantes.map((x) => x.nombre).join(', ')}.
              </p>
            )}
            {errores && <p className="err" role="alert">{errores}</p>}
            <button type="button" className={`btn ${s.verde}`} onClick={crear} disabled={guardando}>
              {guardando ? 'Creando…' : 'SÍ, CREAR'}
            </button>
            <button type="button" className="btn" onClick={() => { setConfirmando(false); setErrores(null) }} disabled={guardando}>
              Volver a revisar
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
