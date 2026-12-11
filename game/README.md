# RINGRUNNER — Kepler Combat

A cinematic 3D space-combat game (transformed from the Round-7 ring racer):
rear-view twin-engine fighter with glowing blue engines and exhaust trails,
a banded ringed gas giant, nebula sky, hostile waves around the asteroid
field, circular HUD radar (top-left), HULL/SHIELD/BOOST bars (bottom-center),
throttle arc (bottom-left), center crosshair. Enemies use the SAME
procedural ship builder as the player, in hostile rust-red paint.

**100% procedural** — every texture, mesh and sound is generated at runtime from code.
No external assets, no build step, no installs (Three.js r128 is vendored).

## Play

```
node serve.js 8093
# then open http://127.0.0.1:8093/
```

Works from `file://` too (classic scripts); http recommended.

## Controls (authoritative — see CONTROL_RULES.md)

| Action | Keys |
|---|---|
| Yaw (screen-left / screen-right) | ArrowLeft / ArrowRight |
| Pitch (nose up / nose down) | ArrowUp / ArrowDown |
| Twin phasers (hold) | S |
| Homing missile (hold to reload-fire) | D |
| Boost x1.6 (temporary) | Space or Shift |
| Throttle up/down (hold; flips on release, loops at ends) | Ctrl |
| Flip turn (brake + 180°, cooldown 2.5s) | F |
| Pause | P or Esc |
| Restart | R |
| Mute | M |

Touch: drag anywhere to steer; PHASER / MISSILE / BOOST / THROTTLE / FLIP buttons.

**Settings — invert controls:** the title screen (and pause) has two
independent toggles, **Invert Left/Right** and **Invert Up/Down** (both OFF
by default, saved in `localStorage`). They layer on top of the proven
screen-space signs — see `CONTROL_RULES.md`. Aiming is crosshair-true:
phasers converge near the crosshair (no magnetism), missiles are dodgeable
(cap turn rate), and asteroids are destructible (phaser chip / missile
smash, debris + bonus).

Throttle: persistent 28-212 u/s (starts 62). Holding Ctrl ramps at 85 u/s
in the stored direction; releasing flips the stored direction. Space
boost is temporary (x1.6, max 339.2) and never alters the stored throttle.

Objectives: survive 5 waves. Wave sizes 3/3/4/4/5, max 3-4 active.
Powerups (shield, missile pack, rapid-fire, boost energy) respawn near you.

Regression proof: `node ../tools/control-regression.js` (real CDP keys,
screen-space assertions, screenshots in `../shots/`). See `CRITIC_LOG.md`.

## The gauntlet loop

Build -> Playtest -> Harsh Critique -> Fix Sprint -> Re-verify, per round,
recorded in `CRITIC_LOG.md` with screenshots and probe logs.

## Layout

- `index.html` — shell + HUD DOM + screens
- `css/style.css` — HUD chrome
- `js/textures.js` — procedural canvas textures (planet, nebula, rock, hulls)
- `js/audio.js` — synthesized WebAudio engine + combat SFX
- `js/ship.js` — fighter model (player + hostile paint), trails, explosions
- `js/world.js` — sky, stars, planet, asteroids, sun (rings removed)
- `js/hud.js` — radar, bars, throttle arc, weapons, target brackets
- `js/game.js` — flight/throttle, combat, waves, powerups, states, input
- `vendor/three.min.js` — Three.js r128 (vendored)
- `serve.js` — zero-dependency static server

Debug handle: `window.__RR` (state, combat probes, input injection).
