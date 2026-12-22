import type { Maestros, Sku } from '../../domain/types'
import { money, nombreBodega } from '../format'
import { claveItem, nombrePrenda, type ItemCarrito } from './carrito'
import { plata } from './util'
import s from './pos.module.css'

const MOTIVOS = ['Talla', 'No le gustó', 'Costura', 'Tela', 'Tono', 'Otro']

/** Carrito agrupado por SKU: + / −, precio editable (se ve la rebaja), quitar. Devoluciones aparte. */
export function CarritoLista(props: {
  items: ItemCarrito[]
  maestros: Maestros
  stock: Map<Sku, number>
  bodega: string
  /** Solo el administrador cambia precios (la vendedora no rebaja). Devolución sin venta original: la vendedora la puede bajar a lo que pagó. */
  puedeCambiarPrecio?: boolean
  /** Se sabe cuál fue la venta original: lo devuelto ya va a lo que pagó y la vendedora no lo cambia. */
  conOrigen?: boolean
  onCantidad: (clave: string, delta: number) => void
  onQuitar: (clave: string) => void
  onEditar: (clave: string, cambios: Partial<ItemCarrito>) => void
}) {
  const lleva = props.items.filter((i) => i.cantidad > 0)
  const devuelve = props.items.filter((i) => i.cantidad < 0)
  return (
    <>
      {devuelve.length > 0 && <h3 style={{ margin: '12px 0 6px', color: 'var(--bad)' }}>Lo que devuelve</h3>}
      {devuelve.map((i) => <Fila key={claveItem(i)} i={i} {...props} />)}
      {devuelve.length > 0 && lleva.length > 0 && <h3 style={{ margin: '12px 0 6px' }}>Lo que se lleva</h3>}
      {lleva.map((i) => <Fila key={claveItem(i)} i={i} {...props} />)}
    </>
  )
}

function Fila(props: Parameters<typeof CarritoLista>[0] & { i: ItemCarrito }) {
  const { i, maestros } = props
  const k = claveItem(i)
  const dev = i.cantidad < 0
  const abs = Math.abs(i.cantidad)
  const hay = props.stock.get(i.sku) ?? 0
  const rebaja = i.precioLista - i.precio
  const nombre = nombrePrenda(i, maestros)
  return (
    <div className={`${s.item} ${dev ? s.itemDev : ''}`}>
      <div className={s.filaEntre}>
        <div>
          <div className={s.itemTitulo}>{nombre}</div>
          <div className={s.peq}>{i.sku}</div>
        </div>
        <button type="button" className="btn" aria-label={`Quitar ${nombre}`} onClick={() => props.onQuitar(k)}>Quitar</button>
      </div>
      <div className={s.filaEntre} style={{ marginTop: 6 }}>
        <div className={s.fila} style={{ gap: 6 }}>
          <button type="button" className={`btn ${s.btnRed}`} aria-label={`Menos ${nombre}`} onClick={() => props.onCantidad(k, -1)}>−</button>
          <span className={s.cant} aria-label={`Cantidad ${nombre}`}>{abs}</span>
          <button type="button" className={`btn ${s.btnRed}`} aria-label={`Más ${nombre}`} onClick={() => props.onCantidad(k, 1)}>+</button>
        </div>
        <div className={s.der}>
          {props.puedeCambiarPrecio !== false || (dev && !props.conOrigen) ? (
            <input
              className={s.precio} aria-label={`Precio ${nombre}`} inputMode="numeric"
              value={`$ ${i.precio.toLocaleString('es-CO')}`}
              onChange={(e) => {
                const p = plata(e.target.value)
                props.onEditar(k, { precio: dev && props.puedeCambiarPrecio === false ? Math.min(p, i.precioLista) : p })
              }}
            />
          ) : (
            <div className={s.precio} aria-label={`Precio ${nombre}`}>{money(i.precio)}</div>
          )}
          <div className={s.peq}>c/u · {dev ? '−' : ''}{money(abs * i.precio)}</div>
        </div>
      </div>
      {!dev && rebaja > 0 && (
        <div className={s.rebaja}>Rebaja {money(rebaja)} c/u <span className={s.tachado}>{money(i.precioLista)}</span>{' '}
          {props.puedeCambiarPrecio !== false && (
            <button type="button" className={s.link} onClick={() => props.onEditar(k, { precio: i.precioLista })}>quitar rebaja</button>
          )}
        </div>
      )}
      {!dev && i.precio > i.precioLista && <div className={s.peq}>Precio de lista {money(i.precioLista)}</div>}
      {!dev && (hay <= 0
        ? <div className={s.aviso}>No hay en el sistema en {nombreBodega(props.bodega)}. Se puede vender igual.</div>
        : abs > hay
          ? <div className={s.aviso}>Solo hay {hay} en el sistema en {nombreBodega(props.bodega)}. Se puede vender igual.</div>
          : <div className={s.peq}>Hay {hay} en {nombreBodega(props.bodega)}</div>)}
      {dev && (
        <div style={{ marginTop: 8 }}>
          <div className={s.chips} role="group" aria-label={`Estado de ${nombre}`}>
            <button type="button" className={s.chipG} aria-pressed={i.reingresa !== false} onClick={() => props.onEditar(k, { reingresa: true })}>
              Viene buena<small>vuelve al stock</small>
            </button>
            <button type="button" className={s.chipG} aria-pressed={i.reingresa === false} onClick={() => props.onEditar(k, { reingresa: false })}>
              Con defecto<small>no vuelve al stock</small>
            </button>
          </div>
          <div className={s.peq}>¿Por qué la devuelve?</div>
          <div className={s.chips}>
            {MOTIVOS.map((m) => (
              <button key={m} type="button" className={s.chipG} aria-pressed={i.motivoDevolucion === m}
                onClick={() => props.onEditar(k, { motivoDevolucion: i.motivoDevolucion === m ? undefined : m })}>{m}</button>
            ))}
          </div>
          {i.reingresa === false && (
            <label>Lote de la etiqueta (ej. WA001), si se ve
              <input value={i.loteCodigo ?? ''} onChange={(e) => props.onEditar(k, { loteCodigo: e.target.value.toUpperCase() })} placeholder="WA001" />
            </label>
          )}
        </div>
      )}
    </div>
  )
}
