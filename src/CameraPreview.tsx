import { useEffect, useRef, useState } from 'react'
import { Camera, Flashlight, SwitchCamera, X } from 'lucide-react'
import { openCamera, scan } from './photos.ts'
import type { Text } from './shared.tsx'

export type CameraMode = 'scan' | 'photo'
export type CameraProblem = 'permission' | 'unavailable' | 'interrupted' | 'timeout'

export function CameraPreview({
  mode,
  previousCode,
  t,
  stop,
  found,
  capture,
}: {
  mode: CameraMode
  previousCode?: string
  t: Text
  stop: (problem?: CameraProblem) => void
  found: (code: string) => void
  capture: (video: HTMLVideoElement) => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [device, setDevice] = useState<string>()
  const [next, setNext] = useState<string>()
  const [track, setTrack] = useState<MediaStreamTrack>()
  const [torch, setTorch] = useState<'off' | 'on' | 'failed'>()
  const [slow, setSlow] = useState(false)
  const callbacks = useRef({ stop, found })
  callbacks.current = { stop, found }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const element = video.current!
    setTrack(undefined)
    setNext(undefined)
    setTorch(undefined)
    setSlow(false)
    function close(problem?: CameraProblem) {
      if (signal.aborted) return
      controller.abort()
      callbacks.current.stop(problem)
    }
    const hide = () => {
      if (document.hidden) close()
    }
    document.addEventListener('visibilitychange', hide, { signal })
    document.addEventListener(
      'focusin',
      (event) => {
        if (event.target instanceof HTMLInputElement) close()
      },
      { signal },
    )
    window.addEventListener('pagehide', () => close(), { signal })
    const timeout = window.setTimeout(() => close('timeout'), 60000)
    let hint: number | undefined
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout)
        clearTimeout(hint)
      },
      { once: true },
    )
    async function start() {
      const current = await openCamera(element, signal, device, () => close('interrupted'))
      if (!current || signal.aborted) return
      setTrack(current)
      const capabilities = current.getCapabilities?.() as
        (MediaTrackCapabilities & { torch?: boolean }) | undefined
      if (capabilities?.torch) setTorch('off')
      // Labels and device IDs may be hidden until the camera is open.
      navigator.mediaDevices
        .enumerateDevices?.()
        .then((devices) => {
          if (signal.aborted) return
          const ids = devices.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => d.deviceId)
          const active = current.getSettings?.().deviceId || device
          if (ids.length > 1) setNext(ids[(ids.indexOf(active ?? '') + 1) % ids.length])
        })
        .catch(() => undefined)
      if (mode === 'photo') return
      hint = window.setTimeout(() => setSlow(true), 6500)
      await scan(
        element,
        (code) => {
          if (signal.aborted) return
          controller.abort()
          callbacks.current.found(code)
        },
        signal,
        previousCode,
      )
    }
    start().catch((error) =>
      close(
        error?.name === 'NotAllowedError' || error?.name === 'SecurityError'
          ? 'permission'
          : 'unavailable',
      ),
    )
    return () => controller.abort()
  }, [device, mode, previousCode])

  async function toggleLight() {
    if (!track) return
    const active = torch !== 'on'
    try {
      await track.applyConstraints({ advanced: [{ torch: active } as MediaTrackConstraintSet] })
      if (track.readyState === 'live') setTorch(active ? 'on' : 'off')
    } catch {
      if (track.readyState === 'live') setTorch('failed')
    }
  }

  return (
    <div className="viewfinder">
      <div className={mode === 'photo' ? 'camera still' : 'camera scanner'}>
        <video ref={video} muted playsInline autoPlay />
        <div className="camera-controls">
          {torch && torch !== 'failed' && (
            <button
              type="button"
              className="icon"
              aria-label={t('Lampe', 'Flashlight')}
              aria-pressed={torch === 'on'}
              onClick={toggleLight}
            >
              <Flashlight size={21} />
            </button>
          )}
          {next && (
            <button
              type="button"
              className="icon"
              aria-label={t('Changer de caméra', 'Switch camera')}
              onClick={() => setDevice(next)}
            >
              <SwitchCamera size={22} />
            </button>
          )}
          <button
            type="button"
            className="icon"
            aria-label={t('Arrêter', 'Stop')}
            onClick={() => stop()}
          >
            <X />
          </button>
        </div>
      </div>
      <small aria-live="polite">
        {!track
          ? t('Ouverture de la caméra…', 'Opening camera…')
          : mode === 'photo'
            ? t(
                'Cadrez le produit de face, sans reflet.',
                'Frame the front of the product without glare.',
              )
            : slow
              ? t(
                  'Rapprochez le code ou saisissez-le dans la recherche.',
                  'Move closer or type the code in search.',
                )
              : previousCode
                ? t(
                    'Retirez le dernier article et présentez le suivant.',
                    'Move the last item away and show the next code.',
                  )
                : t('Centrez le code et restez immobile.', 'Centre the code and hold steady.')}
      </small>
      {torch === 'failed' && (
        <small role="alert">{t('Lampe indisponible.', 'Flashlight unavailable.')}</small>
      )}
      {mode === 'photo' && (
        <button
          type="button"
          className="primary shutter"
          disabled={!track}
          onClick={() => capture(video.current!)}
        >
          <Camera /> {t('Capturer', 'Capture photo')}
        </button>
      )}
    </div>
  )
}
