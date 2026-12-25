import { hex, type RGB } from "./paint.ts"
import { Sprite } from "./PixelCanvas.tsx"
import { P2_PAL, PLAYER, PLAYER_GIRL, PLAYER_HIDDEN } from "./sprites.ts"

/** Cap colours for the five partner colours the room assigns. */
const CAPS: Record<string, [string, string]> = {
  mint: ["#47c1b3", "#2f978c"],
  sun: ["#f2c36b", "#c99a3e"],
  coral: ["#f08aa8", "#c4537c"],
  sky: ["#5a9be6", "#3567bd"],
  bubblegum: ["#c58ad8", "#9a5fb3"],
}

const HEAD = PLAYER.slice(0, 14)
const HEAD_GIRL = PLAYER_GIRL.slice(0, 14)
const HEAD_HIDDEN = PLAYER_HIDDEN.slice(0, 14)

/** A head in pixels. `hidden` puts a bar over the eyes, for someone who chose not to say who they are. The boy's cap, or the girl's bow, takes the partner's room colour. */
export function Avatar({ color, girl, hidden, right }: { color: string; girl?: boolean; hidden?: boolean; right?: boolean }) {
  const [c, d] = CAPS[color] ?? CAPS.sky
  const pal: Record<string, RGB> = girl ? { ...P2_PAL, B: hex(c) } : { ...P2_PAL, C: hex(c), c: hex(d) }
  return <Sprite key={girl ? "f" : hidden ? "x" : "m"} frames={[girl ? HEAD_GIRL : hidden ? HEAD_HIDDEN : HEAD]} pal={pal} unit={2} flip={!right} />
}
