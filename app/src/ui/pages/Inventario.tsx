import { useState } from 'react'
import { Link } from 'react-router-dom'
import { stockMateriales } from '../../domain/materiales'
import type { StockMaterial, StockProducto } from '../../domain/types'
import { money, num } from '../format'
import { useDatos } from '../hooks'
import { Pestanas } from '../inventario/comun'
import { intentar } from '../inventario/util'
import { calcularStock } from '../inventario/stock'
import { TabInsumos } from '../inventario/TabInsumos'
import { TabKardex } from '../inventario/TabKardex'
import { TabProducto } from '../inventario/TabProducto'
import { TabTelas } from '../inventario/TabTelas'
import s from '../inventario/inventario.module.css'

type Pestana = 'TELAS' | 'INSUMOS' | 'PRODUCTO' | 'KARDEX'
const PESTANAS: [Pestana, string][] = [
  ['TELAS', 'Telas'], ['INSUMOS', 'Insumos'], ['PRODUCTO', 'Producto terminado'], ['KARDEX', 'Kardex'],
]
const CLAVE_PESTANA = 'df-inventario-pestana'

export default function Inventario() {
  const { datos, error, recargar } = useDatos()
  const [pestana, setPestanaState] = useState<Pestana>(() => {
    const p = sessionStorage.getItem(CLAVE_PESTANA)
    return PESTANAS.some(([x]) => x === p) ? (p as Pestana) : 'TELAS'
  })
  const setPestana = (p: Pestana) => { sessionStorage.setItem(CLAVE_PESTANA, p); setPestanaState(p) }

  if (error) return <section className="page"><h1>Inventario</h1><p className="err">{error}</p></section>
  if (!datos) return <section className="page"><h1>Inventario</h1><p className="muted">Cargando…</p></section>

  const [materiales, errMat] = intentar<StockMaterial[]>(
    () => stockMateriales(datos.maestros, datos.rollos, datos.movimientos, datos.ordenes), [])
  const [producto, errProd] = intentar<StockProducto[]>(
    () => calcularStock(datos), [])

  const telas = materiales.filter((x) => x.material === 'TELA')
  const insumos = materiales.filter((x) => x.material === 'INSUMO')
  const valorTelas = telas.reduce((a, x) => a + x.valor, 0)
  const valorInsumos = insumos.reduce((a, x) => a + x.valor, 0)
  const alertas = materiales.filter((x) => x.bajoMinimo || x.saldo < 0 || x.disponible < 0).length
  const prendas = producto.filter((x) => x.calidad === 'PRIMERA').reduce((a, x) => a + x.cantidad, 0)

  return (
    <section className="page">
      <div className={s.cabecera}>
        <h1 style={{ margin: 0 }}>Inventario</h1>
        <div className={s.acciones} style={{ margin: 0 }}>
          <Link className="btn" to="/traslados">Traslados</Link>
          <Link className="btn" to="/conteo">Conteo</Link>
          <Link className="btn" to="/etiquetas">Etiquetas</Link>
        </div>
      </div>
      <div className={s.resumen}>
        <div className={s.dato}><small>Telas</small><b>{money(valorTelas)}</b></div>
        <div className={s.dato}><small>Insumos</small><b>{money(valorInsumos)}</b></div>
        <div className={s.dato}><small>Telas + insumos</small><b>{money(valorTelas + valorInsumos)}</b></div>
        <button
          type="button" className={`${s.dato} ${alertas ? s.alerta : ''}`} style={{ textAlign: 'left', cursor: 'pointer' }}
          onClick={() => setPestana(insumos.some((x) => x.bajoMinimo || x.saldo < 0 || x.disponible < 0) ? 'INSUMOS' : 'TELAS')}
        >
          <small style={{ color: 'inherit' }}>Alertas de stock</small><b>{num(alertas)}</b>
        </button>
        <div className={s.dato}><small>Prendas 1ra (todos los sitios)</small><b>{num(prendas)}</b></div>
      </div>
      {errMat && <p className="err">No se pudo calcular el stock de telas e insumos: {errMat}</p>}

      <Pestanas opciones={PESTANAS} valor={pestana} onChange={setPestana} />

      {pestana === 'TELAS' && <TabTelas datos={datos} stock={materiales} onCambio={recargar} />}
      {pestana === 'INSUMOS' && <TabInsumos datos={datos} stock={materiales} onCambio={recargar} />}
      {pestana === 'PRODUCTO' && (
        <>
          {errProd && <p className="err">No se pudo calcular el producto terminado: {errProd}</p>}
          <TabProducto datos={datos} stock={producto} />
        </>
      )}
      {pestana === 'KARDEX' && <TabKardex datos={datos} />}
    </section>
  )
}
