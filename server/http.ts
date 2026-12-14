// Both HTTP adapters apply the same response policy and request limits.
// Origin, cookie names and the Secure attribute depend on the host.
export const maxRequestBytes = 1_300_000
export const sessionSeconds = 12 * 60 * 60
export const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

export function readCookie(cookies: string | null | undefined, name: string) {
  return (
    cookies
      ?.split(/;\s*/)
      .find((part) => part.startsWith(name + '='))
      ?.slice(name.length + 1) ?? ''
  )
}

// Only content-hashed, non-user data can be cached across sessions.
export function readerAsset(path: string) {
  return /^\/assets\/(?:mobilenet-v3-small-bbbb4c51\.tflite|vision_wasm_internal-[\w-]+\.wasm|eng\.traineddata-[\w-]+\.gz|tesseract-core(?:-fallback)?-[\w-]+\.wasm)$/.test(
    path,
  )
}

export function assetHeaders(path: string) {
  if (readerAsset(path)) return { ...headers, 'Cache-Control': 'public, max-age=31536000, immutable' }
  return headers
}
