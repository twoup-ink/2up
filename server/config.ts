/** Runtime settings. Everything tunable lives here, read once from the environment. */

const env = process.env

function num(name: string, fallback: number): number {
  const v = Number(env[name])
  return Number.isFinite(v) && v > 0 ? v : fallback
}

export const config = {
  env: env.APP_ENV ?? "development",
  port: num("PORT", 3791),
  host: env.HOST ?? "127.0.0.1",
  /** The one header our reverse proxy writes the visitor's address into (nginx: x-real-ip, Cloudflare: cf-connecting-ip). */
  ipHeader: (env.IP_HEADER ?? "x-real-ip").toLowerCase(),
  /** Open sockets allowed from one address at a time. */
  socketsPerIp: num("SOCKETS_PER_IP", 30),
  publicOrigin: env.PUBLIC_ORIGIN ?? "http://localhost:3790",
  dataDir: env.DATA_DIR ?? "./data",
  /** HMAC secret for sessions, tickets and message seals. Must be set in production. */
  secret: env.APP_SECRET ?? "dev-secret-change-me",
  adminToken: env.ADMIN_TOKEN ?? "",
  turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? "",
  turnstileSecret: env.TURNSTILE_SECRET ?? "",
  /** Country codes where chatting is closed. Empty means open everywhere. */
  closedMarkets: (env.CLOSED_MARKETS ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean),
  ageMode: "declaration" as const,
  translateUrl: env.TRANSLATE_URL ?? "",
  /** The chain the token lives on. Robinhood Chain mainnet unless the environment says otherwise. */
  chainName: env.CHAIN_NAME ?? "Robinhood Chain",
  rpcUrl: env.RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com",
  chainId: num("CHAIN_ID", 4663),
  explorer: env.EXPLORER ?? "https://robinhoodchain.blockscout.com",
  /** The launchpad the token is created through. Leave the factory empty until one is chosen: the launch check then skips that step. */
  launchpadName: env.LAUNCHPAD_NAME ?? "",
  launchpadFactory: /^0x[0-9a-fA-F]{40}$/.test(env.LAUNCHPAD_FACTORY ?? "") ? env.LAUNCHPAD_FACTORY!.toLowerCase() : "",
  holderMin: env.HOLDER_MIN ?? "1",

  limits: {
    maxGraphemes: 1000,
    quietQueueAtMs: 20_000,
    /** "Men only" / "Women only" holds this long. After that the person is paired with anyone, so nobody waits forever in a quiet hour. */
    genderWindowMs: 20_000,
    maxTopics: 5,
    contactsMax: 20,
    /** Busiest local hour, shown in the quiet-queue hint as "Busiest around {h}". */
    communityHours: num("COMMUNITY_HOURS", 20),
  },
  timing: {
    sessionTtlMs: 24 * 3600_000,
    ticketTtlMs: 60_000,
    /** Look for a shared topic this long, then match anyone. */
    topicWindowMs: 6_000,
    reservationMs: 10_000,
    reconnectGraceMs: 30_000,
    idleWarnMs: 4 * 60_000,
    idleCloseMs: 60_000,
    inviteMs: 30_000,
    quickExitMs: 15_000,
    returnPassDays: 7,
    returnInviteMs: 5 * 60_000,
    returnUnlockMs: 3 * 60_000,
    /** How long the end-of-chat receipt works for rating, meet-again, pass-it-on and reports. */
    receiptMs: 30 * 60_000,
    /** A one-sided meet-again vote waits this long for the other side. */
    voteWaitMs: 10 * 60_000,
  },
  room: {
    /** A chat counts as real once this many messages were sent, at least this many from each side. */
    qualifyMessages: 10,
    qualifyPerSeat: 3,
  },
  abuse: {
    quickExitsToFlag: 5,
    quickExitWindowMs: 10 * 60_000,
    flagCooldownMs: 5 * 60_000,
    reportsToRestrict: 3,
    restrictMs: 24 * 3600_000,
    msgBurst: 6,
    msgBurstWindowMs: 4_000,
  },
  statsMinVisible: num("STATS_MIN_VISIBLE", 50),
  /** New sessions per IP per minute. */
  sessionRate: num("SESSION_RATE", 20),
  regions: ["global", "africa", "asia", "europe", "north-america", "south-america", "oceania"] as const,
  /** Secure cookies need https; turn off only for plain-http local runs. */
  secureCookies: (env.PUBLIC_ORIGIN ?? "").startsWith("https://"),
}

/** Short timers for automated end-to-end tests only. */
if (env.FAST_TIMERS === "1" && (env.APP_ENV ?? "development") !== "production") {
  config.timing.returnUnlockMs = 0
  config.timing.topicWindowMs = 500
  config.limits.genderWindowMs = 5_000
}

export type Region = (typeof config.regions)[number]

export const features = {
  openers: true,
  returns: true,
  games: true,
  passItOn: true,
  /** Remote translation is a fallback for browsers without on-device translation. */
  remoteTranslation: Boolean(config.translateUrl),
}
