import { GAMES } from "../content.ts"
import { G01, G02, G03, G04, G05, G06, G08 } from "./board.ts"
import { G07, G09, G11, G12, G13 } from "./hidden.ts"
import { G10, G14, G15, G16, G17, G18 } from "./talk.ts"
import type { GameDef, GameGroup } from "./types.ts"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const REGISTRY: Record<string, GameDef<any>> = { G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12, G13, G14, G15, G16, G17, G18 }

export const CATALOG = GAMES.map((g) => ({
  id: g.id,
  name: g.en,
  rule: g.rule,
  group: REGISTRY[g.id].group as GameGroup,
  language: Boolean(REGISTRY[g.id].language),
}))

export type { GameDef, Seat } from "./types.ts"
