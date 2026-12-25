/** Tiny pixel painter over ImageData: every drawing call works in logical pixels. */

export type RGB = [number, number, number]

export const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** 4×4 ordered dither thresholds, 0..1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
export const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)]

/** Deterministic random numbers, so a scene looks the same on every load. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export class Painter {
  readonly w: number
  readonly h: number
  readonly data: Uint8ClampedArray
  readonly img: ImageData
  constructor(w: number, h: number) {
    this.w = w
    this.h = h
    this.img = new ImageData(w, h)
    this.data = this.img.data
  }

  set(x: number, y: number, c: RGB, a = 255) {
    x |= 0
    y |= 0
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const i = (y * this.w + x) * 4
    if (a >= 255) {
      this.data[i] = c[0]
      this.data[i + 1] = c[1]
      this.data[i + 2] = c[2]
      this.data[i + 3] = 255
      return
    }
    const k = a / 255
    this.data[i] = this.data[i] * (1 - k) + c[0] * k
    this.data[i + 1] = this.data[i + 1] * (1 - k) + c[1] * k
    this.data[i + 2] = this.data[i + 2] * (1 - k) + c[2] * k
    this.data[i + 3] = Math.max(this.data[i + 3], a)
  }

  rect(x: number, y: number, w: number, h: number, c: RGB, a = 255) {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y))
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h))
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c, a)
  }

  /** Vertical gradient through colour stops, dithered between neighbouring stops. */
  vgrad(y0: number, y1: number, stops: RGB[], x0 = 0, x1 = this.w) {
    const n = stops.length - 1
    for (let y = Math.max(0, y0 | 0); y < Math.min(this.h, y1); y++) {
      const t = Math.min(1, Math.max(0, (y - y0) / Math.max(1, y1 - y0 - 1))) * n
      const i = Math.min(n - 1, Math.floor(t))
      const f = t - i
      for (let x = x0; x < x1; x++) this.set(x, y, f > bayer(x, y) ? stops[i + 1] : stops[i])
    }
  }

  /** Filled blob from a radius function, dithered towards a second colour at the edge. */
  blob(cx: number, cy: number, r: number, inner: RGB, edge: RGB, rand: () => number) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = Math.hypot((x - cx) * 0.9, y - cy) / r
        if (d > 1 + (rand() - 0.5) * 0.18) continue
        this.set(x, y, d > 0.72 + bayer(x, y) * 0.2 ? edge : inner)
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 255) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0
    for (let i = 0; i <= n; i++) this.set(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c, a)
  }
}

/** Sprites as rows of characters; each character maps to a colour, "." is transparent. */
export function sprite(p: Painter, rows: readonly string[], pal: Record<string, RGB>, x: number, y: number, flip = false) {
  const w = Math.max(...rows.map((r) => r.length))
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]]
      if (c) p.set(flip ? x + w - 1 - i : x + i, y + j, c)
    }
  })
}

/** Smooth value noise in 0..1, deterministic for a seed. */
export function noise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const at = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y)
    const fx = smooth(x - xi), fy = smooth(y - yi)
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1)
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
  }
  /** Three octaves. */
  return (x: number, y: number) => (at(x, y) * 0.55 + at(x * 2.1, y * 2.1) * 0.3 + at(x * 4.3, y * 4.3) * 0.15)
}

/** Pick from a dark-to-light palette by value v (0..1), dithered between neighbours. */
export function tone(pal: RGB[], v: number, x: number, y: number): RGB {
  const t = Math.min(0.999, Math.max(0, v)) * (pal.length - 1)
  const i = Math.floor(t)
  return t - i > bayer(x, y) ? pal[Math.min(pal.length - 1, i + 1)] : pal[i]
}
