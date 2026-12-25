import { type CSSProperties, useEffect, useRef, useState } from "react"

import { lessMotion, prefs } from "../api.ts"
import { useStore } from "../ui.tsx"
import { Painter, type RGB, sprite } from "./paint.ts"

/**
 * Fills its parent with a scene painted at 1/unit resolution, scaled up with nearest-neighbour.
 * The scene is repainted only when the parent changes size.
 */
export function PixelCanvas({ draw, unit = 4, className, style }: { draw: (p: Painter) => void; unit?: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<[number, number] | null>(null)

  useEffect(() => {
    const el = ref.current?.parentElement
    if (!el) return
    const measure = () => {
      const w = Math.ceil(el.clientWidth / unit), h = Math.ceil(el.clientHeight / unit)
      setSize((s) => (s && s[0] === w && s[1] === h ? s : [w, h]))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [unit])

  useEffect(() => {
    const c = ref.current
    if (!c || !size || size[0] < 1 || size[1] < 1) return
    c.width = size[0]
    c.height = size[1]
    const p = new Painter(size[0], size[1])
    draw(p)
    c.getContext("2d")!.putImageData(p.img, 0, 0)
  }, [size, draw])

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className={`pixelated ${className ?? ""}`}
      style={{ position: "absolute", left: 0, top: 0, width: size ? size[0] * unit : "100%", height: size ? size[1] * unit : "100%", ...style }}
    />
  )
}

/** A character painted once per frame; cycles frames when more than one is given. */
export function Sprite({
  frames,
  pal,
  unit = 4,
  flip = false,
  fps = 0,
  className,
  style,
}: {
  frames: readonly (readonly string[])[]
  pal: Record<string, RGB>
  unit?: number
  flip?: boolean
  fps?: number
  className?: string
  style?: CSSProperties
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [i, setI] = useState(0)
  const w = Math.max(...frames[0].map((r) => r.length))
  const h = frames[0].length

  // re-checked when the Reduce motion setting flips, so a running sprite stops without a reload
  const still = useStore(prefs).reduceMotion
  useEffect(() => {
    if (!fps || frames.length < 2 || still || lessMotion()) return
    const t = setInterval(() => setI((n) => (n + 1) % frames.length), 1000 / fps)
    return () => clearInterval(t)
  }, [fps, frames.length, still])

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const p = new Painter(w, h)
    sprite(p, frames[i], pal, 0, 0, flip)
    c.getContext("2d")!.putImageData(p.img, 0, 0)
  }, [i, frames, pal, flip, w, h])

  return <canvas ref={ref} width={w} height={h} aria-hidden="true" className={`pixelated ${className ?? ""}`} style={{ width: w * unit, height: h * unit, ...style }} />
}
