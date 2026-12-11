import { useState } from 'react'
import { validarMovimientoMaterial } from '../../domain/materiales'
import type { Insumo, NuevoMovimientoMaterial, StockMaterial } from '../../domain/types'
import { fecha, hoy, money, NOMBRE_TIPO_INSUMO } from '../format'
import { useUsuario, type Datos } from '../hooks'
import { Confirmar } from './comun'
import { cant, decimal, intentar, textoError } from './util'
import s from './inventario.module.css'

type TipoForm = 'ENTRADA' | 'DEVOLUCION' | 'AJUSTE'
const TITULO: Record<TipoForm, string> = {
  ENTRADA: 'Entrada de insumo (compra)',
  DEVOLUCION: 'Devolución de taller',
  AJUSTE: 'Ajuste por conteo físico',
}

export function TabInsumos({ datos, stock, onCambio }: { datos: Datos; stock: StockMaterial[]; onCambio: () => void }) {
  const [form, setForm] = useState<{ tipo: TipoForm; insumoId?: string } | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [sel, setSel] = useState<string | undefined>(undefined)
  const insumos = stock.filter((x) => x.material === 'INSUMO')
  const porId = new Map(datos.maestros.insumos.map((i) => [i.id, i]))

  const abrir = (tipo: TipoForm) => { setHecho(null); setForm({ tipo, insumoId: sel }) }

  return (
    <>
      {hecho && <div className={`panel ${s.ok}`}>{hecho} <button type="button" className="btn" onClick={() => setHecho(null)}>Cerrar</button></div>}
      {form ? (
        <FormMovInsumo
          key={form.tipo}
          datos={datos} stock={insumos} tipo={form.tipo} insumoInicial={form.insumoId}
          onCancelar={() => setForm(null)}
          onListo={(t) => { setForm(null); setHecho(t); onCambio() }}
        />
      ) : (
        <div className={s.acciones}>
          <button type="button" className="btn primary" onClick={() => abrir('ENTRADA')}>+ Entrada</button>
          <button type="button" className="btn" onClick={() => abrir('DEVOLUCION')}>Devolución de taller</button>
          <button type="button" className="btn" onClick={() => abrir('AJUSTE')}>Ajuste por conteo</button>
        </div>
      )}
      {insumos.length === 0 ? <p className="panel muted">No hay insumos activos. Créalos en Maestros.</p> : (
        <div className="panel scroll" style={{ padding: 8 }}>
          <p className="muted" style={{ margin: '4px 8px 8px', fontSize: 14 }}>
            Toca un insumo para elegirlo antes de registrar. Comprometido = lo que piden las órdenes y aún no se ha entregado al taller.
          </p>
          <table className={s.tabla}>
            <thead>
              <tr>
                <th>Insumo</th><th className="n">Saldo</th><th className="n">Comprometido</th><th className="n">Disponible</th>
                <th className="n">Mínimo</th><th className="n">Valor</th>
              </tr>
            </thead>
            <tbody>
              {insumos.map((x) => {
                const ins = porId.get(x.materialId)
                const mal = x.bajoMinimo || x.saldo < 0 || x.disponible < 0
                return (
                  <tr
                    key={x.materialId}
                    className={mal ? s.rojoFila : ''}
                    onClick={() => setSel(sel === x.materialId ? undefined : x.materialId)}
                    style={{ cursor: 'pointer', outline: sel === x.materialId ? '2px solid var(--denim-2)' : undefined }}
                  >
                    <td className={s.envuelve}>
                      <b>{x.nombre}</b>
                      <div className={s.peq}>
                        {[
                          ins && !x.nombre.toLowerCase().startsWith(NOMBRE_TIPO_INSUMO[ins.tipo].toLowerCase()) ? NOMBRE_TIPO_INSUMO[ins.tipo] : '',
                          ins?.seEntregaEn === 'ACABADO' ? 'va a acabados' : '',
                        ].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className={`n ${x.saldo < 0 ? s.rojo : ''}`}>{cant(x.saldo, x.unidad)}</td>
                    <td className="n">{x.comprometido ? cant(x.comprometido, x.unidad) : '—'}</td>
                    <td className={`n ${mal ? s.rojo : ''}`}>{cant(x.disponible, x.unidad)}</td>
                    <td className="n">{x.stockMinimo !== undefined ? cant(x.stockMinimo, x.unidad) : '—'}</td>
                    <td className="n">{money(x.valor)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr><th colSpan={5}>Total insumos</th><th className="n">{money(insumos.reduce((a, x) => a + x.valor, 0))}</th></tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  )
}

function FormMovInsumo(props: {
  datos: Datos
  stock: StockMaterial[]
  tipo: TipoForm
  insumoInicial?: string
  onCancelar: () => void
  onListo: (texto: string) => void
}) {
  const { datos, tipo } = props
  const insumos = datos.maestros.insumos.filter((i) => i.activo)
  const [usuario, setUsuario] = useUsuario()
  const [quien, setQuien] = useState(usuario)
  const [insumoId, setInsumoId] = useState(props.insumoInicial ?? '')
  const ins: Insumo | undefined = insumos.find((i) => i.id === insumoId)
  const st = props.stock.find((x) => x.materialId === insumoId)
  const [f, setF] = useState(hoy())
  const [valor, setValor] = useState('') // cantidad (entrada/devolución) o conteo físico (ajuste)
  const [costo, setCosto] = useState(ins?.costoUnitario ? String(ins.costoUnitario) : '')
  const [documento, setDocumento] = useState('')
  const [terceroId, setTerceroId] = useState('')
  const [ordenId, setOrdenId] = useState('')
  const [obs, setObs] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const talleres = datos.maestros.terceros.filter((t) => t.activo && (t.tipo === 'SATELITE' || t.tipo === 'ACABADOS'))
  const tercero = talleres.find((t) => t.id === terceroId)
  const ordenesTaller = datos.ordenes.filter((o) => !o.anulada && (!terceroId || o.sateliteId === terceroId)).slice(-60).reverse()
  const unidad = ins?.unidad ?? 'und'
  const saldo = st?.saldo ?? 0
  const n = decimal(valor)
  const cantidad = tipo === 'AJUSTE' ? (Number.isFinite(n) ? Math.round((n - saldo) * 1000) / 1000 : NaN) : n
  const costoU = Math.round(Number(costo.replace(/\D/g, '')) || 0)

  const errores: string[] = []
  if (!insumoId) errores.push('Elige el insumo.')
  if (!Number.isFinite(n) || n < 0) errores.push(tipo === 'AJUSTE' ? 'Escribe cuántas unidades contaste.' : 'Escribe la cantidad.')
  else if (tipo !== 'AJUSTE' && n <= 0) errores.push('La cantidad debe ser mayor a 0.')
  else if (tipo === 'AJUSTE' && cantidad === 0) errores.push('El conteo es igual al saldo del sistema: no hay nada que ajustar.')
  if (unidad === 'und' && Number.isFinite(n) && !Number.isInteger(n)) errores.push('Este insumo va en unidades enteras.')
  if (tipo === 'DEVOLUCION' && !terceroId) errores.push('Elige el taller que devuelve.')
  if (!quien.trim()) errores.push('Escribe quién registra.')

  const input: NuevoMovimientoMaterial = {
    fecha: f,
    tipo,
    material: 'INSUMO',
    materialId: insumoId,
    cantidad: Number.isFinite(cantidad) ? cantidad : 0,
    costoUnitario: tipo === 'ENTRADA' && costoU ? costoU : undefined,
    terceroId: tipo === 'DEVOLUCION' ? terceroId || undefined : undefined,
    ordenCorteId: tipo === 'DEVOLUCION' ? ordenId || undefined : undefined,
    documento: documento.trim() || undefined,
    observaciones: (tipo === 'AJUSTE' ? [`Conteo físico ${valor}; sistema ${saldo}`, obs.trim()].filter(Boolean).join(' · ') : obs.trim()) || undefined,
    registradoPor: quien.trim(),
  }
  if (errores.length === 0) {
    const [deDomain] = intentar(() => validarMovimientoMaterial(input, datos.maestros, datos.rollos), [])
    for (const e of deDomain) errores.push(e.mensaje)
  }

  async function guardar() {
    setGuardando(true)
    setErr(null)
    try {
      const m = await datos.repo.registrarMovimientoMaterial(input)
      setUsuario(quien.trim())
      props.onListo(`Listo: movimiento N° ${m.numero} · ${ins?.nombre} ${m.cantidad > 0 ? '+' : ''}${cant(m.cantidad, unidad)}.`)
    } catch (e) {
      setErr(textoError(e))
      setConfirmando(false)
    } finally {
      setGuardando(false)
    }
  }

  const textoConfirmar = tipo === 'ENTRADA'
    ? <>Vas a <b>INGRESAR {cant(n, unidad)}</b> de <b>{ins?.nombre}</b>{costoU ? <> a {money(costoU)} c/u</> : null}</>
    : tipo === 'DEVOLUCION'
      ? <>Vas a <b>RECIBIR DE VUELTA {cant(n, unidad)}</b> de <b>{ins?.nombre}</b> que devuelve <b>{tercero?.nombre}</b></>
      : <>Vas a <b>AJUSTAR</b> {ins?.nombre}: el sistema tenía {cant(saldo, unidad)}, contaste {cant(n, unidad)} →{' '}
        <b className={cantidad < 0 ? s.rojo : ''}>{cantidad > 0 ? '+' : ''}{cant(cantidad, unidad)}</b></>

  return (
    <div className="panel">
      <h2 className={s.formTitulo}>{TITULO[tipo]}</h2>
      <div className={s.grid2}>
        <label>Insumo
          <select value={insumoId} onChange={(e) => {
            setInsumoId(e.target.value)
            const i = insumos.find((x) => x.id === e.target.value)
            setCosto(i?.costoUnitario ? String(i.costoUnitario) : '')
          }}>
            <option value="">— Elige —</option>
            {insumos.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
        </label>
        <label>Fecha<input type="date" value={f} onChange={(e) => setF(e.target.value)} /></label>
        {tipo === 'DEVOLUCION' && (
          <>
            <label>Taller que devuelve
              <select value={terceroId} onChange={(e) => { setTerceroId(e.target.value); setOrdenId('') }}>
                <option value="">— Elige —</option>
                {talleres.map((t) => <option key={t.id} value={t.id}>{t.prefijo ? `${t.prefijo} · ` : ''}{t.nombre}</option>)}
              </select>
            </label>
            <label>Lote (opcional)
              <select value={ordenId} onChange={(e) => setOrdenId(e.target.value)}>
                <option value="">— Ninguno —</option>
                {ordenesTaller.map((o) => <option key={o.id} value={o.id}>{o.codigoSatelite} · {o.referenciaCod} · {fecha(o.fecha)}</option>)}
              </select>
            </label>
          </>
        )}
        {tipo === 'AJUSTE' ? (
          <label>Conteo físico ({unidad})
            <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" style={{ fontSize: 20 }} />
          </label>
        ) : (
          <label>Cantidad ({unidad})
            <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" style={{ fontSize: 20 }} />
          </label>
        )}
        {tipo === 'ENTRADA' && (
          <>
            <label>Costo unitario<input inputMode="numeric" value={costo} onChange={(e) => setCosto(e.target.value.replace(/\D/g, ''))} /></label>
            <label>Factura / soporte<input value={documento} onChange={(e) => setDocumento(e.target.value)} /></label>
          </>
        )}
      </div>
      {tipo === 'AJUSTE' && insumoId && (
        <div className={s.total}>
          Sistema: {cant(saldo, unidad)}
          {Number.isFinite(n) && <> · Diferencia: <span className={cantidad < 0 ? s.rojo : ''}>{cantidad > 0 ? '+' : ''}{cant(cantidad, unidad)}</span></>}
        </div>
      )}
      {tipo !== 'AJUSTE' && insumoId && <p className="muted" style={{ margin: '0 0 8px' }}>Saldo actual: {cant(saldo, unidad)}</p>}
      <div className={s.grid2}>
        <label>{tipo === 'AJUSTE' ? 'Motivo (daño, pérdida, conteo…)' : 'Observaciones'}<input value={obs} onChange={(e) => setObs(e.target.value)} /></label>
        <label>Quién registra<input value={quien} onChange={(e) => setQuien(e.target.value)} /></label>
      </div>
      {err && <p className="err">{err}</p>}
      {errores.length > 0 && valor.trim() !== '' && <p className="err">{errores.join('\n')}</p>}
      <div className={s.acciones}>
        <button type="button" className="btn primary" disabled={errores.length > 0} onClick={() => setConfirmando(true)}>Guardar</button>
        <button type="button" className="btn" onClick={props.onCancelar}>Cancelar</button>
      </div>
      {confirmando && (
        <Confirmar
          texto={textoConfirmar}
          detalle={<p className="muted" style={{ margin: 0 }}>{fecha(f)} · registra {quien.trim()}</p>}
          guardando={guardando}
          onSi={() => void guardar()}
          onNo={() => setConfirmando(false)}
        />
      )}
    </div>
  )
}
