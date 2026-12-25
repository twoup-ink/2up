# 2UP

Live at https://2up.chat

Anonymous one-to-one text chat with 18 games for two, meet-again passes, local Passport,
reports with case numbers, and a community page for the token (on-chain launch check,
holder sign-in that tells the chat app only "holder: yes", polls, treasury notes).

## Run your own

    npx 2up-chat

That starts the engine and the web app on http://127.0.0.1:3791 (needs Node 24 or newer).
The package is built from this repo by `tools/build-npm.sh`.

## Run from source

    npm install
    npm run dev        # engine on :3791
    npm run dev:web    # web on :3790, proxies /v1, /ws, /community/api
    npm test           # 18 game tests + end-to-end over real WebSockets
    npm run typecheck

Production: `npm run build` then `npm start` (engine serves `dist/`).

## Environment

| Var | Purpose |
|---|---|
| `APP_SECRET` | signs sessions, tickets, message seals (required in production) |
| `ADMIN_TOKEN` | admin API, loopback only |
| `PUBLIC_ORIGIN` | site origin, also the wallet sign-in domain |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | human check (off when empty) |
| `TRANSLATE_URL` | LibreTranslate-compatible endpoint (translate off when empty) |
| `CLOSED_MARKETS` | comma list of country codes |
| `CHAIN_NAME`, `RPC_URL`, `CHAIN_ID`, `EXPLORER`, `LAUNCHPAD_NAME`, `LAUNCHPAD_FACTORY`, `HOLDER_MIN`, `TOKEN_SYMBOL` | community / token |
| `DATA_DIR` or `DB_FILE` | SQLite location |
| `APP_ENV` | set to `production` on the server: checks the secret and ignores test timers |
| `IP_HEADER` | the header your proxy writes the visitor address into (`x-real-ip` by default, `cf-connecting-ip` behind Cloudflare) |
| `SOCKETS_PER_IP` | open sockets allowed per address (30) |

Messages are never written to disk. Admin endpoints live under `/admin/api/*` and refuse
any request that isn't from 127.0.0.1 without a proxy header, plus the bearer token.

## Behind a proxy

The engine listens on 127.0.0.1 and believes forwarded headers only from a proxy on the same
machine. The proxy must overwrite `X-Real-IP` (nginx: `proxy_set_header X-Real-IP $remote_addr;`),
pass `Host`, and forward WebSocket upgrades for `/ws/`. Country comes from `CF-IPCountry`, or an
`X-Country` header the proxy sets itself.

## License

MIT
