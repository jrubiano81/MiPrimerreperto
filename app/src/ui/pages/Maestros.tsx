import { useState } from 'react'
import type { Repo } from '../../data/repo'
import type { TipoTercero } from '../../domain/types'
import { useDatos, type Datos } from '../hooks'
import { money, NOMBRE_BASE, NOMBRE_PROCESO, num } from '../format'
import {
  CATEGORIAS, FormReferencia, FormTela, FormTercero, FormTono, PROCESOS_DE_TIPO,
} from '../cortes/FormulariosMaestros'
import { siguienteCodigo, textoError, ultimoCodigo } from '../cortes/util'
import s from '../cortes/cortes.module.css'

type Pestana = 'SATELITE' | 'TINTORERIA' | 'ACABADOS' | 'REFERENCIAS' | 'TONOS' | 'TELAS'
const PESTANAS: [Pestana, string][] = [
  ['SATELITE', 'Satélites'], ['TINTORERIA', 'Tintorerías'], ['ACABADOS', 'Acabados'],
  ['REFERENCIAS', 'Referencias'], ['TONOS', 'Tonos'], ['TELAS', 'Telas'],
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
      {pestana === 'REFERENCIAS' && <ListaReferencias datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}
      {pestana === 'TONOS' && <ListaTonos datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}
      {pestana === 'TELAS' && <ListaTelas datos={datos} edicion={edicion} setEdicion={setEdicion} cerrar={cerrar} />}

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

// ---------------------------------------------------------------- Referencias

function ListaReferencias({ datos, edicion, setEdicion, cerrar }: PropsLista) {
  return (
    <>
      {edicion === '' ? <FormReferencia datos={datos} onListo={cerrar} /> : (
        <BotonNuevo texto="Nueva referencia" onClick={() => setEdicion('')} />
      )}
      <div className="panel">
        {datos.maestros.referencias.map((r) => edicion === r.cod ? (
          <FormReferencia key={r.cod} datos={datos} referencia={r} onListo={cerrar} />
        ) : (
          <div key={r.cod} className={s.item}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div>
                <span className="codigo">{r.categoria}-{r.cod}</span> <b>{r.nombre}</b>{' '}
                {!r.activo && <span className="chip bad">Inactiva</span>}
                {(!r.precioMayor || !r.precioDetal) && <span className="chip cu">Sin precio</span>}
              </div>
              <div className="muted" style={{ fontSize: 14 }}>
                {CATEGORIAS[r.categoria]} · tallas {r.tallas.join(', ')} · mayor {money(r.precioMayor)} · detal {money(r.precioDetal)}
                {r.consumoTelaM ? ` · ${String(r.consumoTelaM).replace('.', ',')} m` : ''}
              </div>
            </div>
            <button type="button" className="btn" onClick={() => setEdicion(r.cod)}>Editar</button>
          </div>
        ))}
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
              <div><span className="codigo">{t.cod}</span> <b>{t.nombre}</b></div>
              <div className="muted" style={{ fontSize: 14 }}>
                Desde {t.bases.map((b) => NOMBRE_BASE[b]).join(' / ')}
                {t.proceso ? ` · ${t.proceso}` : ''}
                {t.costoEstimado !== undefined ? ` · ${money(t.costoEstimado)}` : ''}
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
              <div><b>{t.nombre}</b> <span className="chip">{NOMBRE_BASE[t.base]}</span> {!t.activo && <span className="chip bad">Inactiva</span>}</div>
              <div className="muted" style={{ fontSize: 14 }}>
                {t.anchoM ? `Ancho ${String(t.anchoM).replace('.', ',')} m` : 'Sin ancho'}
                {t.precioMetro !== undefined ? ` · ${money(t.precioMetro)}/m` : ''}
                {t.proveedor ? ` · ${t.proveedor}` : ''}
              </div>
            </div>
            <button type="button" className="btn" onClick={() => setEdicion(t.id)}>Editar</button>
          </div>
        ))}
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
      : 'Listo: se cargaron los maestros y 8 órdenes de ejemplo en distintas etapas.'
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
            y los maestros vuelven a los iniciales. No se puede deshacer.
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
