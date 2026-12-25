import { hex, noise, Painter, type RGB, rng, tone } from "./paint.ts"

/* The world, drawn procedurally at a low resolution and scaled up without smoothing. */

const H = (s: string) => hex(s)

const HERO_SKY = ["#928ec6", "#9b97c8", "#ad9ccc", "#c4a1cb", "#d9a6c9", "#e6a8c8", "#eebac9", "#f3cbcf", "#f6d8d4"].map(H)
const LOWER_SKY = ["#9fc0e6", "#a9b7e1", "#b8acdb", "#c9a3d3", "#d89bc8", "#dfa6cd", "#d2b0d8", "#b7bfe4", "#9fc6ea", "#8ec5e8"].map(H)
const PERIWINKLE = H("#9fc0e6")

const MORTAR = H("#27306e")
const BRICK = ["#4a55a6", "#5260b2", "#424d9c", "#4d5aac"].map(H)
const BRICK_HI = H("#7d88d2")
const BRICK_CAP = H("#8f9ae0")

const CLOUD = H("#fbeef3")
const CLOUD_SHADE = H("#f1d6e3")
const SKY_FAR = H("#bfd4f1")
const SKY_NEAR = H("#a7c2ea")
const WINDOW = H("#d2e2f8")
const BUSH = [H("#7fc6c4"), H("#5fb0bd"), H("#a5dcd2")]

/** One pixel cloud: stacked rounded rows. */
function cloud(p: Painter, x: number, y: number, size: number, rand: () => number) {
  const rows = 2 + Math.floor(size / 3)
  for (let r = 0; r < rows; r++) {
    const inset = Math.max(0, Math.round((rows - 1 - r) * 1.4 + (r === 0 ? 1 : 0)))
    const len = size * 2 - inset * 2 + Math.round(rand() * 2)
    p.rect(x + inset, y + r, len, 1, r === rows - 1 ? CLOUD_SHADE : CLOUD)
  }
}

/** Light streaks in the sky, like a scanline catching the light. */
function streaks(p: Painter, y0: number, y1: number, rand: () => number, n: number) {
  for (let i = 0; i < n; i++) {
    const y = Math.round(y0 + rand() * (y1 - y0))
    const x = Math.round(rand() * p.w)
    const len = 2 + Math.round(rand() * 7)
    p.rect(x, y, len, 1, rand() < 0.7 ? H("#fff2f6") : H("#b9b2dc"), 110 + Math.round(rand() * 80))
  }
}

/** City skyline from the horizon down to `base`. */
function skyline(p: Painter, base: number, maxH: number, colour: RGB, rand: () => number, windows: boolean) {
  let x = -2
  while (x < p.w) {
    const bw = 3 + Math.floor(rand() * 8)
    const bh = Math.round(maxH * (0.35 + rand() * 0.65))
    p.rect(x, base - bh, bw, bh, colour)
    if (rand() < 0.3) p.rect(x + Math.floor(bw / 2), base - bh - 2, 1, 2, colour)
    if (windows) {
      for (let yy = base - bh + 2; yy < base - 1; yy += 3) for (let xx = x + 1; xx < x + bw - 1; xx += 2) if (rand() < 0.45) p.set(xx, yy, WINDOW)
    }
    x += bw + (rand() < 0.25 ? 1 : 0)
  }
}

/** Running-bond brick rows. */
function bricks(p: Painter, x0: number, y0: number, w: number, rows: number, face: RGB[], mortar: RGB, hi: RGB, rand: () => number, bw = 8, bh = 4) {
  for (let r = 0; r < rows; r++) {
    const y = y0 + r * (bh + 1)
    p.rect(x0, y + bh, w, 1, mortar)
    const off = r % 2 ? -bw / 2 : 0
    for (let x = x0 + off; x < x0 + w; x += bw + 1) {
      const a = Math.max(x0, x), b = Math.min(x0 + w, x + bw)
      if (b <= a) continue
      p.rect(a, y, b - a, bh, face[Math.floor(rand() * face.length)])
      p.rect(a, y, b - a, 1, hi)
      if (x + bw < x0 + w) p.rect(x + bw, y, 1, bh, mortar)
    }
  }
}

export interface HeroLayout {
  /** Logical y of the platform's walking surface. */
  ground: number
}

export function heroLayout(h: number): HeroLayout {
  return { ground: Math.round(h * 0.73) }
}

export function drawHero(p: Painter) {
  const rand = rng(7)
  const { ground } = heroLayout(p.h)
  p.rect(0, 0, p.w, p.h, PERIWINKLE)
  p.vgrad(0, ground, HERO_SKY)
  streaks(p, Math.round(ground * 0.12), Math.round(ground * 0.62), rand, Math.round(p.w * 0.55))

  // clouds near the horizon and a few high ones
  for (let i = 0; i < Math.max(3, p.w / 28); i++) cloud(p, rand() * p.w, ground * (0.5 + rand() * 0.25), 3 + Math.floor(rand() * 5), rand)
  for (let i = 0; i < 2; i++) cloud(p, rand() * p.w, ground * (0.08 + rand() * 0.12), 2 + Math.floor(rand() * 3), rand)

  skyline(p, ground, Math.round(ground * 0.32), SKY_FAR, rand, false)
  skyline(p, ground, Math.round(ground * 0.2), SKY_NEAR, rand, true)
  // one tall tower at the right edge
  const tx = p.w - 4
  p.rect(tx, ground - Math.round(ground * 0.55), 6, Math.round(ground * 0.55), SKY_NEAR)
  for (let y = ground - Math.round(ground * 0.55) + 2; y < ground - 2; y += 3) p.set(tx + 1, y, WINDOW)

  // low bushes along the edge of the platform
  for (let x = 0; x < p.w; x += 2 + Math.floor(rand() * 5)) {
    if (rand() < 0.45) continue
    const bh = 1 + Math.floor(rand() * 3)
    p.rect(x, ground - bh, 2 + Math.floor(rand() * 4), bh, BUSH[Math.floor(rand() * BUSH.length)])
  }

  // platform: a cap, then brick rows
  p.rect(0, ground, p.w, 1, BRICK_CAP)
  bricks(p, 0, ground + 1, p.w, 3, BRICK, MORTAR, BRICK_HI, rand)
  const under = ground + 1 + 3 * 5

  // the platform breaks into loose blocks that fall into the sky below
  const FALL = ["#4a55a6", "#5d6bbb", "#7383cb", "#8a9dd8", "#9fb4e2"].map(H)
  const nc = noise(17)
  for (let x = 0, col = 0; x < p.w; x += 9, col++) {
    const depth = Math.floor(nc(col * 0.45, 1) * 4.2)
    for (let d = 0; d < depth; d++) {
      const y = under + d * 5 + (d > 1 ? Math.floor(rand() * 2) : 0)
      const half = rand() < 0.35
      const bx = x + (half ? (rand() < 0.5 ? 0 : 4) : 0)
      const bw = half ? 4 : 8
      if (y + 4 > p.h) break
      p.rect(bx, y, bw, 4, FALL[Math.min(FALL.length - 1, d + 1)])
      p.rect(bx, y, bw, 1, FALL[Math.min(FALL.length - 1, d + 2)])
      p.rect(bx, y + 4, bw, 1, MORTAR, 120)
    }
    // a loose block drifting below some columns
    if (rand() < 0.3) {
      const y = under + depth * 5 + 3 + Math.floor(rand() * 6)
      if (y + 3 < p.h) p.rect(x + 2 + Math.floor(rand() * 3), y, 3, 3, FALL[4])
    }
  }
}

export interface LowerLayout {
  bridge: number
  bridgeX: number
  pole: number
}

export function lowerLayout(w: number, h: number): LowerLayout {
  return { bridge: Math.round(h * 0.83), bridgeX: Math.round(w * 0.36), pole: Math.round(w * 0.74) }
}

export function drawLower(p: Painter) {
  const rand = rng(11)
  const { bridge, bridgeX, pole } = lowerLayout(p.w, p.h)
  p.vgrad(0, p.h, LOWER_SKY)
  streaks(p, p.h * 0.04, p.h * 0.3, rand, Math.round(p.w * 0.12))
  for (let i = 0; i < Math.max(2, p.w / 40); i++) cloud(p, rand() * p.w, p.h * (0.1 + rand() * 0.35), 3 + Math.floor(rand() * 4), rand)

  // far trees behind the bridge: a ragged line of foliage
  const FAR = ["#2f86b0", "#3f9cc4", "#58b2d4", "#76c6e0"].map(H)
  const nf = noise(5)
  for (let x = 0; x < p.w; x++) {
    const top = bridge - 8 - Math.round(nf(x * 0.06, 0.5) * p.h * 0.2)
    for (let y = Math.max(0, top); y < bridge + 4; y++) {
      const edge = y - top < 2 && nf(x * 0.5, y * 0.5) < 0.45
      if (edge) continue
      p.set(x, y, tone(FAR, 0.25 + nf(x * 0.22, y * 0.22) * 0.75 - (y - top) / (p.h * 0.6), x, y))
    }
  }

  // wires from the pole across the sky to the tree
  const arm = Math.round(p.h * 0.44)
  const WIRE = H("#eef3fc")
  for (let k = 0; k < 3; k++) {
    const y0 = arm + k * 3
    for (let x = 0; x <= pole; x++) {
      const t = x / pole
      const sag = Math.sin(t * Math.PI) * (6 + k * 2)
      p.set(x, Math.round(y0 + sag - (1 - t) * 10), WIRE, 210)
    }
    for (let x = pole; x < p.w; x++) {
      const t = (x - pole) / Math.max(1, p.w - pole)
      p.set(x, Math.round(y0 + Math.sin(t * Math.PI) * 3 + t * 4), WIRE, 210)
    }
  }

  // the pole
  const POLE = H("#a3bde9"), POLE_HI = H("#cfe0f7"), POLE_LO = H("#7f9bd0")
  const top = Math.round(p.h * 0.38)
  p.rect(pole - 2, top, 5, bridge - top, POLE)
  p.rect(pole - 2, top, 1, bridge - top, POLE_HI)
  p.rect(pole + 2, top, 1, bridge - top, POLE_LO)
  p.rect(pole - 6, arm - 2, 13, 2, POLE_LO)
  p.rect(pole - 6, arm - 2, 13, 1, POLE_HI)

  // the tree on the left
  const TRUNK = H("#4d6aa6"), TRUNK_LO = H("#3a5590"), TRUNK_HI = H("#6f8cc4")
  // the tree keeps its shape on wide screens: sized by height, capped by width
  const rx = Math.min(p.w * 0.3, p.h * 0.27), ry = p.h * 0.17
  const cx = Math.min(p.w * 0.16, rx * 0.62), cy = p.h * 0.33
  const tx = Math.round(cx - rx * 0.2)
  const tTop = Math.round(p.h * 0.42)
  p.rect(tx, tTop, 8, p.h - tTop, TRUNK)
  p.rect(tx, tTop, 2, p.h - tTop, TRUNK_HI)
  p.rect(tx + 6, tTop, 2, p.h - tTop, TRUNK_LO)
  for (let i = 0; i < 4; i++) p.line(tx + 4, tTop + 4 + i * 5, tx + 4 + 10 + i * 3, tTop - 4 + i * 4, TRUNK)
  // canopy: a lumpy mass lit from the upper right, with lighter leaf clusters
  const LEAF = ["#174f78", "#1f6f95", "#2a87ad", "#3fa2c6", "#62bfdb"].map(H)
  const n = noise(9)
  for (let y = Math.floor(cy - ry * 1.4); y < cy + ry * 1.5; y++) {
    for (let x = 0; x < Math.min(p.w, cx + rx * 1.5); x++) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry)
      const lumpy = d + (n(x * 0.09, y * 0.09) - 0.5) * 0.9
      if (lumpy > 1) continue
      const light = 0.5 + ((x - cx) / rx) * 0.15 - ((y - cy) / ry) * 0.25
      const leaf = n(x * 0.35 + 9, y * 0.35)
      p.set(x, y, tone(LEAF, light * 0.6 + leaf * 0.55 - (lumpy > 0.88 ? 0.15 : 0), x, y))
    }
  }
  // leaves drifting off the canopy
  for (let i = 0; i < 26; i++) {
    const x = cx + rx * (0.8 + rand() * 0.7)
    const y = cy - ry * 0.6 + rand() * ry * 1.8
    p.rect(x, y, 1 + Math.round(rand()), 1 + Math.round(rand()), LEAF[2 + Math.floor(rand() * 3)])
  }

  // bushes along the bottom
  const BUSHES = ["#1f6f95", "#2b8fb3", "#45a9cb", "#6dc5de"].map(H)
  const nb = noise(13)
  for (let x = 0; x < p.w; x++) {
    const top = bridge - 2 - Math.round(nb(x * 0.12, 3) * 9)
    for (let y = top; y < p.h; y++) p.set(x, y, tone(BUSHES, 0.2 + nb(x * 0.3, y * 0.3) * 0.8 - (y - top) * 0.02, x, y))
  }

  // the bridge: pink cap bricks over blue stone
  const PINK = [H("#f290ad"), H("#ef84a4"), H("#f59bb6")]
  const PINK_M = H("#b14f78"), PINK_HI = H("#fbc0d0")
  const STONE = [H("#7d8fd6"), H("#7486d0"), H("#8698dc")]
  const STONE_M = H("#3a3f86"), STONE_HI = H("#a2b2ec")
  bricks(p, bridgeX, bridge, p.w - bridgeX, 2, PINK, PINK_M, PINK_HI, rand, 7, 3)
  const body = bridge + 2 * 4
  bricks(p, bridgeX, body, p.w - bridgeX, Math.ceil((p.h - body) / 5), STONE, STONE_M, STONE_HI, rand)
  // an arch under the bridge
  const ax = Math.round(bridgeX + (p.w - bridgeX) * 0.42)
  p.rect(ax, body + 5, 9, p.h - body - 5, H("#2a2f6e"))
  p.rect(ax + 1, body + 4, 7, 1, H("#2a2f6e"))
  // steps down to the left
  for (let s = 0; s < 3; s++) {
    const sx = bridgeX - (s + 1) * 9
    const sy = bridge + (s + 1) * 6
    if (sx < tx + 10) break
    bricks(p, sx, sy, 9, 1, PINK, PINK_M, PINK_HI, rand, 7, 3)
    bricks(p, sx, sy + 4, 9, Math.ceil((p.h - sy - 4) / 5), STONE, STONE_M, STONE_HI, rand)
  }
}

/** Quiet sky behind app pages: hero colours, a few clouds, a strip of bricks at the bottom. */
export function drawQuiet(p: Painter) {
  const rand = rng(23)
  const horizon = Math.min(p.h - 12, Math.max(60, Math.round(p.h * 0.55)))
  p.rect(0, 0, p.w, p.h, PERIWINKLE)
  p.vgrad(0, horizon, HERO_SKY.slice(0, 7))
  p.vgrad(horizon, p.h - 10, [HERO_SKY[6], H("#d6c6e2"), H("#b7c6ea"), PERIWINKLE])
  streaks(p, 4, horizon * 0.6, rand, Math.round(p.w * 0.35))
  for (let i = 0; i < Math.max(2, p.w / 36); i++) cloud(p, rand() * p.w, horizon * (0.2 + rand() * 0.6), 2 + Math.floor(rand() * 4), rand)
  const ground = p.h - 10
  skyline(p, ground, 16, SKY_FAR, rand, false)
  skyline(p, ground, 9, SKY_NEAR, rand, true)
  p.rect(0, ground, p.w, 1, BRICK_CAP)
  bricks(p, 0, ground + 1, p.w, 2, BRICK, MORTAR, BRICK_HI, rand)
}

/** Slate field around the column: a dim city and soft dithered rows. */
export function drawBackdrop(p: Painter) {
  const rand = rng(3)
  p.vgrad(0, p.h, ["#4a5866", "#4d5b6a", "#52606f", "#4a5866"].map(H))
  for (let i = 0; i < p.h / 3; i++) {
    const y = Math.floor(rand() * p.h)
    p.rect(rand() * p.w, y, 2 + rand() * 10, 1, H("#56657a"), 90)
  }
  let x = 0
  const base = p.h
  while (x < p.w) {
    const bw = 3 + Math.floor(rand() * 6)
    const bh = Math.round(p.h * (0.06 + rand() * 0.16))
    p.rect(x, base - bh, bw, bh, H("#4f5e6c"))
    for (let yy = base - bh + 2; yy < base; yy += 3) for (let xx = x + 1; xx < x + bw - 1; xx += 2) if (rand() < 0.25) p.set(xx, yy, H("#596877"))
    x += bw
  }
}
