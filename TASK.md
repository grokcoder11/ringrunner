# Long-horizon mission: Ringrunner combat polish round 2 — DO NOT QUIT EARLY

Start from the current combat game in `game/` on this branch (tip `2e54be4`,
gauntlet rounds A–H PASS). This is a POLISH round on top of a working game —
do not rebuild, do not discard anything that works. Read `CONTROL_RULES.md`
before touching flight, camera, or input code.

## CRITICAL EXECUTION LAW (learned the hard way — previous runs quit in 6–25 min)

1. **NEVER abort yourself.** Do not kill the run, do not submit_and_exit
   early, do not end with "fixing and restarting". If you hit a boot error,
   a Playwright/CDP timeout, or any failure: FIX IT IN PLACE and continue.
   A previous run literally aborted while saying "fixing and restarting" —
   that is forbidden. The workflow treats any abort as FAILURE.
2. **You must work for at least 60 minutes of elapsed effort** on this
   mission (all gauntlet rounds below), unless OpenRouter hard
   rate-limits you (429). Short runs are a failure mode, not efficiency.
3. **Loop-until-pass, checklist-driven.** Maintain a visible checklist in
   `game/CRITIC_LOG.md` (every requirement below, PASS/FAIL per round).
   Keep iterating Build -> Playtest -> Harsh Critique -> Fix -> Re-verify
   until EVERY item passes. At least 3 full rounds; continue up to 5 if the
   harsh critic still finds P0/P1 issues. Only then submit.
4. **Verified-boot gate (release-blocking).** Before submitting you MUST:
   serve `game/`, load in headless Chrome, ZERO uncaught exceptions, click
   LAUNCH, show title -> countdown -> combat, save screenshots. A dead
   LAUNCH button is an automatic FAIL.
5. **API ceiling — bundled Three.js is r128.** No CapsuleGeometry (r131+),
   no outputColorSpace/SRGBColorSpace (r152+), no post-r128 API.
   `new THREE.X ? ...` does NOT guard — `new undefined()` still throws.
   Use `if (THREE.CapsuleGeometry) {...}` feature checks.
6. **You run on GitHub's runner — use its Chrome.** `tools/*.js` spawn
   `google-chrome` (Linux name) — correct HERE. Do not "fix" tool Chrome
   paths for Windows; the gauntlet must run on this runner.
7. **Commit working checkpoints.** Commit after each round; push-ready
   state must always boot. Only acceptable early stop: OpenRouter 429.


## The six user requirements (this round's whole point)

### (a) Invert toggles on the start screen — END the inverted-controls saga
Controls keep getting reported "inverted again" after every sign change
because there is no user correction. STOP flipping signs. Instead:
- Add a **SETTINGS** panel on the title/start screen (also reachable from
  pause) with TWO independent toggles:
  - **Invert Left/Right** (yaw flip) — OFF by default
  - **Invert Up/Down** (pitch flip) — OFF by default
- Apply toggles in `refreshKeyboardInput()` / touch-drag handling in
  `game/js/game.js` (negate `input.yaw` / `input.pitch` after reading keys),
  NOT by touching the Euler signs in `updateFlight`. The proven
  screen-space signs from `CONTROL_RULES.md` stay exactly as they are.
- Persist both toggles in `localStorage` so they survive reloads.
- Touch drag must respect the same toggles.
- Control-regression test: with each toggle ON, real CDP ArrowLeft must
  veer screen-RIGHT (projected on camera screen-right axis) and ArrowUp
  must dive; with toggles OFF the original CONTROL_RULES assertions pass
  unchanged. Screenshots for all four combinations.

### (b) Enemy AI that actually threatens the player
User report: "they never really shoot AT me — no danger of losing or even
getting hit." Current `fireCd`/`burstLeft`/`telegraphT` enemies orbit and
plink. Fix for real:
- **Lead-target aiming:** intercept point = player pos + player vel *
  (distance / boltSpeed), fire there with per-enemy aim error that shrinks
  as the enemy closes distance (point-blank deadly, long-range mostly
  miss — fair and readable).
- **Burst discipline:** short telegraphed bursts (visible charge/glow +
  sound tick), then reposition; don't stream fire while fleeing.
- **Pressure:** close to attack range, break off when badly damaged,
  strafe perpendicular to the player's view.
- **Prove it:** existing `enemy-fire-damage` check must pass WITHOUT the
  `armEnemyFire` test pin moving the enemy into the line of fire (pin only
  for harness camera aim). Soak probe: player parked stationary 20s vs 2
  enemies at mid range takes ≥1 hit; continuously jinking player takes
  noticeably fewer. Stationary dies in reasonable time; dodging survives.


### (c) Player aim too perfect; enemies never dodge missiles
- **Phasers:** bolts converge near the crosshair, NOT lock onto enemy
  centers. Remove/soften target-leading/magnetism: shots go where
  nose/crosshair points, so firing "not barely pointing at the enemy"
  misses. Keep a generous hit radius so aimed shots still feel good.
- **Missiles:** homing must be dodgeable. Cap missile turn rate so a hard
  break turn (90°+ direction change) at the last moment defeats it.
  Incoming-missile warning beep + HUD cue for the player; enemies jink
  perpendicular + speed-burst when a player missile is close (<~120u)
  and inbound. Tune: locked missile still usually hits a non-reacting
  target (~70–80%) but a reacting pilot/target escapes often.
- Probes: (i) phaser burst fired ~8° off-target deals 0 damage;
  (ii) missile vs jinking enemy misses in a measurable fraction of
  trials (report rate; aim ~30–50% escape).

### (d) NEW key F — hard stop + 180° flip maneuver (must LOOK physical)
Pressing **F** brakes hard and flips the ship 180° to face backward, like
a cinematic wipeout turn — NOT a teleport-rotate.
- Physics sequence (~1.2–1.6s total, tunable): rapid deceleration toward
  near-stop (drift continues, no instant velocity zero), then a tight
  fast pitch flip (add roll banking INTO the flip), ending facing the
  opposite heading with forward speed building again.
- During flip: steering suspended (or heavily damped), boost disabled,
  engine flare + brake glow, camera follows smoothly (no snap), slight
  FOV kick at flip apex. Velocity vector rotates WITH the ship through
  the flip (momentum carries, then re-accelerates).
- Cooldown ~2.5s; HUD hint "F — FLIP TURN" on title controls; touch gets
  a FLIP button mirroring F.
- Prove it: probe records heading before/after (dot ≈ -1), speed profile
  (dips near brakeMin mid-flip, recovers after), stills at 25/50/75%
  showing continuous rotation, zero teleports.

### (e) Asteroids are shootable and destructible
`RRWorld.buildAsteroids` (`game/js/world.js`) rocks currently only collide
(`checkAsteroids`, game.js). Give each asteroid HP scaled by radius:
- Phaser bolts chip them (sparks + flash + tick); missiles smash them
  outright (splash damages neighbors).
- On HP 0: break apart — spawn 3–5 smaller debris rocks with outward
  velocities (inherit parent spin), or for smallest size a full burst +
  score bonus (+25) and ~20% pickup chance (missile pack / shield cell).
- Debris rocks destructible once (then gone), collide with player like
  asteroids, despawn after ~25s or when far. Cap live rocks for perf.
- Probe: shoot one rock to destruction (before/mid/after stills with

### (f) More dopamine, more fun (juice pass — tasteful, performant)
Codify in `TUN`/juice constants; prove each with a screenshot:
- Hit-confirm: crosshair tick + tiny damage number popups on enemy/
  asteroid damage; kill = micro-hitstop (2–3 frames) + screen-edge
  flash + score popup ("+500").
- Combo/streak counter for rapid kills ("DOUBLE KILL", "RAMPAGE x5")
  with escalating pitch sound.
- Near-miss bonus: passing within X units of enemy/asteroid without
  touching grants "CLOSE! +50" (once per object per pass).
- Wave-clear celebration: banner + spark burst + hull/shield trickle
  reward; low-hull heartbeat vignette + alarm tick under 25% hull.
- Engine audio exists — add doppler-ish pitch on boost and a whoosh on
  F-flip; keep M mute working.
- NO new dependencies, NO post-r128 APIs, no per-frame allocations in
  hot loops; don't regress real-browser smoothness.

## Cheap-win fixes to fold in (Round H critic leftovers)
- Pixel-pitch probe: root-caused in Round E (fixed-point projection past
  vertical) — fix the probe math or document why the regression
  camera-basis pitch PASS is binding. Don't leave it ambiguous.
- Missile-evasion flake: still stochastic-by-design — (c) changes these
  dynamics; re-baseline honestly (report escape rate) instead of chasing
  a deterministic pass.

## Verification (all on this runner, real CDP keys + screenshots)
1. Existing suites still pass: `tools/control-regression.js`,
   `tools/combat-gauntlet.js`, `tools/organic-play.js`,
   `tools/pixel-probe.js`. Fix harness bugs in place; NEVER weaken
   assertions to force green — if a check must change for (a)–(f), say
   why in CRITIC_LOG and keep an equivalent-strength replacement.
2. NEW probes this round: invert-toggle (4 combos), enemy lead-aim soak
   (stationary vs jinking hit counts), off-target phaser miss,
   missile-escape rate, F-flip heading/speed profile + 3 stills,
   asteroid-destruction sequence stills.
3. Verified-boot gate above; zero uncaught exceptions in every run.
4. Update `game/README.md` controls (F key, settings toggles) and
   `CONTROL_RULES.md` (toggles = user preference layered on the proven
   signs — the signs themselves must not change again).

## Submission
Commit checkpoints each round (feature + evidence + round in message).
When every checklist item in `game/CRITIC_LOG.md` passes, final
clean-boot verification, then submit. No partial-checklist stops.
Only acceptable early stop: OpenRouter 429 — then commit a working
checkpoint + handoff notes in CRITIC_LOG.md.

  debris); untouched rocks still collide with player.
