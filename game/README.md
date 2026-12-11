# RINGRUNNER — Kepler Drift

A 3D space-fighter ring-runner built to match a concept-art still: rear-view twin-engine
fighter with glowing blue engines and exhaust trails, a banded ringed gas giant, nebula sky,
glowing cyan checkpoint rings, circular HUD radar (top-left), SHIELD/BOOST bars
(bottom-center), center crosshair.

**100% procedural** — every texture, mesh and sound is generated at runtime from code.
No external assets, no build step, no installs (Three.js r128 is vendored).

## Play

```
node serve.js 8093
# then open http://127.0.0.1:8093/
```

Or double-click `index.html` — it also works from `file://`, except the
optional hero backdrop (`assets/concept.png`, guarded) which needs http.

## Controls

| Action | Keys |
|---|---|
| Yaw | ← → or A / D |
| Pitch | ↑ ↓ or W / S |
| Boost | Shift or Space |
| Brake | Ctrl or C |
| Pause | P or Esc |
| Restart | R |
| Mute | M |

Touch: drag anywhere to steer, hold BOOST / BRAKE buttons.

## The gauntlet loop

This build was produced with a **gauntlet loop** (evidence-based, per round):
Scaffold → Playable → Harsh Critique → Fix Sprint → Re-verify. A round only
passes with screenshots, a clean console, and verified inputs — see
`CRITIC_LOG.md`.

## Layout

- `index.html` — shell + HUD DOM + screens
- `css/style.css` — HUD chrome
- `js/textures.js` — procedural canvas textures (planet, rings, nebula, rock, hull) + asteroid displacement
- `js/audio.js` — synthesized WebAudio engine + SFX
- `js/ship.js` — fighter model, ribbon trails, particle explosion
- `js/world.js` — sky, stars, planet, 12-ring course, asteroids, pickups, sun
- `js/hud.js` — radar, bars, flashes, warnings, ring marker
- `js/game.js` — flight model, chase cam, collisions, laps/scoring, states, input
- `vendor/three.min.js` — Three.js r128 (vendored)
- `serve.js` — zero-dependency static server

Debug handle: `window.__RR` (state, course, teleport, input injection) — used by the gauntlet critic.
