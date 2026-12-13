import { useEffect, useRef, useState } from 'react'
import { Camera, ScanLine, ImagePlus, X } from 'lucide-react'
import type { Text } from './shared.tsx'
import { openCamera, captureFrame, scan, readImage, type Input } from './photos.ts'

export function Capture({
  t,
  onResult,
  previousCode,
  onBusy,
}: {
  t: Text
  onResult: (input: Input, live?: boolean) => void
  previousCode?: string
  onBusy: (busy: boolean) => void
}) {
  const [camera, setCamera] = useState<'scan' | 'photo' | false>(previousCode ? 'scan' : false)
  const [ready, setReady] = useState(false)
  const previous = useRef(previousCode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'camera' | 'photo'>()
  const video = useRef<HTMLVideoElement>(null)
  const picker = useRef<HTMLInputElement>(null)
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
    const opening =
      camera === 'photo'
        ? openCamera(video.current!, controller.signal)
        : scan(
            video.current!,
            (code) => {
              controller.abort()
              setCamera(false)
              handler.current({ code }, true)
            },
            controller.signal,
            previous.current,
          )
    opening.catch(() => {
      if (controller.signal.aborted) return
      setCamera(false)
      setError('camera')
    })
    return () => controller.abort()
  }, [camera])
  async function photo(source: File | HTMLVideoElement) {
    setCamera(false)
    setBusy(true)
    onBusy(true)
    setError(undefined)
    try {
      const data = await readImage(source instanceof File ? source : await captureFrame(source))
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
  return (
    <>
      {camera ? (
        <div className={camera === 'photo' ? 'camera still' : 'camera scanner'}>
          <video key={camera} ref={video} muted playsInline autoPlay onPlaying={() => setReady(true)} />
          <button className="icon" aria-label={t('Arrêter', 'Stop')} onClick={() => setCamera(false)}>
            <X />
          </button>
          {camera === 'scan' && <span>{t('Cadrez le code', 'Centre the code')}</span>}
        </div>
      ) : (
        <button
          disabled={busy}
          className="primary"
          onClick={() => {
            setError(undefined)
            previous.current = undefined
            setCamera('scan')
          }}
        >
          <ScanLine />
          {t('Scanner un code', 'Scan a code')}
        </button>
      )}
      {camera === 'photo' ? (
        <button
          className="primary shutter"
          disabled={!ready || busy}
          onClick={() => void photo(video.current!)}
        >
          <Camera /> {t('Capturer', 'Capture photo')}
        </button>
      ) : (
        <div className="pair">
          <button
            className="tool"
            disabled={busy}
            onClick={() => {
              setError(undefined)
              setReady(false)
              setCamera('photo')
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
      )}
      <input
        hidden
        type="file"
        ref={picker}
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void photo(file)
          e.target.value = ''
        }}
      />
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
    </>
  )
}
