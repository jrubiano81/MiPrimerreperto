import { useEffect, useState } from 'react'
import { getRepo } from '../../data'
import { resumenCaja } from '../../domain/caja'
import { linkWhatsapp } from '../../domain/ventas'
import { BODEGAS, type Caja as TCaja, type CierreCaja, type MedioPago, type ResumenCaja, type TipoMovCaja } from '../../domain/types'
import { fecha as fechaLarga, hoy, money, nombreBodega, NOMBRE_MEDIO_PAGO, NOMBRE_MOV_CAJA, nuevoId } from '../format'
import { contadorCaja, useCajaLocal, useDatos, useSesion, useUsuario, type Datos } from '../hooks'
import { CampoPlata, Confirmar, Pagina, PedirUsuario } from '../pos/comun'
import { cierreTexto, textoDiferencia } from '../pos/textos'
import { conTiempo, hora, intentar, textoError } from '../pos/util'
import s from '../pos/pos.module.css'

const MEDIOS: MedioPago[] = ['EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE', 'CREDITO']
const CLAVE_TEL_DUENO = 'df-tel-dueno'

/** Deja el contador del celular al día con lo que ya está guardado (si hay señal). */
async function sincronizarContador(prefijo: string) {
  try {
    const repo = await getRepo()
    const u = await conTiempo(repo.ultimosConsecutivos(prefijo), 4000)
    contadorCaja(prefijo, 'ventas').usar(u.ventas)
    contadorCaja(prefijo, 'traslados').usar(u.traslados)
  } catch { /* sin señal: se queda con el contador del celular */ }
}

export default function Caja() {
  const { datos, error } = useDatos()
  const [prefijo, setPrefijo] = useCajaLocal()
  const [usuario, setUsuario] = useUsuario()
  const [cambiando, setCambiando] = useState(false)
  useEffect(() => {
    if (prefijo && navigator.onLine) void sincronizarContador(prefijo)
  }, [prefijo])

  if (error || !datos) return <Pagina titulo="Caja" error={error} />
  const cajas = datos.maestros.cajas ?? []
  const caja = cajas.find((c) => c.prefijo === prefijo && c.activo)

  if (!caja || cambiando) {
    return (
      <Pagina titulo="Caja">
        <EscogerCaja datos={datos} actual={prefijo} onEscoger={(p) => {
          setPrefijo(p)
          setCambiando(false)
          void sincronizarContador(p)
        }} onCancelar={caja ? () => setCambiando(false) : undefined} />
      </Pagina>
    )
  }
  return (
    <section className="page">
      <div className={s.cabecera}>
        <div>
          <h1>Caja {caja.prefijo}</h1>
          <div className="muted">{caja.nombre} · {nombreBodega(caja.bodega)}</div>
        </div>
        <button type="button" className="btn" onClick={() => setCambiando(true)}>Cambiar caja</button>
      </div>
      <PedirUsuario usuario={usuario} setUsuario={setUsuario} />
      {usuario.trim() && <Cuadre datos={datos} caja={caja} usuario={usuario} />}
    </section>
  )
}

function EscogerCaja(props: { datos: Datos; actual: string; onEscoger: (p: string) => void; onCancelar?: () => void }) {
  const activas = (props.datos.maestros.cajas ?? []).filter((c) => c.activo)
  const { esAdmin } = useSesion()
  const [crear, setCrear] = useState(activas.length === 0)
  return (
    <>
      <div className="panel">
        <p style={{ marginTop: 0 }}><b>¿Qué caja es este celular?</b><br /><span className="muted">Se escoge una sola vez y queda guardada en el celular.
          Las ventas salen con el prefijo de la caja (M1-0001, M1-0002…).</span></p>
        <div className={s.lista}>
          {activas.map((c) => (
            <button key={c.prefijo} type="button" className={`${s.tarjeta} ${c.prefijo === props.actual ? s.abierta : ''}`} onClick={() => props.onEscoger(c.prefijo)}>
              <span><b className="codigo" style={{ fontSize: 22 }}>{c.prefijo}</b> {c.nombre}<br /><span className={s.peq}>{nombreBodega(c.bodega)}</span></span>
              <span className={s.peq}>Escoger</span>
            </button>
          ))}
          {!activas.length && <p className="muted">Todavía no hay cajas creadas.</p>}
        </div>
        {props.onCancelar && <button type="button" className={`btn ${s.ancho}`} style={{ marginTop: 10 }} onClick={props.onCancelar}>Volver</button>}
      </div>
      {!esAdmin ? (
        <p className="muted">¿Un celular más para temporada? El administrador crea la caja (aquí mismo o en Maestros → Cajas) y después
          la escoges en este celular.</p>
      ) : crear ? <CrearCaja datos={props.datos} onCreada={props.onEscoger} /> : (
        <button type="button" className={`btn ${s.ancho}`} onClick={() => setCrear(true)}>+ Agregar otro celular (otra caja)</button>
      )}
    </>
  )
}

/** Prefijo libre para un celular más en el sitio: M1 → M1B → M1C…; Bodega: BD → BDB… */
function prefijoSugerido(bodega: string, cajas: TCaja[]): string {
  const base = bodega === 'BODEGA' ? 'BD' : bodega.startsWith('MADRUGON-') ? `M${bodega.slice(9)}` : bodega.slice(0, 2).toUpperCase()
  const usados = new Set(cajas.map((c) => c.prefijo))
  if (!usados.has(base)) return base
  for (const l of 'BCDEFGHIJ') if (!usados.has(base + l)) return base + l
  return ''
}

function CrearCaja(props: { datos: Datos; onCreada: (p: string) => void }) {
  const cajas = props.datos.maestros.cajas ?? []
  const [bodega, setBodegaRaw] = useState<string>(BODEGAS[1]?.id ?? BODEGAS[0].id)
  const [prefijo, setPrefijo] = useState(() => prefijoSugerido(BODEGAS[1]?.id ?? BODEGAS[0].id, cajas))
  const setBodega = (b: string) => { setBodegaRaw(b); setPrefijo(prefijoSugerido(b, cajas)) }
  const [nombre, setNombre] = useState('')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    setErr('')
    setGuardando(true)
    try {
      const c: TCaja = { prefijo: prefijo.trim().toUpperCase(), bodega, nombre: nombre.trim(), activo: true }
      const g = await props.datos.repo.guardarCaja(c)
      props.onCreada(g.prefijo)
    } catch (e) {
      setErr(textoError(e))
    } finally {
      setGuardando(false)
    }
  }
  return (
    <div className={`panel ${s.admin}`}>
      <b>Agregar celular · Solo administrador</b>
      <p className={s.peq} style={{ margin: '4px 0 8px' }}>Escoge el sitio: el prefijo sale solo (M1B si ya existe M1). Al crearla,
        este celular queda como esa caja. Cuando pase la temporada, desactívala en Maestros → Cajas.</p>
      <div className={s.grid2}>
        <label>Sitio
          <select value={bodega} onChange={(e) => setBodega(e.target.value)}>
            {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </label>
        <label>Prefijo<input value={prefijo} maxLength={4} onChange={(e) => setPrefijo(e.target.value.toUpperCase())} /></label>
        <label>Nombre<input value={nombre} placeholder="Puesto 1 · celular de Andrea" onChange={(e) => setNombre(e.target.value)} /></label>
      </div>
      {err && <p className="err">{err}</p>}
      <button type="button" className="btn primary" disabled={!prefijo.trim() || !nombre.trim() || guardando} onClick={() => void guardar()}>
        {guardando ? 'Guardando…' : 'Crear caja'}
      </button>
    </div>
  )
}

function Cuadre({ datos, caja, usuario }: { datos: Datos; caja: TCaja; usuario: string }) {
  const [dia, setDia] = useState(hoy())
  const movs = datos.movimientosCaja.filter((m) => m.cajaPrefijo === caja.prefijo && m.fecha === dia)
  const base = movs.find((m) => m.tipo === 'BASE')
  const salidas = movs.filter((m) => m.tipo !== 'BASE')
  const cierre = datos.cierres.find((c) => c.cajaPrefijo === caja.prefijo && c.fecha === dia)
  const [resumen, errRes] = intentar<ResumenCaja | null>(
    () => resumenCaja(caja.prefijo, dia, datos.ventas, datos.abonos, datos.movimientosCaja), null)

  return (
    <>
      <div className={s.fila} style={{ marginBottom: 10 }}>
        <label style={{ flex: 1 }}>Día<input type="date" value={dia} max={hoy()} onChange={(e) => setDia(e.target.value || hoy())} /></label>
      </div>
      {errRes && <p className="err">No se pudo calcular el cuadre: {errRes}</p>}

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Base del día</h2>
        {base ? <p className={s.grande} style={{ margin: 0 }}>{money(base.valor)} <span className={s.peq}>· {base.registradoPor} {hora(base.creadoEn)}</span></p>
          : cierre ? <p className="muted">Sin base.</p>
          : <NuevoMov datos={datos} caja={caja} usuario={usuario} dia={dia} tipo="BASE" />}
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Gastos y retiros</h2>
        {salidas.length > 0 && (
          <div className="scroll">
            <table>
              <tbody>
                {salidas.map((m) => (
                  <tr key={m.id}>
                    <td><span className={`chip ${m.tipo === 'RETIRO' ? 'cu' : ''}`}>{NOMBRE_MOV_CAJA[m.tipo]}</span></td>
                    <td>{m.concepto}<div className={s.peq}>{m.registradoPor} {hora(m.creadoEn)}{!m.sincronizadoEn ? ' · por subir' : ''}</div></td>
                    <td className="n"><b>−{money(m.valor)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!cierre && <NuevoMov datos={datos} caja={caja} usuario={usuario} dia={dia} tipo="GASTO" />}
        {cierre && !salidas.length && <p className="muted">Sin gastos ni retiros.</p>}
      </div>

      {resumen && <TablaResumen r={resumen} />}

      {resumen && (cierre
        ? <CierreHecho cierre={cierre} caja={caja} />
        : <Cerrar datos={datos} caja={caja} usuario={usuario} dia={dia} resumen={resumen} />)}
    </>
  )
}

function NuevoMov(props: { datos: Datos; caja: TCaja; usuario: string; dia: string; tipo: TipoMovCaja }) {
  const [tipo, setTipo] = useState<TipoMovCaja>(props.tipo)
  const [valor, setValor] = useState(0)
  const [concepto, setConcepto] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const esBase = props.tipo === 'BASE'
  const guardar = async () => {
    setGuardando(true)
    setErr('')
    try {
      await props.datos.repo.registrarMovimientoCaja({
        id: nuevoId(), cajaPrefijo: props.caja.prefijo, fecha: props.dia, tipo, valor,
        concepto: concepto.trim() || (esBase ? 'Base del día' : ''), registradoPor: props.usuario, creadoEn: new Date().toISOString(),
      })
      setValor(0)
      setConcepto('')
      setConfirmar(false)
    } catch (e) {
      setErr(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }
  const texto = esBase ? `Vas a registrar una base de ${money(valor)}`
    : tipo === 'GASTO' ? `Vas a sacar ${money(valor)} de la caja para ${concepto.trim()}`
    : `Vas a registrar un retiro de ${money(valor)} (${concepto.trim()})`
  return (
    <div className={s.col}>
      {!esBase && (
        <div className={s.chips} role="group" aria-label="Tipo">
          <button type="button" className={s.chipG} aria-pressed={tipo === 'GASTO'} onClick={() => setTipo('GASTO')}>Gasto<small>almuerzo, bolsas…</small></button>
          <button type="button" className={s.chipG} aria-pressed={tipo === 'RETIRO'} onClick={() => setTipo('RETIRO')}>Retiro<small>el dueño se lleva plata</small></button>
        </div>
      )}
      {!esBase && <label>Concepto<input value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder={tipo === 'GASTO' ? 'Almuerzo, transporte, bolsas…' : 'Retiro de Julián'} /></label>}
      <CampoPlata etiqueta={esBase ? 'Efectivo con que abre la caja' : 'Valor'} valor={valor} onChange={setValor} grande />
      {err && <p className="err">{err}</p>}
      <button type="button" className={`btn primary ${s.big}`} disabled={valor <= 0 || (!esBase && !concepto.trim())} onClick={() => setConfirmar(true)}>
        {esBase ? 'Registrar base' : tipo === 'GASTO' ? 'Registrar gasto' : 'Registrar retiro'}
      </button>
      {confirmar && <Confirmar texto={texto} guardando={guardando} onSi={() => void guardar()} onNo={() => setConfirmar(false)} />}
    </div>
  )
}

function TablaResumen({ r }: { r: ResumenCaja }) {
  const totalVentas = MEDIOS.reduce((a, m) => a + (r.ventasPorMedio[m] ?? 0), 0)
  const abonos = MEDIOS.filter((m) => r.abonosPorMedio[m])
  return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>Cuadre</h2>
      <div className={s.resumen}>
        <div className={s.dato}><small>Ventas</small><b>{r.ventas}</b></div>
        <div className={s.dato}><small>Prendas</small><b>{r.prendasVendidas}</b>{r.prendasDevueltas ? <small>devueltas {r.prendasDevueltas}</small> : null}</div>
        <div className={s.dato}><small>Vendido</small><b>{money(totalVentas)}</b></div>
        <div className={s.dato}><small>Rebajas</small><b>{money(r.descuentos)}</b></div>
      </div>
      <div className="scroll">
        <table>
          <tbody>
            {MEDIOS.filter((m) => r.ventasPorMedio[m]).map((m) => (
              <tr key={m}><td>{NOMBRE_MEDIO_PAGO[m]}</td><td className="n">{money(r.ventasPorMedio[m] ?? 0)}</td></tr>
            ))}
            {abonos.map((m) => (
              <tr key={`a-${m}`}><td>Abonos · {NOMBRE_MEDIO_PAGO[m]}</td><td className="n">{money(r.abonosPorMedio[m] ?? 0)}</td></tr>
            ))}
            <tr><td>Por mayor / detal</td><td className="n">{money(r.totalMayor)} / {money(r.totalDetal)}</td></tr>
            <tr><td>Base</td><td className="n">{money(r.base)}</td></tr>
            <tr><td>Gastos</td><td className="n">−{money(r.gastos)}</td></tr>
            <tr><td>Retiros</td><td className="n">−{money(r.retiros)}</td></tr>
            <tr><th>Efectivo que debe haber</th><th className="n" style={{ fontSize: 20, color: 'var(--ink)' }}>{money(r.efectivoEsperado)}</th></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Diferencia({ dif }: { dif: number }) {
  return (
    <div className={dif > 0 ? s.sobra : dif < 0 ? s.faltaG : s.cuadra} role="status">
      <div className={s.enorme}>{textoDiferencia(dif)}</div>
    </div>
  )
}

function Cerrar(props: { datos: Datos; caja: TCaja; usuario: string; dia: string; resumen: ResumenCaja }) {
  const [contado, setContado] = useState<number | null>(null)
  const [obs, setObs] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const dif = contado === null ? 0 : contado - props.resumen.efectivoEsperado
  const guardar = async () => {
    if (contado === null) return
    setGuardando(true)
    setErr('')
    try {
      const c = {
        id: nuevoId(), cajaPrefijo: props.caja.prefijo, fecha: props.dia, resumen: props.resumen,
        efectivoContado: contado, diferencia: dif, cerradoPor: props.usuario, creadoEn: new Date().toISOString(),
        ...(obs.trim() ? { observaciones: obs.trim() } : {}),
      }
      await props.datos.repo.registrarCierreCaja(c)
      setConfirmar(false)
    } catch (e) {
      setErr(textoError(e))
      setConfirmar(false)
    } finally {
      setGuardando(false)
    }
  }
  return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>Cerrar caja</h2>
      <p className="muted" style={{ marginTop: 0 }}>Cuente el efectivo (sin la plata de Nequi, Daviplata ni llave) y escríbalo.</p>
      <CampoPlata etiqueta="Efectivo contado" valor={contado ?? 0} onChange={(v) => setContado(v)} grande />
      {contado !== null && <div style={{ marginTop: 10 }}><Diferencia dif={dif} /></div>}
      <label style={{ marginTop: 10 }}>Observaciones (opcional)<textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} /></label>
      {err && <p className="err">{err}</p>}
      <button type="button" className={`btn ${s.big} ${s.ancho} ${s.verde}`} style={{ marginTop: 10 }} disabled={contado === null} onClick={() => setConfirmar(true)}>
        Cerrar caja
      </button>
      {confirmar && (
        <Confirmar
          texto={`Vas a cerrar la caja ${props.caja.prefijo} del ${fechaLarga(props.dia)} con ${money(contado ?? 0)} en efectivo`}
          detalle={<Diferencia dif={dif} />}
          si="SÍ, CERRAR CAJA" guardando={guardando} onSi={() => void guardar()} onNo={() => setConfirmar(false)}
        />
      )}
    </div>
  )
}

function CierreHecho({ cierre, caja }: { cierre: CierreCaja; caja: TCaja }) {
  const [tel, setTelState] = useState(() => localStorage.getItem(CLAVE_TEL_DUENO) ?? '')
  const setTel = (v: string) => { localStorage.setItem(CLAVE_TEL_DUENO, v); setTelState(v) }
  const [link] = intentar(() => linkWhatsapp(cierreTexto(cierre, caja), tel.trim() || undefined), '')
  return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>Caja cerrada</h2>
      <p className="muted" style={{ marginTop: 0 }}>Cerró {cierre.cerradoPor} a las {hora(cierre.creadoEn)}{!cierre.sincronizadoEn ? ' · por subir' : ''}.</p>
      <div className={s.resumen}>
        <div className={s.dato}><small>Debía haber</small><b>{money(cierre.resumen.efectivoEsperado)}</b></div>
        <div className={s.dato}><small>Contado</small><b>{money(cierre.efectivoContado)}</b></div>
      </div>
      <Diferencia dif={cierre.diferencia} />
      {cierre.observaciones && <p>Nota: {cierre.observaciones}</p>}
      <label style={{ marginTop: 10 }}>Celular del dueño (opcional, queda guardado)
        <input value={tel} inputMode="tel" placeholder="300 123 4567" onChange={(e) => setTel(e.target.value)} />
      </label>
      {link && (
        <a className={`btn ${s.big} ${s.ancho} ${s.verde}`} href={link} target="_blank" rel="noreferrer"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', marginTop: 10 }}>
          Mandar cierre por WhatsApp
        </a>
      )}
    </div>
  )
}
