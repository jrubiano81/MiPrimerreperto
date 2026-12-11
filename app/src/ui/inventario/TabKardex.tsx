import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { TipoMovMaterial } from '../../domain/types'
import { fecha, money, NOMBRE_MOV_MATERIAL, num } from '../format'
import type { Datos } from '../hooks'
import { cant, nombreMaterial, unidadMaterial } from './util'
import s from './inventario.module.css'

const PAGINA = 100

export function TabKardex({ datos }: { datos: Datos }) {
  const [material, setMaterial] = useState('') // 'TELA:id' | 'INSUMO:id'
  const [tipo, setTipo] = useState<TipoMovMaterial | ''>('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [ver, setVer] = useState(PAGINA)
  const { maestros } = datos
  const rollos = new Map(datos.rollos.map((r) => [r.id, r]))
  const ordenes = new Map(datos.ordenes.map((o) => [o.id, o]))
  const terceros = new Map(maestros.terceros.map((t) => [t.id, t]))
  const remisiones = new Map(datos.remisiones.map((r) => [r.id, r]))

  const [mat, matId] = material ? material.split(':') as ['TELA' | 'INSUMO', string] : [null, '']
  const filas = datos.movimientos
    .filter((m) => (!mat || (m.material === mat && m.materialId === matId)) && (!tipo || m.tipo === tipo)
      && (!desde || m.fecha >= desde) && (!hasta || m.fecha <= hasta))
    .sort((a, b) => b.numero - a.numero)
  const suma = filas.reduce((a, m) => a + m.cantidad, 0)

  return (
    <>
      <div className={s.filtros}>
        <label>Material
          <select value={material} onChange={(e) => { setMaterial(e.target.value); setVer(PAGINA) }}>
            <option value="">Todos</option>
            <optgroup label="Telas">
              {maestros.telas.map((t) => <option key={t.id} value={`TELA:${t.id}`}>{t.nombre}</option>)}
            </optgroup>
            <optgroup label="Insumos">
              {maestros.insumos.map((i) => <option key={i.id} value={`INSUMO:${i.id}`}>{i.nombre}</option>)}
            </optgroup>
          </select>
        </label>
        <label>Tipo
          <select value={tipo} onChange={(e) => { setTipo(e.target.value as TipoMovMaterial | ''); setVer(PAGINA) }}>
            <option value="">Todos</option>
            {(Object.keys(NOMBRE_MOV_MATERIAL) as TipoMovMaterial[]).map((t) => <option key={t} value={t}>{NOMBRE_MOV_MATERIAL[t]}</option>)}
          </select>
        </label>
        <label>Desde<input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setVer(PAGINA) }} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); setVer(PAGINA) }} /></label>
      </div>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        {num(filas.length)} movimiento{filas.length === 1 ? '' : 's'}
        {mat && <> · neto en el filtro: <b>{cant(suma, unidadMaterial(maestros, mat, matId))}</b></>}
        {filas.length > ver && ` · se muestran los ${ver} más recientes`}
      </p>
      {filas.length === 0 ? <p className="panel muted">No hay movimientos con esos filtros.</p> : (
        <div className="panel scroll" style={{ padding: 8 }}>
          <table className={s.tabla}>
            <thead>
              <tr>
                <th className="n">N°</th><th>Fecha</th><th>Tipo</th><th>Material</th><th>Rollo</th>
                <th className="n">Cantidad</th><th className="n">Costo u.</th><th>Soporte</th><th>Lote</th><th>Por</th>
              </tr>
            </thead>
            <tbody>
              {filas.slice(0, ver).map((m) => {
                const orden = m.ordenCorteId ? ordenes.get(m.ordenCorteId) : undefined
                const rem = m.remisionId ? remisiones.get(m.remisionId) : undefined
                const ter = m.terceroId ? terceros.get(m.terceroId) : undefined
                const soporte = [...new Set([m.documento, rem ? `Remisión ${rem.numero}` : '', ter?.nombre].filter(Boolean))].join(' · ')
                return (
                  <tr key={m.id}>
                    <td className="n muted">{m.numero}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fecha(m.fecha)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{NOMBRE_MOV_MATERIAL[m.tipo]}</td>
                    <td className={s.envuelve}>{nombreMaterial(maestros, m.material, m.materialId)}</td>
                    <td className="codigo">{m.rolloId ? rollos.get(m.rolloId)?.codigo ?? '' : ''}</td>
                    <td className={`n ${m.cantidad < 0 ? s.rojo : ''}`} style={{ whiteSpace: 'nowrap' }}>
                      {m.cantidad > 0 ? '+' : ''}{cant(m.cantidad, unidadMaterial(maestros, m.material, m.materialId))}
                    </td>
                    <td className="n">{m.costoUnitario ? money(m.costoUnitario) : ''}</td>
                    <td className={s.envuelve}>{soporte}{m.observaciones ? <div className={s.peq}>{m.observaciones}</div> : null}</td>
                    <td>{m.ordenCorteId ? <Link className="codigo" to={`/lotes/${m.ordenCorteId}`}>{orden?.codigoSatelite ?? 'Ver lote'}</Link> : ''}</td>
                    <td>{m.registradoPor}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filas.length > ver && (
            <button type="button" className={`btn ${s.mas}`} onClick={() => setVer(ver + PAGINA)}>Ver {Math.min(PAGINA, filas.length - ver)} más</button>
          )}
        </div>
      )}
    </>
  )
}
