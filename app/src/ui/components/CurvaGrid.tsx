import type { Curva, Talla } from '../../domain/types'
import { num } from '../format'

export interface FilaCurva {
  key: string
  label: string
  /** Máximo permitido por talla (lo disponible). Si se pasa, la celda se marca en rojo. */
  max?: Curva
}

/**
 * Cuadrícula filas × tallas para escribir cantidades (curva). Muestra totales por fila y por talla.
 * Ej. filas = bases (Índigo/Negro/APT) en la orden de corte, o tonos en el envío a tintorería.
 */
export default function CurvaGrid(props: {
  tallas: Talla[]
  filas: FilaCurva[]
  valores: Record<string, Curva>
  onChange?: (v: Record<string, Curva>) => void
  soloLectura?: boolean
  /** Máximo por talla sumando TODAS las filas (ej. lo disponible de una base que se reparte en tonos). */
  maxColumna?: Curva
}) {
  const { tallas, filas, valores, onChange, soloLectura, maxColumna } = props
  const v = (k: string, t: Talla) => valores[k]?.[t] ?? 0
  const totFila = (k: string) => tallas.reduce((s, t) => s + v(k, t), 0)
  const totCol = (t: Talla) => filas.reduce((s, f) => s + v(f.key, t), 0)
  const total = tallas.reduce((s, t) => s + totCol(t), 0)
  const set = (k: string, t: Talla, raw: string) => {
    const n = Math.max(0, Math.floor(Number(raw.replace(/\D/g, '')) || 0))
    onChange?.({ ...valores, [k]: { ...(valores[k] ?? {}), [t]: n } })
  }
  const excede = (f: FilaCurva, t: Talla) => f.max !== undefined && v(f.key, t) > (f.max[t] ?? 0)
  const excedeCol = (t: Talla) => maxColumna !== undefined && totCol(t) > (maxColumna[t] ?? 0)
  return (
    <div className="scroll">
      <table className="curva-grid">
        <thead>
          <tr>
            <th></th>
            {tallas.map((t) => <th key={t} className="n">{t}</th>)}
            <th className="n">Total</th>
          </tr>
          {maxColumna && (
            <tr>
              <th className="muted">Disponible</th>
              {tallas.map((t) => <th key={t} className="n muted">{maxColumna[t] ?? 0}</th>)}
              <th className="n muted">{num(tallas.reduce((s, t) => s + (maxColumna[t] ?? 0), 0))}</th>
            </tr>
          )}
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.key}>
              <th scope="row">{f.label}</th>
              {tallas.map((t) => (
                <td key={t} className="n">
                  {soloLectura ? (
                    <span>{v(f.key, t) || ''}</span>
                  ) : (
                    <input
                      inputMode="numeric"
                      aria-label={`${f.label} talla ${t}`}
                      value={v(f.key, t) || ''}
                      placeholder={f.max ? String(f.max[t] ?? 0) : '0'}
                      onChange={(e) => set(f.key, t, e.target.value)}
                      style={{
                        width: 56, textAlign: 'center', padding: '8px 2px',
                        borderColor: excede(f, t) ? 'var(--bad)' : undefined,
                        background: excede(f, t) ? 'var(--bad-soft)' : undefined,
                      }}
                    />
                  )}
                </td>
              ))}
              <td className="n"><b>{num(totFila(f.key))}</b></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            {tallas.map((t) => (
              <td key={t} className="n" style={{ color: excedeCol(t) ? 'var(--bad)' : undefined }}>
                <b>{num(totCol(t))}</b>
              </td>
            ))}
            <td className="n"><b>{num(total)}</b></td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
