import { anchoModulos, code128, type ConfigEtiqueta } from '../../domain/barras'
import type { Contenido } from './etiquetas'
import s from './inventario.module.css'

/**
 * Ancho de módulo para que cada barra caiga en puntos enteros de la impresora (si no, el lector falla).
 * Busca el mayor nº de puntos por módulo que quepa con 10 módulos de zona blanca a cada lado; si no cabe, sin zona.
 */
export function moduloMm(modulos: number, anchoMaxMm: number, dpi: number): number {
  const puntos = Math.floor((anchoMaxMm / 25.4) * dpi)
  let porModulo = Math.floor(puntos / (modulos + 20))
  if (porModulo < 1) porModulo = Math.max(1, Math.floor(puntos / modulos))
  porModulo = Math.min(porModulo, 4)
  return (porModulo * 25.4) / dpi
}

/** Code 128 en SVG con medidas reales en mm (k = escala solo para la vista en pantalla). */
export function Barras(props: { texto: string; anchoMaxMm: number; altoMm: number; dpi: number; k?: number }) {
  const k = props.k ?? 1
  let anchos: number[]
  try {
    anchos = props.texto ? code128(props.texto) : []
  } catch {
    anchos = []
  }
  if (anchos.length === 0) {
    return (
      <div style={{ height: `${props.altoMm * k}mm`, fontSize: `${2.2 * k}mm`, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed #999' }}>
        {props.texto ? 'Code 128 no disponible' : 'Sin código'}
      </div>
    )
  }
  const mods = anchoModulos(anchos)
  const mod = moduloMm(mods, props.anchoMaxMm, props.dpi)
  const ancho = mods * mod
  const rects: { x: number; w: number }[] = []
  let x = 0
  anchos.forEach((w, i) => {
    if (i % 2 === 0) rects.push({ x, w })
    x += w
  })
  return (
    <svg
      className={s.barras}
      viewBox={`0 0 ${mods} 100`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      style={{ width: `${ancho * k}mm`, height: `${props.altoMm * k}mm` }}
      role="img"
      aria-label={`Código de barras ${props.texto}`}
    >
      {rects.map((r, i) => <rect key={i} x={r.x} y={0} width={r.w} height={100} fill="#000" />)}
    </svg>
  )
}

/** Una etiqueta a tamaño real (k = 1) o escalada para la vista previa. */
export function Etiqueta({ c, config, k = 1 }: { c: Contenido | null; config: ConfigEtiqueta; k?: number }) {
  const W = config.anchoMm
  const H = config.altoMm
  const mm = (v: number) => `${v * k}mm`
  if (!c) return <div className={`${s.etiqueta} ${s.etiquetaVacia}`} style={{ width: mm(W), height: mm(H) }} />
  const pad = Math.min(1.5, H * 0.06)
  // Tamaños proporcionales al alto, limitados por el ancho para etiquetas angostas.
  const f = Math.min(H / 25, W / 40)
  const fSup = 2.6 * f
  const fTit = 3.6 * f
  const fSub = 2.1 * f
  const fNum = 2.1 * f
  const fPie = 2.8 * f
  const usado = pad * 2 + (fSup + fTit + fSub + fNum + fPie) * 1.08 + 0.8
  const altoBarras = Math.max(4, H - usado)
  return (
    <div className={s.etiqueta} style={{ width: mm(W), height: mm(H), padding: mm(pad), justifyContent: 'space-between' }}>
      <div className={s.lineaSup} style={{ fontSize: mm(fSup) }}>
        <span className={s.marca}>{c.supIzq}</span>
        {c.supDer && <span style={{ fontWeight: 700 }}>{c.supDer}</span>}
      </div>
      <div className={s.titulo} style={{ fontSize: mm(fTit) }}>{c.titulo}</div>
      {c.sub !== undefined && <div className={s.sub} style={{ fontSize: mm(fSub) }}>{c.sub}</div>}
      <Barras texto={c.codigo} anchoMaxMm={W - pad * 2} altoMm={altoBarras} dpi={config.dpi} k={k} />
      <div className={s.numero} style={{ fontSize: mm(fNum) }}>{c.codigo}</div>
      {(c.pieIzq || c.pieDer) ? (
        <div className={s.pie} style={{ fontSize: mm(fPie) }}>
          <span>{c.pieIzq ?? ''}</span><span>{c.pieDer ?? ''}</span>
        </div>
      ) : <div style={{ height: mm(fPie) }} />}
    </div>
  )
}
