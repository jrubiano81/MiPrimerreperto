import { useEffect, useRef, useState, type FormEvent } from 'react'
import s from './inventario.module.css'

/*
 * Escáner de códigos de barras: cámara del celular (BarcodeDetector nativo, Code 128) y SIEMPRE un campo de texto
 * que acepta Enter (lector Bluetooth, que "escribe" el código y da Enter, o escribir a mano el código o el SKU).
 */

interface Detector { detect(fuente: CanvasImageSource): Promise<{ rawValue: string }[]> }
type ClaseDetector = new (op: { formats: string[] }) => Detector

const claseDetector = (): ClaseDetector | null =>
  (globalThis as unknown as { BarcodeDetector?: ClaseDetector }).BarcodeDetector ?? null

/** El navegador puede leer con la cámara (Chrome en Android sí; iPhone por ahora no). */
export const hayCamara = () => !!claseDetector() && !!navigator.mediaDevices?.getUserMedia

/** Vibración corta y pitido (si el navegador deja). `ok = false` → doble vibración y tono bajo. */
export function avisoLectura(ok = true) {
  try { navigator.vibrate?.(ok ? 40 : [60, 60, 60]) } catch { /* sin vibración */ }
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
    const AC = W.AudioContext ?? W.webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.frequency.value = ok ? 1500 : 300
    g.gain.value = 0.08
    osc.connect(g).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + (ok ? 0.07 : 0.25))
    osc.onended = () => void ctx.close()
  } catch { /* sin sonido */ }
}

export function Escaner(props: {
  onLeer: (texto: string) => void
  /** Mensaje bajo el campo (última lectura, error…). */
  mensaje?: { texto: string; ok: boolean } | null
  /** Ms en que se ignora el MISMO código leído por la cámara (para no contar dos veces la misma prenda). */
  pausaMismo?: number
  placeholder?: string
}) {
  const [texto, setTexto] = useState('')
  const [camara, setCamara] = useState(false)
  const [errCam, setErrCam] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const campo = useRef<HTMLInputElement>(null)
  const onLeer = useRef(props.onLeer)
  useEffect(() => { onLeer.current = props.onLeer })
  const pausa = props.pausaMismo ?? 1500

  useEffect(() => {
    if (!camara) return
    const Clase = claseDetector()
    if (!Clase) { setErrCam('Este celular no lee con la cámara. Escribe el código o usa un lector Bluetooth.'); setCamara(false); return }
    let parar = false
    let stream: MediaStream | null = null
    let timer = 0
    const ultimo = { codigo: '', en: 0 }
    const detector = new Clase({ formats: ['code_128', 'ean_13', 'qr_code'] })
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (parar) { stream.getTracks().forEach((t) => t.stop()); return }
        const v = video.current
        if (!v) return
        v.srcObject = stream
        await v.play()
        const ciclo = async () => {
          if (parar) return
          try {
            if (v.readyState >= 2) {
              const r = await detector.detect(v)
              const codigo = r[0]?.rawValue?.trim()
              const ahora = Date.now()
              if (codigo && (codigo !== ultimo.codigo || ahora - ultimo.en > pausa)) {
                ultimo.codigo = codigo
                ultimo.en = ahora
                onLeer.current(codigo)
              } else if (codigo) ultimo.en = ahora
            }
          } catch { /* cuadro sin código */ }
          timer = window.setTimeout(() => void ciclo(), 200)
        }
        void ciclo()
      } catch (e) {
        setErrCam(`No se pudo abrir la cámara: ${e instanceof Error ? e.message : String(e)}. Revisa el permiso de cámara.`)
        setCamara(false)
      }
    })()
    return () => {
      parar = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [camara, pausa])

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const t = texto.trim()
    if (t) props.onLeer(t)
    setTexto('')
    campo.current?.focus()
  }

  return (
    <div className={s.escaner}>
      {camara && <video ref={video} className={s.video} muted playsInline />}
      <form onSubmit={enviar} className={s.escanerFila}>
        <input
          ref={campo} value={texto} onChange={(e) => setTexto(e.target.value)} autoFocus
          inputMode="text" autoCapitalize="characters" autoComplete="off" enterKeyHint="enter"
          placeholder={props.placeholder ?? 'Código de barras o SKU + Enter'} aria-label="Código de barras o SKU"
        />
        <button type="submit" className="btn">Agregar</button>
      </form>
      {hayCamara() ? (
        <button type="button" className={`btn ${camara ? '' : 'primary'}`} onClick={() => { setErrCam(''); setCamara(!camara) }}>
          {camara ? 'Apagar cámara' : 'Escanear con la cámara'}
        </button>
      ) : (
        <p className={s.peq} style={{ margin: 0 }}>
          Este navegador no lee códigos con la cámara: usa un lector Bluetooth o escribe el código y da Enter.
        </p>
      )}
      {errCam && <p className="err" style={{ margin: 0 }}>{errCam}</p>}
      {props.mensaje && (
        <p className={props.mensaje.ok ? s.ok : 'err'} style={{ margin: 0 }} role="status">{props.mensaje.texto}</p>
      )}
    </div>
  )
}
