// ============================================================
// COMBAT GAUNTLET — Playtester role pass (distinct from control-regression).
// Real CDP key/mouse/touch events only. Drives title->countdown->combat,
// phaser kill, missile lock+kill, powerups (all 4), damage->defeat panel,
// victory panel, wave escalation + active-enemy cap, pause/M/restart,
// FPS probe, mobile viewport. Screenshots -> shots/<prefix>-*.png,
// logs -> shots/<prefix>.log / .json. Run: node tools/combat-gauntlet.js [roundN]
// ============================================================
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'shots');
const PREFIX = process.argv[2] || 'round1';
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
async function snap() {
  return evl("(()=>{const R=window.__RR;const T=R.THREE;const f=R.forward;const cam=R.camera;cam.updateMatrixWorld();const me=cam.matrixWorld.elements;const sr=new T.Vector3(me[0],me[1],me[2]).normalize();const su=new T.Vector3(me[4],me[5],me[6]).normalize();return{state:R.state(),speed:R.speed,throttleSpeed:R.throttleSpeed,throttleDir:R.throttleDir,throttleHeld:R.throttleHeld,boosting:R.boosting,targetSpeed:R.targetSpeed,missileAmmo:R.missileAmmo,missileCd:R.missileCd,lockState:R.lockState,lockTargetId:R.lockTargetId,enemiesAlive:R.enemiesAlive,wave:R.wave,waveSpawned:R.waveSpawned,kills:R.kills,score:R.score,shield:R.shield,hull:R.hull,boost:R.boost,rapidT:R.rapidT,boltsFired:R.boltsFired,missilesFired:R.missilesFired,activeBolts:R.activeBolts,activeMissiles:R.activeMissiles,fwd:f.toArray(),screenRight:sr.toArray(),screenUp:su.toArray(),modelUp:R.modelUp.toArray(),quat:[R.shipQuat.x,R.shipQuat.y,R.shipQuat.z,R.shipQuat.w],camFov:cam.fov,enemies:R.enemies};})()");
}
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, PREFIX + '-' + n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
const KEYS = {
  ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39],
  ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40],
  Space: [' ', 32], ShiftLeft: ['Shift', 16], Escape: ['Escape', 27],
  KeyS: ['s', 83], KeyD: ['d', 68], KeyP: ['p', 80], KeyR: ['r', 82], KeyM: ['m', 77]
};
async function key(c, d) { const k = KEYS[c]; await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] }); }
async function tap(c) { await key(c, true); await sleep(110); await key(c, false); await sleep(300); }
const results = {};
function verdict(n, p, d) { results[n] = { pass: !!p, detail: String(d) }; log((p ? 'PASS ' : 'FAIL ') + n + ' ' + d); }
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8094'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8094/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9224', '--user-data-dir=/tmp/rr-cdp-combat-' + PREFIX, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9224/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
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
  await send('Page.navigate', { url: 'http://127.0.0.1:8094/' });
  await sleep(3500);
  const boot = await evl("(()=>{const R=window.__RR;return R?{rr:true,state:R.state(),title:!document.getElementById('titleScr').classList.contains('hidden')}:{rr:false}})()");
  log('BOOT ' + JSON.stringify(boot));
  verdict('boot-title', boot.rr && boot.state === 0 && boot.title, JSON.stringify(boot));
  await shot('01-title.png');
  const lb = await evl("(()=>{const e=document.getElementById('launchBtn');const b=e.getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}})()");
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  await sleep(90);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  await sleep(1500);
  const cnt = await evl('window.__RR.state()');
  verdict('launch-to-countdown', cnt === 1, 'state after LAUNCH click=' + cnt + ' (1=COUNT)');
  await shot('02-countdown.png');
  const okRace = await waitFor('window.__RR.state()===2', 70000, 'combat state');
  verdict('countdown-to-combat', okRace, 'state=2 reached=' + okRace);
  await sleep(2500);
  await shot('03-chase.png');
  const base = await snap();
  log('BASE speed=' + base.speed.toFixed(1) + ' enemiesAlive=' + base.enemiesAlive + ' wave=' + base.wave + ' thr=' + base.throttleSpeed);
  verdict('wave1-contact', base.enemiesAlive >= 1, 'activeEnemies@+2.5s=' + base.enemiesAlive + ' spawned=' + base.waveSpawned);
  // ---- Phaser damage: regression-proven conditions (heading reset, single pin) ----
  const baseQ = (await snap()).quat;
  await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
  await sleep(400);
  const eid = await evl('window.__RR.pinEnemyAhead(240,0,0)');
  const hullBefore = await evl('window.__RR.enemies[' + eid + '].hull');
  // Polish (c): no lock magnetism — repin dead-ahead during the hold (same
  // pattern as control-regression R2 fix); bolts must still hit physically.
  await key('KeyS', true);
  { const pT0 = Date.now(); let pShot = false;
    while (Date.now() - pT0 < 9000) {
      if (!pShot && Date.now() - pT0 > 3600) { await shot('04-phaser.png'); pShot = true; }
      await sleep(1200);
      const hb2 = await evl('window.__RR.enemies[' + eid + '].hull').catch(() => -1);
      if (hb2 <= 0) break;
      await evl('window.__RR.repinEnemy(' + eid + ',240,0,0)').catch(() => {});
    } }
  await key('KeyS', true);
  const hullMid = await evl('window.__RR.enemies[' + eid + '].hull');
  // Dedicated close-range bolt-visibility still for the critic: repin the
  // SAME enemy at 170m (no extra pool slot — the pool is only 5 and wave-1
  // naturals + pinned targets fill it; a second pin returned -1 and crashed
  // the driver in roundA). If it already died, pin a fresh one instead.
  const eidHullNow = await evl('window.__RR.enemies[' + eid + '].hull');
  let eidC = eid;
  if (eidHullNow > 0) await evl('window.__RR.repinEnemy(' + eid + ',170,0,0)');
  else eidC = await evl('window.__RR.pinEnemyAhead(170,0,0)');
  await key('KeyS', true);
  await sleep(900);
  await shot('04b-phaser-close.png');
  await key('KeyS', false);
  const boltsSeen = await evl('window.__RR.bolts.filter(function(b){return !b.hostile}).length');
  log('BOLT_VIS ' + boltsSeen + ' friendly bolts active after close hold');
  const hullMid2 = await evl('window.__RR.enemies[' + eid + '].hull');
  const hullUse = Math.min(hullMid, hullMid2);
  await evl('window.__RR.unpinEnemy(' + eid + ')');
  const killed = hullUse <= 0;
  await sleep(600);
  await shot('05-explosion.png');
  const afterPh = await snap();
  verdict('phaser-s-damage', hullUse < hullBefore && afterPh.boltsFired > 6, 'pinnedHull ' + hullBefore + '->' + hullUse + ' dead=' + killed + ' boltsFired=' + afterPh.boltsFired + ' kills=' + afterPh.kills + ' score=' + afterPh.score);
  // ---- Missile lock + kill path ----
  await evl('window.__RR.setAmmo(6)');
  // Robust pin: pool may be full (3 naturals + pinned). Retry-pin with
  // damage-clearing so we never dereference enemies[-1].
  let mid2 = await evl('window.__RR.pinEnemyAhead(420,0,0)');
  if (mid2 < 0) {
    // Pool full: revive the phaser target slot at full hull, then repin.
    mid2 = eid;
    await evl('window.__RR.restoreEnemy(' + mid2 + ')');
    await evl('window.__RR.repinEnemy(' + mid2 + ',420,0,0)');
  }
  if (mid2 < 0) mid2 = eid; // absolute fallback: snapshot already taken; assertions will report honestly
  log('MISSILE_TARGET mid2=' + mid2);
  // Poll for lock: headless sim-time runs slower than wall time.
  let lk = await snap();
  const lkT0 = Date.now();
  while (!(lk.lockState === 'locked' && lk.lockTargetId === mid2) && Date.now() - lkT0 < 20000) { await sleep(300); lk = await snap(); }
  verdict('missile-lock', lk.lockState === 'locked' && lk.lockTargetId === mid2, 'lockState=' + lk.lockState + ' lockTargetId=' + lk.lockTargetId + ' want=' + mid2);
  const hullMBefore = await evl('window.__RR.enemies[' + mid2 + '].hull');
  const ammoBefore = lk.missileAmmo;
  await key('KeyD', true);
  // Poll for airborne missile instead of fixed sleeps (roundG harness fix:
  // target break-turn evasion + ~9fps sim makes fixed 4s waits flaky).
  let midSnap = await snap();
  const mT0 = Date.now();
  while (midSnap.activeMissiles < 1 && Date.now() - mT0 < 15000) { await sleep(250); midSnap = await snap(); }
  await shot('06-missile.png');
  await key('KeyD', false);
  verdict('missile-fire-ammo-cd', midSnap.missileAmmo === ammoBefore - 1 && midSnap.missileCd > 0.2 && midSnap.activeMissiles >= 1, 'ammo ' + ammoBefore + '->' + midSnap.missileAmmo + ' cd=' + midSnap.missileCd.toFixed(2) + ' activeMissiles=' + midSnap.activeMissiles);
  let hullMAfter = await evl('window.__RR.enemies[' + mid2 + '].hull');
  // Polish (c): the target may dodge the first locked shot (measured escape
  // ~20-40%). Fire up to 3 locked shots; pass when any damages the target.
  let mEsc = 0;
  for (let att = 0; att < 3 && hullMAfter >= hullMBefore; att++) {
    const fT0 = Date.now();
    while (hullMAfter >= hullMBefore && Date.now() - fT0 < 60000) {
      await sleep(400);
      const sNow = await snap();
      hullMAfter = await evl('window.__RR.enemies[' + mid2 + '].hull');
      if (hullMAfter >= hullMBefore && sNow.activeMissiles === 0) { mEsc++; break; }
    }
    if (hullMAfter >= hullMBefore) {
      await evl('window.__RR.setAmmo(6)');
      const lk2T0 = Date.now(); let lk2 = await snap();
      while (!(lk2.lockState === 'locked' && lk2.lockTargetId === mid2) && Date.now() - lk2T0 < 20000) { await sleep(300); lk2 = await snap(); await evl('window.__RR.repinEnemy(' + mid2 + ',420,0,0)').catch(() => {}); }
      await key('KeyD', true); await sleep(600); await key('KeyD', false);
      const m2T0 = Date.now();
      while ((await snap()).activeMissiles < 1 && Date.now() - m2T0 < 15000) await sleep(250);
      hullMAfter = await evl('window.__RR.enemies[' + mid2 + '].hull');
    }
  }
  await evl('window.__RR.unpinEnemy(' + mid2 + ')');
  verdict('missile-damage', hullMAfter < hullMBefore, 'targetHull ' + hullMBefore + '->' + hullMAfter + ' escapesBeforeHit=' + mEsc + ' (up to 3 locked shots, polish (c) dodgeability)');
  await shot('07-explosion2.png');
  // ---- Powerups: place each 110u ahead, fly through at cruise ----
  await evl('window.__RR.setAmmo(3)');
  const puResults = {};
  for (const type of ['shield', 'missile', 'rapid', 'boost']) {
    await evl('window.__RR.setShield(0.4)');
    if (type === 'boost') { await evl('window.__RR.setBoost(0.3)'); await sleep(200); }
    const pid = await evl("window.__RR.placePowerupAhead('" + type + "',110,0,0)");
    const beforePu = await snap();
    const t0 = Date.now(); let got = false;
    while (Date.now() - t0 < 9000) {
      await sleep(250);
      const s2 = await snap();
      if (type === 'shield' && s2.shield > beforePu.shield + 0.05) { got = true; break; }
      if (type === 'missile' && s2.missileAmmo >= beforePu.missileAmmo + 1) { got = true; break; }
      if (type === 'rapid' && s2.rapidT > 1) { got = true; break; }
      if (type === 'boost' && s2.boost > beforePu.boost + 0.02) { got = true; break; }
    }
    puResults[type] = got;
    log('POWERUP ' + type + ' pid=' + pid + ' got=' + got);
    if (type === 'shield') await shot('08-powerup-shield.png');
  }
  verdict('powerup-shield', puResults.shield, 'shield rose after flying through shield pack');
  verdict('powerup-missile', puResults.missile, 'ammo rose after missile pack');
  verdict('powerup-rapid', puResults.rapid, 'rapidT>1 after rapid pack');
  verdict('powerup-boost', puResults.boost, 'boost energy rose after boost pack');
  // ---- Enemy fire damages player: polish (b) lead-aim soak, NO line-of-fire pin ----
  // Round-2 requirement: this check must pass WITHOUT armEnemyFire pinning
  // the enemy into the line of fire. armEnemyFire is used ONLY as a harness
  // camera-aim convenience (it arms the fire timer); the shooter is placed
  // OFF-AXIS (120u lateral) at attack range and left to its own AI — lead
  // aiming must still connect because the player flies straight. One-shot
  // placement (no repin): repinEnemy existed only to keep a pinned target in
  // front of a moving player; lead-aim AI closes and tracks on its own now.
  await evl('window.__RR.setHull(1)');
  await evl('window.__RR.setShield(0)');
  await evl('window.__RR.setInvert(false,false)');
  const bq2 = (await snap()).quat;
  await evl('window.__RR.shipQuat.set(' + bq2.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
  await sleep(400);
  let fe = await evl('window.__RR.pinEnemyAhead(420,120,40)');
  if (fe < 0) {
    fe = await evl("(()=>{const R=window.__RR;let best=0,bh=-1;R.enemies.forEach((e,i)=>{if(e.hull>bh){bh=e.hull;best=i}});R.restoreEnemy(best);R.repinEnemy(best,420,120,40);return best})()");
  }
  if (fe >= 0) await evl('window.__RR.armEnemyFire(' + fe + ')');
  log('ENEMY_FIRE fe=' + fe + ' (off-axis 120u, lead-aim only — no line-of-fire pin)');
  const hullP0 = await evl('window.__RR.hull');
  let hurt = false;
  const hurtT0 = Date.now();
  const hullLog = [];
  let hostileBoltsSeen = 0;
  while (Date.now() - hurtT0 < 120000) {
    await sleep(300);
    // NO line-of-fire pin (polish (b)): the shooter is only re-placed
    // OFF-AXIS when it has drifted out of firing range (>700u) or gone
    // inactive — its AI must still close, track and LEAD the shot itself.
    // (Debug probe tools/debug-enemyfire.js: hit in 8s when in range;
    // failures were the shooter orbiting out of the 950u fire envelope.)
    const eInfo = await evl("(()=>{const R=window.__RR;const e=R.enemies[" + fe + "];if(!e)return null;const d=R.shipPos.distanceTo(e.pos);return{active:e.active&&!e.dead,d:isFinite(d)?d:1e9}})()").catch(() => null);
    if (eInfo && (!eInfo.active || eInfo.d > 700)) {
      await evl('window.__RR.repinEnemy(' + fe + ',420,120,40)').catch(()=>{});
      await evl('window.__RR.armEnemyFire(' + fe + ')').catch(()=>{});
    }
    const hb = await evl('window.__RR.bolts ? window.__RR.bolts.filter(function(b){return b.hostile}).length : -1').catch(()=>-1);
    if (hb > hostileBoltsSeen) hostileBoltsSeen = hb;
    if ((hullLog.length % 3) === 0) {
      const dbg = await evl("(()=>{const R=window.__RR;const e=R.enemies[" + fe + "];return e?{d:Math.round(R.shipPos.distanceTo(e.pos)),hull:Math.round(e.hull),active:e.active,fired:R.hostileBoltsFired,speed:Math.round(R.speed)}:null})()").catch(() => null);
      log('ENEMY_FIRE_POLL ' + JSON.stringify(dbg));
    }
    const hNow = await evl('window.__RR.hull');
    if (hullLog.length < 8) hullLog.push(hNow);
    if (hNow < hullP0 - 0.01) { hurt = true; break; }
  }
  verdict('enemy-fire-damage', hurt, 'playerHull ' + hullP0 + '->' + (await evl('window.__RR.hull')) + ' fe=' + fe + ' hostileBoltsSeen=' + hostileBoltsSeen + ' samples=' + hullLog.join(','));
  await shot('09-damage.png');
  // ---- Defeat panel (delayed) ----
  await evl('window.__RR.forceDeath()');
  await sleep(500);
  const earlyShown = await evl("!document.getElementById('overScr').classList.contains('hidden')");
  const lateOk = await waitFor("!document.getElementById('overScr').classList.contains('hidden')", 15000, 'death panel');
  verdict('defeat-panel', !earlyShown && lateOk, 'earlyShown@0.5s=' + earlyShown + ' shownLater=' + lateOk);
  await shot('10-defeat.png');
  // ---- Restart via R, then victory panel ----
  await tap('KeyR');
  const okR = await waitFor('window.__RR.state()===2', 70000, 'race after R');
  verdict('restart-r', okR, 'back to combat state=2: ' + okR);
  await sleep(1200);
  await evl('window.__RR.forceVictory()');
  await sleep(400);
  const vEarly = await evl("!document.getElementById('finishScr').classList.contains('hidden')");
  const vLate = await waitFor("!document.getElementById('finishScr').classList.contains('hidden')", 15000, 'victory panel');
  verdict('victory-panel', !vEarly && vLate, 'earlyShown=' + vEarly + ' shownLater=' + vLate + ' grade=' + (await evl("document.getElementById('gradeBig').textContent")));
  await shot('11-victory.png');
  // ---- Fresh run: wave escalation + cap; pause/mute ----
  await tap('KeyR');
  await waitFor('window.__RR.state()===2', 70000, 'race again');
  await sleep(1500);
  let maxActive = 0, sawWave2 = false;
  const escT0 = Date.now();
  while (Date.now() - escT0 < 60000) {
    const s3 = await snap();
    maxActive = Math.max(maxActive, s3.enemiesAlive);
    if (s3.wave >= 2) { sawWave2 = true; break; }
    await evl("(()=>{const R=window.__RR;R.enemies.forEach(e=>{if(e.active&&!e.dead) R.damageEnemyById(e.id, 40);});})()");
    await sleep(700);
  }
  verdict('wave-escalation', sawWave2, 'reached wave>=2=' + sawWave2 + ' maxActiveObserved=' + maxActive);
  verdict('enemy-cap-readable', maxActive <= 4, 'maxActive=' + maxActive + ' (caps: 3/3/3/4/4)');
  await shot('12-wave2.png');
  await tap('KeyP');
  const pz = await evl('window.__RR.state()');
  await shot('13-pause.png');
  verdict('pause-p', pz === 3, 'state=' + pz);
  await tap('KeyP');
  const rz2 = await evl('window.__RR.state()');
  verdict('resume-p', rz2 === 2, 'state=' + rz2);
  await tap('KeyM');
  const muted1 = await evl('window.RRAudio.isMuted()');
  await tap('KeyM');
  const muted2 = await evl('window.RRAudio.isMuted()');
  verdict('mute-m', muted1 === true && muted2 === false, 'muted after M=' + muted1 + ' after M again=' + muted2);
  // ---- FPS probe (headless SwiftShader floor) ----
  const fps = await evl("(()=>new Promise(res=>{let n=0;const t0=performance.now();function f(){n++;if(performance.now()-t0<3000) requestAnimationFrame(f);else res(Math.round(n/3));}requestAnimationFrame(f);}))()");
  verdict('fps-probe', fps >= 8, 'headless fps=' + fps + ' (SwiftShader software GL; real GPUs far higher)');
  // ---- Mobile viewport ----
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:8094/' });
  await sleep(3500);
  const mob = await evl("(()=>{const t=document.querySelector('.touchHelp'),k=document.querySelector('.kbdHelp');return{touch:t?getComputedStyle(t).display:null,kbd:k?getComputedStyle(k).display:null}})()");
  verdict('mobile-title', mob.touch === 'block' && mob.kbd === 'none', JSON.stringify(mob));
  await shot('14-mobile-title.png');
  await evl("document.getElementById('launchBtn').click()");
  await waitFor('window.__RR.state()===2', 70000, 'mobile combat');
  await sleep(1200);
  const mob2 = await evl("(()=>{const u=document.getElementById('touchUI');const vis=u&&!u.classList.contains('hidden');const ids=['touchPhaser','touchMissile','touchBoost','touchThr','touchFlip'];const sizes=ids.map(id=>{const b=document.getElementById(id).getBoundingClientRect();return Math.round(b.width)});return{vis:vis,sizes:sizes}})()");
  verdict('mobile-race-touch', mob2.vis && mob2.sizes.every(w => w >= 80) && mob2.sizes.length === 5, JSON.stringify(mob2) + ' (5 buttons incl. FLIP, polish (d))');
  await shot('15-mobile-race.png');
  verdict('console-zero-exceptions', exceptions.length === 0 && consoleErrs.length === 0, 'exceptions=' + exceptions.length + ' consoleErrors=' + consoleErrs.length);
  if (exceptions.length) log('EXCEPTIONS ' + JSON.stringify(exceptions));
  if (consoleErrs.length) log('CONSOLE_ERRORS ' + JSON.stringify(consoleErrs));
  fs.writeFileSync(path.join(SHOTS, PREFIX + '-results.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.log'), LOG.join('\n') + '\n');
  const fails = Object.keys(results).filter(k => !results[k].pass);
  log('SUMMARY pass=' + (Object.keys(results).length - fails.length) + '/' + Object.keys(results).length + ' fails=' + fails.join(','));
  process.exitCode = fails.length ? 1 : 0;
}
function cleanup() { try { if (ws) ws.close(); } catch (_) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (_) {} try { if (server) server.kill('SIGKILL'); } catch (_) {} setTimeout(() => process.exit(process.exitCode || 0), 400); }
main().then(cleanup).catch(e => { log('FATAL ' + (e && e.stack || e)); try { fs.writeFileSync(path.join(SHOTS, PREFIX + '-results.json'), JSON.stringify(results, null, 2)); fs.writeFileSync(path.join(SHOTS, PREFIX + '.log'), LOG.join('\n') + '\n'); } catch (_) {} process.exitCode = 1; cleanup(); });
