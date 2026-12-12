import { useSearchParams } from 'react-router-dom'
import { hoy } from '../format'
import { useDatos } from '../hooks'
import { Estado } from '../reportes/comunes'
import TabCortes from '../reportes/TabCortes'
import TabCostos from '../reportes/TabCostos'
import TabCumplimiento from '../reportes/TabCumplimiento'
import TabEficiencia from '../reportes/TabEficiencia'
import TabTintoreria from '../reportes/TabTintoreria'
import TabVentas from '../reportes/TabVentas'
import TabCartera from '../reportes/TabCartera'
import TabRotacion from '../reportes/TabRotacion'
import s from '../reportes/reportes.module.css'

const TABS = [
  ['ventas', 'Ventas'],
  ['cartera', 'Cartera'],
  ['rotacion', 'Rotación'],
  ['cortes', 'Cortes por satélite'],
  ['tintoreria', 'Tintorería'],
  ['ordenes', 'Cumplimiento y calidad'],
  ['costos', 'Costo por lote'],
  ['eficiencia', 'Eficiencia de corte'],
] as const
type Tab = (typeof TABS)[number][0]

export default function Reportes() {
  const { datos, error } = useDatos()
  const [params, setParams] = useSearchParams()
  const tab: Tab = (TABS.find(([k]) => k === params.get('tab'))?.[0]) ?? 'ventas'
  const hoyStr = hoy()

  if (!datos) return <Estado titulo="Reportes" error={error} />

  return (
    <section className="page">
      <h1>Reportes</h1>
      <div className={`${s.tabs} no-print`} role="tablist">
        {TABS.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k}
            className={`${s.tab} ${tab === k ? s.tabActiva : ''}`}
            onClick={() => setParams({ tab: k }, { replace: true })}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'ventas' && <TabVentas datos={datos} />}
      {tab === 'cartera' && <TabCartera datos={datos} />}
      {tab === 'rotacion' && <TabRotacion datos={datos} />}
      {tab === 'cortes' && <TabCortes datos={datos} hoyStr={hoyStr} />}
      {tab === 'tintoreria' && <TabTintoreria datos={datos} />}
      {tab === 'ordenes' && <TabCumplimiento datos={datos} hoyStr={hoyStr} />}
      {tab === 'costos' && <TabCostos datos={datos} hoyStr={hoyStr} />}
      {tab === 'eficiencia' && <TabEficiencia datos={datos} hoyStr={hoyStr} />}
    </section>
  )
}
