# Dating Safety Check

A web app for screening someone before a first date. Enter the name and whatever
they told you; it researches public sources and reports anything that bears on
your safety.

## Features

- **Background check** — Claude runs dozens of live web searches (news, court
  coverage, registries, scam-report sites, social profiles), verifies the
  person's story against public information, and returns a report with a risk
  level, sourced findings, and a per-finding "is this actually them?" match
  confidence. Progress streams live.
- **Records toolkit** — pre-filled links to sources search engines can't reach:
  the national sex offender registry, state and federal court portals, inmate
  locators, reverse image search, licence lookups. Works with no API key.
- **Message red-flag scan** — paste a conversation. An instant in-browser scan
  catches scam and pressure phrases; an AI review reads tone and manipulation.
- **Date plan** — generate a "here's where I'll be" message for a friend, a
  check-in timer with alarm, and a pre-date checklist. Stored in the browser only.
- **Get help** — hotlines and reporting links.

## Run

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...   # needs web search enabled for the org
npm start                             # http://localhost:3000
```

Without a key the app still runs; the two AI features are disabled.

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | – | Enables AI research and AI message review |
| `PORT` | `3000` | Listen port |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model used for research and reports |
| `CHECKS_PER_HOUR` | `6` | Per-IP limit on AI calls |

A full check uses up to 30 web searches plus page fetches, so expect roughly
2–5 minutes and a non-trivial token cost per run.

## GitHub Pages

`.github/workflows/pages.yml` publishes `public/` to GitHub Pages on every push
to `main`. Enable it once under **Settings → Pages → Source: GitHub Actions**.

Pages is static hosting, so on its own the site runs the records toolkit,
instant message scan, date plan and help pages; the two AI features are
disabled because there is nowhere to keep the API key. To enable them, host
`server.js` somewhere (Render, Fly, Railway…) with `ANTHROPIC_API_KEY` and
`ALLOWED_ORIGIN=https://<user>.github.io`, then put that server's URL in the
`<meta name="api-base">` tag in `public/index.html`.

## Scope and privacy

The check is deliberately limited to safety: violence, sexual offenses,
stalking, protective orders, fraud/scams, fake identities, and contradictions
with what the person said. It does not report home addresses, phone numbers,
relatives, finances or health. Nothing about a search is logged or stored
server-side.

A clean result is not proof someone is safe, and results may concern a
different person with the same name. This is not a consumer reporting agency
under the FCRA and must not be used for employment, tenancy, credit or
insurance decisions.

If you deploy this behind a reverse proxy, the per-IP rate limit sees the
proxy's address; add authentication or proxy-level limits before exposing it
publicly.
