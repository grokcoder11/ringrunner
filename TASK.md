# Long-horizon mission: Ringrunner round 3 — FUN, flight readability, AAA-procedural visuals, wormhole battlecruiser (Wave 3)

Start from the current combat game in `game/` on this branch (tip `26d16e5`, Run #7 complete; regression 21/21, combat 24/25 with only the headless-FPS floor failing, organic 5/5, pixel 5/5). This is a major polish/content round ON TOP of a working, booting game — do not rebuild from scratch, do not discard anything that works. Read `CONTROL_RULES.md` before touching flight, camera, or input code.

## What the user actually feels (your design brief — solve THESE feelings, not just metrics)

1. **"The computer AI is good now — it actually hits me, I can lose, hitting them is no longer a sure thing. Good."** Preserve this balance. Do NOT nerf enemy aim back to harmless, and do NOT make player weapons auto-win.
2. **"I spend most of my time trying to get enemy ships within my view, chasing the red circle on my radar. It's not fun and disorienting."** This is the #1 problem. Roughly 80% of play time must NOT be spent hunting off-screen enemies. You must figure out the fix(es) yourself (see §A — off-screen indicators, spawn/AI placement, camera awareness), and prove with probes + screenshots that a player can always answer "where is the nearest enemy, in which direction, how far?" at a glance.
3. **"Flight can get upside down / in a glitch state, the background does weird things, feels like being stuck in a corner even though I'm in space."** The ship accumulates roll/pitch with no horizon reference, and the chase camera partially follows ship-up, so the world can end up sideways/inverted and unreadable. Flight must always feel oriented and intentional (see §A).
4. **"FUN/dopamine/playability is ~5/10; we want 8/10 minimum, 10/10 ideally."** Treat fun as a deliverable with a harsh-critic checklist (§B), not a vibe.
5. **Visuals:** player ship, solar-system environment, asteroids, and especially missiles + phasers should step up as close to AAA/photoreal as procedural code on bundled Three.js r128 can get (§C). It is all code-drawn (canvas textures + primitives) — do your best anyway.
6. **New content:** cool new powerups (§B) and, in **Wave 3**, a **wormhole + massive battlecruiser** matching `refs/wormhole-battlecruiser/` (see §D — read those image files AND the text spec; the text spec is binding even if you cannot view images).

## CRITICAL EXECUTION LAW — persistence (previous runs quit in 6–45 min; that is THE failure mode)

1. **NEVER abort yourself.** Do not kill the run, do not submit_and_exit early, do not end with "fixing and restarting". If you hit a boot error, a Playwright/CDP timeout, or any failure: FIX IT IN PLACE and continue. The workflow treats any abort as FAILURE.
2. **Runtime floors — ALL must be true before you may submit:**
   - **Elapsed effort ≥ 3 hours** of real work (record start time in `game/CRITIC_LOG.md` Round 1 header; this mission is sized for ~4 hours).
   - **≥ 3 full rounds** of Build → Playtest (real CDP keys + screenshots) → Harsh Critique → Fix → Re-verify. Continue to a 4th/5th round if the critic still finds P0/P1 issues.
   - **Every Tier A/B/C checklist item PASS** in `game/CRITIC_LOG.md` (honest PASS/FAIL per round; never weaken an assertion to force green — if a check must change, say why and keep an equivalent-strength replacement).
   - "Checklist looks done" before 3h is **not** permission to stop: continue into Tier D (§E stretch backlog) — more visual-comparison rounds against the refs, more juice/balance/performance polish — until the time floor is met. Extra time must produce improvements, never idle waiting or re-running identical tests to burn clock.
   - **Ceiling discipline:** target ~4h total. Extend toward ~5h ONLY if the critic still finds P0/P1 or a Tier D item is actively mid-improvement at a checkpoint commit. When everything passes and a full critic round is clean, STOP — do not pad to 8h "because night". Begin final submit sequence by ~4h45m elapsed at the latest, so final verification + commits finish inside the runner/CLI timeout.
   - Suggested pacing: by ~60–90 min Tier A (flight/targeting) playable; by ~2h Tier B/C (fun, powerups, visuals); by ~3h boss/wormhole integrated; beyond 3h = critic rounds + Tier D.
   - Only acceptable early stop: hard OpenRouter 429 rate-limit — then commit a working, bootable checkpoint + handoff notes in CRITIC_LOG.md listing exactly what remains.
   - **RESUME NOTE (run 48930086009 aborted at ~5 min):** that attempt already landed partial Round-3 work on this branch (off-screen indicators, auto-level, horizon aid, `game/js/cruiser.js` start, texture/world tweaks, `tools/round3-probe.js`, 2 screenshots). AUDIT it first (boot gate + probe), keep what works, fix what doesn't — do NOT restart from scratch. Your elapsed-effort clock starts fresh on this run.
3. **LONG-PROBE EXECUTION LAW (this exact trap killed run 48930086009 at 5 min — obey it literally):**
   - Your `run_commands` tool **hard-kills any foreground command after ~30 seconds** ("Command timed out after 30000ms"). Every probe/suite here (control-regression, combat-gauntlet, organic-play, pixel-probe, polish-probe, round3-probe) takes LONGER than that — in headless runs, often minutes. `timeout 420 node tools/xxx.js` in the foreground WILL be killed at 30s and the partial output lost.
   - **Always launch long probes detached, then poll:** `nohup node tools/round3-probe.js r3probe1 > /tmp/r3p1.out 2>&1 & echo $! > /tmp/r3p1.pid` in one short call, then poll with short calls (`sleep 20; tail -30 /tmp/r3p1.out`, repeat until the probe prints its PASS/FAIL summary). Never `sleep` more than ~25s in one call.
   - **NEVER use `pkill -f <pattern>`** (e.g. `pkill -f google-chrome`): the pattern matches your OWN shell's command line, so you kill your own shell → "Command was aborted" → `run_aborted` → whole run FAILED. To stop a stray probe/Chrome, kill by saved PID only (`kill $(cat /tmp/r3p1.pid)`) or by exact PID from `ps`. If a probe hangs >10 min, kill its PID, fix the probe, relaunch — do not touch anything matching by name.
   - A tool-command timeout or a failed probe is NEVER a reason to abort: read the partial `/tmp/*.out`, fix in place, continue. "Command was aborted" after a `pkill -f` is self-inflicted — the law above exists so it never happens again.
4. **Checkpoint commits:** commit after every round (and at least hourly), each leaving the game bootable. Push-ready state must always boot.
5. **Verified-boot gate (release-blocking):** before submitting you MUST serve `game/`, load in headless Chrome, ZERO uncaught exceptions, click LAUNCH, show title → countdown → combat, save screenshots. A dead LAUNCH button is an automatic FAIL.
6. **API ceiling — bundled Three.js is r128.** No CapsuleGeometry (r131+), no outputColorSpace/SRGBColorSpace (r152+), no post-r128 API. `new THREE.X ? ...` does NOT guard — `new undefined()` throws. Use `if (THREE.CapsuleGeometry) {...}` feature checks. No new dependencies, no build step, no external assets — everything procedural, classic scripts.
7. **You run on GitHub's runner — use its Chrome.** `tools/*.js` spawn `google-chrome` (Linux name) — correct HERE. Do not "fix" tool Chrome paths for Windows.
8. **Performance honesty:** headless SwiftShader FPS is not representative of a real GPU (known). Still: no per-frame allocations in hot loops, pool particles/projectiles, cap live rocks/effects, and note any real-browser smoothness risk in CRITIC_LOG.

## §A — Tier A (BLOCKING): find enemies fast + always know which way is up (flight & camera)

### A1. Off-screen target indicators (the "chasing the red radar dot" fix)
Today `game/js/game.js:updateTargetHUD`/`projectToScreen` + `hud.js:setTargets` only show a bracket when an enemy is on-screen; off-screen enemies get NO on-screen cue (the radar is the only hint). Fix so the player never has to hunt:
- Every live enemy gets a persistent screen-space cue: on-screen = existing bracket (keep dist + hull bar); off-screen or behind = an **edge arrow/chevron** clamped to the screen edge, pointing toward the enemy (horizontally AND vertically — enemies below/above must indicate down/up), tinted red (gold when missile-locked), with distance text. Direction must be computed correctly for targets BEHIND the camera (projected x/y flip — handle the w<0 case properly; this is the classic bug).
- **Nearest-enemy emphasis:** the nearest hostile's indicator is larger/brighter (or has a distinct marker) so "what do I chase first" is instant. Optional but encouraged: a subtle screen-center-facing hint (e.g. small diamond above crosshair) when a hostile is within ~20° of nose but off-center.
- Radar stays as-is (it's good) — this is additive. Keep pooled DOM (reuse `targetBox` elements; grow an `edgeArrow` pool the same way). Update `game/index.html`/`css/style.css` as needed.
- **Probe (required):** place an enemy behind-left, behind-right, above, below the player (use `__RR.placeEnemyAhead` offsets / direct placement) and screenshot each: indicator visible at the correct edge pointing the correct way. Also screenshot the normal on-screen bracket unchanged.

### A2. Orientation: no more "upside-down glitch state"
Today `updateFlight` applies pitch/yaw as local Euler deltas to a free quaternion — roll/pitch accumulate forever, and `updateCamera` uses world-up only as a fallback when |fwd.y|>0.97, so the horizon itself rolls with the ship and the background "does weird things." Fix the FEEL while preserving the proven screen-space law:
- **Auto-level / horizon stabilization:** bleed ship roll back toward wings-level gradually (arcade "auto-level") — e.g. slerp the ship's up-vector toward world +Y at a gentle rate whenever the player is NOT deliberately rolling (there is no roll input — bank is visual only — so level continuously, stronger when no yaw input, weaker/almost-off during hard turns and during the F-flip). Same for extreme pitch: no hard clamp that breaks loops/flips, but recovery must always be smooth. The F-flip maneuver (pure pitch about start right-axis) must still work exactly (its probe asserts dot≈−1).
- **Camera:** keep the chase lag, but make world-up the steady reference (camera.up = world +Y with a smooth fallback blend near vertical flight instead of the hard |fwd.y|>0.97 switch, which can snap). Add a slight camera roll INTO turns (small fraction of bank) for feel — never full ship roll. Kill any snap/pop: smooth all transitions.
- **Horizon reference aid:** add a subtle artificial-horizon cue (tiny HUD horizon line/roll ladder in `hud.js`, or equivalent) so "which way is up" is glanceable even mid-dogfight. Keep it unobtrusive.
- **PROVEN LAW — DO NOT VIOLATE:** `CONTROL_RULES.md` screen-space signs stay exactly as-is. ArrowLeft = turn screen-left + bank into it; ArrowRight = screen-right; ArrowUp = nose up/climb; ArrowDown = nose down/dive (toggles OFF). Invert toggles (`rrInvertYaw`/`rrInvertPitch`) layer on top at input reading — NEVER flip Euler signs in `updateFlight` again. If leveling changes any probe's screen-space deltas, re-derive and update `tools/control-regression.js` honestly (same-strength assertions measured on CAMERA axes with real CDP keys, per CONTROL_RULES.md verification rule) and document in CRITIC_LOG.
- **Probes (required):** (i) after 10s of mixed maneuvers incl. pitches past vertical, ship up-vector returns near world-up (dot > 0.9 within ~2s of hands-off) and screenshots show a sane horizon; (ii) full control-regression suite still passes; (iii) F-flip probe still passes (heading dot ≈ −1, speed dip/recovery).

### A3. Enemy placement & flow (stop making the player search)
- `spawnEnemy` already spawns in the front hemisphere at 700–1000u — good; generalize: enemies should bias re-engagement into the player's forward hemisphere (their orbit/pressure AI in `updateEnemy` already strafes relative to player view — verify they don't drift behind for long stretches; if they do, add gentle repositioning toward the player's front quarter when unseen/off-screen > a few seconds, without teleporting on-screen).
- Reduce dead-air: trickle spawns in `updateWaves` should keep pressure without overwhelming (respect `WAVE_CAPS`). Keep the >2600u rubber-band re-insertion.
- **Player-feel probe:** scripted "new player" bot (existing `tools/organic-play.js` style): from LAUNCH, with zero radar-watching, first enemy is on-screen or edge-indicated within ~3s of each spawn; time-to-first-shot-on-target is measured and reported.

## §B — Tier B (BLOCKING): FUN 5/10 → 8+/10, dopamine, new powerups

Keep Run #7 balance: enemy lead-aim hits a stationary/slow player (≥1 hit in 20s soak), a jinking player takes noticeably fewer, phasers are crosshair-true (8° off-target = miss), missiles dodgeable (reacting target escapes often). Tune AROUND that, never through it.

### B1. Juice & feedback pass (tasteful, performant — codify constants in `TUN`, prove each with a screenshot)
Extend what exists (hitstop, streaks, near-miss, wave-clear, low-hull) — audit what's already there first, then add/strengthen:
- Weapon feel: phaser muzzle flash + recoil kick (tiny camera/ship impulse), brighter tracer core with trail; missile launch whoosh + smoke trail + lock-on tone ramp; hit sparks + damage popups (exist — verify readability at combat range).
- Explosion escalation by target size (fighter pop vs asteroid smash vs cruiser-grade), shockwave ring, brief light flash (`explodeFX` exists — tune, pool every new effect).
- Momentum feel: speed lines / FOV kick already partial — add subtle starfield streaking or vignette pulse at boost; engine audio pitch follows boost (exists) — add doppler-ish whoosh on near-miss passes.
- Kill dopamine: score popups, streak banners (exist) — add kill-streak multiplier display persistence and a wave-start "incoming" sting. Everything pooled; no per-frame allocations; M mute must keep working.
- **Harsh-critic fun checklist (score it honestly 1–10 in CRITIC_LOG each round):** first-10-seconds hook (title→countdown→first enemy contact fast and readable); always-a-target (never >5s with nothing to shoot/chase); risk/reward (close passes pay, camping doesn't); escalating waves feel different (not just more HP); death feels fair (telegraphed danger received — keep enemy telegraph bursts).

### B2. NEW powerups (collect by flying through; also drop from kills/asteroids)
Existing: shield, missile pack, rapid-fire, boost (respawn near player; asteroid smallest-size ~20% drop). ADD at least 4 of these (pick the most fun, implement fully: 3D pickup visual in the same octahedron/halo/ring language, HUD flash + label, audio cue, timed effect with HUD timer where timed, touch/screen instructions updated):
- **OVERCHARGE / SUPER PHASERS** (timed ~12s): phasers fire faster AND bolts bigger/hotter (more dmg), visible tint change.
- **SHIELD SURGE / AEGIS**: instant shield refill + brief invulnerability bubble (visual exists for shield-hit) — distinct from the +50% shield cell.
- **MISSILE SALVO / SWARM**: next missile launches a fan of 3 (reduced dmg each) — spectacular vs groups/asteroids.
- **REPAIR NANOBOTS**: hull +35% over 3s with sparkle trail.
- **TIME DILATION / SLO-MO** (timed ~5s): world/enemies slow, player retains speed (sim dt scale — careful with probes; expose via `__RR` for tests). Only if it doesn't destabilize the gauntlet; otherwise pick another.
- **MAGNET / SALVAGE**: pulls nearby pickups/score toward player for ~8s.
Drop rules: kills ~12% chance to drop a random new-type pickup at the wreck (drifts, expires ~20s); asteroid smallest-size drop chance split across types. All effects must be probe-able via `__RR` (expose active timers). Update title controls/foot text + README.

## §C — Tier B (BLOCKING): procedural visual step-up (Three.js r128, canvas textures only)

### C1. Player ship (`game/js/ship.js:RRShip.build`, `game/js/textures.js:hullTexture`)
Current: lathe fuselage + twin nacelles + greebles, decent silhouette. Push toward AAA-read:
- Richer hull texture: layered panel lines at multiple scales, subtle weathering streaks/grime, stenciled markings/decals away from the salmon-smear zone (wings keep dedicated material — do not reintroduce the bug), roughness/metalness variation via texture channels available on MeshStandardMaterial (map + roughnessMap from a second canvas if cheap).
- Silhouette/detail: panel-gap bevel feel via texture, engine nozzle interior depth (inner glow veins), canopy frame struts + reflection streak, wingtip running-light bloom sprites, heat shimmer fake (skip if perf-risky), subtle clearcoat-ish specular via envmap-less tricks (MeshPhysicalMaterial is r128-available — use sparingly).
- Keep `opts.hostile` palette swap working; keep NOZZLE/SHIP_SCALE anchors valid (trails/muzzles depend on them). Before/after screenshots from chase view mandatory.

### C2. Environment (`game/js/world.js`, `textures.js:nebulaTexture/planetTexture/planetRingTexture`, lighting in `game.js`)
- Nebula: more depth layers (near dust wisps), richer teal/blue + amber balance matching refs (teal-dominant), finer star cores (3D points layer already); planet: stronger terminator/rim (fresnel shell exists — tune), ring shadow fake (dark band texture offset) if cheap; add distant secondary planet/moon sprite for parallax depth; sun glare sprite exists — add subtle lens-ghost sprites.
- Lighting: tune sun/rim/hemisphere for ship readability (hero ship must never go muddy-black); ACES + sRGB already set — balance exposure, note any change in CRITIC_LOG with screenshots.

### C3. Asteroids (`textures.js:asteroidGeometry/rockTexture`, `world.js:buildAsteroids`)
- More shape variety (elongated shards, clustered double-rocks via merged geometry), crisper rock texture (cracks, facet shading, mineral glints), catch-light tuning so rocks read at distance against nebula. Keep HP/debris/drop behavior from Run #7; keep live-cap perf.

### C4. Phasers & missiles (the shots must LOOK amazing)
- Phasers (`initBolts` cylinders+halo): layered core (white-hot center, colored sheath), elongated glow trail, muzzle flash sprite + light tick, impact sparks exist — add impact flash scaling by dmg. Enemy bolts stay orange-readable.
- Missiles (`initMissiles`): shaped body (ogive nose, banding stripes texture), distinct fins, bright exhaust plume + generous smoke trail (pooled particles), lock-on reticle already — add launch shake/whoosh juice. Enemy missiles (probe-fired) must read hostile at a glance.
- Screenshots: phaser stream mid-flight, missile in pursuit with trail, impacts — each before/after.

## §D — Tier B (BLOCKING): Wave 3 wormhole + massive battlecruiser (refs in `refs/wormhole-battlecruiser/`)

Read ALL FOUR ref images (`01-emergence-wide.jpg`, `02-capital-ship-firing.jpg`, `03-broadside-hangars.jpg`, `04-hull-detail-closeup.jpg`) AND this binding text spec (if you cannot view images, the text governs):
- **Battlecruiser:** enormous capital ship (8–12× fighter length), dark charcoal-grey layered slab hull with gold/brass trim stripes along the prow and edges, a broad flat wedge/bow, stepped superstructure blocks, vents/grilles/radiator slats, rows of tiny lit windows, and **large glowing orange hangar bays / lit interior decks** on the broadside (layered frames, interior lights, visible bay depth). Dense greeble detail (pipes, tanks, antennae, panel layering) at every scale. Engines: blue-white glow at the stern. Silhouette must read instantly as "capital ship" from 1000u.
- **Wormhole:** vertical electric-blue rift ring behind/above the cruiser — crackling lightning filaments around a glowing rim, concentric energy waves radiating outward, deep blue core glow. It should look like the ship is emerging THROUGH it (bow first). Animated: rim flicker, rotating energy rings, particle sparks streaming inward/outward.
- **Scene:** teal-blue nebula backdrop, planet limb glow along the horizon (bright cyan atmosphere rim — refs show planet curve below), escorts (normal fighters) around the cruiser, laser exchanges. Match this mood in our arena when Wave 3 starts (you can't rebuild the whole sky for one wave — blend: wormhole+cruiser placed against existing nebula/planet is fine).

### D1. Build (procedural, r128-safe; new file `game/js/cruiser.js` encouraged, wired in `index.html` before `game.js`)
- `RRcruiser.build(glowTex)` returning a group: layered box/prism hull from primitives (no external models), canvas texture(s) in `textures.js` for armor panelling + window rows + gold trim (reuse panel language from `hullTexture`, darker palette + orange bay glow via emissive canvas texture). Hangar bays: recessed emissive boxes with frame pillars + interior light strips (emissive material + glow sprites).
- `RRcruiser.buildWormhole(glowTex)`: torus/ring rim + additive shader-free tricks (canvas lightning texture on ring geometry, layered additive rings rotating, sprite glows, pooled spark particles). r128 only — no custom postprocessing passes.
- Perf: static geometry merged where easy (BufferGeometryUtils NOT bundled — just keep mesh count sane, <~150 meshes), no per-frame allocations.

### D2. Behavior — Wave 3 set-piece (integrate with `startWave/updateWaves`, waves stay 5 total: `WAVE_TOTALS=[3,3,4,4,5]`)
- On Wave 3 start: wormhole tears open ahead of the player (banner + sound sting), cruiser emerges bow-first over ~4–6s (slow forward drift, rim crackle peaks), then takes station at long range (slow strafing patrol, never rams). Escort fighters (normal pool) trickle around it per existing caps.
- **Boss fight:** cruiser is a destructible target with multi-part HP: shield/hull segments (e.g. 3–4 targetable zones: bow guns, hangar bays, engine block) — damage zones via existing bolt/missile collision (add cruiser hit-sphere(s) checked in `updateBolts/updateMissiles`; bolts already segment-test — reuse). Visual damage states: smoke/fire particles, flickering bay lights, final multi-explosion. Returns fire with telegraphed heavy bolts/turret bursts (reuse enemy bolt path, bigger glow) — deadly but dodgeable, consistent with Run #7 fairness. On destroy: spectacular explosion chain + huge score + guaranteed juicy powerup drops; wave-clear flow must still work (wave 3 counts cleared when cruiser + escorts dead — define `aliveEnemies` equivalent carefully so `updateWaves` doesn't soft-lock).
- Collision: cruiser hull is solid (bounce + damage like asteroids, generous radius), wormhole is non-solid scenery. Planet-avoidance: place emergence fully inside arena, clear of planet body.
- Waves 1,2,4,5 unchanged except difficulty already scales. Victory/grade flow (`TOTAL_WAVES=5`) untouched.
- **Probes (required):** scripted run to Wave 3 (`__RR` helpers — add a `skipToWave(3)`-style debug or drive kills honestly; document which): screenshots of emergence (25/50/100%), cruiser broadside vs refs side-by-side in CRITIC_LOG, zone-damage state change, cruiser death, wave advances to 4. Zero exceptions throughout.

## §E — Tier C/D: verification suites + stretch backlog (use remaining time here)

### E1. Existing suites must pass (fix harness bugs in place; NEVER weaken assertions)
`tools/control-regression.js`, `tools/combat-gauntlet.js`, `tools/organic-play.js`, `tools/pixel-probe.js`, `tools/polish-probe.js` — all on THIS runner, real CDP keys + screenshots. Baselines from Run #7: regression 21/21, combat 24/25 (headless FPS floor only — report honestly, don't chase), organic 5/5, pixel 5/5. Document every suite result per round in CRITIC_LOG.

### E2. NEW probes this round (add to `tools/` + wire `__RR` like existing helpers)
1. Off-screen indicator directions (behind-left/right/above/below + on-screen bracket unchanged).
2. Auto-level recovery (hands-off 2s → up·worldUp > 0.9) + horizon screenshots.
3. New-player time-to-first-target (spawn → on-screen/indicated ≤3s; time-to-first-hit reported).
4. Each new powerup: collect → effect active (probe numbers) → expires.
5. Cruiser: emergence stills, zone HP damage, death → wave 4 advance, no soft-lock; full 5-wave playthrough bot reaches victory or death without exceptions (organic-style).

### E3. Tier D stretch (ONLY after Tier A/B/C PASS and ≥3h elapsed — this is what hours 3–5 are for)
In priority order, stop mid-item only at a checkpoint commit: more ref-matching rounds on cruiser/wormhole (lighting, greeble density); secondary visuals (distant traffic sprites, planet city-lights texture side); extra juice (kill-cam micro shake tuning, combo timer bar); balance fine-tuning waves 4–5; perf pass (draw calls, particle budgets); README/CONTROL_RULES updates; title-screen wormhole teaser backdrop. Document chosen Tier D work in CRITIC_LOG — never pad.

## Documentation & submission
- Update `game/README.md` (new powerups, off-screen indicators, horizon aid, Wave 3 cruiser) and `CONTROL_RULES.md` (leveling/camera doctrine — signs unchanged) every round they change.
- `game/CRITIC_LOG.md`: Round headers with elapsed-time stamps, per-round checklist (Tier A/B/C/D items PASS/FAIL), suite results, fun score 1–10 with justification, before/after screenshot paths.
- Commit checkpoints each round (feature + evidence + round in message). Submit only when: ≥3h elapsed AND ≥3 full rounds AND Tier A/B/C all PASS AND verified-boot gate green AND final clean-boot screenshots saved. Clean up stray logs (runner keeps them out of commits anyway).





