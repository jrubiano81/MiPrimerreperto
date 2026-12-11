import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Categoria, Curva, LineaFicha, Maestros, Referencia, Talla } from '../../domain/types'
import type { Datos } from '../hooks'
import { NOMBRE_PROCESO, num } from '../format'
import { dec, Pie, str, useGuardar } from './FormulariosMaestros'
import { insumosSeguro } from './materiales'
import { CATEGORIAS, leerEntero, leerNumero } from './util'
import s from './cortes.module.css'

/** Línea de la ficha mientras se edita (la cantidad como texto para poder escribir '0,5'). */
interface LineaEdit { insumoId: string; cantidad: string; tallas: Talla[]; telaIds: string[] }

const aEdit = (l: LineaFicha): LineaEdit => ({
  insumoId: l.insumoId, cantidad: dec(l.cantidad), tallas: l.tallas ?? [], telaIds: l.telaIds ?? [],
})

const leerTallas = (t: string) => [...new Set(t.split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))]

/** 'Cremallera azul 12 cm' → 'cremalleras azul 12 cm'; 'Botón' → 'botones'. Solo la primera palabra. */
export function plural(nombre: string, n: number): string {
  const [p, ...resto] = nombre.split(' ')
  let w = p.toLowerCase()
  if (n !== 1) {
    if (/ón$/.test(w)) w = w.replace(/ón$/, 'ones')
    else if (/[aeiou]$/.test(w)) w += 's'
    else w += 'es'
  }
  return [w, ...resto].join(' ')
}

/** Curva pareja: reparte `piezas` entre las tallas (lo que sobra va a las primeras). */
export function curvaPareja(tallas: Talla[], piezas: number): Curva {
  const base = Math.floor(piezas / Math.max(1, tallas.length))
  let sobra = piezas - base * tallas.length
  return Object.fromEntries(tallas.map((t) => {
    const q = base + (sobra > 0 ? 1 : 0)
    if (sobra > 0) sobra--
    return [t, q]
  }))
}

/** Resumen de una línea de ficha: 'Cremallera azul 12 cm × 1 · tallas 06, 08, 10 · telas azules'. */
export function textoLinea(l: LineaFicha, m: Maestros): string {
  const ins = m.insumos.find((i) => i.id === l.insumoId)
  const partes = [`${ins?.nombre ?? l.insumoId} × ${String(l.cantidad).replace('.', ',')}`]
  if (l.tallas?.length) partes.push(`tallas ${l.tallas.join(', ')}`)
  if (l.telaIds?.length) {
    const telas = l.telaIds.map((id) => m.telas.find((t) => t.id === id)).filter((t) => !!t)
    const colores = [...new Set(telas.map((t) => t!.color ?? ''))]
    const todasDelColor = colores.length === 1 && colores[0] &&
      m.telas.filter((t) => t.color === colores[0]).every((t) => l.telaIds!.includes(t.id))
    partes.push(todasDelColor ? `telas ${colores[0].toLowerCase()}s` : `telas: ${telas.map((t) => t!.nombre).join(', ')}`)
  }
  return partes.join(' · ')
}

export default function EditorReferencia(props: { datos: Datos; referencia?: Referencia; onListo: () => void }) {
  const { datos, referencia: r, onListo } = props
  const { maestros } = datos
  const [cod, setCod] = useState(r?.cod ?? '')
  const [nombre, setNombre] = useState(r?.nombre ?? '')
  const [categoria, setCategoria] = useState<Categoria>(r?.categoria ?? 'PT')
  const [tallasTxt, setTallasTxt] = useState(r?.tallas.join(', ') ?? '06, 08, 10, 12, 14, 16')
  const [mayor, setMayor] = useState(str(r?.precioMayor))
  const [detal, setDetal] = useState(str(r?.precioDetal))
  const [consumo, setConsumo] = useState(dec(r?.consumoTelaM))
  const [anchoConsumo, setAnchoConsumo] = useState(dec(r?.anchoConsumoM))
  const [activo, setActivo] = useState(r?.activo ?? true)
  const [telaIds, setTelaIds] = useState<string[]>(r?.telaIds ?? [])
  const [lineas, setLineas] = useState<LineaEdit[]>((r?.ficha ?? []).map(aEdit))
  const [copiarDe, setCopiarDe] = useState('')
  const [telaPrevia, setTelaPrevia] = useState('')
  const { error, setError, guardando, guardar } = useGuardar(onListo)

  const tallas = leerTallas(tallasTxt)
  const insumos = maestros.insumos.filter((i) => i.activo || lineas.some((l) => l.insumoId === i.id))
  const telas = maestros.telas.filter((t) => t.activo || telaIds.includes(t.id))

  const cambiarLinea = (i: number, cambio: Partial<LineaEdit>) =>
    setLineas(lineas.map((l, k) => (k === i ? { ...l, ...cambio } : l)))
  const alternar = (lista: string[], v: string, si: boolean) => (si ? [...lista, v] : lista.filter((x) => x !== v))

  /** La ficha como queda guardada (tallas que ya no existen se quitan). */
  const ficha: LineaFicha[] = lineas
    .filter((l) => l.insumoId)
    .map((l) => {
      const ts = l.tallas.filter((t) => tallas.includes(t))
      const out: LineaFicha = { insumoId: l.insumoId, cantidad: leerNumero(l.cantidad) ?? 0 }
      if (ts.length) out.tallas = ts
      if (l.telaIds.length) out.telaIds = l.telaIds
      return out
    })

  function armar(): Referencia {
    return {
      ...(r ?? {}),
      cod: cod.trim().toUpperCase(),
      nombre: nombre.trim(),
      categoria,
      tallas,
      precioMayor: leerEntero(mayor) ?? 0,
      precioDetal: leerEntero(detal) ?? 0,
      consumoTelaM: leerNumero(consumo),
      anchoConsumoM: leerNumero(anchoConsumo),
      telaIds: telaIds.length ? telaIds : undefined,
      ficha,
      activo,
    }
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const c = cod.trim().toUpperCase()
    if (!r && maestros.referencias.some((x) => x.cod === c)) {
      setError(`Ya existe la referencia ${c}. Edítala en la lista.`)
      return
    }
    const sinCantidad = lineas.filter((l) => l.insumoId && !((leerNumero(l.cantidad) ?? 0) > 0))
    if (sinCantidad.length) {
      setError('Cada insumo de la ficha necesita una cantidad por prenda mayor que 0.')
      return
    }
    void guardar(() => datos.repo.guardarReferencia(armar()))
  }

  function copiar() {
    const otra = maestros.referencias.find((x) => x.cod === copiarDe)
    if (!otra) return
    setLineas((otra.ficha ?? []).map((l) => ({ ...aEdit(l), tallas: (l.tallas ?? []).filter((t) => tallas.includes(t)) })))
    setCopiarDe('')
  }

  // Vista previa: 100 piezas en curva pareja con la tela elegida (o la primera sugerida).
  const telaVista = telaPrevia || telaIds[0] || ''
  const previa = tallas.length ? insumosSeguro({ ...armar(), ficha }, curvaPareja(tallas, 100), telaVista || undefined, datos) : []
  const nombreInsumo = (id: string) => maestros.insumos.find((i) => i.id === id)?.nombre ?? id

  return (
    <form className="panel" onSubmit={enviar}>
      <h2 style={{ marginTop: 0 }}>{r ? `Editar ${r.nombre} (${r.cod})` : 'Nueva referencia'}</h2>

      <h3 style={{ margin: '8px 0' }}>Datos</h3>
      <div className={s.grid2}>
        <label>Código<input value={cod} maxLength={4} disabled={!!r} onChange={(e) => setCod(e.target.value.toUpperCase())} placeholder="SK" /></label>
        <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Skinny" /></label>
        <label>
          Categoría
          <select value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
            {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => <option key={c} value={c}>{c} · {CATEGORIAS[c]}</option>)}
          </select>
        </label>
        <label>Tallas (separadas por coma)<input value={tallasTxt} onChange={(e) => setTallasTxt(e.target.value)} /></label>
        <label>Precio mayor ($)<input inputMode="numeric" value={mayor} onChange={(e) => setMayor(e.target.value)} /></label>
        <label>Precio detal ($)<input inputMode="numeric" value={detal} onChange={(e) => setDetal(e.target.value)} /></label>
        <label>Consumo de tela (m por prenda)<input inputMode="decimal" value={consumo} onChange={(e) => setConsumo(e.target.value)} placeholder="1,14" /></label>
        <label>
          Ancho con que se midió el consumo (m)
          <input inputMode="decimal" value={anchoConsumo} onChange={(e) => setAnchoConsumo(e.target.value)} placeholder="1,50" />
        </label>
        <label className={s.check}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activa</label>
      </div>
      <p className="muted" style={{ fontSize: 14 }}>
        Si el rollo es más angosto que el ancho del consumo, la orden de corte calcula más metros (y menos si es más ancho).
      </p>

      <h3 style={{ margin: '16px 0 8px' }}>Telas sugeridas</h3>
      <div className={s.marcas}>
        {telas.map((t) => (
          <label key={t.id}>
            <input type="checkbox" checked={telaIds.includes(t.id)} onChange={(e) => setTelaIds(alternar(telaIds, t.id, e.target.checked))} />
            {t.nombre}{t.color ? ` (${t.color})` : ''}
          </label>
        ))}
      </div>

      <h3 style={{ margin: '16px 0 8px' }}>Ficha técnica: insumos por prenda</h3>
      <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>
        Sin tallas marcadas = todas las tallas. Sin telas marcadas = cualquier tela. Ej.: cremallera azul 12 cm, 1 por prenda,
        tallas 06/08/10, solo con telas azules.
      </p>
      <div className={s.ficha}>
        {lineas.map((l, i) => (
          <div key={i} className={s.lineaFicha}>
            <div className={s.lineaFichaTop}>
              <label>
                Insumo
                <select value={l.insumoId} onChange={(e) => cambiarLinea(i, { insumoId: e.target.value })}>
                  <option value="">— Elige —</option>
                  {insumos.map((x) => <option key={x.id} value={x.id}>{x.nombre} · {x.id}</option>)}
                </select>
              </label>
              <label>
                Por prenda
                <input inputMode="decimal" value={l.cantidad} onChange={(e) => cambiarLinea(i, { cantidad: e.target.value })} placeholder="1" />
              </label>
              <button type="button" className="btn danger" onClick={() => setLineas(lineas.filter((_, k) => k !== i))}>Quitar</button>
            </div>
            <div>
              <small className="muted">Tallas {l.tallas.filter((t) => tallas.includes(t)).length ? '' : '(todas)'}</small>
              <div className={s.marcas}>
                {tallas.map((t) => (
                  <label key={t}>
                    <input type="checkbox" checked={l.tallas.includes(t)} onChange={(e) => cambiarLinea(i, { tallas: alternar(l.tallas, t, e.target.checked) })} />
                    {t}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <small className="muted">Telas {l.telaIds.length ? '' : '(cualquiera)'}</small>
              <div className={s.marcas}>
                {telas.map((t) => (
                  <label key={t.id}>
                    <input type="checkbox" checked={l.telaIds.includes(t.id)} onChange={(e) => cambiarLinea(i, { telaIds: alternar(l.telaIds, t.id, e.target.checked) })} />
                    {t.nombre}
                  </label>
                ))}
              </div>
            </div>
          </div>
        ))}
        {lineas.length === 0 && <p className="muted" style={{ margin: 0 }}>La ficha está vacía.</p>}
      </div>
      <div className={s.acciones}>
        <button type="button" className="btn" onClick={() => setLineas([...lineas, { insumoId: '', cantidad: '1', tallas: [], telaIds: [] }])}>
          + Agregar insumo
        </button>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <select value={copiarDe} onChange={(e) => setCopiarDe(e.target.value)} aria-label="Copiar la ficha de otra referencia">
            <option value="">Copiar ficha de…</option>
            {maestros.referencias.filter((x) => x.cod !== r?.cod && x.ficha?.length).map((x) => (
              <option key={x.cod} value={x.cod}>{x.nombre} ({x.cod})</option>
            ))}
          </select>
          <button type="button" className="btn" disabled={!copiarDe} onClick={copiar}>Copiar</button>
        </label>
      </div>
      {!maestros.insumos.length && <p className={s.aviso}>No hay insumos: créalos en <Link to="/maestros">Maestros → Insumos</Link>.</p>}

      <h3 style={{ margin: '16px 0 8px' }}>Vista previa</h3>
      <label style={{ maxWidth: 360 }}>
        Cortada en
        <select value={telaVista} onChange={(e) => setTelaPrevia(e.target.value)}>
          <option value="">— Sin tela —</option>
          {telas.map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.color ? ` (${t.color})` : ''}</option>)}
        </select>
      </label>
      <div className={s.previa} style={{ marginTop: 8 }}>
        {previa === null ? (
          <span className="muted">La vista previa no está disponible ahora.</span>
        ) : !tallas.length ? (
          <span className="muted">Escribe las tallas.</span>
        ) : previa.length === 0 ? (
          <span>Para una orden de 100 piezas en curva pareja la ficha no pide insumos.</span>
        ) : (
          <>
            Para una orden de <b>100 piezas</b> en curva pareja ({tallas.map((t) => `${t}: ${curvaPareja(tallas, 100)[t]}`).join(', ')}) lleva:
            <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              {previa.map((x) => (
                <li key={x.insumoId}>
                  <b>{num(x.cantidad)}</b> {plural(nombreInsumo(x.insumoId), x.cantidad)}
                  <small className="muted"> · {NOMBRE_PROCESO[x.seEntregaEn]}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}
