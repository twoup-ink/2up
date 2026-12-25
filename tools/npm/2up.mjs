#!/usr/bin/env node
// Starts a 2UP chat server on this computer: the engine and the web app from one process.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { randomBytes } from "node:crypto"

const here = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8"))
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }

if (args.includes("--version") || args.includes("-v")) { console.log(pkg.version); process.exit(0) }
if (args.includes("--help") || args.includes("-h")) {
  console.log(`2up ${pkg.version}: anonymous one-to-one chat with 18 games for two

Usage
  2up                      start on http://127.0.0.1:3791
  2up --port 8080          pick the port
  2up --host 0.0.0.0       listen on every network interface
  2up --data ./my-data     where the database lives (default ~/.2up)

Messages are relayed and never written to disk. Every setting in the README
can also be given as an environment variable.`)
  process.exit(0)
}
if (Number(process.versions.node.split(".")[0]) < 24) { console.error(`2up needs Node 24 or newer. This is Node ${process.versions.node}.`); process.exit(1) }

const data = opt("data") ?? process.env.DATA_DIR ?? join(homedir(), ".2up")
mkdirSync(data, { recursive: true })
// One secret per install, kept beside the database, so sessions survive a restart.
const secretFile = join(data, "secret")
if (!process.env.APP_SECRET) {
  if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString("hex"), { mode: 0o600 })
  process.env.APP_SECRET = readFileSync(secretFile, "utf8").trim()
}
process.env.DATA_DIR = data
process.env.STATIC_DIR ??= join(here, "..", "web")
if (opt("port")) process.env.PORT = opt("port")
if (opt("host")) process.env.HOST = opt("host")
process.env.PUBLIC_ORIGIN ??= `http://localhost:${process.env.PORT ?? 3791}`

await import("../server.mjs")
