import { useState, type FormEvent } from 'react'
import { validarPrefijo } from '../../domain/consecutivo'
import {
  BASES, type Base, type Categoria, type Proceso, type Referencia, type Tela, type Tercero, type TipoTercero, type Tono,
} from '../../domain/types'
import type { Datos } from '../hooks'
import { NOMBRE_BASE, NOMBRE_PROCESO } from '../format'
import { leerEntero, leerNumero, siguienteCodigo, textoError, ultimoCodigo } from './util'
import s from './cortes.module.css'

const str = (v: number | undefined) => (v === undefined ? '' : String(v))
const dec = (v: number | undefined) => (v === undefined ? '' : String(v).replace('.', ','))

export const PROCESOS_DE_TIPO: Record<TipoTercero, Proceso[]> = {
  SATELITE: ['CONFECCION', 'GARRA'],
  TINTORERIA: ['TINTORERIA'],
  ACABADOS: ['ACABADO'],
}

export const CATEGORIAS: Record<Categoria, string> = { PT: 'Pantalón', FA: 'Falda', SH: 'Short', CH: 'Chaqueta' }

/** Botones Guardar/Cancelar y el error del repo. */
function Pie({ error, guardando, onCancelar }: { error: string | null; guardando: boolean; onCancelar: () => void }) {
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

/** Envuelve el guardado: muestra el error del repo o cierra el formulario. */
function useGuardar(onListo: () => void) {
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const guardar = async (f: () => Promise<unknown>) => {
    setGuardando(true)
    setError(null)
    try {
      await f()
      onListo()
    } catch (e) {
      setError(textoError(e))
    } finally {
      setGuardando(false)
    }
  }
  return { error, setError, guardando, guardar }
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

// ---------------------------------------------------------------- Referencias

export function FormReferencia(props: { datos: Datos; referencia?: Referencia; onListo: () => void }) {
  const { datos, referencia: r, onListo } = props
  const [cod, setCod] = useState(r?.cod ?? '')
  const [nombre, setNombre] = useState(r?.nombre ?? '')
  const [categoria, setCategoria] = useState<Categoria>(r?.categoria ?? 'PT')
  const [tallas, setTallas] = useState(r?.tallas.join(', ') ?? '06, 08, 10, 12, 14, 16')
  const [consumo, setConsumo] = useState(dec(r?.consumoTelaM))
  const [mayor, setMayor] = useState(str(r?.precioMayor))
  const [detal, setDetal] = useState(str(r?.precioDetal))
  const [activo, setActivo] = useState(r?.activo ?? true)
  const { error, setError, guardando, guardar } = useGuardar(onListo)

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const c = cod.trim().toUpperCase()
    if (!r && datos.maestros.referencias.some((x) => x.cod === c)) {
      setError(`Ya existe la referencia ${c}. Edítala en la lista.`)
      return
    }
    const nueva: Referencia = {
      cod: c,
      nombre: nombre.trim(),
      categoria,
      tallas: tallas.split(/[,\s]+/).map((t) => t.trim().toUpperCase()).filter(Boolean),
      consumoTelaM: leerNumero(consumo),
      precioMayor: leerEntero(mayor) ?? 0,
      precioDetal: leerEntero(detal) ?? 0,
      activo,
    }
    void guardar(() => datos.repo.guardarReferencia(nueva))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{r ? `Editar ${r.nombre}` : 'Nueva referencia'}</h3>
      <div className={s.grid2}>
        <label>Código<input value={cod} maxLength={4} disabled={!!r} onChange={(e) => setCod(e.target.value.toUpperCase())} placeholder="SK" /></label>
        <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <label>
          Categoría
          <select value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
            {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => <option key={c} value={c}>{c} · {CATEGORIAS[c]}</option>)}
          </select>
        </label>
        <label>Tallas (separadas por coma)<input value={tallas} onChange={(e) => setTallas(e.target.value)} /></label>
        <label>Consumo de tela (m por prenda)<input inputMode="decimal" value={consumo} onChange={(e) => setConsumo(e.target.value)} /></label>
        <label>Precio mayor ($)<input inputMode="numeric" value={mayor} onChange={(e) => setMayor(e.target.value)} /></label>
        <label>Precio detal ($)<input inputMode="numeric" value={detal} onChange={(e) => setDetal(e.target.value)} /></label>
        <label className={s.check}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activa</label>
      </div>
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}

// ---------------------------------------------------------------- Tonos

export function FormTono(props: { datos: Datos; tono?: Tono; onListo: () => void }) {
  const { datos, tono: t, onListo } = props
  const [cod, setCod] = useState(t?.cod ?? '')
  const [nombre, setNombre] = useState(t?.nombre ?? '')
  const [bases, setBases] = useState<Base[]>(t?.bases ?? ['INDIGO'])
  const [proceso, setProceso] = useState(t?.proceso ?? '')
  const [costo, setCosto] = useState(str(t?.costoEstimado))
  const { error, setError, guardando, guardar } = useGuardar(onListo)

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const c = cod.trim().toUpperCase()
    if (!t && datos.maestros.tonos.some((x) => x.cod === c)) {
      setError(`Ya existe el tono ${c}. Edítalo en la lista.`)
      return
    }
    void guardar(() => datos.repo.guardarTono({
      cod: c, nombre: nombre.trim(), bases, proceso: proceso.trim() || undefined, costoEstimado: leerEntero(costo),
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
      </div>
      <p className="muted" style={{ marginBottom: 4 }}>Se puede sacar desde la base:</p>
      <div className={s.acciones} style={{ marginTop: 0 }}>
        {BASES.map((b) => (
          <label key={b} className={s.check}>
            <input
              type="checkbox" checked={bases.includes(b)}
              onChange={(e) => setBases(e.target.checked ? [...bases, b] : bases.filter((x) => x !== b))}
            /> {NOMBRE_BASE[b]}
          </label>
        ))}
      </div>
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}

// ---------------------------------------------------------------- Telas

export function FormTela(props: { datos: Datos; tela?: Tela; onListo: () => void }) {
  const { datos, tela: t, onListo } = props
  const [nombre, setNombre] = useState(t?.nombre ?? '')
  const [base, setBase] = useState<Base>(t?.base ?? 'INDIGO')
  const [ancho, setAncho] = useState(dec(t?.anchoM))
  const [precio, setPrecio] = useState(str(t?.precioMetro))
  const [proveedor, setProveedor] = useState(t?.proveedor ?? 'Invertex')
  const [activo, setActivo] = useState(t?.activo ?? true)
  const { error, guardando, guardar } = useGuardar(onListo)

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    void guardar(() => datos.repo.guardarTela({
      id: t?.id ?? '', nombre: nombre.trim(), base, anchoM: leerNumero(ancho), precioMetro: leerEntero(precio),
      proveedor: proveedor.trim() || undefined, activo,
    }))
  }

  return (
    <form className="panel" onSubmit={enviar}>
      <h3 style={{ marginTop: 0 }}>{t ? `Editar ${t.nombre}` : 'Nueva tela'}</h3>
      <div className={s.grid2}>
        <label style={{ gridColumn: '1 / -1' }}>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Magnun Azul 12.75 Onz" /></label>
        <label>
          Base
          <select value={base} onChange={(e) => setBase(e.target.value as Base)}>
            {BASES.map((b) => <option key={b} value={b}>{NOMBRE_BASE[b]}</option>)}
          </select>
        </label>
        <label>Ancho (m)<input inputMode="decimal" value={ancho} onChange={(e) => setAncho(e.target.value)} /></label>
        <label>Precio por metro ($)<input inputMode="numeric" value={precio} onChange={(e) => setPrecio(e.target.value)} /></label>
        <label>Proveedor<input value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></label>
        <label className={s.check}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activa</label>
      </div>
      <Pie error={error} guardando={guardando} onCancelar={onListo} />
    </form>
  )
}
