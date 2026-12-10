import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { validarOrdenCorte } from '../../domain/validaciones'
import {
  BASES, type Base, type Categoria, type Curva, type CurvaPorBase, type NuevaOrdenCorte, type Proceso,
  type Tercero, type Trazo,
} from '../../domain/types'
import CurvaGrid from '../components/CurvaGrid'
import { useDatos, useUsuario } from '../hooks'
import { hoy, NOMBRE_BASE, num } from '../format'
import { balanceSeguro, leerEntero, leerNumero, siguienteCodigo, textoError } from '../cortes/util'
import s from '../cortes/cortes.module.css'

const CATEGORIAS: Record<Categoria, string> = { PT: 'Pantalones', FA: 'Faldas', SH: 'Shorts', CH: 'Chaquetas' }
const MERCADOS = ['Mayorista', 'Detal', 'Madrugón']

const totalBase = (c: Curva | undefined) => Object.values(c ?? {}).reduce((a, b) => a + (b || 0), 0)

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
  const [curva, setCurva] = useState<Record<string, Curva>>({})
  // 4
  const [telaId, setTelaId] = useState('')
  const [telaUsada, setTelaUsada] = useState<Partial<Record<Base, string>>>({})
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
  const total = BASES.reduce((a, b) => a + totalBase(curva[b]), 0)
  const basesUsadas = BASES.filter((b) => totalBase(curva[b]) > 0)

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
      const conf = bal.procesos.find((p) => p.proceso === 'CONFECCION')
      if (conf && conf.disponibleParaEnviar > 0) {
        const x = m.get(o.sateliteId) ?? { enPoder: 0, porEnviar: 0 }
        x.porEnviar += conf.disponibleParaEnviar
        m.set(o.sateliteId, x)
      }
    }
    return m
  }, [datos])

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

  const telas = maestros.telas.filter((t) => t.activo && (!basesUsadas.length || basesUsadas.includes(t.base)))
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
    const c: Record<string, Curva> = {}
    for (const [b, v] of Object.entries(curva)) {
      c[b] = Object.fromEntries(Object.entries(v).filter(([t]) => nueva.tallas.includes(t)))
    }
    setCurva(c)
  }

  function elegirTela(id: string) {
    setTelaId(id)
    const t = maestros.telas.find((x) => x.id === id)
    if (t?.anchoM && !ancho) setAncho(String(t.anchoM).replace('.', ','))
  }

  function armar(): NuevaOrdenCorte {
    const c: CurvaPorBase = {}
    for (const b of BASES) {
      const fila = Object.fromEntries(Object.entries(curva[b] ?? {}).filter(([, q]) => q > 0))
      if (Object.keys(fila).length) c[b] = fila
    }
    const usada: Partial<Record<Base, number>> = {}
    for (const b of basesUsadas) {
      const v = leerNumero(telaUsada[b] ?? '')
      if (v !== undefined) usada[b] = v
    }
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
      telaUsada: usada,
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
        <Paso n={3} titulo="Curva: piezas por talla y base" />
        {!ref ? (
          <p className="muted">Primero elige la referencia para ver sus tallas.</p>
        ) : (
          <>
            <p className="muted" style={{ marginTop: 0 }}>El jean se corta en Índigo, Negro o APT. El tono se decide en tintorería.</p>
            <CurvaGrid
              tallas={ref.tallas}
              filas={BASES.map((b) => ({ key: b, label: NOMBRE_BASE[b] }))}
              valores={curva}
              onChange={setCurva}
            />
          </>
        )}
      </div>

      {/* 4. Tela, trazo y datos */}
      <div className="panel">
        <Paso n={4} titulo="Tela, trazo y datos del corte" />
        <div className={s.grid2}>
          <label style={{ gridColumn: '1 / -1' }}>
            Tela {basesUsadas.length ? `(${basesUsadas.map((b) => NOMBRE_BASE[b]).join(' / ')})` : ''}
            <select value={telaId} onChange={(e) => elegirTela(e.target.value)}>
              <option value="">— Sin elegir —</option>
              {telas.map((t) => (
                <option key={t.id} value={t.id}>{t.nombre} · {NOMBRE_BASE[t.base]}{t.anchoM ? ` · ancho ${String(t.anchoM).replace('.', ',')} m` : ''}</option>
              ))}
            </select>
          </label>
          <label>
            Unidad de la tela
            <select value={unidadTela} onChange={(e) => setUnidadTela(e.target.value as 'm' | 'kg')}>
              <option value="m">Metros (m)</option>
              <option value="kg">Kilos (kg)</option>
            </select>
          </label>
          {basesUsadas.map((b) => {
            const est = ref?.consumoTelaM ? Math.round(ref.consumoTelaM * totalBase(curva[b]) * 10) / 10 : undefined
            return (
              <label key={b}>
                Tela usada {NOMBRE_BASE[b]} ({unidadTela})
                <input
                  inputMode="decimal" value={telaUsada[b] ?? ''}
                  placeholder={est && unidadTela === 'm' ? `Estándar ${String(est).replace('.', ',')}` : ''}
                  onChange={(e) => setTelaUsada({ ...telaUsada, [b]: e.target.value })}
                />
              </label>
            )
          })}
        </div>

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
              {basesUsadas.map((b) => `${NOMBRE_BASE[b]}: ${num(totalBase(curva[b]))}`).join(' · ')}
              {' · '}Ruta: Confección → Tintorería{garra ? ' → Garra' : ''} → Acabados
            </p>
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
