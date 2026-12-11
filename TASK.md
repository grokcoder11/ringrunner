# Long-horizon mission: finish cinematic space combat — DO NOT QUIT EARLY

Start from the current combat game in `game/` on this branch. Read
`CONTROL_RULES.md` before touching flight, camera, or input code.

## CRITICAL EXECUTION LAW (learned the hard way — previous runs quit in 6-25 min)

1. **NEVER abort yourself.** Do not kill the run, do not submit_and_exit
   early, do not end with "fixing and restarting". If you hit a boot error,
   a Playwright/CDP timeout, or any failure: FIX IT IN PLACE and continue.
   A previous run literally aborted while saying "fixing and restarting" —
   that is forbidden. The workflow treats any abort as FAILURE.
2. **You must work for at least 60 minutes of elapsed effort** on this
   mission (all gauntlet rounds below), unless OpenRouter hard rate-limits
   you (429). Short runs are a failure mode, not efficiency.
3. **Loop-until-pass, checklist-driven.** Maintain a visible checklist in
   `game/CRITIC_LOG.md` (every requirement below, PASS/FAIL per round).
   Keep iterating Build -> Playtest -> Harsh Critique -> Fix -> Re-verify
   until EVERY item passes. At least 3 full rounds; continue up to 5 if the
   harsh critic still finds P0/P1 issues. Only then submit.
4. **Verified-boot gate (release-blocking).** Before submitting you MUST:
   - serve `game/` and load it in headless Chrome;
   - capture console with ZERO uncaught exceptions;
   - click LAUNCH and show state transitions title -> countdown -> combat;
   - save screenshots proving it. A game whose LAUNCH button does nothing
     (a single top-level throw kills script init) is an automatic FAIL.
5. **API ceiling — bundled Three.js is r128.** `game/vendor/three.min.js`
   is an old build. Do NOT use CapsuleGeometry (r131+), outputColorSpace /
   SRGBColorSpace (r152+), or any post-r128 API. `new THREE.X ? ...` does
   NOT guard — `new undefined()` still throws. Use feature checks like
   `typeof THREE.CapsuleGeometry === 'function'`. Grep your code for
   post-r128 APIs before submitting.
6. **Commit working checkpoints.** Commit after each gauntlet round (not
   only at the end) and push-ready state must always boot.

## Non-negotiable controls law

Implement and prove the screen-space, non-inverted arcade controls in
`CONTROL_RULES.md`. ArrowLeft = turn/bank screen-left, ArrowRight =
screen-right, ArrowUp = nose up/climb, ArrowDown = nose down/dive. Verify
with real CDP/key events projected onto camera screen-right/screen-up axes.
Keep `tools/control-regression.js` passing. Release-blocking.

## Required transformation (from ring-racer to space combat)

- REMOVE the cyan checkpoint-ring course, next-ring marker, lap progression,
  and ring-based win condition. The distant banded planet may remain scenery.
- Enemy ships: SAME procedural ship builder as the player
  (`RRShip.build`), hostile paint/material colors only. No external models.
- Manageable waves around planet/asteroid field: ~3 active enemies first,
  gradual escalation, never an overwhelming swarm. Enemies approach,
  orbit/strafe, evade, occasionally fire (telegraphed), explode satisfyingly.
- Weapons: hold S = twin phaser/laser bolts converging to crosshair/lock,
  muzzle flashes, glow trails, impacts, sparks, sounds, damage.
  Press/hold D = homing missiles, lock-on to enemy nearest crosshair/front
  hemisphere else dumb-fire; acceleration, exhaust/smoke, turning, proximity
  damage, explosions, ammo, cooldown, HUD feedback.
- Shields/hull damage, enemy health, hit markers, explosions/debris,
  score/kills, wave progress, win/lose states.
- Powerups (limited/readable): shield repair, missile pack, rapid-fire,
  boost energy.
- Exciting but readable: sparse telegraphed enemy fire, target
  brackets/lead indicators, damage feedback, breathing room.

## Authoritative control scheme

Arrow keys steer (S/D are weapons — no pitch/yaw aliases on S/D).
- ArrowLeft/ArrowRight: yaw. ArrowUp/ArrowDown: pitch (screen-space law).
- S: phasers (hold). D: missiles (cooldown-gated).
- Space/Shift: temporary boost while held.
- Ctrl: one-button throttle (below). `preventDefault()` Control events,
  use `ev.code`, ignore OS key-repeat for direction flips.
- P/Esc pause, R restart, M mute. Touch: drag steer + buttons for phaser,
  missile, boost, throttle. Title/help/HUD text must match implementation.

### Ctrl throttle

- Persistent `throttleSpeed` separate from boost. Range 28..212, start 62.
- Direction starts UP. While Ctrl held, move at ~85 u/s in stored direction.
  Release retains speed AND flips stored direction for next press.
- Endpoint reached while holding: clamp, then reverse (loops up/down).
- Space boost: target = throttleSpeed x 1.6 while held (max 339.2).
  Release returns to throttleSpeed; stored throttle unchanged.
- HUD: throttle speed/% + direction, boost energy, boosted state.

## Visual target: jaw-dropping, 10x leap within procedural limits

As close as feasible to AAA cinematic space combat and the reference concept:
rear twin-engine fighter, glowing blue engines/trails, banded ringed planet,
nebula sky, radar top-left, shield/boost bottom-center, center crosshair.
Procedural assets only — no downloads (models/textures/fonts/audio/images).
Rich ship materials/greebles/canopy, layered nebula/starfield, atmospheric
planet, sun glow, asteroids, distant debris; phaser glow, missile smoke,
explosions with shockwaves/debris/flashes, shield ripples, hit sparks,
speed lines, camera shake/FOV kicks; cinematic HUD (throttle arc, hull/
shield, boost, missile ammo, target brackets, radar contacts, wave/kills/
score, warnings, hit markers); synthesized laser/missile/lock/explosion/
pickup/engine/warning audio. Healthy frame rate headless/integrated. Fake
glow with sprites/additive/particles (r128 has no postprocessing modules
bundled) — download nothing.

## Mandatory multi-agent gauntlet

Separate roles in distinct subagents/teams where supported:
1. Builder/architect — implements systems/visuals.
2. Playtester — real keyboard/CDP driving, screenshots, probes, console.
3. Harsh critic — no initial code edits; independent PASS/FAIL on controls,
   visuals, combat readability, performance, overwhelm.
At least 3 full rounds, up to 5 until harsh critic passes. If this CLI build
cannot spawn subagents, say so honestly and run distinct scripted role
passes with separate logs. Never fake multi-agent evidence.

Evidence per round (save under `shots/`): title, chase flight, phaser combat,
missile lock/flight, explosion, powerup, damage, victory/defeat, mobile.
Real-key tests: arrows, S, D, FULL Ctrl sequence (up -> release-holds ->
down -> release-holds -> endpoints loop), Space 1.6x, pause/restart.
Updated `window.__RR` probes: screen-space deltas, throttle + direction,
actual speed, boost, weapons/ammo, lock target, enemies, missiles, health,
wave, kills, score. Zero uncaught exceptions (document benign headless
audio warnings). Update `game/CRITIC_LOG.md` checklist every round.

## Hard rules and deliverable

- Autonomous self-loop; ask the user nothing.
- Preserve ship/world identity; rings removed as above.
- Do not touch `.github/` or `.devcontainer/` unless asked.
- Commit checkpoints each round; code + evidence + logs + critic log on
  the workflow branch. State must always boot (verified-boot gate).
- Only acceptable early stop: OpenRouter 429 hard limit. Then commit a
  working checkpoint + concise handoff/known-limitations in CRITIC_LOG.md.
- Final summary: checklist result per item, tests run, evidence files,
  roles actually used, limitations. No unverified claims.
