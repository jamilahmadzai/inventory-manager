import { useEffect, useRef, useState } from 'react'
import { Camera, ScanLine, ImagePlus, X } from 'lucide-react'
import type { Text } from './shared.tsx'
import { scan, readImage, type Input } from './photos.ts'

export function Capture({
  t,
  onResult,
  previousCode,
  examples = false,
  onBusy,
}: {
  t: Text
  onResult: (input: Input, live?: boolean) => void
  previousCode?: string
  examples?: boolean
  onBusy: (busy: boolean) => void
}) {
  const [camera, setCamera] = useState(!!previousCode)
  const previous = useRef(previousCode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'camera' | 'photo'>()
  const video = useRef<HTMLVideoElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const capture = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const handler = useRef(onResult)
  handler.current = onResult
  useEffect(() => {
    mounted.current = true
    const hide = () => {
      if (document.hidden) setCamera(false)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      mounted.current = false
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  useEffect(() => {
    if (!camera) return
    const controller = new AbortController()
    scan(
      video.current!,
      (code) => {
        controller.abort()
        setCamera(false)
        handler.current({ code }, true)
      },
      controller.signal,
      previous.current,
    ).catch(() => {
      if (controller.signal.aborted) return
      setCamera(false)
      setError('camera')
    })
    return () => controller.abort()
  }, [camera])
  async function photo(source: File | string) {
    setCamera(false)
    setBusy(true)
    onBusy(true)
    setError(undefined)
    try {
      const data = await readImage(source)
      if (mounted.current) handler.current(data)
    } catch {
      if (mounted.current) setError('photo')
    } finally {
      if (mounted.current) {
        setBusy(false)
        onBusy(false)
      }
    }
  }
  const samples = [
    ['olive.svg', 'Huile 500 ml', 'Oil 500 ml'],
    ['litre.svg', 'Huile 1 L', 'Oil 1 L'],
    ['tomato.svg', 'Tomates', 'Tomatoes'],
    ['bottle.png', 'Code bouteille', 'Bottle code'],
    ['carton.png', 'Code carton', 'Case code'],
    ['tea.png', 'Thé QR', 'Tea QR'],
  ]
  return (
    <>
      {camera ? (
        <div className="camera">
          <video ref={video} muted playsInline autoPlay />
          <button className="icon" aria-label={t('Arrêter', 'Stop')} onClick={() => setCamera(false)}>
            <X />
          </button>
          <span>{t('Cadrez le code', 'Centre the code')}</span>
        </div>
      ) : (
        <button
          disabled={busy}
          className="primary"
          onClick={() => {
            setError(undefined)
            previous.current = undefined
            setCamera(true)
          }}
        >
          <ScanLine />
          {t('Scanner un code', 'Scan a code')}
        </button>
      )}
      <div className="pair">
        <button
          className="tool"
          disabled={busy}
          onClick={() => {
            setCamera(false)
            capture.current?.click()
          }}
        >
          <Camera />
          {t('Prendre une photo', 'Take photo')}
        </button>
        <button
          className="tool"
          disabled={busy}
          onClick={() => {
            setCamera(false)
            picker.current?.click()
          }}
        >
          <ImagePlus />
          {t('Choisir une photo', 'Choose photo')}
        </button>
      </div>
      {[capture, picker].map((ref, i) => (
        <input
          key={i}
          hidden
          type="file"
          ref={ref}
          accept="image/*"
          capture={i === 0 ? 'environment' : undefined}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void photo(file)
            e.target.value = ''
          }}
        />
      ))}
      {busy && <p role="status">{t('Lecture…', 'Reading…')}</p>}
      {error && (
        <p className="error" role="alert">
          {error === 'camera'
            ? t(
                'Caméra indisponible. Choisissez une photo ou recherchez le produit.',
                'Camera unavailable. Choose a photo or search instead.',
              )
            : t(
                'Photo illisible. Essayez un fichier JPG ou PNG de moins de 16 Mo.',
                'Cannot read the image. Try a JPG or PNG under 16 MB.',
              )}
        </p>
      )}
      <details open={examples}>
        <summary>{t('Exemples pour l’essai', 'Trial samples')}</summary>
        <div className="samples">
          {samples.map(([file, fr, en]) => (
            <button
              key={file}
              disabled={busy}
              onClick={(e) => {
                e.currentTarget.closest('details')!.open = false
                void photo('/samples/' + file)
              }}
            >
              <img src={'/samples/' + file} alt="" />
              {t(fr, en)}
            </button>
          ))}
        </div>
      </details>
    </>
  )
}
