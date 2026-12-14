// Look for repeatable details such as corners of lettering or logos. Keep
// only small binary comparisons of local brightness, never the source pixels.
type Point = { x: number; y: number; bits: Int32Array }
const size = 224
// Deterministic BRIEF-style tests use the same offsets in every image.
function samplePairs(angle: number) {
  let seed = 17
  const offset = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return ((seed >>> 24) % 25) - 12
  }
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return Int32Array.from({ length: 256 }, () => {
    const y = offset(),
      x = offset()
    return Math.round(c * y + s * x) * size + Math.round(c * x - s * y)
  })
}
const flat = [samplePairs(0)]
const tilted = [samplePairs(-0.38), samplePairs(0.38)]
export function landmarks(image: HTMLCanvasElement, zoom = 1, rotate = false) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const scale = (size * zoom) / Math.max(image.width, image.height)
  const w = Math.round(scale * image.width),
    h = Math.round(scale * image.height)
  const x0 = Math.floor((size - w) / 2),
    y0 = Math.floor((size - h) / 2)
  ctx.drawImage(image, x0, y0, w, h)
  const rgba = ctx.getImageData(0, 0, size, size).data
  const gray = new Uint8Array(size * size)
  for (let i = 0; i < gray.length; i++)
    gray[i] = (rgba[4 * i] + 2 * rgba[4 * i + 1] + rgba[4 * i + 2]) >> 2
  const smooth = new Uint8Array(gray.length)
  for (let i = size + 1; i < gray.length - size - 1; i++) {
    smooth[i] = (gray[i - 1] + gray[i + 1] + gray[i - size] + gray[i + size] + 4 * gray[i]) >> 3
  }
  const list: { i: number; score: number }[] = []
  const pad = rotate ? 18 : 14
  for (let y = Math.max(0, y0) + pad; y < size - Math.max(0, y0) - pad; y++) {
    for (let x = Math.max(0, x0) + pad; x < size - Math.max(0, x0) - pad; x++) {
      const i = y * size + x
      // Two strong gradients in different directions distinguish corners from edges.
      let xx = 0,
        yy = 0,
        xy = 0
      for (let dy = -2; dy <= 2; dy += 2)
        for (let dx = -2; dx <= 2; dx += 2) {
          const j = i + dy * size + dx
          const a = smooth[j + 1] - smooth[j - 1],
            b = smooth[j + size] - smooth[j - size]
          xx += a * a
          yy += b * b
          xy += a * b
        }
      const score = (xx * yy - xy * xy) / (1 + xx + yy)
      if (score > 900) list.push({ i, score })
    }
  }
  list.sort((a, b) => b.score - a.score)
  const blocked = new Uint8Array(gray.length)
  const points: Point[] = []
  for (const { i } of list) {
    if (blocked[i]) continue
    for (let dy = -6; dy <= 6; dy++) blocked.fill(1, i + dy * size - 6, i + dy * size + 7)
    for (const pairs of rotate ? tilted : flat) {
      const bits = new Int32Array(4)
      for (let k = 0; k < 128; k++)
        if (smooth[i + pairs[k * 2]] > smooth[i + pairs[k * 2 + 1]]) bits[k >> 5] |= 1 << (k % 32)
      points.push({
        x: ((i % size) - size / 2) / zoom,
        y: (Math.floor(i / size) - size / 2) / zoom,
        bits,
      })
    }
    if (points.length >= (rotate ? 240 : 120)) break
  }
  return points
}
function popcount(x: number) {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}
// Independently verify the proposed alignment with contrast and colour
// around the matching points. Local comparisons tolerate different lighting.
export function thumbnail(image: HTMLCanvasElement) {
  const c = document.createElement('canvas')
  c.width = c.height = size / 4
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const scale = c.width / Math.max(image.width, image.height)
  const w = scale * image.width,
    h = scale * image.height
  ctx.drawImage(image, (c.width - w) / 2, (c.height - h) / 2, w, h)
  return ctx.getImageData(0, 0, c.width, c.height).data
}
type Pixels = Uint8ClampedArray
function correlation(
  a: Pixels,
  b: Pixels,
  co: number,
  si: number,
  tx: number,
  ty: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
) {
  const mid = size / 8
  let conflicts = 0
  let aa = 0,
    bb = 0,
    ab = 0,
    n = 0,
    sa = 0,
    sb = 0
  for (let y = Math.max(-mid, Math.floor(top / 4) - 4); y < Math.min(mid, bottom / 4 + 4); y++) {
    for (let x = Math.max(-mid, Math.floor(left / 4) - 4); x < Math.min(mid, right / 4 + 4); x++) {
      const u = Math.round(co * x - si * y + tx / 4),
        v = Math.round(si * x + co * y + ty / 4)
      if (u < -mid || v < -mid || u >= mid || v >= mid) continue
      const i = (mid + u + (mid + v) * 2 * mid) * 4,
        j = (mid + x + (mid + y) * 2 * mid) * 4
      if (a[i + 3] < 250 || b[j + 3] < 250) continue
      // Compare colour at the aligned locations. A shared badge can land
      // on wrappers that are otherwise different across the matching area.
      const ax = a[i] - (a[i + 1] + a[i + 2]) / 2,
        ay = 0.866 * (a[i + 1] - a[i + 2])
      const bx = b[j] - (b[j + 1] + b[j + 2]) / 2,
        by = 0.866 * (b[j + 1] - b[j + 2])
      const al = ax * ax + ay * ay,
        bl = bx * bx + by * by
      if (al > 40 * 40 && bl > 40 * 40 && ax * bx + ay * by < 0.75 * Math.sqrt(al * bl)) conflicts++
      for (let k = 0; k < 3; k++) {
        const l = a[i + k],
          r = b[j + k]
        aa += l * l
        bb += r * r
        ab += l * r
        sa += l
        sb += r
        n++
      }
    }
  }
  if (n < 180 || conflicts * 3 > n * 0.24) return 0
  return (n * ab - sa * sb) / Math.sqrt(Math.max(1, (n * aa - sa * sa) * (n * bb - sb * sb)))
}
// Vote for a shared scale, rotation and translation. A repeated logo on a
// different product should not win on the strength of one small patch.
export function agreement(
  query: Point[],
  ref: Point[],
  image: Pixels,
  reference: Pixels,
  close = false,
) {
  const matches: { a: Point; b: Point; distance: number }[] = []
  for (const b of ref) {
    let best = 38,
      second = 50,
      choice: Point | undefined
    for (const a of query) {
      const d =
        popcount(a.bits[0] ^ b.bits[0]) +
        popcount(a.bits[1] ^ b.bits[1]) +
        popcount(a.bits[2] ^ b.bits[2]) +
        popcount(a.bits[3] ^ b.bits[3])
      if (d < best) {
        second = best
        best = d
        choice = a
      } else if (d < second) second = d
    }
    if (choice && best <= second * 0.88) matches.push({ a: choice, b, distance: best })
  }
  matches.sort((a, b) => a.distance - b.distance)
  let strongest = 0
  for (let i = 0; i < Math.min(matches.length, 12); i++) {
    const first = matches[i]
    for (let j = i + 1; j < Math.min(matches.length, 24); j++) {
      const next = matches[j]
      const x = next.b.x - first.b.x,
        y = next.b.y - first.b.y
      const u = next.a.x - first.a.x,
        v = next.a.y - first.a.y
      const len = x * x + y * y
      if (len < (close ? 18 : 32) ** 2) continue
      const co = (x * u + y * v) / len,
        si = (x * v - y * u) / len
      if (co < (close ? 1.15 : 0.35) || co > (close ? 3.75 : 2.5) || Math.abs(si) > co * 0.65) continue
      const tx = first.a.x - co * first.b.x + si * first.b.y
      const ty = first.a.y - si * first.b.x - co * first.b.y
      // When zoomed, the same offset in the reference spans more of the view.
      const scale = close ? co : 1
      if (tx * tx + ty * ty > (65 * scale) ** 2) continue
      let votes = 0,
        left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity
      for (const { a, b } of matches) {
        const dx = a.x - co * b.x + si * b.y - tx,
          dy = a.y - si * b.x - co * b.y - ty
        if (dx * dx + dy * dy < 5 * 5) {
          votes++
          left = Math.min(left, b.x)
          right = Math.max(right, b.x)
          top = Math.min(top, b.y)
          bottom = Math.max(bottom, b.y)
        }
      }
      const coverage = ((right - left) * (bottom - top) * scale ** 2) / size ** 2
      if (votes >= (close ? 3 : 4) && votes > strongest && coverage > (close ? 0.08 : 0.04)) {
        // Include surrounding print to guard against a shared brand badge.
        const spanX = (right - left) * 0.25,
          spanY = (bottom - top) * 0.25
        const support = correlation(
          image,
          reference,
          co,
          si,
          tx,
          ty,
          left - spanX,
          right + spanX,
          top - spanY,
          bottom + spanY,
        )
        // Shared packaging can have dozens of matching corners. Keep the
        // strength of the aligned print instead of clipping strong ties.
        if (support > (votes >= 8 ? 0.38 : votes >= 5 ? 0.52 : 0.66)) {
          // A single shared logo is particularly misleading in a close-up.
          // Verify the rest of the overlapping image with the same transform.
          if (close || co >= 1.15 || votes < 6) {
            const edge = size / 2
            const whole = correlation(image, reference, co, si, tx, ty, -edge, edge, -edge, edge)
            if (whole < (close ? 0.84 : co >= 1.15 ? 0.72 : 0.38)) continue
          }
          // Lots of shared corners on one logo are weak evidence if the
          // neighbouring print only loosely agrees between the two photos.
          if (support < 0.68 && coverage < 0.13 && votes < 16) continue
          const strength = votes * support ** 2 * Math.min(1, (support / 0.85) ** 4)
          strongest = Math.max(strongest, strength)
        }
      }
    }
  }
  return strongest
}
