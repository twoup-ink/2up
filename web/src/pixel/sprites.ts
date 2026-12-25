import { hex, type RGB } from "./paint.ts"

/* Characters drawn for this project, facing right. One logical pixel per character. */

const K = hex("#1f2a5a")

/** Player standing, cap forward. 16 × 24. */
export const PLAYER = [
  ".....KKKKKK.....",
  "....KCCCCCCK....",
  "...KCCCCCBBCK...",
  "..KCCCCCCBBCCK..",
  "..KCCCCCCCCCCKKK",
  "..KccccccccccccK",
  "..KHHHHHHHHKKKK.",
  ".KHHHHSSSSSSK...",
  ".KHHHSSSSSSSSK..",
  ".KHHHSSSESSSEK..",
  ".KHHHSSSESSSEK..",
  ".KHHSSSSSSSSSK..",
  "..KHSSSSSSmSSK..",
  "...KKSSSSSSKK...",
  "....KKTTTTKK....",
  "...KTTTTTTTTK...",
  "..KSKTTTTTTKSK..",
  "..KSKTTttTTKSK..",
  "...KKttttttKK...",
  "....KPPPPPPK....",
  "....KPPKKPPK....",
  "....KPPKKPPK....",
  "...KWWWKKWWWK...",
  "...KKKKKKKKKK...",
]

/** Player two on the landing: long hair with a bow, skirt. Same size and stance as PLAYER. */
export const PLAYER_GIRL = [
  ".KK..KKKKKK.....",
  "KBBKKHHHHHHKK...",
  "KBBBKHHHHHHHHK..",
  ".KBKHHHHHHHHHHK.",
  "..KHHHHHHHHHHHK.",
  "..KHHHHHHHHHHHK.",
  "..KHHHHHHHHHKKK.",
  ".KHHHHHSSHSSK...",
  ".KHHHSSSSSSSSK..",
  ".KHHHSSSESSSEK..",
  ".KHHHSSSESSSEK..",
  ".KHHHSSSSSmmSK..",
  ".KHHHSSSSSSSSK..",
  ".KHHKKSSSSSSKK..",
  ".KHHKKKTTTTKK...",
  ".KHHKTTTTTTTTK..",
  "..KSKTTTTTTKSK..",
  "..KSKTTttTTKSK..",
  "...KKPPPPPPKK...",
  "...KPPPPPPPPK...",
  "...KKKKKKKKKK...",
  "....KSSKKSSK....",
  "...KWWWKKWWWK...",
  "...KKKKKKKKKK...",
]

/** The same character with a black bar over the eyes: someone who chose not to say who they are. */
export const censored = (rows: string[]) => rows.map((r) => (r.includes("E") ? r.slice(0, 4) + "KKKKKKKKKKK" + r.slice(15) : r))

export const PLAYER_HIDDEN = censored(PLAYER)

export const P1_PAL: Record<string, RGB> = {
  K,
  C: hex("#4f8fe0"),
  c: hex("#2f62b8"),
  B: hex("#f08aa8"),
  H: hex("#2a2f62"),
  S: hex("#f7d3c6"),
  E: K,
  m: hex("#e09a9a"),
  T: hex("#47c1b3"),
  t: hex("#2f978c"),
  P: hex("#f08aa8"),
  W: hex("#ffffff"),
}

export const P2_PAL: Record<string, RGB> = {
  ...P1_PAL,
  C: hex("#5a9be6"),
  c: hex("#3567bd"),
  B: hex("#ffd36e"),
  H: hex("#3a2f6e"),
  T: hex("#e6789e"),
  t: hex("#c4537c"),
  P: hex("#3b4a8f"),
  W: hex("#47c1b3"),
}

/** Runner, two frames of a run cycle. 16 × 22. */
export const RUNNER = [
  [
    ".....KKKKK......",
    "....KHHHHHK.....",
    "...KHHHHHHHKK...",
    "..KHHHHHHHHHHK..",
    "..KHHHSSSSHHK...",
    "...KHSSSESSK....",
    "...KHSSSESSK....",
    "....KSSSSSK.....",
    ".....KKSSKK.....",
    "....KJJJJJJK....",
    "...KJJJJJJJJK...",
    "..KSKJJJJJJKSK..",
    "...KKJJjjJJKK...",
    "....KjjjjjjK....",
    "....KLLLLLLK....",
    "...KLLLKKLLLK...",
    "..KLLLK..KLLLK..",
    ".KLLLK....KLLK..",
    ".KLLK......KLLK.",
    "KWWK........KWWK",
    "KWWWK.......KWWK",
    ".KKK.........KK.",
  ],
  [
    ".....KKKKK......",
    "....KHHHHHK.....",
    "...KHHHHHHHKK...",
    "..KHHHHHHHHHHK..",
    "..KHHHSSSSHHK...",
    "...KHSSSESSK....",
    "...KHSSSESSK....",
    "....KSSSSSK.....",
    ".....KKSSKK.....",
    "....KJJJJJJK....",
    "...KJJJJJJJJK...",
    "...KSJJJJJJSK...",
    "....KJJjjJJK....",
    "....KjjjjjjK....",
    "....KLLLLLLK....",
    ".....KLLLLK.....",
    ".....KLLLLK.....",
    "....KLLKKLLK....",
    "....KLLK.KLLK...",
    "...KWWK...KWWK..",
    "...KWWWK..KWWWK.",
    "....KKK....KKK..",
  ],
] as const

export const RUNNER_PAL: Record<string, RGB> = {
  K,
  H: hex("#6a55c8"),
  S: hex("#f7d3c6"),
  E: K,
  J: hex("#2f3577"),
  j: hex("#232860"),
  L: hex("#7a63d6"),
  W: hex("#ffffff"),
}

/** Heart for the HUD, 7 × 6. */
export const HEART = [".KK.KK.", "KFFKFFK", "KFFFFFK", ".KFFFK.", "..KFK..", "...K..."]
