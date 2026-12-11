# Long-horizon mission: transform Ringrunner into cinematic space combat

Start from the current Round-7 game in `game/` on this branch. Do not discard
the project or start over. Preserve the procedural Three.js/browser approach.
Read `CONTROL_RULES.md` before touching flight, camera, or input code.

## Non-negotiable controls law

Implement and prove the screen-space, non-inverted arcade controls in
`CONTROL_RULES.md`. ArrowLeft must turn/bank screen-left, ArrowRight
screen-right, ArrowUp must pitch the nose up/climb, and ArrowDown must pitch
the nose down/dive. Verify with real CDP/key events projected onto camera
screen-right/screen-up axes, not world-axis or Euler-sign reasoning alone.
Add/maintain `tools/control-regression.js` and screenshots as permanent
regression evidence. This is a release-blocking requirement.

## Required transformation

Turn the current ring-racing game into a Star Wars-inspired (generic,
no copyrighted assets/names/logos) cinematic space-combat game:

- REMOVE the cyan checkpoint-ring course, next-ring marker, lap progression,
  and ring-based win condition. The distant banded planet may remain scenery.
- Add enemy ships using the SAME procedural ship builder/model as the player,
  differentiated by hostile paint/material colors and markings. Do not build
  a separate external model.
- Add manageable combat waves around the planet/asteroid field: begin with
  about 3 active enemies and escalate gradually; never spawn an overwhelming
  swarm. Enemies should approach, orbit/strafe, evade, occasionally fire,]
  and explode satisfyingly.
- Add player weapons:
  - Hold S: twin phaser/laser bolts from the ship, converging toward the
    crosshair or locked target, with muzzle flashes, glow trails, impacts,
    hit sparks, sounds, and damage.
  - Press/hold D: homing missiles. Prefer lock-on to the enemy nearest the
    crosshair/front hemisphere; otherwise dumb-fire forward. Missiles need
    acceleration, exhaust/smoke, turning, proximity damage, explosions, ammo
    count, cooldown/reload, and HUD feedback.
- Add shields/hull damage, enemy health, hit markers, explosions/debris,
  score/kills, wave progress, and win/lose states.
- Add collectible powerups in limited, readable forms: shield repair,
  missile pack, rapid-fire phaser boost, and boost energy.
- Keep action exciting but readable: sparse telegraphed enemy fire,
  target brackets/lead indicators, damage feedback, and breathing room.

## Authoritative control scheme (resolve key conflicts this way)

Because S and D are weapons in this design, Arrow keys are the steering keys.
Do not silently keep S/D as pitch/yaw aliases that fight weapon firing.

- ArrowLeft / ArrowRight: yaw left/right (screen-space law above).
- ArrowUp / ArrowDown: pitch up/down (screen-space law above).
- S: phasers (hold for repeated fire).
- D: missiles (edge-triggered or held with cooldown; implement clearly).
- Space (and optionally Shift): temporary boost while held.
- Ctrl: one-button throttle control described below. Call `preventDefault()`
  for Control key events and use `ev.code`; ignore key-repeat for direction
  changes.
- P/Esc pause, R restart, M mute. Touch drag steers; provide touch buttons
  for phasers, missiles, boost, and throttle.
- Title/help/HUD text must match the implemented scheme exactly.

### Ctrl throttle behavior

- Maintain a persistent `throttleSpeed` separate from temporary boost.
- Range: minimum 28; maximum non-boost speed = 212 (the current boostMax).
- Start at 62 (the current cruise speed).
- Stored direction starts UP. While Ctrl is held, throttleSpeed moves in the
  stored direction at a smooth rate (about 85 units/sec). Releasing Ctrl
  retains both throttleSpeed and current speed target suffering no decay.
- On keyup, flip the stored direction for the next press. If an endpoint is
  reached while still holding, clamp briefly then reverse, so holding loops
  up/down through the range. Fresh presses must ignore OS key-repeat.
- Space boost is temporary: actual target speed = throttleSpeed * 1.6 while
  held and boost energy remains (maximum 339.2 at full throttle). Releasing
  Space returns to throttleSpeed; it does not alter the stored throttle.
- HUD must show throttle speed/percentage, direction, boost energy, and the
  temporary boosted state clearly.

## Visual target: jaw-dropping, 10x leap within procedural limits

Make the presentation as close as feasible to AAA cinematic space combat and
to the established reference concept: rear twin-engine fighter, glowing blue
engines/trails, banded ringed planet, nebula sky, radar top-left, shield/boost
bottom-center, center crosshair. Use only procedural assets generated in code;
no downloaded models, textures, fonts, audio, or image assets.

Prioritize:

- much richer hero/enemy ship materials, panel/greeble detail, canopy,
  engine glow, trails, battle lighting, and silhouettes;
- layered nebula/starfield, atmospheric planet, sun glow, asteroids, and
  distant procedural structures/debris;
- phaser glow, missile smoke/exhaust, explosions with shockwaves/debris/
  flashes, shield ripples, hit sparks, speed particles/lines, camera shake
  and subtle FOV changes;
- cinematic HUD: throttle arc/bar, hull/shield, boost, missile ammo,
  target brackets, radar contacts, wave/kills/score, warnings, hit markers;
- synthesized laser, missile, lock, explosion, pickup, engine, and warning
  audio.

Keep frame rate healthy in headless/integrated rendering. If the bundled
Three.js build lacks a postprocessing module, fake glow with sprites,
additive materials, particles, and lighting rather than downloading anything.

## Mandatory multi-agent gauntlet

Use separate Cline subagents/teams in distinct roles whenever the available
remote CLI supports them:

1. Builder/architect: implements systems and visuals.
2. Playtester: drives the real game with keyboard/CDP, captures screenshots,
   records probes and console output.
3. Harsh critic: does not initially edit code; independently inspects
   screenshots/logs and issues PASS/FAIL criticisms, especially for controls,
   visuals, combat readability, performance, and overwhelm.

Run at least three Build -> Playtest -> Harsh Critique -> Fix Sprint ->
Re-verify rounds, or continue until the harsh critic passes. If this CLI
build cannot spawn separate subagents, do not fake it: perform clearly
separated role passes with distinct scripts/logs and state that limitation
in the final handoff.

Evidence required:

- title, chase flight, phaser combat, missile lock/flight, explosion,
  powerup, damage, victory/defeat, and mobile screenshots where feasible;
- real-key tests for arrows, S phasers, D missiles, the complete Ctrl
  throttle sequence (up, release-holds, down, release-holds, endpoints),
  Space 1.6x boost, pause/restart;
- updated `window.__RR` probes for screen-space control deltas, throttle,
  throttle direction, actual speed, boost, weapons, ammo, lock target,
  enemies, missiles, health, wave, kills, and score;
- zero uncaught exceptions/console errors (document any benign headless
  audio warnings separately);
- updated `game/CRITIC_LOG.md` each round.

## Hard rules and deliverable

- Work autonomously and self-loop; do not ask the user questions.
- Preserve the current ship/world identity; remove racing rings as above.
- Do not touch `.github/` or `.devcontainer/` unless explicitly asked.
- Commit code, evidence, logs, screenshots, and critic updates on the branch
  supplied by the workflow.
- If OpenRouter rate limits or the time budget stop progress, commit a
  working checkpoint and add a concise handoff plus known limitations to
  `game/CRITIC_LOG.md` rather than leaving broken syntax.
- Final summary must state exactly what changed, every test result, visual
  evidence produced, multi-agent roles actually used, and known limitations.
