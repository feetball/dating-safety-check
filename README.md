# Dating Safety Check

A web app for screening someone before a first date. It runs entirely in the
browser with no server, API key or account: it writes a research prompt for
the AI assistant you already use, and turns the replies into one report.

Live site: https://feetball.github.io/dating-safety-check/

## How the background check works

1. **Enter what they told you:** name, age, city, job, handles, their story.
2. **Copy the prompt** into Grok, ChatGPT, Claude, Gemini, Perplexity or Copilot with
   web search (or Deep Research) on. The prompt has the AI search news, court
   coverage, registries, scam reports and social profiles, rate how likely
   each finding is really about *this* person, cite sources, and end its reply
   with a JSON block in a fixed format.
3. **Paste the replies back.** The app reads the JSON block from each and
   merges them into one report. Findings are deduplicated by source URL and
   title, and ones that more than one AI found are marked as corroborated.
   Where AIs disagree, it shows the most cautious verdict and says so.
   Contradicted claims win over supported ones.
4. **Compare the AIs.** With two or more replies, a comparison panel shows
   each AI's verdict and identity call, a grid of which AI found which
   finding (and how serious it rated it), and a grid of how each AI judged
   each claim, with contradictions between AIs highlighted.

## Other features

- **Records toolkit:** pre-filled links to sources search engines can't reach,
  such as the national sex offender registry, state and federal court portals,
  inmate locators, reverse image search and licence lookups.
- **Message red-flag scan:** an instant in-browser scan for scam and pressure
  phrases, plus a copyable prompt for an AI review of the conversation.
- **Date plan:** a "here's where I'll be" message for a friend, a check-in
  timer with an alarm, and a pre-date checklist.
- **Get help:** hotlines and reporting links.

## Run locally

It's static files, so any web server works:

```bash
python3 -m http.server -d public 8000   # http://localhost:8000
```

## Deployment

`.github/workflows/pages.yml` publishes `public/` to GitHub Pages on every
push to `main` that touches it.

## Privacy

The page makes no network requests of its own (its Content-Security-Policy
blocks them). The check's form and pasted results live in `sessionStorage`
and are cleared when the tab closes; the date plan and checklist live in
`localStorage`. What you paste into an AI assistant is governed by that
assistant's own privacy terms.

The prompt deliberately limits the AI to safety: violence, sexual offenses,
stalking, protective orders, fraud and scams, fake identities, and
contradictions with what the person said. It asks the AI to leave out home
addresses, phone numbers, relatives, finances and health.

A clean result is not proof someone is safe, and AI assistants can mix up
people with the same name or get facts wrong; open the source behind any
finding before acting on it. This is not a consumer reporting agency under the
FCRA and must not be used for employment, tenancy, credit or insurance
decisions.
