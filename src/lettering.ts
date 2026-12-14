// Sparse OCR often misses small lettering printed on textured packaging.
// Group neighbouring strokes on the original pixels before enlarging a line.
type Letter = { l: number; r: number; t: number; b: number; h: number }
function detect({ width: w, height: h, data }: ImageData, invert: boolean) {
  // Compare ink with its local background using a summed-area table.
  const threshold = invert ? 16 : 25
  const grey = new Uint8Array(w * h),
    stride = w + 1,
    sum = new Uint32Array(stride * (h + 1))
  for (let i = 0; i < grey.length; i++) {
    const y = Math.floor(i / w),
      j = i + y + stride + 1
    const l = (data[4 * i] + 2 * data[4 * i + 1] + data[4 * i + 2]) / 4
    grey[i] = invert ? 255 - l : l
    sum[j] = sum[j - 1] + sum[j - stride] - sum[j - stride - 1] + grey[i]
  }
  const mask = new Uint8Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const l = Math.max(0, x - 6),
        r = Math.min(w, x + 7),
        t = Math.max(0, y - 6),
        b = Math.min(h, y + 7)
      const mean =
        (sum[b * stride + r] + sum[t * stride + l] - sum[b * stride + l] - sum[t * stride + r]) /
        ((r - l) * (b - t))
      if (grey[y * w + x] < mean - threshold) mask[y * w + x] = 1
    }
  const boxes: Letter[] = []
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const q = [i]
    mask[i] = 0
    let l = w,
      r = 0,
      t = h,
      b = 0
    for (const j of q) {
      const x = j % w,
        y = Math.floor(j / w)
      l = Math.min(l, x)
      r = Math.max(r, x + 1)
      t = Math.min(t, y)
      b = Math.max(b, y + 1)
      for (const n of [j - 1, j + 1, j - w, j + w, j - w - 1, j - w + 1, j + w - 1, j + w + 1])
        if (mask[n]) {
          q.push(n)
          mask[n] = 0
        }
    }
    if (
      b - t >= 4 &&
      r - l >= 2 &&
      r - l < 2.6 * (b - t) &&
      q.length >= 7 &&
      q.length > 0.12 * (r - l) * (b - t)
    )
      boxes.push({ l, r, t, b, h: b - t })
  }
  return boxes
}
export function lines(image: ImageData, invert: boolean) {
  const boxes = detect(image, invert)
  const groups: Letter[][] = []
  for (const box of boxes.sort((a, b) => a.l - b.l)) {
    const group = groups.find((g) => {
      const prev = g.at(-1)!,
        first = g[0]
      return (
        box.l >= prev.r - 1 &&
        box.l - prev.r <= Math.max(prev.h, box.h) * 1.3 &&
        Math.abs(prev.t + prev.b - box.t - box.b) < Math.max(prev.h, box.h) * 0.76 &&
        Math.abs(first.h - box.h) <= 0.48 * Math.max(first.h, box.h)
      )
    })
    if (group) group.push(box)
    else groups.push([box])
  }
  return groups.filter((g) => g.length >= 3 && g.at(-1)!.r - g[0].l >= 2 * g[0].h)
}
// Level the baseline and restore contrast before recognition. Very wide
// letters often come from looking down at the front of a package.
export function lineImage(image: ImageData, g: Letter[], invert: boolean, tight = false) {
  const a = g[0],
    z = g.at(-1)!,
    l = a.l,
    r = z.r,
    w = r - l
  const h = g.reduce((s, n) => s + n.h, 0) / g.length
  const cy = g.reduce((s, n) => s + (n.t + n.b) / 2, 0) / g.length
  const slope = (z.b - a.b) / (w - (z.r - z.l + a.r - a.l) / 2)
  const stretch = w / g.length / h > 1.45 ? 1.6 : 1
  const scale = 36 / h,
    width = Math.ceil((w * scale) / stretch) + 40,
    height = 96
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const lum = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) return 255
    const j = 4 * (Math.floor(y) * image.width + Math.floor(x))
    const v = (image.data[j] + 2 * image.data[j + 1] + image.data[j + 2]) / 4
    return invert ? 255 - v : v
  }
  const vals = []
  for (let x = l; x < r; x++) for (let y = cy - h / 2; y < cy + h / 2; y++) vals.push(lum(x, y))
  vals.sort((a, b) => a - b)
  const min = vals[Math.floor(vals.length * 0.05)],
    max = vals[Math.floor(vals.length * 0.9)]
  if (max - min < 12) return
  const padX = tight ? 20 : 14
  const padY = tight ? 29 : 16
  for (let x = padX; x < width - padX; x++)
    for (let y = padY; y < height - padY; y++) {
      const X = l + ((x - 20) * stretch) / scale,
        Y = cy + (y - 48) / scale + (X - (l + r) / 2) * slope
      const dx = X - Math.floor(X),
        dy = Y - Math.floor(Y)
      const v =
        (lum(X, Y) * (1 - dx) + lum(X + 1, Y) * dx) * (1 - dy) +
        (lum(X, Y + 1) * (1 - dx) + lum(X + 1, Y + 1) * dx) * dy
      const i = 4 * (y * width + x)
      data[i] = data[i + 1] = data[i + 2] = (255 * (v - min)) / (max - min)
    }
  return new ImageData(data, width, height)
}
