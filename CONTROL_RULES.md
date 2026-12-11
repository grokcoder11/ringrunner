# PERMANENT CONTROL LAW — READ BEFORE EVERY FLIGHT/CAMERA CHANGE

This rule exists because the controls were repeatedly reported inverted after
tests that measured world axes instead of what the player sees.

## Required player-facing behavior (non-inverted, arcade/screen-space)

- ArrowLeft: nose/heading turns toward SCREEN-LEFT; velocity veers screen-left;
  ship banks INTO the left turn (top of ship tilts left, left side drops).
- ArrowRight: nose/heading turns toward SCREEN-RIGHT; velocity veers screen-right;
  ship banks INTO the right turn (top tilts right, right side drops).
- ArrowUp: nose pitches UP on screen and the ship climbs.
- ArrowDown: nose pitches DOWN on screen and the ship dives.
- Touch drag follows the same screen-space directions.

## Invert toggles (polish round 2 — the signs above NEVER change again)

Players who prefer the opposite convention now have two independent
**SETTINGS** toggles (title screen + pause), applied in
`refreshKeyboardInput()` / touch handling in `game/js/game.js`:

- **Invert Left/Right** (OFF by default) — negates `input.yaw` after keys.
- **Invert Up/Down** (OFF by default) — negates `input.pitch` after keys.
- Persisted in `localStorage` (`rrInvertYaw` / `rrInvertPitch`); touch drag
  respects the same toggles.

The Euler signs in `updateFlight` are the proven screen-space signs and
must NOT be flipped again. If a control feels inverted, the fix is the
user's toggle — not a code sign change. With toggles OFF, the original
assertions below pass unchanged; with a toggle ON, that axis deliberately
reverses (verified by `tools/polish-probe.js`, 4 combinations).

## Verification rule (mandatory)

- Never claim a direction fix from Euler signs or world X/Y/Z signs alone.
- Project the ship forward/velocity onto the CAMERA's screen-right and
  screen-up axes (from the camera basis at the current heading).
- Use REAL keyboard/CDP key events from a neutral heading. Record before/after
  screen-space yaw and pitch deltas plus bank/visual nose direction.
- Required assertions:
  - Left decreases screen yaw; Right increases it.
  - Up increases screen pitch; Down decreases it.
  - Banking rolls into, never away from, the turn.
- Keep a regression script (for example `tools/control-regression.js`) and
  screenshots. Re-run it after every flight, camera, ship-basis, or input
  refactor. If the camera convention changes, re-derive signs from the
  screen-space test — do not copy an old sign blindly.

## Why this keeps happening

At spawn the ship may fly toward world +Z, where world +X can appear screen-left.
A mathematically "correct" local rotation can therefore look inverted to the
player. The player's screen is the ground truth.
