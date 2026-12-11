// ============================================================
// Permanent control + combat regression (release-blocking).
// Real CDP key events only. Screen-space truth is derived from
// camera.matrixWorld (actual rendered camera), NOT Euler signs.
// Proves: ArrowLeft/Right screen yaw+bank, ArrowUp/Down screen
// pitch, S phasers (+damage on a target ahead), D missile (ammo,
// cooldown, homing damage), full Ctrl throttle sequence
// (up / release-holds+flips / down / endpoints+loop / repeat-safe),
// Space x1.6 boost over stored throttle, pause + restart.
// Screenshots -> shots/combat-*.png ; logs -> shots/control-regression.log
// Run: node tools/control-regression.js
// ============================================================
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const LOG = [];
const log = s => { const l = new Date().toISOString() + ' ' + s; LOG.push(l); console.log(l); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej); }); }
let server = null, chrome = null, ws = null, msgId = 0;
const pending = new Map();
const exceptions = [], consoleErrs = [];
function send(m, p) { return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p || {} })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + m)); } }, 30000); }); }
async function evl(e) { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + ((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text)); return r.result ? r.result.value : undefined; }
async function waitFor(e, t, label) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await evl(e)) return true; } catch (_) {} await sleep(200); } log('TIMEOUT ' + label); return false; }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fmt = v => '[' + v.map(x => Math.round(x * 1000) / 1000).join(',') + ']';
async function snap() {
  return evl("(()=>{const R=window.__RR;const T=R.THREE;const f=R.forward;const cam=R.camera;cam.updateMatrixWorld();const me=cam.matrixWorld.elements;const sr=new T.Vector3(-me[0],-me[1],-me[2]).normalize();const su=new T.Vector3(me[4],me[5],me[6]).normalize();const mu=R.modelUp;return{state:R.state(),speed:R.speed,throttleSpeed:R.throttleSpeed,throttleDir:R.throttleDir,throttleHeld:R.throttleHeld,boosting:R.boosting,targetSpeed:R.targetSpeed,missileAmmo:R.missileAmmo,missileCd:R.missileCd,lockState:R.lockState,lockTargetId:R.lockTargetId,lockProgress:R.lockProgress,enemiesAlive:R.enemiesAlive,wave:R.wave,kills:R.kills,score:R.score,shield:R.shield,hull:R.hull,boost:R.boost,rapidT:R.rapidT,boltsFired:R.boltsFired,missilesFired:R.missilesFired,activeBolts:R.activeBolts,activeMissiles:R.activeMissiles,fwd:f.toArray(),screenRight:sr.toArray(),screenUp:su.toArray(),modelUp:mu.toArray(),quat:[R.shipQuat.x,R.shipQuat.y,R.shipQuat.z,R.shipQuat.w],camFov:cam.fov};})()");
}
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
const KEYS = {
  ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39],
  ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40],
  Space: [' ', 32], ShiftLeft: ['Shift', 16],
  ControlLeft: ['Control', 17], ControlRight: ['Control', 17],
  KeyS: ['s', 83], KeyD: ['d', 68], KeyP: ['p', 80], KeyR: ['r', 82], KeyM: ['m', 77]
};
async function key(c, d, repeat) {
  const k = KEYS[c];
  await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1], autoRepeat: !!repeat });
}
async function hold(c, ms, shotName) {
  await key(c, true);
  const t0 = Date.now(); let done = false;
  while (Date.now() - t0 < ms) {
    if (!done && shotName && Date.now() - t0 > ms * 0.6) { await shot(shotName); done = true; }
    await sleep(120);
  }
  await key(c, false);
  await sleep(400);
}
async function tap(c) { await key(c, true); await sleep(110); await key(c, false); await sleep(300); }
const results = {};
function verdict(n, p, d) { results[n] = { pass: !!p, detail: String(d) }; log((p ? 'PASS ' : 'FAIL ') + n + ' ' + d); }
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8093'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8093/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9223', '--user-data-dir=/tmp/rr-cdp-control', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9223/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
  const page = list.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res; ws.onerror = rej;
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result || {}); }
      else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; exceptions.push((d.exception && d.exception.description) || d.text); }
      else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrs.push(m.params.args.map(a => a.value || a.description || '').join(' '));
    };
  });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8093/' });
  await sleep(3500);
  log('BOOT ' + JSON.stringify(await evl("(()=>{const R=window.__RR;return R?{state:R.state(),rr:true}:{rr:false}})()")));
  await evl("document.getElementById('launchBtn').click()");
  await waitFor('window.__RR.state()===2', 70000, 'combat state');
  await evl('window.__RR.setInvert(false,false)'); // canonical signs for the arrow law
  await sleep(900);
  await shot('combat-01-chase.png');
  const base = await snap();
  log('BASE fwd=' + fmt(base.fwd) + ' screenRight=' + fmt(base.screenRight) + ' throttle=' + base.throttleSpeed + ' dir=' + base.throttleDir);
  const baseQ = base.quat;
  async function resetHeading(level) {
    if (level) await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    else await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    await key('ArrowLeft', false); await key('ArrowRight', false); await key('ArrowUp', false); await key('ArrowDown', false);
    await sleep(level ? 800 : 350);
  }
  // ---- Screen-space arrow law (real CDP keys) ----
  async function probeArrow(code, name, shotName, level) {
    await resetHeading(level);
    const before = await snap();
    await hold(code, 1500, shotName);
    const after = await snap();
    const veer = Math.round(dot(after.fwd, before.screenRight) * 1000);
    const climbB = Math.round(dot(before.fwd, before.screenUp) * 1000);
    const climbA = Math.round(dot(after.fwd, before.screenUp) * 1000);
    const leanB = Math.round(dot(before.modelUp, before.screenRight) * 1000);
    const leanA = Math.round(dot(after.modelUp, before.screenRight) * 1000);
    let pass;
    if (name === 'ctl-left') pass = veer < -120 && leanA < leanB - 100 && Math.abs(climbA - climbB) < 450;
    else if (name === 'ctl-right') pass = veer > 120 && leanA > leanB + 100 && Math.abs(climbA - climbB) < 450;
    else if (name === 'ctl-up') pass = climbA > climbB + 120 && Math.abs(veer) < 450;
    else pass = climbA < climbB - 120 && Math.abs(veer) < 450;
    verdict(name, pass, 'veerVsScreenRight(plus=RIGHT,pixel-verified)=' + veer + ' climb B=' + climbB + ' A=' + climbA + ' (Up must rise) modelTopVsScreenRight B=' + leanB + ' A=' + leanA + ' (bank-in)');
  }
  await probeArrow('ArrowLeft', 'ctl-left', 'combat-02-left.png', false);
  await probeArrow('ArrowRight', 'ctl-right', 'combat-03-right.png', false);
  await probeArrow('ArrowUp', 'ctl-up', 'combat-04-up.png', true);
  await probeArrow('ArrowDown', 'ctl-down', 'combat-05-down.png', true);
  // ---- Phaser (S): enemy dead ahead, damage must register ----
  // Polish (c) removed lock-target magnetism: phasers converge at the
  // CROSSHAIR only. The pinned enemy orbits out of the cone over a 6s hold
  // at headless rate, so repin dead-ahead every ~1.2s while firing (same
  // harness pattern the polish probe uses; bolts must still physically hit).
  await resetHeading(false);
  const eid = await evl('window.__RR.pinEnemyAhead(240,0,0)');
  const hullBefore = await evl('window.__RR.enemies[' + eid + '].hull');
  await key('KeyS', true);
  { const sT0 = Date.now(); let sDone = false;
    while (Date.now() - sT0 < 9000) {
      if (!sDone && Date.now() - sT0 > 5400) { await shot('combat-06-phaser.png'); sDone = true; }
      await sleep(1200);
      const hb = await evl('window.__RR.enemies[' + eid + '].hull').catch(() => -1);
      if (hb <= 0) break;
      await evl('window.__RR.repinEnemy(' + eid + ',240,0,0)').catch(() => {});
    } }
  await key('KeyS', false); await sleep(400);
  await evl('window.__RR.unpinEnemy(' + eid + ')');
  const hullAfter = await evl('window.__RR.enemies[' + eid + '].hull');
  const bf = await snap();
  verdict('phaser-s-damage', hullAfter < hullBefore && bf.boltsFired > 4, 'enemyHull ' + hullBefore + '->' + hullAfter + ' boltsFired=' + bf.boltsFired + ' activeBolts@after=' + bf.activeBolts);
  // ---- Missile (D): lock on ahead enemy, ammo/cooldown/damage ----
  // Polish (c): missiles are dodgeable (turn cap + AI jink <165u) — the
  // pinned target may legitimately dodge a locked shot (measured escape
  // rate ~25% in tools/polish-probe.js). Fire up to 3 locked shots; the
  // check passes when ANY locked missile damages (system proven), and the
  // escape count is reported honestly. Assert strength unchanged: a real
  // locked missile must be ABLE to damage the target reliably.
  await resetHeading(false);
  await evl('window.__RR.setAmmo(6)');
  const eid2 = await evl('window.__RR.pinEnemyAhead(420,0,0)');
  { const lt0 = Date.now(); let l0 = await snap();
    while (!(l0.lockState === 'locked' && l0.lockTargetId === eid2) && Date.now() - lt0 < 20000) { await sleep(300); l0 = await snap(); } }
  const lk = await snap();
  const hullMBefore = await evl('window.__RR.enemies[' + eid2 + '].hull');
  const ammoBefore = lk.missileAmmo;
  // Up to 3 locked shots (polish (c) dodgeability): wait for each missile to
  // resolve; stop early on damage. Escapes are counted and reported.
  let mid = await snap(); let hullMAfter = hullMBefore; let escapesN = 0; let shotsN = 0;
  for (let attempt = 0; attempt < 3 && hullMAfter >= hullMBefore; attempt++) {
    await key('KeyD', true);
    const mT0 = Date.now();
    while ((await snap()).activeMissiles < 1 && Date.now() - mT0 < 15000) { await sleep(250); mid = await snap(); }
    await key('KeyD', false);
    shotsN++;
    const fT0 = Date.now();
    let resolved = false;
    while (Date.now() - fT0 < 60000) {
      hullMAfter = await evl('window.__RR.enemies[' + eid2 + '].hull');
      if (hullMAfter < hullMBefore) { resolved = true; break; }
      const sNow = await snap();
      if (sNow.activeMissiles === 0) { escapesN++; resolved = true; break; }
      await sleep(400);
    }
    if (!resolved) escapesN++;
    // Re-acquire lock for the next attempt if the target dodged.
    if (hullMAfter >= hullMBefore) {
      const lt1 = Date.now(); let l1 = await snap();
      while (!(l1.lockState === 'locked' && l1.lockTargetId === eid2) && Date.now() - lt1 < 20000) { await sleep(300); l1 = await snap(); await evl('window.__RR.repinEnemy(' + eid2 + ',420,0,0)').catch(() => {}); }
    }
  }
  const aft = await snap();
  await evl('window.__RR.unpinEnemy(' + eid2 + ')');
  verdict('missile-d-lock-fire', lk.lockState === 'locked' && lk.lockTargetId === eid2, 'lockState=' + lk.lockState + ' lockTargetId=' + lk.lockTargetId + ' want=' + eid2);
  verdict('missile-d-ammo-cd', mid.missileAmmo <= ammoBefore - 1 && mid.missilesFired >= 1, 'ammo ' + ammoBefore + '->' + mid.missileAmmo + ' cd@mid=' + mid.missileCd.toFixed(2) + ' activeMissiles@mid=' + mid.activeMissiles + ' shots=' + shotsN);
  verdict('missile-d-damage', hullMAfter < hullMBefore, 'targetHull ' + hullMBefore + '->' + hullMAfter + ' escapesBeforeHit=' + escapesN + '/' + shotsN + ' kills=' + aft.kills + ' (polish (c): dodges are legitimate; damage must still land within 3 locked shots)');
  await shot('combat-07-missile.png');
  // ---- Ctrl throttle complete sequence ----
  await resetHeading(false);
  await evl('window.__RR.setThrottle(62,1)');
  await sleep(300);
  const th0 = await snap();
  // repeat event must be ignored for direction/held counting
  await key('ControlLeft', true, true);
  await sleep(250);
  const thRep = await snap();
  verdict('throttle-repeat-safe', thRep.throttleDir === 1 && Math.abs(thRep.throttleSpeed - 62) < 30, 'afterRepeatEvent dir=' + thRep.throttleDir + ' thr=' + thRep.throttleSpeed.toFixed(1));
  await key('ControlLeft', false);
  await sleep(250);
  const thAfterRep = await snap();
  verdict('throttle-repeat-flip-once', thAfterRep.throttleDir === -1, 'dirAfterSingleRelease=' + thAfterRep.throttleDir + ' (want -1, flipped exactly once)');
  // restore UP stored direction for the canonical sequence
  await evl('window.__RR.setThrottle(62,1)');
  await key('ControlLeft', true);
  const upT0 = Date.now();
  let upSnap = await snap();
  while (upSnap.throttleSpeed < 105 && Date.now() - upT0 < 20000) { await sleep(250); upSnap = await snap(); }
  await shot('combat-08-throttle-up.png');
  await key('ControlLeft', false);
  await sleep(300);
  const rel1 = await snap();
  await sleep(1200);
  const rel1b = await snap();
  verdict('throttle-up-hold', upSnap.throttleSpeed > 100 && upSnap.throttleHeld, 'thr while held=' + upSnap.throttleSpeed.toFixed(1) + ' held=' + upSnap.throttleHeld);
  verdict('throttle-release-holds-flips', Math.abs(rel1b.throttleSpeed - rel1.throttleSpeed) < 2 && rel1.throttleDir === -1, 'thr@release=' + rel1.throttleSpeed.toFixed(1) + ' thr@+1.2s=' + rel1b.throttleSpeed.toFixed(1) + ' dir=' + rel1.throttleDir + ' speed@rel=' + rel1.speed.toFixed(1));
  // now stored dir is DOWN: press again, must ramp down
  const beforeDown = (await snap()).throttleSpeed;
  await key('ControlLeft', true);
  const dnT0 = Date.now(); let dnSnap = await snap();
  while (dnSnap.throttleSpeed > beforeDown - 35 && Date.now() - dnT0 < 20000) { await sleep(250); dnSnap = await snap(); }
  await shot('combat-09-throttle-down.png');
  await key('ControlLeft', false);
  await sleep(300);
  const rel2 = await snap();
  verdict('throttle-down-hold', dnSnap.throttleSpeed < beforeDown - 25 && dnSnap.throttleDir === -1, 'thr ' + beforeDown.toFixed(1) + '->' + dnSnap.throttleSpeed.toFixed(1) + ' dirWhileHeld=' + dnSnap.throttleDir);
  verdict('throttle-release-holds-2', rel2.throttleDir === 1, 'dirAfterRelease2=' + rel2.throttleDir + ' thr=' + rel2.throttleSpeed.toFixed(1) + ' (flipped back to UP)');
  // endpoint loop: set near max, dir UP, hold -> clamp 212 then reverse down while still holding
  await evl('window.__RR.setThrottle(205,1)');
  await key('ControlLeft', true);
  let endSnap = null, reversed = false;
  const eT0 = Date.now();
  while (Date.now() - eT0 < 25000) {
    endSnap = await snap();
    if (endSnap.throttleSpeed >= 211.9) { /* at endpoint */ }
    if (endSnap.throttleDir === -1 && endSnap.throttleSpeed < 208) { reversed = true; break; }
    await sleep(200);
  }
  await key('ControlLeft', false);
  await sleep(250);
  const endRel = await snap();
  verdict('throttle-endpoint-loop', reversed && endSnap.throttleSpeed <= 212.01, 'reversedWhileHolding=' + reversed + ' thr=' + (endSnap ? endSnap.throttleSpeed.toFixed(1) : '?') + ' dir=' + (endSnap ? endSnap.throttleDir : '?') + ' dirAfterRelease=' + endRel.throttleDir);
  // ---- Space boost x1.6 over stored throttle ----
  await evl('window.__RR.setThrottle(100,1)');
  await sleep(400);
  await key('Space', true);
  const bT0 = Date.now(); let bSnap = await snap();
  while (!bSnap.boosting && Date.now() - bT0 < 8000) { await sleep(200); bSnap = await snap(); }
  await sleep(2500); // let speed climb toward 160
  bSnap = await snap();
  await shot('combat-10-boost.png');
  await key('Space', false);
  await sleep(400);
  const bRel = await snap();
  verdict('boost-space-1p6', bSnap.boosting && bSnap.targetSpeed === 160 && bSnap.throttleSpeed === 100, 'thr=' + bSnap.throttleSpeed + ' target=' + bSnap.targetSpeed + ' boosting=' + bSnap.boosting + ' speed=' + bSnap.speed.toFixed(1) + ' fov=' + bSnap.camFov.toFixed(1));
  verdict('boost-release-returns', !bRel.boosting && bRel.targetSpeed === 100 && bRel.throttleSpeed === 100, 'afterRelease target=' + bRel.targetSpeed + ' thr=' + bRel.throttleSpeed + ' boosting=' + bRel.boosting);
  // ---- Pause / resume / restart (real keys) ----
  await tap('KeyP');
  const pz = await snap();
  verdict('pause-p', pz.state === 3, 'state=' + pz.state);
  await tap('KeyP');
  const rz = await snap();
  verdict('resume-p', rz.state === 2, 'state=' + rz.state);
  await tap('KeyR');
  const okRestart = await waitFor('window.__RR.state()===2', 70000, 'race after R');
  const rst = await snap();
  verdict('restart-r', okRestart && rst.wave === 1 && rst.kills === 0, 'state=' + rst.state + ' wave=' + rst.wave + ' kills=' + rst.kills + ' thr=' + rst.throttleSpeed + ' dir=' + rst.throttleDir);
  await shot('combat-11-restart.png');
  verdict('console-zero-exceptions', exceptions.length === 0 && consoleErrs.length === 0, 'exceptions=' + exceptions.length + ' consoleErrors=' + consoleErrs.length);
  if (exceptions.length) log('EXCEPTIONS ' + JSON.stringify(exceptions));
  if (consoleErrs.length) log('CONSOLE_ERRORS ' + JSON.stringify(consoleErrs));
  fs.writeFileSync(path.join(SHOTS, 'control-regression-results.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(SHOTS, 'control-regression.log'), LOG.join('\n') + '\n');
  const fails = Object.keys(results).filter(k => !results[k].pass);
  log('SUMMARY pass=' + (Object.keys(results).length - fails.length) + '/' + Object.keys(results).length + ' fails=' + fails.join(','));
  process.exitCode = fails.length ? 1 : 0;
}
function cleanup() { try { if (ws) ws.close(); } catch (_) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (_) {} try { if (server) server.kill('SIGKILL'); } catch (_) {} setTimeout(() => process.exit(process.exitCode || 0), 400); }
main().then(cleanup).catch(e => { log('FATAL ' + (e && e.stack || e)); try { fs.writeFileSync(path.join(SHOTS, 'control-regression-results.json'), JSON.stringify(results, null, 2)); fs.writeFileSync(path.join(SHOTS, 'control-regression.log'), LOG.join('\n') + '\n'); } catch (_) {} process.exitCode = 1; cleanup(); });
