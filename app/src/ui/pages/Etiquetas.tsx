import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CONFIG_ETIQUETA_DEFECTO, tsplEtiquetas, type ConfigEtiqueta, type DatosEtiqueta } from '../../domain/barras'
import type { Sku } from '../../domain/types'
import { num } from '../format'
import { useDatos, type Datos } from '../hooks'
import { intentar, textoError } from '../inventario/util'
import { Etiqueta } from '../inventario/Etiqueta'
import {
  anchoFilaMm, armar, cargarConfig, partesSku, guardarConfig, itemPrenda, itemRollo, itemsDeIngresos, juntar, leerSkusParam,
  sanear, sku as skuDe, type Armado, type ItemEtiqueta,
} from '../inventario/etiquetas'
import s from '../inventario/inventario.module.css'

const MAX_PREVIA = 40
const PRESETS: [string, Partial<ConfigEtiqueta>][] = [
  ['50×25', { anchoMm: 50, altoMm: 25, columnas: 1 }],
  ['40×25', { anchoMm: 40, altoMm: 25, columnas: 1 }],
  ['60×40', { anchoMm: 60, altoMm: 40, columnas: 1 }],
  ['32×25 ×3', { anchoMm: 32, altoMm: 25, columnas: 3 }],
  ['50×25 ×2', { anchoMm: 50, altoMm: 25, columnas: 2 }],
]

export default function Etiquetas() {
  const { datos, error } = useDatos()
  if (error) return <section className="page"><h1>Etiquetas</h1><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><h1>Etiquetas</h1><p className="muted">Cargando…</p></section>
  return <PantallaEtiquetas datos={datos} />
}

/** Lo que piden los parámetros de la URL: ?ingreso= | ?lote= | ?rollos= | ?skus=. */
function itemsIniciales(datos: Datos, q: URLSearchParams): { items: ItemEtiqueta[]; origen: string; avisos: string[] } {
  const avisos: string[] = []
  const items: ItemEtiqueta[] = []
  const origen: string[] = []
  const ingreso = q.get('ingreso')
  if (ingreso) {
    const ing = datos.ingresos.find((i) => i.id === ingreso)
    if (!ing) avisos.push('No se encontró ese ingreso a bodega.')
    else {
      items.push(...itemsDeIngresos([ing], datos.ordenes, datos.maestros))
      const o = datos.ordenes.find((x) => x.id === ing.ordenCorteId)
      origen.push(`Ingreso a bodega del lote ${o?.codigoSatelite ?? ''}`)
    }
  }
  const lote = q.get('lote')
  if (lote) {
    const o = datos.ordenes.find((x) => x.id === lote)
    const ings = datos.ingresos.filter((i) => i.ordenCorteId === lote)
    if (!o) avisos.push('No se encontró ese lote.')
    else if (ings.length === 0) avisos.push(`El lote ${o.codigoSatelite} aún no tiene ingresos a bodega.`)
    else {
      items.push(...itemsDeIngresos(ings, datos.ordenes, datos.maestros))
      origen.push(`Todo lo ingresado del lote ${o.codigoSatelite}`)
    }
  }
  const rollos = q.get('rollos')
  if (rollos) {
    const ids = rollos.split(',').map((x) => x.trim()).filter(Boolean)
    const hay = ids.filter((id) => datos.rollos.some((r) => r.id === id))
    if (hay.length < ids.length) avisos.push(`${ids.length - hay.length} rollo(s) no se encontraron.`)
    items.push(...hay.map((id) => itemRollo(id)))
    if (hay.length) origen.push(`Rótulos de ${hay.length} rollo${hay.length === 1 ? '' : 's'}`)
  }
  const skus = q.get('skus')
  if (skus) {
    const l = leerSkusParam(skus)
    items.push(...l.map(([x, n]) => itemPrenda(x, n)))
    if (l.length) origen.push(`${l.length} SKU${l.length === 1 ? '' : 's'} del inventario`)
  }
  return { items: juntar(items), origen: origen.join(' · '), avisos }
}

function PantallaEtiquetas({ datos }: { datos: Datos }) {
  const [q] = useSearchParams()
  const inicial = useMemo(() => itemsIniciales(datos, q), [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const [items, setItems] = useState<ItemEtiqueta[]>(inicial.items)
  const [config, setConfigState] = useState<ConfigEtiqueta>(cargarConfig)
  const [verConfig, setVerConfig] = useState(false)
  const [asignados, setAsignados] = useState<Map<Sku, string>>(new Map())
  const [errAsignar, setErrAsignar] = useState<string | null>(null)
  const pedidos = useRef(new Set<string>())

  // Si cambian los parámetros (otro enlace), se arma la lista otra vez.
  const claveQ = q.toString()
  const ultimaQ = useRef(claveQ)
  useEffect(() => {
    if (ultimaQ.current !== claveQ) { ultimaQ.current = claveQ; setItems(inicial.items) }
  }, [claveQ, inicial])

  const setConfig = (c: Partial<ConfigEtiqueta>) => {
    const n = sanear({ ...config, ...c })
    setConfigState(n)
    guardarConfig(n)
  }

  // Códigos de barras: los del repo + los recién asignados.
  const codigos = useMemo(() => {
    const m = new Map<Sku, string>(datos.codigos.map((c) => [c.sku, c.codigo]))
    for (const [k, v] of asignados) if (!m.has(k)) m.set(k, v)
    return m
  }, [datos.codigos, asignados])

  // Asegura que todos los SKUs tengan código antes de imprimir (se asigna el siguiente de la serie).
  // Solo SKUs de referencias que existen (un SKU mal escrito no debe gastar un número de la serie).
  const refsValidas = new Set(datos.maestros.referencias.map((r) => r.cod))
  const claveFaltan = [...new Set(items.flatMap((i) => (i.tipo === 'PRENDA' ? [i.sku] : [])))]
    .filter((x) => !codigos.has(x) && refsValidas.has(partesSku(x)?.ref ?? '')).join(',')
  useEffect(() => {
    const lista = claveFaltan.split(',').filter((x) => x && !pedidos.current.has(x))
    if (lista.length === 0) return
    lista.forEach((x) => pedidos.current.add(x))
    datos.repo.asignarCodigosBarras(lista)
      .then((cs) => setAsignados((prev) => {
        const m = new Map(prev)
        for (const c of cs) m.set(c.sku, c.codigo)
        return m
      }))
      .catch((e) => { setErrAsignar(textoError(e)); lista.forEach((x) => pedidos.current.delete(x)) })
  }, [claveFaltan, datos.repo])

  const armados: Armado[] = items.map((it) => armar(it, { maestros: datos.maestros, rollos: datos.rollos, codigos, config }))
  // Solo se imprime lo que tiene código de barras (los SKUs que no existen quedan fuera, con aviso).
  const imprimibles = armados.filter((a) => a.contenido.codigo)
  const total = imprimibles.reduce((a, x) => a + x.copias, 0)
  const sinCodigo = armados.filter((a) => !a.contenido.codigo && !a.desconocido).length
  const sinPrecio = [...new Set(armados.map((a) => a.refSinPrecio).filter(Boolean))]
  const desconocidos = armados.filter((a) => a.desconocido).length

  // Lista plana (una por copia) y filas según columnas.
  const planas = imprimibles.flatMap((a) => Array.from({ length: Math.max(0, a.copias) }, () => a.contenido))
  const filas: (typeof planas[number] | null)[][] = []
  for (let i = 0; i < planas.length; i += config.columnas) {
    const f: (typeof planas[number] | null)[] = planas.slice(i, i + config.columnas)
    while (f.length < config.columnas) f.push(null)
    filas.push(f)
  }
  const filasPrevia = filas.slice(0, Math.ceil(MAX_PREVIA / config.columnas))
  const k = Math.min(1.6, 300 / (anchoFilaMm(config) * 3.78)) // que quepa en el celular
  const anchoFila = anchoFilaMm(config)

  const cambiarCopias = (clave: string, n: number) =>
    setItems((l) => l.map((x) => (x.clave === clave ? { ...x, copias: Math.max(0, Math.min(9999, n)) } : x)))
  const quitar = (clave: string) => setItems((l) => l.filter((x) => x.clave !== clave))
  const agregar = (nuevos: ItemEtiqueta[]) => setItems((l) => juntar([...l, ...nuevos]))

  function descargarPrn() {
    const lista: DatosEtiqueta[] = imprimibles.filter((a) => a.copias > 0).map((a) => ({ ...a.tsc, copias: a.copias }))
    const [prn, err] = intentar(() => tsplEtiquetas(lista, config), '')
    if (err) { alert(`No se pudo generar el archivo: ${err}`); return }
    const url = URL.createObjectURL(new Blob([prn], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'etiquetas.prn'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const cssImpresion = `@media print {
  @page { size: ${anchoFila}mm ${config.altoMm}mm; margin: 0 }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
  .app { min-height: 0 !important }
  main { padding: 0 !important; margin: 0 !important; max-width: none !important }
}`

  return (
    <section className="page">
      <style>{cssImpresion}</style>
      <div className="no-print">
        <div className={s.cabecera}>
          <div>
            <h1>Etiquetas</h1>
            <p className="muted" style={{ margin: 0 }}>{inicial.origen || 'Arma la lista a mano o llega aquí desde un ingreso, un lote o el inventario.'}</p>
          </div>
          <Link className="btn" to="/inventario">Inventario</Link>
        </div>
        {inicial.avisos.map((a) => <p key={a} className={s.aviso}>{a}</p>)}

        <AgregarAMano datos={datos} codigos={codigos} onAgregar={agregar} />

        <div className="panel">
          <div className={s.cabecera} style={{ marginBottom: 4 }}>
            <b style={{ fontSize: 20 }}>{num(total)} etiqueta{total === 1 ? '' : 's'}</b>
            {items.length > 0 && <button type="button" className="btn" onClick={() => setItems([])}>Vaciar</button>}
          </div>
          {items.length === 0 && <p className="muted">No hay etiquetas en la lista.</p>}
          {items.map((it, i) => {
            const a = armados[i]
            return (
              <div key={it.clave} className={s.item}>
                <div style={{ minWidth: 0 }}>
                  <b>{a.contenido.titulo}</b>{it.tipo === 'PRENDA' && it.lote ? <span className="codigo"> · {it.lote}</span> : null}
                  <div className={s.peq} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {it.tipo === 'ROLLO' ? `${a.contenido.codigo} · ${a.contenido.pieIzq ?? ''} · ${a.contenido.pieDer ?? ''}` : `${a.contenido.sub ?? ''}`}
                    {' · '}{a.contenido.codigo ? <span style={{ fontFamily: 'monospace' }}>{a.contenido.codigo}</span> : <span className={s.rojo}>sin código</span>}
                  </div>
                </div>
                <input
                  inputMode="numeric" aria-label={`Copias de ${a.contenido.titulo}`} value={it.copias || ''} placeholder="0"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => cambiarCopias(it.clave, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0))}
                />
                <button type="button" className={s.quitar} aria-label="Quitar" onClick={() => quitar(it.clave)}>×</button>
              </div>
            )
          })}
          {sinPrecio.length > 0 && (
            <p className={s.aviso}>Sin precio {config.mostrarPrecio === 'DETAL' ? 'al detal' : 'por mayor'}: {sinPrecio.join(', ')}. Esas etiquetas salen sin precio (ponlo en Referencias).</p>
          )}
          {sinCodigo > 0 && !errAsignar && <p className={s.aviso}>Asignando códigos de barras…</p>}
          {errAsignar && <p className="err">No se pudieron asignar los códigos de barras: {errAsignar}</p>}
          {desconocidos > 0 && <p className={s.aviso}>{desconocidos} renglón(es) con SKU o rollo que no existe en los maestros: no se imprimen.</p>}
        </div>

        <div className="panel">
          <div className={s.cabecera} style={{ marginBottom: 0 }}>
            <div>
              <b>Etiqueta {config.anchoMm}×{config.altoMm} mm</b>
              {config.columnas > 1 ? ` · ${config.columnas} columnas` : ''} · {config.dpi} dpi
              {' · precio '}{config.mostrarPrecio === 'NINGUNO' ? 'no' : config.mostrarPrecio === 'DETAL' ? 'detal' : 'mayor'}
              {' · lote '}{config.mostrarLote ? 'sí' : 'no'}
            </div>
            <button type="button" className="btn" aria-expanded={verConfig} onClick={() => setVerConfig(!verConfig)}>
              {verConfig ? 'Cerrar configuración' : 'Configurar etiqueta'}
            </button>
          </div>
          {verConfig && <PanelConfig config={config} setConfig={setConfig} />}
        </div>

        <div className={s.acciones}>
          <button type="button" className="btn primary" disabled={total === 0 || sinCodigo > 0} onClick={() => window.print()}>
            Imprimir ({num(total)})
          </button>
          <button type="button" className="btn" disabled={total === 0 || sinCodigo > 0} onClick={descargarPrn}>
            Descargar para TSC (.prn)
          </button>
        </div>
        <p className={s.instruccion}>
          <b>Imprimir</b>: usa el driver de la TSC (Windows trae el driver Seagull) o cualquier impresora; en el diálogo
          elige la TSC, tamaño de papel {anchoFila}×{config.altoMm} mm, márgenes "ninguno" y escala 100 %.<br />
          <b>Archivo .prn</b>: en Windows comparte la impresora y ejecuta{' '}
          <code>copy /b etiquetas.prn \\NOMBRE-PC\TSC</code>, o ábrelo con la utilidad <i>Diagnostic Tool</i> de TSC
          (Send File).
        </p>

        {planas.length > 0 && (
          <div className="panel">
            <b>Vista previa</b>{' '}
            <span className="muted">
              (a escala {Math.round(k * 100)} %{planas.length > MAX_PREVIA ? ` · primeras ${filasPrevia.length * config.columnas} de ${num(planas.length)}` : ''})
            </span>
            <div className={s.previa} style={{ marginTop: 8 }}>
              {filasPrevia.map((f, i) => (
                <div key={i} className={s.previaFila} style={{ gap: `${config.gapColumnasMm * k}mm` }}>
                  {f.map((c, j) => <Etiqueta key={j} c={c} config={config} k={k} />)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Solo al imprimir: una fila de etiquetas por página, tamaño real. */}
      <div className={s.imprimir} aria-hidden="true">
        {filas.map((f, i) => (
          <div key={i} className={s.filaImp} style={{ width: `${anchoFila}mm`, height: `${config.altoMm}mm`, gap: `${config.gapColumnasMm}mm` }}>
            {f.map((c, j) => <Etiqueta key={j} c={c} config={config} />)}
          </div>
        ))}
      </div>
    </section>
  )
}

function PanelConfig({ config, setConfig }: { config: ConfigEtiqueta; setConfig: (c: Partial<ConfigEtiqueta>) => void }) {
  const numero = (campo: keyof ConfigEtiqueta, etiqueta: string, paso = 1) => (
    <label>{etiqueta}
      <input
        type="number" inputMode="decimal" step={paso} value={config[campo] as number}
        onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && e.target.value !== '') setConfig({ [campo]: n }) }}
      />
    </label>
  )
  return (
    <div style={{ marginTop: 12 }}>
      <div className={s.acciones} style={{ marginTop: 0 }}>
        {PRESETS.map(([t, c]) => <button key={t} type="button" className="btn" onClick={() => setConfig(c)}>{t}</button>)}
      </div>
      <div className={s.config}>
        {numero('anchoMm', 'Ancho (mm)')}
        {numero('altoMm', 'Alto (mm)')}
        <label>Columnas
          <select value={config.columnas} onChange={(e) => setConfig({ columnas: Number(e.target.value) })}>
            <option value={1}>1</option><option value={2}>2</option><option value={3}>3</option>
          </select>
        </label>
        {numero('gapMm', 'Espacio entre etiquetas (mm)', 0.5)}
        {numero('gapColumnasMm', 'Espacio entre columnas (mm)', 0.5)}
        <label>Resolución
          <select value={config.dpi} onChange={(e) => setConfig({ dpi: Number(e.target.value) === 300 ? 300 : 203 })}>
            <option value={203}>203 dpi</option><option value={300}>300 dpi</option>
          </select>
        </label>
        <label>Precio
          <select value={config.mostrarPrecio} onChange={(e) => setConfig({ mostrarPrecio: e.target.value as ConfigEtiqueta['mostrarPrecio'] })}>
            <option value="DETAL">Detal</option><option value="MAYOR">Por mayor</option><option value="NINGUNO">Sin precio</option>
          </select>
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={config.mostrarLote} onChange={(e) => setConfig({ mostrarLote: e.target.checked })} />
          Código del lote (WA001)
        </label>
        {numero('velocidad', 'Velocidad TSC (1–6)')}
        {numero('densidad', 'Oscuridad TSC (0–15)')}
      </div>
      <div className={s.acciones}>
        <button type="button" className="btn" onClick={() => setConfig(CONFIG_ETIQUETA_DEFECTO)}>Volver a lo de fábrica</button>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        Espacio entre etiquetas y velocidad/oscuridad solo se usan en el archivo .prn; al imprimir desde el navegador los maneja el driver.
      </p>
    </div>
  )
}

function AgregarAMano(props: { datos: Datos; codigos: Map<Sku, string>; onAgregar: (i: ItemEtiqueta[]) => void }) {
  const { maestros } = props.datos
  const refs = maestros.referencias.filter((r) => r.activo)
  const tonos = maestros.tonos.filter((t) => t.activo !== false)
  const [abierto, setAbierto] = useState(false)
  const [ref, setRef] = useState('')
  const [talla, setTalla] = useState('')
  const [tono, setTono] = useState('')
  const [calidad, setCalidad] = useState<'PRIMERA' | 'SEGUNDA'>('PRIMERA')
  const [cantidad, setCantidad] = useState('1')
  const [buscar, setBuscar] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const r = refs.find((x) => x.cod === ref)
  const n = Math.max(1, Math.floor(Number(cantidad) || 1))
  const porCodigo = useMemo(() => new Map([...props.codigos].map(([k, v]) => [v, k])), [props.codigos])

  if (!abierto) {
    return <div className={s.acciones}><button type="button" className="btn" onClick={() => setAbierto(true)}>+ Agregar etiquetas a mano</button></div>
  }

  function agregarBuscado() {
    const t = buscar.trim().toUpperCase()
    if (!t) return
    const sku = porCodigo.get(t) ?? t
    if (!/^[A-Z]{2}-[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+(-2DA)?$/.test(sku)) { setErr(`"${buscar}" no parece un SKU (ej. PT-SK-10-NG) ni un código de barras conocido.`); return }
    setErr(null)
    props.onAgregar([itemPrenda(sku, n)])
    setBuscar('')
  }

  return (
    <div className="panel">
      <h2 className={s.formTitulo}>Agregar a mano</h2>
      <div className={s.filtros}>
        <label>Referencia
          <select value={ref} onChange={(e) => { setRef(e.target.value); setTalla('') }}>
            <option value="">— Elige —</option>
            {refs.map((x) => <option key={x.cod} value={x.cod}>{x.cod} · {x.nombre}</option>)}
          </select>
        </label>
        <label>Talla
          <select value={talla} onChange={(e) => setTalla(e.target.value)} disabled={!r}>
            <option value="">—</option>
            {r?.tallas.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Tono
          <select value={tono} onChange={(e) => setTono(e.target.value)}>
            <option value="">—</option>
            {tonos.map((t) => <option key={t.cod} value={t.cod}>{t.nombre}</option>)}
          </select>
        </label>
        <label>Calidad
          <select value={calidad} onChange={(e) => setCalidad(e.target.value as 'PRIMERA' | 'SEGUNDA')}>
            <option value="PRIMERA">Primera</option><option value="SEGUNDA">Segunda</option>
          </select>
        </label>
        <label>Cantidad<input inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))} /></label>
        <button
          type="button" className="btn primary" disabled={!r || !talla || !tono}
          onClick={() => r && props.onAgregar([itemPrenda(skuDe(r.categoria, r.cod, talla, tono, calidad), n)])}
        >Agregar</button>
      </div>
      <div className={s.filtros}>
        <label style={{ gridColumn: 'span 2' }}>…o busca el SKU o el código de barras
          <input
            list="df-skus" value={buscar} placeholder="PT-SK-10-NG o 77000000001"
            onChange={(e) => setBuscar(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarBuscado() } }}
          />
          <datalist id="df-skus">{[...props.codigos.keys()].slice(0, 2000).map((x) => <option key={x} value={x} />)}</datalist>
        </label>
        <button type="button" className="btn" disabled={!buscar.trim()} onClick={agregarBuscado}>Agregar</button>
      </div>
      {err && <p className="err">{err}</p>}
      <div className={s.acciones}><button type="button" className="btn" onClick={() => setAbierto(false)}>Cerrar</button></div>
    </div>
  )
}
