import { useState } from 'react'
import { skuInventario } from '../../domain/inventario'
import type { Maestros, Sku } from '../../domain/types'
import type { Prenda } from './carrito'
import s from './pos.module.css'

/** Buscar a mano cuando la etiqueta no lee: referencia → talla → tono (chips grandes). */
export function BuscarManual(props: {
  maestros: Maestros
  stock: Map<Sku, number>
  onPrenda: (p: Prenda) => void
  onCerrar: () => void
}) {
  const { maestros, stock } = props
  const [refCod, setRefCod] = useState('')
  const [talla, setTalla] = useState('')
  const [calidad, setCalidad] = useState<'PRIMERA' | 'SEGUNDA'>('PRIMERA')
  const ref = maestros.referencias.find((r) => r.cod === refCod)

  // Cuánto hay de una referencia (o referencia+talla) en el sitio, para mostrarlo en el chip.
  const hay = (prefijo: string) => {
    let n = 0
    for (const [sku, q] of stock) if (sku.startsWith(prefijo) && q > 0 && sku.endsWith('-2DA') === (calidad === 'SEGUNDA')) n += q
    return n
  }
  const refs = maestros.referencias.filter((r) => r.activo)
  const tonos = maestros.tonos.filter((t) => t.activo !== false)
  const skuDe = (tono: string) => ref ? skuInventario(ref.categoria, ref.cod, talla, tono, calidad) : ''
  const tonosOrdenados = [...tonos].sort((a, b) => (stock.get(skuDe(b.cod)) ?? 0) - (stock.get(skuDe(a.cod)) ?? 0))

  return (
    <div className="panel">
      <div className={s.filaEntre}>
        <b>Buscar a mano</b>
        <button type="button" className="btn" onClick={props.onCerrar}>Cerrar</button>
      </div>
      <div className={s.chips} role="group" aria-label="Calidad">
        <button type="button" className={s.chipG} aria-pressed={calidad === 'PRIMERA'} onClick={() => setCalidad('PRIMERA')}>Primera</button>
        <button type="button" className={s.chipG} aria-pressed={calidad === 'SEGUNDA'} onClick={() => setCalidad('SEGUNDA')}>Segunda</button>
      </div>
      <div className={s.peq}>Referencia</div>
      <div className={s.chips}>
        {refs.map((r) => (
          <button key={r.cod} type="button" className={s.chipG} aria-pressed={r.cod === refCod}
            onClick={() => { setRefCod(r.cod); setTalla('') }}>
            {r.nombre}<small>{hay(`${r.categoria}-${r.cod}-`)} en el sitio</small>
          </button>
        ))}
      </div>
      {ref && (
        <>
          <div className={s.peq}>Talla</div>
          <div className={s.chips}>
            {ref.tallas.map((t) => (
              <button key={t} type="button" className={s.chipG} aria-pressed={t === talla} onClick={() => setTalla(t)}>
                {t}<small>{hay(`${ref.categoria}-${ref.cod}-${t}-`)}</small>
              </button>
            ))}
          </div>
        </>
      )}
      {ref && talla && (
        <>
          <div className={s.peq}>Tono (toque para agregar)</div>
          <div className={s.chips}>
            {tonosOrdenados.map((t) => {
              const sku = skuDe(t.cod)
              const q = stock.get(sku) ?? 0
              return (
                <button key={t.cod} type="button" className={s.chipG}
                  style={q > 0 ? undefined : { opacity: 0.6 }}
                  onClick={() => props.onPrenda({ sku, referenciaCod: ref.cod, talla, tono: t.cod, calidad })}>
                  {t.nombre}<small>{q > 0 ? `hay ${q}` : 'sin stock'}</small>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
