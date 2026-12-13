// Both HTTP adapters apply the same response policy and request limits.
// Origin, cookie names and the Secure attribute depend on the host.
export const maxRequestBytes = 1_300_000
export const sessionSeconds = 12 * 60 * 60
export const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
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
