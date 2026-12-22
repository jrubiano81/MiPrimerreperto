import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Repo } from '../../data/repo'
import { BODEGAS, type TipoTercero } from '../../domain/types'
import { useDatos, useSesion, type Datos } from '../hooks'
import { metros, money, NOMBRE_PROCESO, NOMBRE_TIPO_INSUMO, num } from '../format'
import { FormCaja, FormInsumo, FormTela, FormTercero, FormTono } from '../cortes/FormulariosMaestros'
import { infoTelas, stockPorId } from '../cortes/materiales'
import { decimal, PROCESOS_DE_TIPO, siguienteCodigo, textoError, ultimoCodigo } from '../cortes/util'
import s from '../cortes/cortes.module.css'

type Pestana = 'SATELITE' | 'TINTORERIA' | 'ACABADOS' | 'TONOS' | 'TELAS' | 'INSUMOS' | 'CAJAS'
const PESTANAS: [Pestana, string][] = [
  ['SATELITE', 'Satélites'], ['TINTORERIA', 'Tintorerías'], ['ACABADOS', 'Acabados'],
  ['TONOS', 'Tonos'], ['TELAS', 'Telas'], ['INSUMOS', 'Insumos'], ['CAJAS', 'Cajas'],
]

/** Edición abierta: '' = nuevo, id/cod = editar, null = ninguna. */
type Edicion = string | null

/** Métodos extra del repo local (no están en la interfaz Repo). */
interface RepoLocal { cargarEjemplo(): Promise<string[]>; borrarTodo(): Promise<void> }
const comoLocal = (repo: Repo): RepoLocal | null =>
  'cargarEjemplo' in repo && 'borrarTodo' in repo ? (repo as unknown as RepoLocal) : null

export default function Maestros() {
  const { datos, error } = useDatos()
  const [pestana, setPestana] = useState<Pestana>('SATELITE')
  const [edicion, setEdicion] = useState<Edicion>(null)

  if (error) return <section className="page"><h1>Maestros</h1><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><h1>Maestros</h1><p className="muted">Cargando…</p></section>

  const cambiar = (p: Pestana) => { setPestana(p); setEdicion(null) }
  const cerrar = () => setEdicion(null)

  return (
    <section className="page">
      <h1>Maestros</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Las referencias y su ficha técnica (qué insumos lleva cada prenda) están en <Link to="/referencias">Referencias</Link>.
      </p>
      <div className={s.tabs} role="tablist">
        {PESTANAS.map(([p, t]) => (
          <button
            key={p} type="button" role="tab" aria-selected={pestana === p}
            className={`${s.tab} ${pestana === p ? s.activa : ''}`} onClick={() => cambiar(p)}
          >{t}</button>
        ))}
      </div>

      {(pestana === 'SATELITE' || pestana === 'TINTORERIA' || pestana === 'ACABADOS') && (
        <ListaTerceros datos={datos} tipo={pestana} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />
      )}
      {pestana === 'TONOS' && <ListaTonos datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}
      {pestana === 'TELAS' && <ListaTelas datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}
      {pestana === 'INSUMOS' && <ListaInsumos datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}
      {pestana === 'CAJAS' && <ListaCajas datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}

      <Piloto datos={datos} />
    </section>
  )
}

interface PropsLista { datos: Datos; edicion: Edicion; setEdicion: (e: Edicion) => void; cerrar: () => void }

function BotonNuevo({ texto, onClick }: { texto: string; onClick: () => void }) {
  return <button type="button" className="btn primary" onClick={onClick} style={{ marginBottom: 12 }}>+ {texto}</button>
}

// ---------------------------------------------------------------- Terceros

const TEXTO_TIPO: Record<TipoTercero, { nuevo: string; vacio: string }> = {
  SATELITE: { nuevo: 'Nuevo satélite', vacio: 'No hay satélites.' },
  TINTORERIA: { nuevo: 'Nueva tintorería', vacio: 'No hay tintorerías.' },
  ACABADOS: { nuevo: 'Nuevo taller de acabados', vacio: 'No hay talleres de acabados.' },
}

function ListaTerceros({ datos, tipo, edicion, setEdicion, cerrar }: PropsLista & { tipo: TipoTercero }) {
  const lista = datos.maestros.terceros.filter((t) => t.tipo === tipo)
  return (
    <>
      {edicion === '' ? <FormTercero datos={datos} tipo={tipo} onListo={cerrar} /> : (
        <BotonNuevo texto={TEXTO_TIPO[tipo].nuevo} onClick={() => setEdicion('')} />
      )}
      <div className="panel">
        {lista.length === 0 && <p className="muted">{TEXTO_TIPO[tipo].vacio}</p>}
        {lista.map((t) => {
          if (edicion === t.id) return <FormTercero key={t.id} datos={datos} tipo={tipo} tercero={t} onListo={cerrar} />
          const ultimo = tipo === 'SATELITE' ? ultimoCodigo(datos.ordenes, t.id) : null
          const nOrdenes = datos.ordenes.filter((o) => o.sateliteId === t.id).length
          return (
            <div key={t.id} className={s.item}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div>
                  {t.prefijo && <span className={`codigo ${s.codigoGrande}`} style={{ marginRight: 10 }}>{t.prefijo}</span>}
                  <b>{t.nombre}</b>{' '}
                  {!t.activo && <span className="chip bad">Inactivo</span>}
                  {/PENDIENTE/.test(t.notas ?? '') && <span className="chip cu">Pendiente</span>}
                </div>
                <div className="muted" style={{ fontSize: 14 }}>
                  {PROCESOS_DE_TIPO[tipo].map((p) => `${NOMBRE_PROCESO[p]} ${money(t.tarifas[p] ?? 0)}`).join(' · ')}
                  {t.diasEstimados ? ` · ${t.diasEstimados} días` : ''}
                  {t.capacidadSemanal ? ` · ${num(t.capacidadSemanal)}/semana` : ''}
                  {t.telefono ? ` · ${t.telefono}` : ''}
                </div>
                {tipo === 'SATELITE' && (
                  <div style={{ fontSize: 14 }}>
                    Último: <b>{ultimo ?? 'ninguno'}</b>{nOrdenes ? ` (${nOrdenes} órdenes)` : ''} · Siguiente: <b className="codigo">{siguienteCodigo(datos.ordenes, t)}</b>
                  </div>
                )}
                {t.notas && <div className="muted" style={{ fontSize: 13 }}>{t.notas}</div>}
              </div>
              <button type="button" className="btn" onClick={() => setEdicion(t.id)}>Editar</button>
            </div>
          )
        })}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Tonos

function ListaTonos({ datos, edicion, setEdicion, cerrar }: PropsLista) {
  return (
    <>
      {edicion === '' ? <FormTono datos={datos} onListo={cerrar} /> : (
        <BotonNuevo texto="Nuevo tono" onClick={() => setEdicion('')} />
      )}
      <div className="panel">
        {datos.maestros.tonos.map((t) => edicion === t.cod ? (
          <FormTono key={t.cod} datos={datos} tono={t} onListo={cerrar} />
        ) : (
          <div key={t.cod} className={s.item}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div>
                <span className="codigo">{t.cod}</span> <b>{t.nombre}</b>{' '}
                {t.activo === false && <span className="chip bad">Inactivo</span>}
              </div>
              <div className="muted" style={{ fontSize: 14 }}>
                {[t.proceso, t.costoEstimado !== undefined ? money(t.costoEstimado) : ''].filter(Boolean).join(' · ') || 'Sin proceso'}
              </div>
            </div>
            <button type="button" className="btn" onClick={() => setEdicion(t.cod)}>Editar</button>
          </div>
        ))}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Telas

function ListaTelas({ datos, edicion, setEdicion, cerrar }: PropsLista) {
  const info = useMemo(() => infoTelas(datos), [datos])
  return (
    <>
      {edicion === '' ? <FormTela datos={datos} onListo={cerrar} /> : (
        <BotonNuevo texto="Nueva tela" onClick={() => setEdicion('')} />
      )}
      <div className="panel">
        {datos.maestros.telas.map((t) => edicion === t.id ? (
          <FormTela key={t.id} datos={datos} tela={t} onListo={cerrar} />
        ) : (
          <div key={t.id} className={s.item}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div>
                <b>{t.nombre}</b> {t.color && <span className="chip">{t.color}</span>}{' '}
                {!t.activo && <span className="chip bad">Inactiva</span>}
              </div>
              <div className="muted" style={{ fontSize: 14 }}>
                {t.anchoM ? `Ancho nominal ${decimal(t.anchoM)} m` : 'Sin ancho'}
                {info.get(t.id)?.anchoPromedioM ? ` · real ${decimal(info.get(t.id)!.anchoPromedioM)} m` : ''}
                {t.precioMetro !== undefined ? ` · ${money(t.precioMetro)}/m` : ''}
                {t.proveedor ? ` · ${t.proveedor}` : ''}
                {t.composicion ? ` · ${t.composicion}` : ''}
              </div>
              <div style={{ fontSize: 14 }}>
                En bodega: <b>{metros(info.get(t.id)?.metros ?? 0)}</b> en {num(info.get(t.id)?.rollos ?? 0)} rollos
                {t.stockMinimoM !== undefined ? ` · mínimo ${metros(t.stockMinimoM)}` : ''}
              </div>
            </div>
            <button type="button" className="btn" onClick={() => setEdicion(t.id)}>Editar</button>
          </div>
        ))}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Insumos

function ListaInsumos({ datos, edicion, setEdicion, cerrar }: PropsLista) {
  const stock = useMemo(() => stockPorId(datos), [datos])
  return (
    <>
      {edicion === '' ? <FormInsumo datos={datos} onListo={cerrar} /> : (
        <BotonNuevo texto="Nuevo insumo" onClick={() => setEdicion('')} />
      )}
      <div className="panel">
        {datos.maestros.insumos.length === 0 && <p className="muted">No hay insumos.</p>}
        {datos.maestros.insumos.map((x) => {
          if (edicion === x.id) return <FormInsumo key={x.id} datos={datos} insumo={x} onListo={cerrar} />
          const st = stock.get(x.id)
          return (
            <div key={x.id} className={s.item}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div>
                  <span className="codigo">{x.id}</span> <b>{x.nombre}</b>{' '}
                  {!x.activo && <span className="chip bad">Inactivo</span>}
                  {st?.bajoMinimo && <span className="chip bad">Bajo mínimo</span>}
                  {x.costoUnitario === undefined && <span className="chip cu">Sin costo</span>}
                </div>
                <div className="muted" style={{ fontSize: 14 }}>
                  {NOMBRE_TIPO_INSUMO[x.tipo]}
                  {x.costoUnitario !== undefined ? ` · ${money(x.costoUnitario)}/${x.unidad}` : ''}
                  {x.proveedor ? ` · ${x.proveedor}` : ''}
                  {` · se entrega en ${NOMBRE_PROCESO[x.seEntregaEn ?? 'CONFECCION']}`}
                </div>
                {st && (
                  <div style={{ fontSize: 14 }}>
                    Saldo <b>{num(st.saldo)}</b> · comprometido {num(st.comprometido)} · disponible{' '}
                    <b style={{ color: st.bajoMinimo ? 'var(--bad)' : undefined }}>{num(st.disponible)}</b>
                    {x.stockMinimo !== undefined ? ` · mínimo ${num(x.stockMinimo)}` : ''}
                  </div>
                )}
              </div>
              <button type="button" className="btn" onClick={() => setEdicion(x.id)}>Editar</button>
            </div>
          )
        })}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Cajas del punto de venta

function ListaCajas({ datos, edicion, setEdicion, cerrar }: PropsLista) {
  const { esAdmin } = useSesion()
  const cajas = datos.maestros.cajas ?? []
  const nombreSitio = (id: string) => BODEGAS.find((b) => b.id === id)?.nombre ?? id
  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>
        Cada celular que vende es una caja. El prefijo va en el número de las ventas (M1-0001).
      </p>
      {!esAdmin ? <p className="muted">Solo el administrador crea o cambia cajas.</p> : edicion === '' ? <FormCaja datos={datos} onListo={cerrar} /> : (
        <BotonNuevo texto="Nueva caja" onClick={() => setEdicion('')} />
      )}
      <div className="panel">
        {cajas.length === 0 && <p className="muted">No hay cajas. Registra una por cada celular que vende.</p>}
        {cajas.map((c) => {
          if (edicion === c.prefijo) return <FormCaja key={c.prefijo} datos={datos} caja={c} onListo={cerrar} />
          const ventas = datos.ventas.filter((v) => v.cajaPrefijo === c.prefijo)
          const ultima = ventas.reduce((mx, v) => Math.max(mx, v.consecutivo || 0), 0)
          return (
            <div key={c.prefijo} className={s.item}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div>
                  <span className={`codigo ${s.codigoGrande}`} style={{ marginRight: 10 }}>{c.prefijo}</span>
                  <b>{c.nombre}</b>{' '}
                  {!c.activo && <span className="chip bad">Inactiva</span>}
                </div>
                <div className="muted" style={{ fontSize: 14 }}>
                  {nombreSitio(c.bodega)}
                  {ventas.length ? ` · ${num(ventas.length)} ventas · última ${c.prefijo}-${String(ultima).padStart(4, '0')}` : ' · sin ventas'}
                </div>
              </div>
              {esAdmin && <button type="button" className="btn" onClick={() => setEdicion(c.prefijo)}>Editar</button>}
            </div>
          )
        })}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Datos del piloto (solo repo local)

function Piloto({ datos }: { datos: Datos }) {
  const local = comoLocal(datos.repo)
  const [paso, setPaso] = useState<'' | 'ejemplo' | 'borrar1' | 'borrar2'>('')
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!local) return null

  const correr = async (f: () => Promise<string | null>) => {
    setOcupado(true); setError(null); setMensaje(null)
    try {
      setMensaje(await f())
    } catch (e) {
      setError(textoError(e))
    } finally {
      setOcupado(false); setPaso(''); setTexto('')
    }
  }
  const cargar = () => correr(async () => {
    const avisos = await local.cargarEjemplo()
    return avisos.length
      ? `Se cargaron los datos de ejemplo, pero algunos lotes no se completaron:\n${avisos.join('\n')}`
      : 'Listo: se cargaron los maestros, rollos de tela, compras de insumos, 8 órdenes de ejemplo en distintas etapas y el punto de venta (clientes, inventario de los puestos, traslados, ventas y caja).'
  })
  const borrar = () => correr(async () => {
    await local.borrarTodo()
    return 'Listo: se borró todo. Los maestros volvieron a los iniciales.'
  })

  return (
    <div className="panel" style={{ marginTop: 24 }}>
      <h2 style={{ marginTop: 0, fontSize: 18 }}>Datos del piloto (solo en este navegador)</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Hoy los datos se guardan en este equipo. Puedes cargar ejemplos para conocer el sistema o empezar de cero.
      </p>
      {mensaje && <p className={s.ok} style={{ whiteSpace: 'pre-line' }}>{mensaje}</p>}
      {error && <p className="err">{error}</p>}

      {paso === '' && (
        <div className={s.acciones}>
          <button
            type="button" className="btn" disabled={ocupado}
            onClick={() => (datos.ordenes.length ? setPaso('ejemplo') : void cargar())}
          >{ocupado ? 'Trabajando…' : 'Cargar datos de ejemplo'}</button>
          <button type="button" className="btn danger" disabled={ocupado} onClick={() => setPaso('borrar1')}>Borrar todo</button>
        </div>
      )}

      {paso === 'ejemplo' && (
        <div className={s.acciones} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <p className="err" style={{ margin: 0 }}>
            Ya hay {datos.ordenes.length} órdenes. Cargar el ejemplo BORRA todo lo que hay y lo reemplaza.
          </p>
          <button type="button" className="btn danger" disabled={ocupado} onClick={() => void cargar()}>Sí, reemplazar con el ejemplo</button>
          <button type="button" className="btn" onClick={() => setPaso('')}>Cancelar</button>
        </div>
      )}

      {paso === 'borrar1' && (
        <div className={s.acciones} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <p className="err" style={{ margin: 0 }}>
            ¿Seguro? Se borran {datos.ordenes.length} órdenes con todos sus envíos, recibos, calidad e ingresos,
            los {datos.rollos.length} rollos y el inventario de insumos, y los maestros vuelven a los iniciales.
            No se puede deshacer.
          </p>
          <button type="button" className="btn danger" onClick={() => setPaso('borrar2')}>Sí, quiero borrar todo</button>
          <button type="button" className="btn" onClick={() => setPaso('')}>Cancelar</button>
        </div>
      )}

      {paso === 'borrar2' && (
        <div className={s.acciones} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <label>
            Última confirmación: escribe BORRAR
            <input value={texto} onChange={(e) => setTexto(e.target.value.toUpperCase())} autoCapitalize="characters" />
          </label>
          <button type="button" className="btn danger" disabled={texto !== 'BORRAR' || ocupado} onClick={() => void borrar()}>
            Borrar definitivamente
          </button>
          <button type="button" className="btn" onClick={() => { setPaso(''); setTexto('') }}>Cancelar</button>
        </div>
      )}
    </div>
  )
}
