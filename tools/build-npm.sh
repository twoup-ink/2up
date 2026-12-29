#!/bin/bash
# Builds the npm package (2up-chat) into ../2up-npm: the engine as one JS file, the built web app, and the `2up` command.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=../2up-npm; VERSION=${1:-0.1.0}
npm run typecheck && npm run build
rm -rf "$OUT" && mkdir -p "$OUT/bin"
npx rolldown server/index.ts --platform node --format esm --external ws --external ethers --file "$OUT/server.mjs"
cp -R dist "$OUT/web"
cp tools/npm/2up.mjs "$OUT/bin/2up.mjs" && chmod +x "$OUT/bin/2up.mjs"
cp tools/npm/README.md "$OUT/README.md"
cp tools/npm/LICENSE "$OUT/LICENSE"
node -e '
const src = require("./package.json")
const pkg = { name: "2up-chat", version: process.argv[1], description: "Anonymous one-to-one text chat with 18 games for two. Run your own server with one command.", type: "module", bin: { "2up": "bin/2up.mjs" }, files: ["bin", "server.mjs", "web", "README.md", "LICENSE"], license: "MIT", engines: { node: ">=24" }, dependencies: src.dependencies, keywords: ["chat", "anonymous", "websocket", "games", "self-hosted"], homepage: "https://2upchat.xyz", repository: { type: "git", url: "git+https://github.com/twoup-ink/2up.git" }, bugs: { url: "https://github.com/twoup-ink/2up/issues" } }
require("fs").writeFileSync(process.argv[2] + "/package.json", JSON.stringify(pkg, null, 2) + "\n")' "$VERSION" "$OUT"
echo "built $OUT ($VERSION)"
