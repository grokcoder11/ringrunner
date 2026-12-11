# Task for remote Cline (Ember 1.1 free)

Improve the browser game in `game/` — do NOT create a new project.

## The gauntlet loop (mandatory, evidence-based)
Work in rounds: **Build → Playtest → Harsh Critique → Fix Sprint → Re-verify.**
A round only passes with evidence: screenshots, a clean browser console, and
verified input→response behavior. No round passes on "looks fine."

## Playtest method (runs HERE, in this remote environment — never on the user's PC)
1. Serve: `node game/serve.js 8093` (background).
2. Drive headless Chrome via CDP (Node + WebSocket is fine) or any headless
   browser available in this environment. Capture screenshots to `shots/`.
3. Probe the game through its debug handle `window.__RR`
   (state, speed, nextRing, shield, boost, forward, camOffsetLen,
   teleportToRing, setInput, forceDeath, forceFinish).
4. Record probes + console errors to a log file. Zero uncaught exceptions
   is the bar. Commit screenshots + logs with your changes.

## Hard rules
- 100% procedural assets only (canvas textures, synthesized audio). No downloads.
- Keep the concept match: rear twin-engine fighter, glowing blue engines and
  trails, banded ringed planet, cyan segmented rings, nebula sky, radar
  top-left, SHIELD/BOOST bottom-center, center crosshair.
- Controls must feel right: Left turns left, Right turns right, bank rolls
  INTO the turn. Verify with real key events, not just math.
- Ship aesthetics are the priority after correctness: slim hull, structured
  nozzles (lip/throat/glow ring), greebles, pale wings with red tips.
- Do not touch `.github/` or `.devcontainer/` unless asked.

## Deliverable
Commit everything (code + screenshots + logs + CRITIC_LOG.md update) on the
branch this run was given. Summarize what changed and what the evidence shows.
