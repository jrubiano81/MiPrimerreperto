import { useEffect, useRef, useState } from 'react'
import s from './pos.module.css'

/** API nativa de lectura de códigos (Chrome en Android). No existe en iPhone: ahí solo queda el campo de texto. */
interface Detectado { rawValue: string }
interface Detector { detect(fuente: HTMLVideoElement): Promise<Detectado[]> }
type DetectorCtor = new (opciones: { formats: string[] }) => Detector

const detectorNativo = (): DetectorCtor | undefined =>
  (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector

const hayCamara = () => !!detectorNativo() && !!navigator.mediaDevices?.getUserMedia

/**
 * Campo para escanear: sirve con lector Bluetooth/USB (escribe como teclado y manda Enter) o escribiendo a mano.
 * Si el celular tiene BarcodeDetector, botón para leer con la cámara (queda abierta para escanear seguido).
 */
export function Escaner(props: { onCodigo: (codigo: string) => void; etiqueta?: string; autoFocus?: boolean }) {
  const [texto, setTexto] = useState('')
  const [camara, setCamara] = useState(false)
  const [errCam, setErrCam] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const onCodigo = useRef(props.onCodigo)
  useEffect(() => { onCodigo.current = props.onCodigo })

  const mandar = () => {
    const t = texto.trim()
    if (!t) return
    onCodigo.current(t)
    setTexto('')
    input.current?.focus()
  }

  return (
    <div>
      <div className={s.scan}>
        <input
          ref={input} aria-label={props.etiqueta ?? 'Código de barras'} placeholder={props.etiqueta ?? 'Escanee o escriba el código'}
          inputMode="numeric" autoComplete="off" autoFocus={props.autoFocus} enterKeyHint="go"
          value={texto} onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); mandar() } }}
        />
        <button type="button" className={`btn primary ${s.big}`} onClick={mandar} disabled={!texto.trim()}>OK</button>
      </div>
      {hayCamara() && (
        <button type="button" className={`btn ${s.big} ${s.ancho}`} style={{ marginTop: 8 }} onClick={() => { setErrCam(''); setCamara(!camara) }}>
          {camara ? 'Cerrar cámara' : 'Escanear con la cámara'}
        </button>
      )}
      {camara && <Camara onCodigo={(c) => onCodigo.current(c)} onError={(e) => { setErrCam(e); setCamara(false) }} />}
      {errCam && <p className="err">{errCam}</p>}
    </div>
  )
}

function Camara(props: { onCodigo: (c: string) => void; onError: (e: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const cb = useRef(props)
  useEffect(() => { cb.current = props })
  useEffect(() => {
    const Ctor = detectorNativo()
    if (!Ctor) return
    let vivo = true
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const ultimo = { codigo: '', hora: 0 }
    const detector = new Ctor({ formats: ['code_128', 'ean_13'] })
    const leer = async () => {
      if (!vivo || !video.current) return
      try {
        if (video.current.readyState >= 2) {
          const r = await detector.detect(video.current)
          const c = r[0]?.rawValue?.trim()
          const ahora = Date.now()
          // El mismo código seguido no se suma dos veces (espera 1,5 s o que lea otro).
          if (c && (c !== ultimo.codigo || ahora - ultimo.hora > 1500)) {
            ultimo.codigo = c
            ultimo.hora = ahora
            navigator.vibrate?.(80)
            cb.current.onCodigo(c)
          } else if (c) ultimo.hora = ahora
        }
      } catch { /* cuadro sin código */ }
      if (vivo) timer = setTimeout(() => void leer(), 200)
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((st) => {
        stream = st
        if (!vivo || !video.current) { st.getTracks().forEach((t) => t.stop()); return }
        video.current.srcObject = st
        void video.current.play().catch(() => undefined)
        void leer()
      })
      .catch(() => cb.current.onError('No se pudo abrir la cámara. Revise el permiso de cámara o escriba el código.'))
    return () => {
      vivo = false
      if (timer) clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  return <video ref={video} className={s.video} muted playsInline aria-label="Cámara" />
}
