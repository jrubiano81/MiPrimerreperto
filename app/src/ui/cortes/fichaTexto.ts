import type { Curva, LineaFicha, Maestros, Talla } from '../../domain/types'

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
    partes.push(todasDelColor ? `telas ${plural(colores[0], 2)}` : `telas: ${telas.map((t) => t!.nombre).join(', ')}`)
  }
  return partes.join(' · ')
}

