# Ember-free, no-local-CPU Cline setup

**Goal:** Muse Ember 1.1 (free) does the thinking via OpenRouter, and all the
*heavy lifting* — shell commands, builds, dev server, headless-Chrome WebGL
screenshots — happens on GitHub's machines, not your PC.

- Model: `meta/muse-ember-1.1:free` on OpenRouter — **$0/M input, $0/M output**
- Agent: Cline CLI (`npm i -g cline`, needs Node 22+) with `-P openrouter -k … -m meta/muse-ember-1.1:free`
- Hosts (pick one, both free-tier, no card needed to start):
  - **GitHub Actions** — fire-and-forget runs; public repo = free runners,
    private repo = 2,000 included minutes/month; no payment method = blocked
    past quota, never charged.
  - **GitHub Codespaces** — a cloud VM with VS Code in the browser;
    free plan = 120 core-hours/month (≈60 h on 2-core) + 15 GB storage.

Your PC only renders a web page (Actions tab or VS Code Web). YouTube stays smooth.

---

## One-time setup (~10 min, all in the browser)

### 1. Create the repo and push this folder

- On github.com: **New repository** → name it `ringrunner` (public is fine —
  it also makes Actions runs free/unlimited and lets you publish via Pages).
- Push this folder. Easiest way without local git fuss:
  GitHub web UI → **Add file → Upload files** → drag the contents of this
  folder (including `.github/` and `.devcontainer/` — the web uploader accepts
  them) → commit.
  - Exclude nothing except the huge junk: do NOT upload any `chrome-profile/`
    or `shots*/` folders if you add them later; add them to `.gitignore` instead.

### 2. Add your OpenRouter key as a secret

- OpenRouter: create an API key at openrouter.ai/keys (free tier is fine —
  the `:free` model costs $0). Copy it once.
- Repo → **Settings → Secrets and variables → Actions → New repository secret**
  - Name: `OPENROUTER_API_KEY`
  - Value: your key
- (Codespaces users: also add the same name under **Secrets → Codespaces**,
  or just paste it into the Codespace terminal once via `cline auth`.)

### 3a. Path A — Actions (fire-and-forget, best for long gauntlet runs)

1. Repo → **Actions** tab → workflow **“Run Cline (Ember free, remote)”** →
   **Run workflow**.
2. Optionally type a custom task; leave blank to use `TASK.md`.
3. It runs in a GitHub-hosted VM: installs Cline, runs your task headless
   with auto-approve, commits everything to branch `cline/run`, and uploads
   the run log as an artifact. Close the tab — it keeps going.
4. When done, open the `cline/run` branch on GitHub, review, merge to main.

### 3b. Path B — Codespaces (interactive, VS Code in browser)

1. Repo → green **Code** button → **Create codespace on main**.
2. Wait for the devcontainer to build (Node 22 + Cline CLI auto-install;
   port 8093 forwards automatically).
3. In the Codespace terminal:
   ```bash
   cline auth -p openrouter -k "$OPENROUTER_API_KEY" -m "meta/muse-ember-1.1:free"
   cline "Improve the game in game/ per TASK.md — gauntlet loop, evidence required"
   ```
   …or use the Cline extension in the sidebar (already installed by the
   devcontainer) with provider **OpenRouter**, your key, model
   `meta/muse-ember-1.1:free`.
4. Playtest inside the Codespace: `node game/serve.js 8093`, open the
   forwarded port in your browser (still cloud-rendered server-side;
   your tab just displays it).
5. Commit/push from the Codespace terminal when happy. Codespaces auto-stop
   when idle, so core-hours only burn while active.

### 4. (Optional) Publish the game

Repo → **Settings → Pages → Deploy from branch → main / (root)**, then point
it at `game/` if your default branch layout uses it — or just move/keep the
game at repo root in a follow-up cleanup commit. Either way, visitors get a
zero-install playable URL and your PC does nothing at all.

---

## Cost/safety summary

| Resource | Free tier | Card needed to start? | Over-quota behavior (no card) |
|---|---|---|---|
| Ember 1.1 `:free` (OpenRouter) | $0/M tokens | No | n/a — costs $0 (but see rate limits below) |

### OpenRouter free-model rate limits (verified in their docs)

No purchase is required to *use* free models — but the daily cap depends on
how much credit you have **ever purchased**:

| Credits purchased (all time) | Requests/min | Requests/day (free models) |
|---|---|---|
| Less than $10 | 20 | **50** |
| At least $10 | 20 | **1,000** |

- A gauntlet-style agent run can burn 50 requests fast. With $0 ever purchased,
  expect to hit the daily cap during long remote runs (errors come back as 429).
- Buying credits is NOT a subscription: a one-time $10 top-up just unlocks the
  1,000/day tier; free-model calls cost $0, so the balance itself doesn't drain.
- Check your current tier: `GET https://openrouter.ai/api/v1/key` with your key —
  the `free_model_daily_requests` field shows your counter and ceiling.
- Edge case: a *negative* balance triggers 402 errors even on free models.
  A fresh $0 balance is fine.
| Actions (private repo) | 2,000 min/month | No | Runs blocked, not charged |
| Actions (public repo) | Standard runners free | No | n/a |
| Codespaces (personal) | 120 core-hrs + 15 GB/mo | No | New/resumed codespaces blocked |

Your OpenRouter key only ever lives in GitHub Secrets / the Codespace env —
never commit it. Rotate it if it ever leaks into a log.
