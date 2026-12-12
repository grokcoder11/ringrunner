# TASK: Finish Round 3 Verification (C1/C3/C4) + Visual Polish Pass + Gameplay Depth (Cruiser / FOV / Variety)

## 0. CRITICAL EXECUTION LAW — read this first, obey it literally (this exact trap killed the last three runs)

Runs 48930086009 (~5 min), 48931677001 (~87 min), 48942065485 (~16 min) and 48971241333 (~24 min, preserved log proves the mechanism: five identical poll commands tripped the CLI loop guard, which stopped the run) all died the same way: **the run was aborted before a completed finish**, the workflow recorded a self-abort, and the run went red despite landed work. The wording of this section is the fix. Do not skip it.

1. **NEVER abort yourself.** The only permitted exit is the completed final submit in Rule 8, inside the pacing window in Rule 3. Do not end the run early for any reason — not a boot error, not a probe failure, not a tool timeout, not a tool-reported abort, not a 429 (see Rule 3 exception). A tool failure is a local obstacle: read the partial output, fix it in place, relaunch, and continue. If a command returns a timeout/aborted result, your next action is a short diagnostic (`tail` of the partial output file), never submission and never stopping.
2. **LONG-PROBE LAW — detached launch + poll, always.** Your command tool hard-kills foreground commands after roughly 30 seconds, and every probe/suite here (control-regression, combat-gauntlet, organic, pixel, polish, round3 probes, cruiser/r4 probes, any local server, any headless Chrome) takes longer than that in the foreground. Therefore:
   - **Never run any probe, suite, server, or browser in the foreground.** Launch detached in one short call, saving the PID, e.g.: `nohup node tools/PROBE.js PREFIX > /tmp/PROBE.out 2>&1 & echo $! > /tmp/PROBE.pid`
   - Poll with short calls only — and **every poll command must be different from the previous one. NEVER repeat an identical command payload.** The Cline CLI has a loop guard: 5 consecutive identical `run_commands` calls make it stop the whole run itself (observed verbatim in run 48971241333: five identical `sleep 19; tail -4 …` polls of a still-running probe, then the CLI errored “Detected 5 consecutive identical calls … stopping to avoid a loop” and aborted the run at 24 minutes — the probe was healthy, the polling wording was the bug). Therefore: increment a POLL counter on every poll AND rotate the command shape (sleep length, tail count, status check). Cycle templates like these (substitute your probe's `/tmp/NAME.out` / `/tmp/NAME.pid`; the counter must keep increasing even when you cycle back to an earlier shape):
     1. `sleep 11; echo POLL1 $(date +%T); tail -3 /tmp/NAME.out; kill -0 $(cat /tmp/NAME.pid) 2>/dev/null && echo RUNNING || echo DONE`
     2. `sleep 17; echo POLL2 $(date +%T); tail -6 /tmp/NAME.out; ps -p $(cat /tmp/NAME.pid) -o pid=,etime= 2>/dev/null || echo DONE`
     3. `sleep 13; echo POLL3 $(date +%T); wc -l /tmp/NAME.out; tail -4 /tmp/NAME.out; kill -0 $(cat /tmp/NAME.pid) 2>/dev/null && echo RUNNING || echo DONE`
     4. `sleep 19; echo POLL4 $(date +%T); grep -c SHOT /tmp/NAME.out; tail -5 /tmp/NAME.out; kill -0 $(cat /tmp/NAME.pid) 2>/dev/null && echo RUNNING || echo DONE`
     5. `sleep 15; echo POLL5 $(date +%T); tail -8 /tmp/NAME.out; grep -E 'RESULT|PASS|FAIL' /tmp/NAME.out | tail -3; kill -0 $(cat /tmp/NAME.pid) 2>/dev/null && echo RUNNING || echo DONE`
     6. `sleep 18; echo POLL6 $(date +%T); tail -2 /tmp/NAME.out; ls -l /tmp/NAME.out; kill -0 $(cat /tmp/NAME.pid) 2>/dev/null && echo RUNNING || echo DONE`
     Then POLL7 with shape 1 at a different sleep length, POLL8 with shape 2, etc. Never sleep more than ~20 seconds in one call. The same rule applies to every tool: never issue the exact same call payload twice in a row (vary `git status`/log flags, tail counts, grep patterns). Where possible, do useful non-poll work (a disjoint edit/read) between polls instead of pure polling loops — that also breaks consecutiveness.
   - **Never use pattern-matching process kills** (the pkill/killall family matched by name/pattern): your own Cline shell's command line contains the task text, so a name pattern can match and kill your own shell, which the workflow records as a self-abort and a red run. To stop a stray probe, kill **only** the exact PID saved in its pidfile (`kill $(cat /tmp/PROBE.pid)`) or an exact PID printed by a `ps` call you just ran. If a probe hangs >10 minutes, kill its pidfile PID, read the partial output, fix the probe, relaunch detached.
   - A failed or timed-out probe is never a reason to stop: fix in place and continue.
3. **Runtime pacing (aligned to the workflow ceilings: CLI timeout 18000s = 5h, job timeout 360m).** Record your start epoch in the first header you write in `game/CRITIC_LOG.md` and track elapsed time in every checkpoint.
   - **Floor:** at least 3 hours of real work before submitting. A clean checklist before 3h is not permission to stop — continue with the next priority part (Rule 4), critic rounds, or stretch polish. Extra time must produce improvements; idle waiting and re-running identical tests to burn clock are forbidden.
   - **Target submit window:** begin the wrap-up sequence (Rule 8) at 3h45m–4h15m elapsed; **hard deadline 4h30m elapsed** — at 4h30m start no new work and no new probes, go straight to wrap-up. Hitting the CLI timeout without a completed finish is an abort and a red run; the deadline overrides the floor and the checklist.
   - Suggested pacing: by ~60–90 min resume audit + boot gate (P0); by ~2h Part 3 cruiser depth; by ~3h Parts 2/4/5 core; beyond 3h critic rounds, verification gates, stretch.
   - Sole early-wrap exception: repeated hard OpenRouter 429 rate-limit errors. Then commit a bootable checkpoint, write handoff notes in `CRITIC_LOG.md` (exactly what remains), and still finish with a completed wrap-up submit per Rule 8 — a clean completed finish with honestly-marked partial items, never an abort.
4. **Priority order if behind pace — finish in this order, time-box each part:** P0 resume audit of the landed partial work (see Resume Note) + verified-boot gate → P1 Part 3 cruiser depth + its probe → P2 Part 4 baseline-vs-after FOV metrics + engagement fixes → P3 Part 2 visual polish completion → P4 Part 5 archetypes/powerup cadence core. Stretch items may be left honestly PARTIAL in `CRITIC_LOG.md`; **PARTIAL + completed in-window submit is success, abort is failure.** Never weaken an assertion to force a green check; if a check must change, say why and keep an equivalent-strength replacement.
5. **Checkpoint commits:** commit after every part/round and at least hourly, each leaving the game bootable, with elapsed time noted in the commit message or log header. Never leave long stretches of uncommitted work.
6. **Verified-boot gate before submitting (release-blocking):** serve `game/`, load in headless Chrome (detached + poll per Rule 2), click LAUNCH, show title → countdown → combat, zero uncaught exceptions, save screenshots.
7. **Output/context discipline:** keep every tool output short (tails, ranges, filtered greps; roughly <100 lines). Never dump whole logs, whole large files, or the whole `CRITIC_LOG.md` repeatedly — read ranges, grep with limits. Context exhaustion also kills runs.
8. **Wrap-up sequence — the only permitted exit, in this order, no new features:** (a) poll any running probe to completion or kill it by pidfile; (b) verified-boot gate; (c) write the final `CRITIC_LOG.md` summary (elapsed time, per-part PASS/PARTIAL with evidence, baseline-vs-after metrics for Parts 3–5, list of checkpoint commits); (d) final checkpoint commit; (e) only then submit your final completed summary. That completed submit, inside the Rule 3 window, is what makes the run green.

## Objective
1. Complete the unfinished Round 3 visual verification tiers (`C1/C3/C4`) and finalize the `phdiag` convergence fix entry in `CRITIC_LOG.md`.
2. Execute a focused 3D graphics polish pass on `Ringrunner` (thruster plumes, ship hull weathering, nebula skybox, and selective bloom) while keeping all Round 3 gameplay, flight physics, wave progression, and HUD elements intact.
3. Make the Wave 3 wormhole battlecruiser a properly in-depth boss kill — multi-phase, subsystem-gated, telegraphed — instead of something that melts.
4. Fix the "stuck in a corner / 60% of my time hunting for enemies to get them into my field of view" feeling: an active wave must keep the fight in front of the player, with fast, readable re-engagement.
5. Kill the repetitiveness: distinct enemy archetypes and behaviors, wave compositions that vary in kind (not just count), and powerups the player actually encounters in normal play.

## Operator feedback driving Parts 3–5 (verbatim)
- "the battle cruiser is too easily killed make it more in depth to kill it"
- "I still get that feeling of being stuck in a corner when I fly into a certain area or angle or something the red arrows do help me find enemies faster but still spend 60% of my time trying to fight to get them onto my screen in field of view not fun"
- "it's repetitive the same thing just more of them but same enemies same behaviors no powerups like I asked for"

Treat all three as defects to reproduce, measure, fix, and verify — not as flavor text. Log baseline-vs-after evidence for each in `CRITIC_LOG.md`.

## Resume Note — runs 48942065485 + 48971241333 partial work is already on this branch: audit it, do not restart from scratch
Run 48971241333 aborted itself at ~24 minutes when five identical poll commands tripped the CLI loop guard (Section 0 Rule 2 now forbids identical polls — obey the rotating templates), but the workflow's always-push step landed its work as commit `7c5d3d7` (now merged into `main`), on top of run 48942065485's `f750217` (vendored bloom, cruiser/probe scaffolding). Your Section 0 clock starts fresh on this run.
- **What run 48971241333 landed (verify, keep what works):** `CRITIC_LOG.md` Round 4 header + audit entry (its “Elapsed ~35 min” line overstates the 24-min run — correct it from timestamps); cruiser-probe improved `r4audit1` 7/10 → `r4fix4` **9/10 PASS, 0 exceptions** (fixes claimed: Wave-3 soft-lock bypass, seeded single-field nebula, fresnel shield, wound plume, labeled powerups, pity timer, camera look-ahead trig fix); baseline-after probe `r4after1` completed; `r4after2` was killed mid-probe by the loop guard at shot 06 (rerun only if you need a second after-sample).
- **Measurements already taken — reuse, compare like-for-like:** baseline `shots/r4base1`: pctOnScreen 47.4%, longestNoTarget 17.3s, firstEngagement 3.8s, archetypes [fighter] only. After `shots/r4after1`: pctOnScreen **32.1% (worse)**, longestNoTarget **48s**, firstEngagement 6.4s, firstKill 7.5s, kills 11 reaching Wave 3, archetypes [fighter, interceptor], `powerupStats` hook now exists but its spawn/pickup counters were empty in that organic run (all 9 types merely active at end) — while cruiser-probe `r4fix4` counted pickups shield/overcharge/aegis 1× each. Part 4's target is therefore **not met yet**; the after numbers are the problem to fix, not a pass to claim.
- **Audit first (P0):** verified-boot gate + cruiser/baseline probes (detached, rotating polls). Still owed/unverified: Part 1 final `C1/C3/C4` + `phdiag` CRITIC_LOG entry; Part 2 visual tiers judged complete (thruster/hull/nebula/bloom stills vs the checklist, not just code presence); Part 4 engagement fixes until after-metrics actually improve; Part 5 archetypes beyond fighter/interceptor in *organic* play (gunship/lancer/elite/drone exist as probe stills/spawns — prove them in waves) and powerup cadence in organic play (spawn/pickup counts per minute, by type).
- Finish the remaining parts in the Section 0 priority order. Do not delete landed probe tools or stills; extend them.

## Strict Guardrails
- Follow all rules in `CONTROL_RULES.md`. Screen-space Euler signs remain FROZEN; no flight-model sign changes.
- **DO NOT** alter, reposition, or redesign the 2D HUD overlay (gauges, layout, radar, bars). Functional tuning of the existing off-screen indicator behavior (Part 4) and world-space boss markers (Part 3) are allowed; a HUD redesign is not.
- **DO NOT** break existing enemy ships, weapons/missiles, auto-leveling, bolt convergence (the `phdiag` min(700, in-cone dist) fix must be retained), wave progression (5 waves, Wave 3 cruiser gate), or the Wave 3 wormhole/battlecruiser's existence and ref-matched look. Part 3 deepens the cruiser fight; it does not remove or replace the cruiser.
- Preserve the established balance identity: phaser crosshair-true with no magnetism/leading, dodgeable missiles (turn cap ~2.6 rad/s), enemy lead-aim.
- New content must be r128-safe, no build step, pooled/no per-frame allocation, and the cruiser stays <150 meshes.
- Verify the build runs cleanly in a headless browser with zero console errors, update `CRITIC_LOG.md`, and capture verification screenshots in `shots/`.

---

## Part 1: Finish Round 3 Verification (`C1/C3/C4`) & `CRITIC_LOG.md`
- Inspect the current `CRITIC_LOG.md` and `TASK.md` from Round 3 (`cline/combat-gauntlet`, now merged to `main` at `7c5d3d7`, including runs 48942065485 + 48971241333 landed partial work — see Resume Note).
- Complete the remaining Round 3 visual tier checks (`C1`, `C3`, `C4`) and verify the `phdiag` bolt-convergence fix in headless browser runs.
- Write the final Round 3 critic summary in `CRITIC_LOG.md`. R1/R2 logged Fun 5.5/10 → 6.5/10; Part 2–5 work must be critiqued to the same standard, including the three operator complaints above.

---

## Part 2: Visual Polish Pass — Thruster Plumes, Ship Hull, Nebula & Bloom

### 1. Volumetric Thruster Plumes & Spark Streaks
Replace solid, sharp-edged blue thruster ribbons with organic, feathered volumetric exhaust:
- **Custom GLSL Thruster Shader:**
  - Use multi-layered tapered cones/ribbons extending from both rear engine nozzles with `THREE.AdditiveBlending` and `depthWrite: false`.
  - Write a fragment shader combining animated vertical FBM/Simplex noise turbulence, a white-hot core near the nozzle transitioning to vibrant cyan-blue mid-plume, and **smooth radial + longitudinal alpha falloff** so the edges and tail dissolve seamlessly into space (zero hard polygonal edges or solid blue bars).
  - Scale plume length and brightness dynamically with player throttle/boost (`THR` / `BOOST`).
- **Exhaust Spark Particles:**
  - Add a `THREE.Points` particle emitter spawning fast-moving, stretched glowing embers (warm white-orange and cyan) trailing backward from both nozzles.

### 2. Player Starfighter Hull Weathering, Panel Seams & Gull-Wing Proportions
Upgrade the player ship's surface detail so it reads as weathered aerospace hardware rather than smooth untextured polygons:
- **Procedural Hull Textures (`<canvas>` 1024×1024):**
  - Generate a high-detail procedural hull texture set (`map`, `bumpMap`, and `roughnessMap`) featuring dark etched panel seams, subtle hull plating variation, micro-scratches, and rivet lines.
  - Apply `MeshStandardMaterial` (`metalness: 0.72`, `roughness: 0.36`, `bumpScale: 0.03`) to the primary white/light-gray armor plates so directional sunlight catches the panel edges.
- **Silhouette & Contrast Refinements:**
  - Emphasize the wide **swept gull-wing silhouette** with distinct upward-angled wingtips and crisp red navigation accents.
  - Deepen the contrast on the recessed dark gunmetal mechanical spine, dorsal intakes, and turbine nozzle interiors so the bright white armor plating pops against dark machinery.

### 3. Layered Teal & Amber Nebula Skybox
Ensure deep-space atmosphere matches the concept art:
- **Procedural Nebula Sky Sphere:**
  - Render a large inverted sky sphere (`THREE.BackSide`, `depthWrite: false`) using a custom GLSL FBM nebula shader blending **deep teal/cyan cosmic dust clouds** with **warm amber/gold illuminated nebula clouds** radiating from the top-left directional light source.
- **Multi-Scale Starfield & Sun Glow:**
  - Layer crisp stars of varying sizes, brightness, and subtle cool-white/warm-amber tints over the nebula, plus a soft radial sun corona/lens flare in the top-left sky matching the scene's key light direction.

### 4. Selective Post-Processing Bloom (`UnrealBloomPass`)
Add subtle cinematic light bleed without washing out the ship or HUD:
- Wire `EffectComposer` + `RenderPass` + `UnrealBloomPass` (with `OutputPass` / proper color space handling).
- Tune bloom parameters conservatively (`threshold: 0.85`, `strength: 0.55`, `radius: 0.45`) so **only** high-intensity emissives (white-hot thruster cores, weapon/missile effects, and the sunlit rim of the gas giant) produce a soft halo while preserving crisp hull panel details.

---

## Part 3: Battlecruiser Depth — a Real Boss Kill, Not a Melt

The cruiser must become an in-depth, multi-phase fight. This is mechanical depth, not a raw HP sponge. Keep the ref-matched silhouette, wormhole emergence, zones, and Wave 3 → Wave 4 progression.

### 1. Layered defenses (gated subsystems, in order)
- **Deflector shield shell first:** cruiser is shield-protected on emergence. Shielded hits spark/flash and deal no hull damage (clear "SHIELDED" feedback). Shield HP is probe-readable (`__RR` hooks) and regenerates slowly **only while its shield generators are alive**.
- **Subsystem zones gate the kill sequence**, e.g.: shield generators → weapon turrets/broadside batteries (killing them measurably reduces cruiser fire) → hangar bay (killing it stops escort launches) → engines → exposed reactor/core as the only hull-kill target. Enforce the order with telegraphs: locked zones immune + visibly shielded, the currently-exposed weak point glows/pulses.
- **Phases at hull thresholds** (e.g. 75% / 50% / 25%): behavior changes per phase — repositioning/broadside turns presenting different zones, escort waves, repair activity, movement/fire patterns escalate. Damage states escalate visually (smoke, fires, secondary explosions, list/roll).

### 2. Pressure and counterplay
- Escort fighters and/or repair drones that the player must peel off (repair drones targetable; if ignored, shield/generator repair undoes progress — no unwinnable soft-locks).
- Cruiser firepower must be dodgeable and readable (existing bolt/missile dodgeability identity preserved); the fight is won by working the subsystem sequence, not by tanking.
- No soft-lock: player death/restart resets Wave 3 cleanly; cruiser death still completes the wave and advances to Wave 4; debug/probe damage paths keep working.

### 3. Balance proof (report numbers, before/after)
- Extend `tools/round3-probe.js` (or add `tools/cruiser-probe.js`): scripted deterministic damage reporting **shots/time per phase and total time-to-kill** with normal weapons, before vs after. Target a several-fold increase in engaged time-to-kill driven by phases/gating — if the only change is a bigger HP pool, it fails this part.
- Organic-play kill must be feasible by a real player without debug damage or exploits. Capture stills per phase (shielded, generators down, broadside phase, core exposed, death) in `shots/`.

---

## Part 4: Kill the "Stuck Hunting for FOV" Feeling

Operator symptom: at certain areas/angles the player feels cornered; red arrows help locate enemies, but most playtime is spent maneuvering just to get hostiles onto the screen. Diagnose first, then fix all three suspected contributors: (a) nothing to shoot at in the front view, (b) turns are hard to reverse, (c) boundary/geometry traps.

### 1. Measure the baseline (before changing anything)
- Instrument an organic-play probe run (real keys, no teleports): % of combat time with ≥1 hostile on-screen, longest continuous no-on-screen-hostile stretch, time-to-first-engagement and time-to-first-hit, and any play-boundary encounters. Log the baseline in `CRITIC_LOG.md`.

### 2. Engagement director — keep the fight in front of the player
- While a wave is active, guarantee action in view: spawn/reposition replacements in the **front hemisphere / front-quarter** (strengthen the existing A3 repin logic), and rubber-band/re-engage any hostile that drifts far behind the player back into the front-quarter (telegraphed by the existing arrows, not a silent teleport onto the player's nose).
- Enemy attack passes must end in a **front-quarter re-approach** (break-off → turn back in), never endless orbiting behind the player outside FOV. Limit simultaneous off-screen hostiles; stagger attackers so there is rarely a moment with zero engageable targets in view.
- Tune (do not redesign) the edge arrows: nearest/pulsing emphasis for the closest off-screen hostile must make the correct turn obvious within ~1 s, including behind-left/right disambiguation.

### 3. Turn-to-target feel
- Add camera look-ahead into turns: chase camera offsets/rotates slightly toward current yaw/pitch input (and/or lateral velocity) so the direction of travel reveals the target you are turning toward; preserve screen-space law and control-regression PASS.
- Reversal must be satisfying, not a fight: F-flip and brake entries make a 180° reversal fast and readable; auto-level must never trap the heading (verify steep-pitch / near-pole recovery: climb steeply, loop, and confirm up/horizon readability recovers — the "certain angle" corner feeling may be polar, boundary, or both; cover both and say which it was).
- Verify the first-10-seconds hook: first hostile engaged on-screen and hittable quickly after countdown (preserve Round 3 time-to-first-hit target), every run, headless and organic.

### 4. No invisible corners
- Audit play-area bounds and any large geometry: remove invisible-wall corner traps. Approaching the boundary must produce an early, readable warning and gentle turn-back guidance well before the edge — never a dead-end pocket or a sudden stop facing a wall.
- After fixes, re-run the measurement probe: report on-screen-time %, longest no-target stretch, and boundary behavior. Target: a clear majority of combat time with a hostile on-screen and no multi-second dead hunting stretches during an active wave. Report honest numbers even if the target is missed, with the critic's fun-score impact stated.

---

## Part 5: Variety — Enemies, Behaviors, Waves, and Powerups You Actually Get

Operator symptom: "repetitive — same thing just more of them, same enemies, same behaviors, no powerups." Nine powerup types exist in code after Round 3, yet the operator never encountered them in normal play. Find out why and fix the experience, not just the code listing.

### 1. Powerups: audit, then guarantee a visible cadence
- **Audit first:** instrument an organic run counting powerup spawns by type, pickups by type, and despawns unclaimed. Log drop chance, spawn sources (kills/rocks), pickup radius, visible lifetime, and size/rendering. State the root cause of "never saw one" in `CRITIC_LOG.md`.
- **Guaranteed encounters:** early game must showcase pickups (e.g. first kills drop visibly), drops continue at a reported cadence from kills and rocks so a pickup is available in normal play most of the time, and **all 9 types** (shield, missiles, rapid-fire, boost, overcharge, aegis, salvo, repair, magnet) are obtainable in an ordinary run — cycle/guarantee types instead of pure RNG starvation. Elite kills (Part 5.2) drop guaranteed powerups.
- **Readable pickups:** large spinning labeled pickups (distinct color/shape per type, existing palette), generous pickup radius, pickup banner + sound + HUD timer readout on collection, every pickup effect probe-verified (not just spawned). Title screen continues to list powerups.

### 2. Enemy archetypes with distinct behaviors (at least 3 new)
Add archetypes that demand different responses — distinct silhouette/colorway, weapons, tells, and `__RR`-probeable type/behavior state:
- **Interceptor/darter:** fast, fragile; makes high-speed strafe passes and re-approaches from the front-quarter.
- **Heavy gunship:** slow, tanky; burst cannon and/or missile volleys, holds standoff range, punishes close hovering.
- **Lancer/missile boat (pick one, implement well):** e.g. keeps distance and fires a telegraphed charged lance or long-range missiles that must be baited/dodged.
- Plus per-instance/wave variation on existing chasers: wing pairs/formations, staggered attack passes, varied aggression/jink/lead per wave, and **elite variants** (tougher, distinct color, guaranteed powerup drop).

### 3. Wave director: vary kind, not just count
- Compose waves thematically (e.g. W1 intro chasers + first interceptor + guaranteed powerup; W2 mixed interceptors/heavies; W3 cruiser + escorts per Part 3; W4 mixed elites + new archetypes; W5 combined finale), keeping 5-wave progression and the Wave 3 cruiser gate intact.
- No wave may be passed by the existing probe wave-loop only via debug-kill shortcuts without exercising the new compositions at least once in organic/probe runs (`shots/` stills per archetype + powerup pickup stills required).

### 4. Anti-repetition verification
- Organic/gauntlet probe logs must list, per run: archetypes encountered, behaviors observed (passes, re-approaches, formation), and powerups picked up by type. The critic pass must explicitly judge "would a player call this repetitive after 10 minutes?" and score it.

---

## Verification & Gauntlet Checklist
Before finishing, run the game in a headless browser, capture screenshots in `shots/`, and verify every item:
1. [ ] **Round 3 Complete:** `C1/C3/C4` visual checks and `phdiag` convergence verification are finished and logged in `CRITIC_LOG.md`.
2. [ ] **No Solid Blue Bars:** Thruster exhaust has soft, feathered, turbulent edges and trailing sparks rather than hard-edged translucent polygons.
3. [ ] **Hull Detail Visible:** Ship wings and fuselage clearly show etched panel seams, metallic specular highlights, and upward-angled gull-wing tips with red accents.
4. [ ] **Rich Space Backdrop:** Background displays layered teal and warm amber nebula clouds instead of empty black space.
5. [ ] **Balanced Bloom & Intact HUD:** Thruster cores and weapon/engine glows bloom softly without blowing out the ship's white armor, and all HUD gauges remain sharp and legible.
6. [ ] **Cruiser Depth:** Probe reports shots/time per phase and total time-to-kill (before/after) showing a multi-phase, subsystem-gated fight — not an HP sponge; shielded/weak-point feedback readable; per-phase stills captured; Wave 3 → 4 progression intact with 0 exceptions.
7. [ ] **FOV Hunting Fixed:** Baseline vs after metrics logged (% combat time with a hostile on-screen, longest no-target stretch, time-to-first-hit); behind-target and boundary cases probed; no invisible corner traps; steep-angle recovery verified.
8. [ ] **Variety You Can See:** Organic/probe run logs enumerate archetypes encountered and powerups picked up by type (all 9 types obtainable in normal play, guaranteed early drop); audit root-cause for the earlier "no powerups" report stated in `CRITIC_LOG.md`; archetype and pickup stills captured.
9. [ ] **No Regressions:** Existing suites still pass — control-regression (screen-space law, 21/21), combat, organic, pixel, polish, round3 probes — with **zero console errors/exceptions** in every run, and the boot flow title → LAUNCH → countdown → combat verified clean.
10. [ ] **Execution & Pacing (Section 0):** Every probe/suite/server was launched detached and polled by pidfile with **rotating, never-identical poll commands** (zero foreground long commands, zero pattern-matching kills, zero identical consecutive tool calls); checkpoint commits at least hourly leaving a bootable tree; elapsed runtime ≥3h with the completed final submit inside the 3h45m–4h30m window; unfinished stretch items, if any, are honestly marked PARTIAL in `CRITIC_LOG.md` — the run finishes completed, never aborted.
