import { useState, type FormEvent } from 'react'
import { validarPrefijo } from '../../domain/consecutivo'
import { BODEGAS, type Caja, type Insumo, type Proceso, type Tela, type Tercero, type TipoInsumo, type TipoTercero, type Tono } from '../../domain/types'
import type { Datos } from '../hooks'
import { NOMBRE_PROCESO, NOMBRE_TIPO_INSUMO } from '../format'
import { dec, leerEntero, leerNumero, PROCESOS_DE_TIPO, siguienteCodigo, str, ultimoCodigo, useGuardar } from './util'
import s from './cortes.module.css'


/** Botones Guardar/Cancelar y el error del repo. */
export function Pie({ error, guardando, onCancelar }: { error: string | null; guardando: boolean; onCancelar: () => void }) {
  return (
    <>
      {error && <p className="err" role="alert">{error}</p>}
      <div className={s.acciones}>
        <button type="submit" className="btn primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="btn" onClick={onCancelar} disabled={guardando}>Cancelar</button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Terceros

export function FormTercero(props: { datos: Datos; tipo: TipoTercero; tercero?: Tercero; onListo: () => void }) {
  const { datos, tipo, tercero, onListo } = props
  const esSat = tipo === 'SATELITE'
  const tieneOrdenes = !!tercero && datos.ordenes.some((o) => o.sateliteId === tercero.id)
  const [nombre, setNombre] = useState(tercero?.nombre ?? '')
  const [prefijo, setPrefijo] = useState(tercero?.prefijo ?? '')
  const [telefono, setTelefono] = useState(tercero?.telefono ?? '')
  const [ciudad, setCiudad] = useState(tercero?.ciudad ?? 'Bogotá')
  const [tarifas, setTarifas] = useState<Partial<Record<Proceso, string>>>(
    Object.fromEntries(PROCESOS_DE_TIPO[tipo].map((p) => [p, str(tercero?.tarifas[p])])),
  )
  const [dias, setDias] = useState(str(tercero?.diasEstimados))
  const [capacidad, setCapacidad] = useState(str(tercero?.capacidadSemanal))
  const [activo, setActivo] = useState(tercero?.activo ?? true)
  const [notas, setNotas] = useState(tercero?.notas ?? '')
  const { error, guardando, guardar } = useGuardar(onListo)

  let avisoPrefijo: string | null = null
  if (esSat && prefijo && !tieneOrdenes) {
    try {
      avisoPrefijo = validarPrefijo(prefijo, datos.maestros.terceros.filter((t) => t.tipo === 'SATELITE'), tercero?.id)
    } catch { /* la regla aún no está lista: el repo valida al guardar */ }
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const tf: Partial<Record<Proceso, number>> = {}
    for (const p of PROCESOS_DE_TIPO[tipo]) {
      const v = leerEntero(tarifas[p] ?? '')
      if (v !== undefined) tf[p] = v
    }
    const t: Tercero = {
      ...(tercero ?? {}),
      id: tercero?.id ?? '',
      tipo,
      nombre: nombre.trim(),
      prefijo: esSat ? prefijo.trim().toUpperCase() : undefined,
      telefono: telefono.trim() || undefined,
      ciudad: ciudad.trim() || undefined,
      tarifas: { ...(tercero?.tarifas ?? {}), ...tf },
      diasEstimados: leerEntero(dias),
      capacidadSemanal: leerEntero(capacidad),
      activo,
      notas: notas.trim() || undefined,
    }
    void guardar(() => datos.repo.guardarTercero(t))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{tercero ? `Editar ${tercero.nombre}` : 'Nuevo'}</h3>
      <div className={s.grid2}>
        <label style={{ gridColumn: '1 / -1' }}>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} required /></label>
        {esSat && (
          <label>
            Prefijo del código
            <input
              value={prefijo} maxLength={4} autoCapitalize="characters" disabled={tieneOrdenes}
              onChange={(e) => setPrefijo(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
              placeholder="WA"
            />
          </label>
        )}
        <label>Teléfono<input type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} /></label>
        <label>Ciudad<input value={ciudad} onChange={(e) => setCiudad(e.target.value)} /></label>
        {PROCESOS_DE_TIPO[tipo].map((p) => (
          <label key={p}>
            Tarifa {NOMBRE_PROCESO[p]} ($ por prenda)
            <input inputMode="numeric" value={tarifas[p] ?? ''} onChange={(e) => setTarifas({ ...tarifas, [p]: e.target.value })} />
          </label>
        ))}
        <label>Días que se demora<input inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value)} /></label>
        <label>Capacidad (prendas/semana)<input inputMode="numeric" value={capacidad} onChange={(e) => setCapacidad(e.target.value)} /></label>
        <label className={s.check}>
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo
        </label>
        <label style={{ gridColumn: '1 / -1' }}>Notas<textarea rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
      </div>
      {esSat && tieneOrdenes && (
        <p className={s.aviso}>
          El prefijo {tercero?.prefijo} no se puede cambiar: ya tiene órdenes y sus códigos
          ({ultimoCodigo(datos.ordenes, tercero!.id)}…) están marcados en las prendas.
        </p>
      )}
      {esSat && !tieneOrdenes && prefijo && (
        avisoPrefijo
          ? <p className="err">{avisoPrefijo}</p>
          : <p className="muted">La primera orden quedará como <b className="codigo">{siguienteCodigo([], { id: '_', tipo, nombre, tarifas: {}, activo, prefijo })}</b>.</p>
      )}
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}

// ---------------------------------------------------------------- Tonos

export function FormTono(props: { datos: Datos; tono?: Tono; onListo: () => void }) {
  const { datos, tono: t, onListo } = props
  const [cod, setCod] = useState(t?.cod ?? '')
  const [nombre, setNombre] = useState(t?.nombre ?? '')
  const [proceso, setProceso] = useState(t?.proceso ?? '')
  const [costo, setCosto] = useState(str(t?.costoEstimado))
  const [activo, setActivo] = useState(t?.activo ?? true)
  const { error, setError, guardando, guardar } = useGuardar(onListo)

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const c = cod.trim().toUpperCase()
    if (!t && datos.maestros.tonos.some((x) => x.cod === c)) {
      setError(`Ya existe el tono ${c}. Edítalo en la lista.`)
      return
    }
    void guardar(() => datos.repo.guardarTono({
      ...(t ?? {}), cod: c, nombre: nombre.trim(), proceso: proceso.trim() || undefined, costoEstimado: leerEntero(costo), activo,
    }))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{t ? `Editar ${t.nombre}` : 'Nuevo tono'}</h3>
      <div className={s.grid2}>
        <label>Código<input value={cod} maxLength={4} disabled={!!t} onChange={(e) => setCod(e.target.value.toUpperCase())} placeholder="NG" /></label>
        <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <label>Proceso<input value={proceso} onChange={(e) => setProceso(e.target.value)} placeholder="Stone wash moderado" /></label>
        <label>Costo estimado ($)<input inputMode="numeric" value={costo} onChange={(e) => setCosto(e.target.value)} /></label>
        <label className={s.check}>
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo (se puede mandar a tintorería)
        </label>
      </div>
      <p className="muted" style={{ fontSize: 14 }}>Cualquier tono activo se puede sacar de cualquier tela: se escoge en el envío a tintorería.</p>
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}

// ---------------------------------------------------------------- Telas

const COLORES_TELA = ['Azul', 'Negra', 'Cruda', 'Blanca']

export function FormTela(props: { datos: Datos; tela?: Tela; onListo: () => void }) {
  const { datos, tela: t, onListo } = props
  const [nombre, setNombre] = useState(t?.nombre ?? '')
  const [color, setColor] = useState(t?.color ?? 'Azul')
  const [composicion, setComposicion] = useState(t?.composicion ?? '')
  const [ancho, setAncho] = useState(dec(t?.anchoM))
  const [precio, setPrecio] = useState(str(t?.precioMetro))
  const [minimo, setMinimo] = useState(dec(t?.stockMinimoM))
  const [proveedor, setProveedor] = useState(t?.proveedor ?? 'Invertex')
  const [activo, setActivo] = useState(t?.activo ?? true)
  const { error, guardando, guardar } = useGuardar(onListo)

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    void guardar(() => datos.repo.guardarTela({
      ...(t ?? {}),
      id: t?.id ?? '', nombre: nombre.trim(), color: color.trim() || undefined, composicion: composicion.trim() || undefined,
      anchoM: leerNumero(ancho), precioMetro: leerEntero(precio), stockMinimoM: leerNumero(minimo),
      proveedor: proveedor.trim() || undefined, activo,
    }))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{t ? `Editar ${t.nombre}` : 'Nueva tela'}</h3>
      <div className={s.grid2}>
        <label style={{ gridColumn: '1 / -1' }}>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Magnun Azul 12.75 Onz" /></label>
        <label>
          Color (como llega del proveedor)
          <input list="colores-tela" value={color} onChange={(e) => setColor(e.target.value)} />
          <datalist id="colores-tela">{COLORES_TELA.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label>Composición<input value={composicion} onChange={(e) => setComposicion(e.target.value)} placeholder="99% algodón 1% spandex" /></label>
        <label>Ancho nominal (m)<input inputMode="decimal" value={ancho} onChange={(e) => setAncho(e.target.value)} /></label>
        <label>Precio por metro ($)<input inputMode="numeric" value={precio} onChange={(e) => setPrecio(e.target.value)} /></label>
        <label>Stock mínimo (m)<input inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} placeholder="Avisar cuando quede menos" /></label>
        <label>Proveedor<input value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></label>
        <label className={s.check}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activa</label>
      </div>
      <p className="muted" style={{ fontSize: 14 }}>
        El ancho real para el trazo sale del promedio de los rollos medidos en bodega; este es el que dice el proveedor.
      </p>
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}

// ---------------------------------------------------------------- Insumos

const UNIDADES: Insumo['unidad'][] = ['und', 'm', 'cono', 'kg']
const ENTREGA: Proceso[] = ['CONFECCION', 'GARRA', 'ACABADO']

export function FormInsumo(props: { datos: Datos; insumo?: Insumo; onListo: () => void }) {
  const { datos, insumo: x, onListo } = props
  const [id, setId] = useState(x?.id ?? '')
  const [nombre, setNombre] = useState(x?.nombre ?? '')
  const [tipo, setTipo] = useState<TipoInsumo>(x?.tipo ?? 'OTRO')
  const [color, setColor] = useState(x?.color ?? '')
  const [largo, setLargo] = useState(dec(x?.largoCm))
  const [unidad, setUnidad] = useState<Insumo['unidad']>(x?.unidad ?? 'und')
  const [costo, setCosto] = useState(str(x?.costoUnitario))
  const [proveedor, setProveedor] = useState(x?.proveedor ?? '')
  const [minimo, setMinimo] = useState(dec(x?.stockMinimo))
  const [entrega, setEntrega] = useState<Proceso>(x?.seEntregaEn ?? 'CONFECCION')
  const [activo, setActivo] = useState(x?.activo ?? true)
  const { error, setError, guardando, guardar } = useGuardar(onListo)

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const codigo = id.trim().toUpperCase()
    if (!x && codigo && datos.maestros.insumos.some((i) => i.id === codigo)) {
      setError(`Ya existe el insumo ${codigo}. Edítalo en la lista.`)
      return
    }
    void guardar(() => datos.repo.guardarInsumo({
      ...(x ?? {}),
      id: codigo, nombre: nombre.trim(), tipo, color: color.trim() || undefined, largoCm: leerNumero(largo), unidad,
      costoUnitario: leerEntero(costo), proveedor: proveedor.trim() || undefined, stockMinimo: leerNumero(minimo),
      seEntregaEn: entrega, activo,
    }))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{x ? `Editar ${x.nombre}` : 'Nuevo insumo'}</h3>
      <div className={s.grid2}>
        <label>
          Código
          <input
            value={id} maxLength={24} disabled={!!x} autoCapitalize="characters" placeholder="CRE-AZ-18 (o vacío: sale del nombre)"
            onChange={(e) => setId(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
          />
        </label>
        <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Cremallera azul 18 cm" required /></label>
        <label>
          Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoInsumo)}>
            {(Object.keys(NOMBRE_TIPO_INSUMO) as TipoInsumo[]).map((t) => <option key={t} value={t}>{NOMBRE_TIPO_INSUMO[t]}</option>)}
          </select>
        </label>
        <label>Color<input value={color} onChange={(e) => setColor(e.target.value)} placeholder="Azul, Negra…" /></label>
        <label>Largo (cm)<input inputMode="decimal" value={largo} onChange={(e) => setLargo(e.target.value)} /></label>
        <label>
          Unidad
          <select value={unidad} onChange={(e) => setUnidad(e.target.value as Insumo['unidad'])}>
            {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label>Costo por unidad ($)<input inputMode="numeric" value={costo} onChange={(e) => setCosto(e.target.value)} /></label>
        <label>Proveedor<input value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></label>
        <label>Stock mínimo<input inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} placeholder="Avisar cuando quede menos" /></label>
        <label>
          Se entrega con el lote en
          <select value={entrega} onChange={(e) => setEntrega(e.target.value as Proceso)}>
            {ENTREGA.map((p) => <option key={p} value={p}>{NOMBRE_PROCESO[p]}</option>)}
          </select>
        </label>
        <label className={s.check}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>
      </div>
      <p className="muted" style={{ fontSize: 14 }}>
        Confección: va al satélite con el corte (cremallera, etiqueta, garra). Acabados: va al taller de acabados (botón, cartón).
      </p>
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}

// ---------------------------------------------------------------- Cajas del punto de venta (v4)

export function FormCaja(props: { datos: Datos; caja?: Caja; onListo: () => void }) {
  const { datos, caja: c, onListo } = props
  const cajas = datos.maestros.cajas ?? []
  const tieneDocs = !!c && (datos.ventas.some((v) => v.cajaPrefijo === c.prefijo) || datos.traslados.some((t) => t.cajaPrefijo === c.prefijo))
  const [prefijo, setPrefijo] = useState(c?.prefijo ?? '')
  const [bodega, setBodega] = useState(c?.bodega ?? BODEGAS[1].id)
  const [nombre, setNombre] = useState(c?.nombre ?? '')
  const [activo, setActivo] = useState(c?.activo ?? true)
  const { error, setError, guardando, guardar } = useGuardar(onListo)
  const p = prefijo.trim().toUpperCase()

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (!c && cajas.some((x) => x.prefijo === p)) {
      setError(`Ya existe la caja ${p}. Edítala en la lista.`)
      return
    }
    void guardar(() => datos.repo.guardarCaja({ ...(c ?? {}), prefijo: p, bodega, nombre: nombre.trim(), activo }))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{c ? `Editar caja ${c.prefijo}` : 'Nueva caja'}</h3>
      <div className={s.grid2}>
        <label>
          Prefijo
          <input
            value={prefijo} maxLength={4} autoCapitalize="characters" disabled={!!c} placeholder="M1"
            onChange={(e) => setPrefijo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          />
        </label>
        <label>
          Sitio
          <select value={bodega} disabled={tieneDocs} onChange={(e) => setBodega(e.target.value)}>
            {BODEGAS.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Nombre
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Puesto 1 · celular de Andrea" required />
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activa (puede vender)
        </label>
      </div>
      {!c && p && <p className="muted">Las ventas de esta caja saldrán como <b className="codigo">{p}-0001</b>, <b className="codigo">{p}-0002</b>…</p>}
      {c && <p className="muted" style={{ fontSize: 14 }}>El prefijo no se cambia: ya está en el número de las ventas y traslados.</p>}
      {tieneDocs && <p className="muted" style={{ fontSize: 14 }}>El sitio no se cambia porque la caja ya tiene ventas o traslados. Para otro sitio crea otra caja.</p>}
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}
