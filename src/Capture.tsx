import { useEffect, useRef, useState } from 'react'
import { Camera, ScanLine, ImagePlus } from 'lucide-react'
import type { Text } from './shared.tsx'
import { captureFrame, readImage, type Input } from './photos.ts'
import { CameraPreview, type CameraMode, type CameraProblem } from './CameraPreview.tsx'

export function Capture({
  t,
  onResult,
  previousCode,
  onBusy,
  retake = false,
  photoOnly = false,
}: {
  t: Text
  onResult: (input: Input, live?: boolean) => void
  previousCode?: string
  onBusy?: (busy: boolean) => void
  photoOnly?: boolean
  retake?: boolean
}) {
  const [camera, setCamera] = useState<CameraMode | null>(
    photoOnly ? 'photo' : previousCode ? 'scan' : null,
  )
  const previous = useRef(previousCode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CameraProblem | 'photo' | 'size' | 'format' | 'label'>()
  const picker = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function photo(source: File | HTMLVideoElement) {
    setCamera(null)
    setBusy(true)
    onBusy?.(true)
    setError(undefined)
    try {
      const data = await readImage(source instanceof File ? source : await captureFrame(source))
      if (!mounted.current) return
      if (photoOnly && data.code) setError('label')
      else onResult(data)
    } catch (e) {
      const reason = e instanceof Error ? e.message : ''
      if (mounted.current) setError(reason === 'size' || reason === 'format' ? reason : 'photo')
    } finally {
      if (mounted.current) {
        setBusy(false)
        onBusy?.(false)
      }
    }
  }
  function choosePhoto() {
    setCamera(null)
    picker.current?.click()
  }
  function start(mode: CameraMode) {
    previous.current = undefined
    setError(undefined)
    setCamera(mode)
  }
  return (
    <>
      {camera ? (
        <CameraPreview
          key={camera}
          mode={camera}
          previousCode={previous.current}
          t={t}
          stop={(problem) => {
            setCamera(null)
            setError(problem)
          }}
          found={(code) => {
            setCamera(null)
            onResult({ code }, true)
            navigator.vibrate?.(45)
          }}
          capture={photo}
        />
      ) : (
        !photoOnly && (
          <button type="button" disabled={busy} className="primary" onClick={() => start('scan')}>
            <ScanLine />
            {t('Scanner un code', 'Scan a code')}
          </button>
        )
      )}
      {camera === 'photo' ? (
        <button type="button" className="link" onClick={choosePhoto}>
          <ImagePlus size={19} />
          {t('Choisir une photo', 'Choose photo')}
        </button>
      ) : (
        <div className="pair capture-options">
          <button type="button" className="tool" disabled={busy} onClick={() => start('photo')}>
            <Camera />
            {retake ? t('Reprendre', 'Retake photo') : t('Prendre une photo', 'Take photo')}
          </button>
          <button type="button" className="tool" disabled={busy} onClick={choosePhoto}>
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
          {
            {
              label: t(
                'Code détecté. Photographiez la face avant sans code visible.',
                'Code detected. Photograph the front without a visible code.',
              ),
              permission: t(
                'Caméra bloquée. Autorisez la caméra dans les réglages du site, puis réessayez ou choisissez une photo.',
                'Camera unavailable. Allow camera access in site settings, then retry or choose a photo.',
              ),
              unavailable: t(
                'Caméra indisponible. Fermez les autres applications utilisant la caméra ou choisissez une photo.',
                'Camera unavailable. Close other apps using the camera or choose a photo.',
              ),
              interrupted: t(
                'Caméra interrompue. Réessayez ou choisissez une photo.',
                'Camera interrupted. Try again or choose a photo.',
              ),
              timeout: t(
                'Caméra arrêtée après une minute. Relancez-la si nécessaire.',
                'Camera stopped after one minute. Tap to start again.',
              ),
              size: t(
                'Photo trop volumineuse. Choisissez une image de 16 Mo maximum.',
                'Photo too large. Choose an image up to 16 MB.',
              ),
              format: t(
                'Format non pris en charge. Choisissez une image JPG, PNG ou WebP.',
                'Unsupported format. Choose a JPG, PNG or WebP image.',
              ),
              photo: t(
                'Photo illisible. Essayez un fichier JPG ou PNG de moins de 16 Mo.',
                'Cannot read the image. Try a JPG or PNG under 16 MB.',
              ),
            }[error]
          }
          {retake &&
            ['format', 'size', 'photo', 'label'].includes(error) &&
            t(' Photo précédente conservée.', ' Previous photo kept.')}
        </p>
      )}
    </>
  )
}
