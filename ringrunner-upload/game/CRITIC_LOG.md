# RINGRUNNER — Gauntlet Log

Evidence-based loop: **Scaffold → Playable → Harsh Critique → Fix Sprint → Re-verify.**
A round passes only on evidence: screenshots, clean console, verified inputs.
Driver: `tools/gauntlet-shot*.js` (headless Chrome via CDP, probes `window.__RR`).

## Round 1 — v1 build + first evidence run (shots/, shots/gauntlet.log)

Verified working: state machine (title→countdown→race), boost (62→212 u/s),
ring pass advances nextRing + combo/score, pause/resume, HUD radar/bars/timer.

Defects found (screenshots + console):
- **P0 Ship flew backwards** — lathe `rotateX(-π/2)` flipped fuselage in ship.js.
- **P0 Audio crash** — `Cannot create property '_wind' on boolean 'true'` (audio.js:40) every launch.
- **P0 Pitch inverted** — ArrowUp mathematically dived (Euler audit of updateFlight).
- **P0 Trai
...[truncated 2112 chars]

## Round 2 — critic review + fix sprint (shots4/, shots5/)

Critic (run_00004) verdicts: launch-countdown **PASS**, race-steer-boost **PASS**,
ring-pass **PASS**, load-title/pause-flow **BLOCKED** (evidence gaps),
mobile-viewport **FAIL**. Remaining P0s fixed in the sprint:
- Planet 33°→**14°** off-axis (1210,760,1650), r 520→680, ring bands rescaled.
- Engine white orbs: halo scale 0.95+0.45·thrust, opacity 0.38+0.30·thrust, disc 0x59c8ff.
- Salmon wings: dedicated pale `wingMat` (no map) + orange hull bands deleted.
- Death/finish panels delayed 1.4s/1.2s; finish speed decays exp(-1.2dt).
- Mobile: coarse-pointer block (speedBox hidden, 104px buttons at bottom:150),
  touch help swap, dynamic `detectTouch()` re-evaluated in showScreen.
P1/P2 also applied: crossed vertical trail ribbon + <20u camera fade, tail fins
shrunk, camBack 21→14.5 (ship much larger in frame), ring glow tube 3.4→1.9 +
shaded segments, star cross arms deleted, pause restores COUNT vs RACE,
FOV boost 78 (double-count removed), radar range 3000 + planet blip 8px,
seam cloud partners share radius/alpha/offset, audio resume guard,
onRingMissed no longer counts cleared, asteroid collision R·1.45,
start offset 55→140u.

## Round 3 — verification (shots5/gauntlet5.log)

Title planetAngDeg **14** ✓ · pause-from-count resume→COUNT ✓ · camOff 15.0
cruise+boost ✓ · ring pass ✓ · death panel hidden@0.4s→shown@2.1s ✓ ·
finish panel delayed ✓ · mobile touch UI/buttons/speedBox ✓.
One miss: `touchHelpVisible:false` (inline style beat the media query) →
base `.touchHelp{display:none}` rule + inline style removed.

## Round 4 — final verification (shots6/gauntlet6.log)

TITLE planet 14° · PAUSE_COUNT from:1 → RESUME s:1 · PAUSE_RACE from:2 →
RESUME s:2 · BOOST sp 212 camOff 15 · AFTER_RING nr:6 score:400 ·
DEATH_EARLY hidden → DEATH_LATE shown · FINISH shown grade A ·
MOBILE_TITLE touchHelpVisible:true kbdHelpVisible:false speedBox:none ·
MOBILE_RACE touchVisible:true (boost 104px y590, bars y786 clear) ·
console: **zero exceptions** (16 benign headless audio warnings).
Pixel check (shots5 race center): bright hull 9.8%→**16.9%**, engine glow
1.2%→**4.1%** vs Round 1 framing.

**Gauntlet verdict: PASS** on all six checklist items with evidence.
Known cosmetic leftovers (non-blocking): hull texture still washes at distance,
planet rings are MeshBasic (unlit), finish-decay probe ran at speed 0 in R3/R4
(decay verified in code; panel delay directly observed in R3).

## Round 5 � controls direction fix (shots-ctl/, shots-ctl2/, shots-ctl3/)

User report: left/right and up/down feel inverted. Real-key CDP probe (tools/controls-probe.js):
ArrowLeft veered RIGHT (+972) � yaw genuinely inverted; bank roll also flipped.
Pitch heading was correct (ArrowUp fy rose); negating pitch too (ctl2) made Up dive,
so pitch reverted. Final: Euler Y negated in updateFlight + bank sign flipped.
ctl3 verdicts: LEFT veer -230 / RIGHT +264 / UP fy 0.843 climb / DOWN fy -0.301 dive.
Touch drag flows through the same input path, so it inherits the fix.
Zero exceptions.

## Round 6 � direction fix v2 (shots-ctl4/)

User re-reported both axes inverted after Round 5. Root cause of the confusion: Round 5
misread the probe veer sign (veer = left-vector dot new forward; positive = LEFT).
v2 flips BOTH commanded rotations at the source (Euler Y back to +, Euler X negated)
and banks INTO the turn (+yaw roll, measured ux +0.659 on Left in ctl3 vs -0.551 out).
ctl4 verdicts: LEFT veer +535 (left), RIGHT -151 (right), UP fy -0.35 (nose down,
stick-forward style per user report), DOWN fy +0.917 (nose up). Zero exceptions.
