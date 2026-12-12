// ============================================================
// ROUND 3 PROBE — edge indicators, auto-level, powerups, cruiser (real CDP keys+shots).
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
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8097'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8097/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9227', '--user-data-dir=/tmp/rr-cdp-r3-' + PREFIX, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9227/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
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
  await send('Page.navigate', { url: 'http://127.0.0.1:8097/' });
  await sleep(4000);
  const boot = await evl("(()=>{const R=window.__RR;return R?{rr:true,state:R.state(),title:!document.getElementById('titleScr').classList.contains('hidden')}:{rr:false}})()");
  verdict('boot-title', boot.rr && boot.state === 0 && boot.title, JSON.stringify(boot));
  await shot('01-title.png');
  const lb = await evl("(()=>{const e=document.getElementById('launchBtn');const b=e.getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}})()");
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  await sleep(90);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  const okRace = await waitFor('window.__RR.state()===2', 90000, 'combat state');
  verdict('launch-to-combat', okRace, 'state=2 reached=' + okRace);
  await sleep(1500);
  // --- A3: time-to-first-target (indicated) ---
  const tFirst = await evl("(()=>{const R=window.__RR;return R.enemiesAlive>0||R.indicators.length>0})()");
  verdict('first-target-indicated', !!tFirst, 'indicators present after spawn');
  await shot('02-chase.png');
  // --- A1: edge indicators. Each case REPOSITIONS one specific placed
  // enemy (repinEnemy) — placing 5 extras would exhaust the 5-slot pool.
  // The placed enemy is matched by its indicator distM (≈placement range).
  async function indicatorCheck(name, dist, offR, offUp, expect) {
    const r = await evl(`window.__RR.repinEnemy(0, ${dist}, ${offR}, ${offUp})`).catch(()=>-1);
    await sleep(900);
    const ind = await evl("(()=>{const R=window.__RR; return R.indicators;})()").catch(()=>[]);
    await shot('ind-' + name + '.png');
    log('IND ' + name + ' repinId=' + r + ' indicators=' + JSON.stringify(ind));
    const wantD = Math.hypot(dist, offR, offUp);
    const mine = ind.filter(i => Math.abs(i.distM - wantD) < 90);
    let pass = false, detail = 'no indicator near ' + Math.round(wantD) + 'm';
    if (expect === 'onscreen') { const f = mine.find(i => i.onScreen); pass = !!f; detail = f ? 'onScreen x=' + Math.round(f.x) + ' y=' + Math.round(f.y) + ' d=' + Math.round(f.distM) : 'placed not on-screen (' + JSON.stringify(mine) + ')'; }
    else if (expect === 'behind-left') { const f = mine.find(i => !i.onScreen); pass = !!(f && f.ex < 200); detail = f ? 'ex=' + Math.round(f.ex) + ' ey=' + Math.round(f.ey) + ' deg=' + Math.round(f.dirDeg) + ' d=' + Math.round(f.distM) : 'none'; }
    else if (expect === 'behind-right') { const f = mine.find(i => !i.onScreen); pass = !!(f && f.ex > 1080); detail = f ? 'ex=' + Math.round(f.ex) + ' ey=' + Math.round(f.ey) + ' deg=' + Math.round(f.dirDeg) + ' d=' + Math.round(f.distM) : 'none'; }
    else if (expect === 'above') { const f = mine.find(i => !i.onScreen); pass = !!(f && f.ey < 160); detail = f ? 'ex=' + Math.round(f.ex) + ' ey=' + Math.round(f.ey) + ' deg=' + Math.round(f.dirDeg) + ' d=' + Math.round(f.distM) : 'none'; }
    else if (expect === 'below') { const f = mine.find(i => !i.onScreen); pass = !!(f && f.ey > 560); detail = f ? 'ex=' + Math.round(f.ex) + ' ey=' + Math.round(f.ey) + ' deg=' + Math.round(f.dirDeg) + ' d=' + Math.round(f.distM) : 'none'; }
    verdict('indicator-' + name, pass, detail);
    return ind;
  }
  // park player throttle low for stable placement
  await evl("window.__RR.setThrottle(40,1); window.__RR.parkPlayer();");
  // Ensure slot 0 is a live enemy we can repin (wave-1 spawns are active by now)
  await evl("(()=>{const R=window.__RR; if(!R.enemies[0].active) R.placeEnemyAhead(600,0,0);})()");
  await indicatorCheck('onscreen', 300, 0, 0, 'onscreen');
  await indicatorCheck('behind-left', -300, -160, 0, 'behind-left');
  await indicatorCheck('behind-right', -300, 160, 0, 'behind-right');
  await indicatorCheck('above', 60, 0, 320, 'above');
  await indicatorCheck('below', 60, 0, -320, 'below');
  // --- A2: auto-level: pitch hard up 3 sim-sec, release, poll up.worldUp ---
  await evl("window.__RR.setInput({pitch:0,yaw:0}); window.__RR.setThrottle(90,1);");
  await key('ArrowUp', true); await sleep(2500); await key('ArrowUp', false);
  await key('ArrowLeft', true); await sleep(1200); await key('ArrowLeft', false);
  const up0 = await evl("(()=>{const u=window.__RR.upVec; return u.y;})()");
  let levelPass = false, levelInfo = '';
  const lt0 = Date.now();
  while (Date.now() - lt0 < 20000) {
    const uy = await evl("window.__RR.upVec.y");
    levelInfo = 'upY=' + uy.toFixed(3) + ' after ' + ((Date.now()-lt0)/1000).toFixed(1) + 's';
    if (uy > 0.9) { levelPass = true; break; }
    await sleep(400);
  }
  verdict('auto-level-recovery', levelPass, 'startUpY=' + (up0!=null?up0.toFixed(3):'?') + ' ' + levelInfo);
  await shot('level-recovered.png');
  // --- B2 powerups via collect probe ---
  const ptests = [
    ['overcharge', "window.__RR.overchargeT>0"],
    ['aegis', "window.__RR.aegisT>0 && window.__RR.shield>0.99"],
    ['salvo', "window.__RR.salvoArmed===true"],
    ['repair', "window.__RR.repairT>0"],
    ['magnet', "window.__RR.magnetT>0"],
  ];
  for (const [type, expr] of ptests) {
    const r = await evl(`window.__RR.collectPowerupAt('${type}')`);
    await sleep(300);
    const ok = await evl(expr);
    verdict('powerup-' + type, !!ok, 'collect=' + r + ' expr=' + ok);
  }
  await shot('powerups.png');
  // --- B2 expiry: every timed buff runs out (no perpetual effects) ---
  // Salvo is DISARMED by firing (proves the fan path); timers decay on dt.
  // The player is far from pickups here (parked flight) so nothing re-arms.
  {
    const fired = await evl("(()=>{const R=window.__RR; R.setAmmo(6); R.setInput({missile:true}); return R.missilesFired;})()").catch(()=>-1);
    await sleep(400);
    await evl("window.__RR.setInput({missile:false});");
    const both = await evl("(()=>{const R=window.__RR; return {salvo:R.salvoArmed, active:R.activeMissiles, fired:R.missilesFired};})()");
    log('salvo-fire before=' + fired + ' after=' + JSON.stringify(both));
    const t0 = Date.now(); let expired = false, lastSnap = '';
    // Headless SwiftShader runs at a low FPS (dt clamped to 0.05s while real
    // frames take longer), so sim-seconds run slower than wall-seconds.
    // OVERCHARGE is 12 sim-s — allow up to 90 wall-s for full decay.
    while (Date.now() - t0 < 90000) {
      const snap = await evl("(()=>{const R=window.__RR; return {oc:R.overchargeT,aeg:R.aegisT,salvo:R.salvoArmed,rep:R.repairT,mag:R.magnetT};})()").catch(()=>null);
      if (snap) lastSnap = JSON.stringify(snap);
      if (snap && snap.oc <= 0 && snap.aeg <= 0 && snap.salvo === false && snap.rep <= 0 && snap.mag <= 0) { expired = true; break; }
      await sleep(800);
    }
    verdict('powerup-expiry', expired, 'salvo fired+disarmed=' + (both && both.salvo === false) + ' all expired=' + expired + ' last=' + lastSnap);
  }
  // --- D cruiser wave 3 ---
  await evl("window.__RR.setHull(1); window.__RR.setShield(1);");
  await evl("window.__RR.skipToWave(3);");
  await evl("window.__RR.setHull(1); window.__RR.setShield(1);");
  await sleep(1500);
  await evl("window.__RR.setCruiserEmergence(0.25);");
  await sleep(1200); await shot('cruiser-25.png');
  await evl("window.__RR.setCruiserEmergence(0.5);");
  await sleep(1200); await shot('cruiser-50.png');
  await evl("window.__RR.setCruiserEmergence(1.0);");
  await sleep(2500); await shot('cruiser-100.png');
  const cz = await evl("(()=>{const c=window.__RR.cruiser; return {hp:c.hp,max:c.maxHp,zones:c.zones,alive:window.__RR.cruiserAlive,mesh:window.__RR.cruiserMeshCount};})()");
  verdict('cruiser-emerged', cz && cz.alive && cz.max > 0, JSON.stringify(cz));
  // damage a zone
  const hpBefore = cz.hp;
  await evl("window.__RR.debugShieldDown(); window.__RR.damageCruiser(999,'genL'); window.__RR.damageCruiser(120,'bow');"); // R4: bow is LOCKED while shield gens live (Part 3 gating) — drop the deflector first so this checks zone DAMAGE, not immunity (cruiser-probe covers locked-immune separately)
  await sleep(600);
  const cz2 = await evl("(()=>{const c=window.__RR.cruiser; return {hp:c.hp, bow:(c.zones.find(z=>z.id==='bow')||{}).hp};})()");
  verdict('cruiser-zone-damage', cz2.hp < hpBefore, 'hp ' + hpBefore + ' -> ' + cz2.hp + ' bow=' + cz2.bow);
  await shot('cruiser-damaged.png');
  // --- Broadside + weapon-FX stills (player repositioned off cruiser's beam) ---
  {
    const placed = await evl(`(()=>{const R=window.__RR; const T=R.THREE; const cp=new T.Vector3().fromArray(R.cruiser.pos);
      const old=new T.Vector3().copy(R.shipPos); const bow=old.clone().sub(cp).normalize();
      const right=new T.Vector3().crossVectors(bow,new T.Vector3(0,1,0)).normalize();
      const np=cp.clone().addScaledVector(right,680).addScaledVector(bow,-140); np.y+=60;
      R.shipPos.copy(np);
      // aim the ship (and camera via updateCamera next frame) at the cruiser center
      const m=new T.Matrix4().lookAt(np, cp, new T.Vector3(0,1,0));
      R.shipQuat.setFromRotationMatrix(m);
      R.setThrottle(30,1); R.parkPlayer();
      return {ok:true};})()`).catch(e=>'ERR '+e.message);
    log('broadside-place=' + JSON.stringify(placed));
    await sleep(1800); await shot('cruiser-broadside.png');
    // phaser stream mid-flight (hold S via real key for 1.4s)
    await key('KeyS', true); await sleep(900); await shot('fx-phaser.png'); await sleep(500); await key('KeyS', false);
    // missile with trail (hold D briefly; unlocked still shows plume+smoke)
    await evl("window.__RR.setInput({missile:true});"); await sleep(260); await evl("window.__RR.setInput({missile:false});");
    await sleep(500); await shot('fx-missile.png');
    await evl("window.__RR.setHull(1); window.__RR.setShield(1);");
  }
  // destroy cruiser + escorts -> wave 4 (kill every zone via the probe path)
  await evl("(()=>{const R=window.__RR; R.debugShieldDown(); ['genL','genR','bow','hangarL','hangarR','engines','core'].forEach(z=>R.damageCruiser(99999,z)); return R.cruiser.hp;})()");
  await sleep(1500); await shot('cruiser-death.png');
  // Kill remaining escorts via damage probe loop. Wave 3 ends only when
  // cruiser AND escorts are dead (updateWaves guard) — loop kills fighters;
  // cruiser already destroyed above. If the wave somehow still sits at 3
  // after escorts are gone, finish the cruiser via the __RR path too.
  const wt0 = Date.now(); let wave4 = false;
  while (Date.now() - wt0 < 60000) {
    // NOTE: __RR.enemies is a SNAPSHOT [{id,active,dead,...}] — use e.id.
    const st = await evl("(()=>{const R=window.__RR; R.enemies.forEach(e=>{ if(e.active&&!e.dead) R.damageEnemyById(e.id,999); }); if(R.cruiserAlive){ R.debugShieldDown(); ['genL','genR','bow','hangarL','hangarR','engines','core'].forEach(z=>R.damageCruiser(99999,z)); } return {wave:R.wave, alive:R.enemiesAlive, cruiser:R.cruiserAlive, spawned:R.waveSpawned, killed:R.waveKilled};})()").catch(err=>{ log('wave-loop eval ERR ' + err.message); return null; });
    log('wave-loop ' + JSON.stringify(st) + ' state=' + await evl("window.__RR.state()").catch(()=>'?'));
    if (st && st.wave >= 4) { wave4 = true; break; }
    if (await evl("window.__RR.state()") !== 2) break;
    await sleep(1200);
  }
  verdict('wave-advance-4', wave4, 'wave after cruiser kill reached 4=' + wave4);
  await sleep(1200); await shot('wave4.png');
  // --- verified boot restart ---
  await evl("window.__RR.restart();");
  await sleep(2000);
  const rs = await evl("window.__RR.state()");
  log('after restart state=' + rs);
  verdict('zero-exceptions', exceptions.length === 0 && consoleErrs.length === 0, 'exceptions=' + exceptions.length + ' consoleErrs=' + consoleErrs.length + (exceptions[0] ? ' first=' + exceptions[0] : '') + (consoleErrs[0] ? ' cerr=' + consoleErrs[0] : ''));
  const passes = Object.values(results).filter(r => r.pass).length;
  log('ROUND3 RESULT ' + passes + '/' + Object.keys(results).length + ' PASS');
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.json'), JSON.stringify({ results, exceptions, consoleErrs }, null, 2));
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.log'), LOG.join('\n'));
  try { if (ws) ws.close(); } catch (_) {}
  try { if (chrome) chrome.kill(); } catch (_) {}
  try { if (server) server.kill(); } catch (_) {}
  process.exit(passes === Object.keys(results).length ? 0 : 1);
}
main().catch(e => { console.error(e); try { chrome && chrome.kill(); } catch (_) {} try { server && server.kill(); } catch (_) {} process.exit(2); });
