# 2UP

Anonymous one-to-one text chat with 18 games for two. No account, no profile, no phone number.
Messages are relayed between the two people and never written to disk.

Live at https://2upchat.xyz

## Run your own

    npx 2up-chat

Then open http://127.0.0.1:3791 in two browser windows to chat with yourself, or put it behind
a reverse proxy to open it to others. Needs Node 24 or newer.

    2up --port 8080          pick the port
    2up --host 0.0.0.0       listen on every network interface
    2up --data ./my-data     where the database lives (default ~/.2up)

## What's inside

- Pairing by mode (talk, play, language practice), interests, region and who you'd like to chat with
- 18 games for two: board games, hidden-information games and conversation games
- Meet-again passes that both people have to agree to, with no names exchanged
- Reports with case numbers, blocks, and a message filter for links, wallet addresses and spam
- A token page with on-chain checks anyone can run

## Settings

Every setting is an environment variable.

| Var | Purpose |
|---|---|
| `PORT`, `HOST` | where the server listens |
| `PUBLIC_ORIGIN` | site origin, also the wallet sign-in domain |
| `APP_SECRET` | signs sessions and tickets (made for you on first run) |
| `ADMIN_TOKEN` | admin API, reachable from the same machine only |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | human check (off when empty) |
| `TRANSLATE_URL` | LibreTranslate-compatible endpoint (translate off when empty) |
| `CLOSED_MARKETS` | comma list of country codes |
| `CHAIN_NAME`, `RPC_URL`, `CHAIN_ID`, `EXPLORER`, `LAUNCHPAD_NAME`, `LAUNCHPAD_FACTORY`, `HOLDER_MIN`, `TOKEN_SYMBOL` | token page |
| `IP_HEADER` | the header your proxy writes the visitor address into (`x-real-ip` by default) |

Source: https://github.com/twoup-ink/2up
