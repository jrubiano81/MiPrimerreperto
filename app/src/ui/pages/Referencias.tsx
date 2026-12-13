import { useState } from 'react'
import type { Categoria } from '../../domain/types'
import { useDatos } from '../hooks'
import { money } from '../format'
import EditorReferencia from '../cortes/EditorReferencia'
import { textoLinea } from '../cortes/fichaTexto'
import { CATEGORIAS, decimal } from '../cortes/util'
import s from '../cortes/cortes.module.css'

/** Referencias (bases de corte) con su ficha técnica: de aquí salen solos los insumos de cada orden. */
export default function Referencias() {
  const { datos, error } = useDatos()
  /** '' = nueva, cod = editar, null = lista. */
  const [edicion, setEdicion] = useState<string | null>(null)
  const [buscar, setBuscar] = useState('')

  if (error) return <section className="page"><h1>Referencias</h1><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><h1>Referencias</h1><p className="muted">Cargando…</p></section>

  const { maestros } = datos
  const cerrar = () => { setEdicion(null); window.scrollTo?.(0, 0) }

  if (edicion !== null) {
    const r = maestros.referencias.find((x) => x.cod === edicion)
    return (
      <section className="page">
        <p><button type="button" className="btn" onClick={cerrar}>← Referencias</button></p>
        <EditorReferencia key={edicion} datos={datos} referencia={r} onListo={cerrar} />
      </section>
    )
  }

  const q = buscar.trim().toUpperCase()
  const lista = maestros.referencias.filter((r) => !q || r.cod.includes(q) || r.nombre.toUpperCase().includes(q))
  const sinFicha = maestros.referencias.filter((r) => r.activo && !r.ficha?.length).length

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1>Referencias</h1>
        <button type="button" className={`btn primary ${s.btnGrande}`} onClick={() => setEdicion('')}>+ Nueva referencia</button>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        La ficha técnica dice qué insumos lleva cada prenda. Con ella cada orden de corte calcula sola las cremalleras,
        botones, etiquetas y demás que hay que entregar.
      </p>
      {sinFicha > 0 && <p className={s.aviso}>{sinFicha} referencia{sinFicha === 1 ? '' : 's'} activa{sinFicha === 1 ? '' : 's'} sin ficha técnica.</p>}
      <div className="panel">
        <label>
          Buscar
          <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="SK, Skinny…" />
        </label>
      </div>

      {(Object.keys(CATEGORIAS) as Categoria[]).map((cat) => {
        const rs = lista.filter((r) => r.categoria === cat)
        if (!rs.length) return null
        return (
          <div key={cat} className="panel">
            <h2 style={{ marginTop: 0, fontSize: 18 }}>{CATEGORIAS[cat]}</h2>
            {rs.map((r) => {
              const telas = (r.telaIds ?? []).map((id) => maestros.telas.find((t) => t.id === id)?.nombre ?? id)
              return (
                <div key={r.cod} className={s.item}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div>
                      <span className="codigo">{r.categoria}-{r.cod}</span> <b>{r.nombre}</b>{' '}
                      {!r.activo && <span className="chip bad">Inactiva</span>}
                      {(!r.precioMayor || !r.precioDetal) && <span className="chip cu">Sin precio</span>}
                      {!r.ficha?.length && <span className="chip bad">Sin ficha</span>}
                      {!r.consumoTelaM && <span className="chip cu">Sin consumo</span>}
                    </div>
                    <div className="muted" style={{ fontSize: 14 }}>
                      Tallas {r.tallas.join(', ')} · mayor {money(r.precioMayor)} · detal {money(r.precioDetal)}{r.precioSegunda ? ` · segunda ${money(r.precioSegunda)}` : ''}
                      {r.consumoTelaM ? ` · ${decimal(r.consumoTelaM)} m por prenda` : ''}
                      {r.anchoConsumoM ? ` (ancho ${decimal(r.anchoConsumoM)} m)` : ''}
                    </div>
                    {telas.length > 0 && <div style={{ fontSize: 14 }}>Telas: {telas.join(', ')}</div>}
                    {!!r.ficha?.length && (
                      <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 14 }}>
                        {r.ficha.map((l, i) => <li key={i}>{textoLinea(l, maestros)}</li>)}
                      </ul>
                    )}
                  </div>
                  <button type="button" className="btn" onClick={() => setEdicion(r.cod)}>Editar</button>
                </div>
              )
            })}
          </div>
        )
      })}
      {lista.length === 0 && <div className="panel"><p className="muted">No hay referencias con esa búsqueda.</p></div>}
    </section>
  )
}
