// PHASER DIAGNOSTIC (Round 3): polish-probe dead-ahead reports 75->75
// while combat-gauntlet passes. Samples hull/alignment/bolts and isolates
// the auto-leveler (ON vs OFF). Real CDP keys. Run: node tools/phdiag.js
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'shots');
const PREFIX = process.argv[2] || 'phdiag1';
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
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, PREFIX + '-' + n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
async function key(c, d) { await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: c === 'KeyS' ? 's' : ' ', windowsVirtualKeyCode: c === 'KeyS' ? 83 : 32, nativeVirtualKeyCode: c === 'KeyS' ? 83 : 32 }); }
async function trial(label, levelOff) {
  await evl(`window.__RR.setAutoLevelEnabled(${levelOff ? 'false' : 'true'})`);
  const baseQ = await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()");
  await evl(`window.__RR.shipQuat.set(${baseQ.join(',')}); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})`);
  await sleep(350);
  const eid = await evl('window.__RR.pinEnemyAhead(220,0,0)');
  const hull0 = await evl('window.__RR.enemies[' + eid + '].hull');
  log(label + ' eid=' + eid + ' levelOff=' + levelOff + ' hull0=' + hull0);
  await key('KeyS', true);
  for (let s = 0; s < 10; s++) {
    await sleep(1000);
    const snap = await evl(`(()=>{const R=window.__RR; const e=R.enemies[${eid}]; const f=R.forward; const sp=R.shipPos.toArray();
      const toE=e.pos.map((v,i)=>v-sp[i]); const dl=Math.hypot(...toE); const align=dl>0?(toE[0]*f.x+toE[1]*f.y+toE[2]*f.z)/dl:0;
      return {hull:e.hull,active:e.active,dist:Math.round(dl),align:Math.round(align*1000)/1000,
        fwd:f.toArray().map(v=>Math.round(v*100)/100), shipPos:sp.map(v=>Math.round(v)), speed:Math.round(R.speed),
        boltsFired:R.boltsFired, friendly:R.bolts.filter(b=>!b.hostile).length,
        upY:Math.round(R.upVec.y*1000)/1000};})()`).catch(e => ({ err: e.message }));
    log(label + ' t+' + (s + 1) + 's ' + JSON.stringify(snap));
    await evl('window.__RR.repinEnemy(' + eid + ',220,0,0)').catch(() => {});
  }
  await key('KeyS', false);
  await sleep(500);
  const hull1 = await evl('window.__RR.enemies[' + eid + '].hull');
  log(label + ' RESULT hull ' + hull0 + '->' + hull1);
  await shot(label + '-end.png');
  await evl('window.__RR.unpinEnemy(' + eid + ')');
  await evl('window.__RR.setAutoLevelEnabled(true)');
}
async function trialInvert(label) {
  // Invert-combo segment (polish runs this BEFORE phasers): 4 combos with
  // arrow holds + resetHeading, then setInvert(false,false), then control.
  await evl('window.__RR.setAutoLevelEnabled(true)');
  const baseQ = await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()");
  async function snapQ() { return await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()"); }
  async function resetHeading(level) {
    if (level) await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    else await evl(`window.__RR.shipQuat.set(${baseQ.join(',')}); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})`);
    for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await send('Input.dispatchKeyEvent', { type: 'keyUp', code: c, key: c, windowsVirtualKeyCode: 0, nativeVirtualKeyCode: 0 });
    await sleep(level ? 800 : 350);
  }
  async function holdKey(code, keyName, vk, ms) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await sleep(ms);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await sleep(350);
  }
  async function probeCombo(invYaw, invPitch, tag) {
    await evl('window.__RR.setInvert(' + invYaw + ',' + invPitch + ')');
    await resetHeading(false);
    await holdKey('ArrowLeft', 'ArrowLeft', 37, 1500);
    await resetHeading(false);
    await holdKey('ArrowUp', 'ArrowUp', 38, 1100);
    log(label + ' combo ' + tag + ' done settings=' + JSON.stringify(await evl('window.__RR.settings')));
  }
  await probeCombo(false, false, 'off-off');
  await probeCombo(true, false, 'yaw-on');
  await probeCombo(false, true, 'pitch-on');
  await probeCombo(true, true, 'on-on');
  await evl('window.__RR.setInvert(false,false)');
  await resetHeading(false);
  const eidOff = await evl('window.__RR.pinEnemyAhead(300,42,0)');
  await key('KeyS', true); await sleep(4500); await key('KeyS', false); await sleep(350);
  await evl('window.__RR.unpinEnemy(' + eidOff + ')');
  await resetHeading(false);
  let eidOn = await evl('window.__RR.pinEnemyAhead(220,0,0)');
  if (eidOn < 0) { eidOn = eidOff; await evl('window.__RR.restoreEnemy(' + eidOn + ')'); await evl('window.__RR.repinEnemy(' + eidOn + ',220,0,0)'); }
  const hull0 = await evl('window.__RR.enemies[' + eidOn + '].hull');
  log(label + ' eidOn=' + eidOn + ' hull0=' + hull0 + ' settings=' + JSON.stringify(await evl('window.__RR.settings')));
  await evl('window.__RR.setThrottle(28,1); window.__RR.parkPlayer()');
  await key('KeyS', true);
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    await sleep(1000);
    const g = await evl(`(()=>{const R=window.__RR; const e=R.enemies[${eidOn}]; const f=R.forward; const sp=R.shipPos.toArray();
      const toE=e.pos.map((v,i)=>v-sp[i]); const dl=Math.hypot(...toE); const dot=toE[0]*f.x+toE[1]*f.y+toE[2]*f.z;
      const perp=toE.map((v,i)=>v-f.toArray()[i]*dot);
      return {hull:e.hull,perp:Math.round(Math.hypot(...perp)*10)/10,dist:Math.round(dl),speed:Math.round(R.speed),boltsFired:R.boltsFired,input:R.input,settings:R.settings};})()`).catch(e => ({ err: e.message }));
    log(label + ' ' + JSON.stringify(g));
    if (g.hull <= 0) break;
    await evl(`window.__RR.parkPlayer(); window.__RR.repinEnemy(${eidOn},220,0,0)`).catch(() => {});
  }
  await key('KeyS', false);
  await sleep(350);
  const hull1 = await evl('window.__RR.enemies[' + eidOn + '].hull');
  log(label + ' RESULT hull ' + hull0 + '->' + hull1);
  await evl('window.__RR.unpinEnemy(' + eidOn + ')');
}
async function trialFull(label) {
  // FULL polish context: settings click cycle + reload + setInvert + launch
  // + invert-combo arrow holds, then the on-target control. Reproduces the
  // exact pre-state polish-probe creates before the phaser segment.
  await evl('window.__RR.setAutoLevelEnabled(true)');
  await evl('localStorage.clear()');
  await send('Page.reload'); await sleep(3500);
  const tR = Date.now();
  while (Date.now() - tR < 20000) { try { if (await evl('!!(window.__RR && window.__RR.settings)')) break; } catch (_) {} await sleep(300); }
  await evl("document.getElementById('invYawBtnTitle').click()");
  await sleep(300);
  await send('Page.reload'); await sleep(3500);
  const tR2 = Date.now();
  while (Date.now() - tR2 < 20000) { try { if (await evl('!!(window.__RR && window.__RR.settings)')) break; } catch (_) {} await sleep(300); }
  const s0 = await evl("(()=>{const R=window.__RR;return R.settings;})()");
  log(label + ' settingsAfterReload=' + JSON.stringify(s0));
  await evl('window.__RR.setInvert(false,false)');
  const s1 = await evl("(()=>{const R=window.__RR;return R.settings;})()");
  log(label + ' settingsAfterSetInvert=' + JSON.stringify(s1));
  await evl("document.getElementById('launchBtn').click()");
  const tL = Date.now();
  while (Date.now() - tL < 70000) { if (await evl('window.__RR.state()===2').catch(() => false)) break; await sleep(300); }
  await sleep(900);
  const baseQ = await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()");
  async function resetHeading(level) {
    if (level) await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    else await evl(`window.__RR.shipQuat.set(${baseQ.join(',')}); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})`);
    for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await send('Input.dispatchKeyEvent', { type: 'keyUp', code: c, key: c, windowsVirtualKeyCode: 0, nativeVirtualKeyCode: 0 });
    await sleep(level ? 800 : 350);
  }
  await resetHeading(false);
  const eidOff = await evl('window.__RR.pinEnemyAhead(300,42,0)');
  await key('KeyS', true); await sleep(4500); await key('KeyS', false); await sleep(350);
  await evl('window.__RR.unpinEnemy(' + eidOff + ')');
  await resetHeading(false);
  let eidOn = await evl('window.__RR.pinEnemyAhead(220,0,0)');
  if (eidOn < 0) { eidOn = eidOff; await evl('window.__RR.restoreEnemy(' + eidOn + ')'); await evl('window.__RR.repinEnemy(' + eidOn + ',220,0,0)'); }
  const hull0 = await evl('window.__RR.enemies[' + eidOn + '].hull');
  log(label + ' eidOn=' + eidOn + ' hull0=' + hull0 + ' settings=' + JSON.stringify(await evl("window.__RR.settings")));
  await evl('window.__RR.setThrottle(28,1); window.__RR.parkPlayer()');
  await key('KeyS', true);
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    await sleep(1000);
    const g = await evl(`(()=>{const R=window.__RR; const e=R.enemies[${eidOn}]; const f=R.forward; const sp=R.shipPos.toArray();
      const toE=e.pos.map((v,i)=>v-sp[i]); const dl=Math.hypot(...toE); const dot=toE[0]*f.x+toE[1]*f.y+toE[2]*f.z;
      const perp=toE.map((v,i)=>v-f.toArray()[i]*dot);
      return {hull:e.hull,perp:Math.round(Math.hypot(...perp)*10)/10,dist:Math.round(dl),speed:Math.round(R.speed),boltsFired:R.boltsFired,input:R.input,settings:R.settings};})()`).catch(e => ({ err: e.message }));
    log(label + ' ' + JSON.stringify(g));
    if (g.hull <= 0) break;
    await evl(`window.__RR.parkPlayer(); window.__RR.repinEnemy(${eidOn},220,0,0)`).catch(() => {});
  }
  await key('KeyS', false);
  await sleep(350);
  const hull1 = await evl('window.__RR.enemies[' + eidOn + '].hull');
  log(label + ' RESULT hull ' + hull0 + '->' + hull1);
  await evl('window.__RR.unpinEnemy(' + eidOn + ')');
}
async function trialPolish(label) {
  // EXACT polish-probe sequence: off-target pin + 4.5s hold, resetHeading,
  // on-target pin, park+repin@1000ms firing 12s wall. Logs per-repin hull.
  await evl('window.__RR.setAutoLevelEnabled(true)');
  const baseQ = await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()");
  async function resetHeading(level) {
    if (level) await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    else await evl(`window.__RR.shipQuat.set(${baseQ.join(',')}); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})`);
    for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await send('Input.dispatchKeyEvent', { type: 'keyUp', code: c, key: c, windowsVirtualKeyCode: 0, nativeVirtualKeyCode: 0 });
    await sleep(level ? 800 : 350);
  }
  await resetHeading(false);
  const eidOff = await evl('window.__RR.pinEnemyAhead(300,42,0)');
  log(label + ' eidOff=' + eidOff);
  await key('KeyS', true); await sleep(4500); await key('KeyS', false); await sleep(350);
  await evl('window.__RR.unpinEnemy(' + eidOff + ')');
  await resetHeading(false);
  let eidOn = await evl('window.__RR.pinEnemyAhead(220,0,0)');
  log(label + ' eidOn=' + eidOn);
  if (eidOn < 0) { eidOn = eidOff; await evl('window.__RR.restoreEnemy(' + eidOn + ')'); await evl('window.__RR.repinEnemy(' + eidOn + ',220,0,0)'); log(label + ' fallback slot=' + eidOn); }
  const hull0 = await evl('window.__RR.enemies[' + eidOn + '].hull');
  log(label + ' hullOn0=' + hull0);
  await evl('window.__RR.setThrottle(28,1); window.__RR.parkPlayer()');
  await key('KeyS', true);
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    await sleep(1000);
    const hb = await evl('window.__RR.enemies[' + eidOn + '].hull').catch(() => -1);
    const g = await evl(`(()=>{const R=window.__RR; const e=R.enemies[${eidOn}]; const f=R.forward; const sp=R.shipPos.toArray();
      const toE=e.pos.map((v,i)=>v-sp[i]); const dl=Math.hypot(...toE); const dot=toE[0]*f.x+toE[1]*f.y+toE[2]*f.z;
      const perp=toE.map((v,i)=>v-f.toArray()[i]*dot);
      return {hull:e.hull,perp:Math.round(Math.hypot(...perp)*10)/10,dist:Math.round(dl),speed:Math.round(R.speed),boltsFired:R.boltsFired,evel:e.vel.map(v=>Math.round(v))};})()`).catch(e => ({ err: e.message }));
    log(label + ' hb=' + hb + ' ' + JSON.stringify(g));
    if (hb <= 0) break;
    await evl(`window.__RR.parkPlayer(); window.__RR.repinEnemy(${eidOn},220,0,0)`).catch(() => {});
  }
  await key('KeyS', false);
  await sleep(350);
  const hull1 = await evl('window.__RR.enemies[' + eidOn + '].hull');
  log(label + ' RESULT hull ' + hull0 + '->' + hull1);
  await evl('window.__RR.unpinEnemy(' + eidOn + ')');
}
async function trialStill(label) {
  // STILL SHIP: velocity zeroed every 200ms (parkPlayer + repin). Removes
  // ship-motion + enemy-orbit entirely: bolts MUST hit a frozen target.
  await evl('window.__RR.setAutoLevelEnabled(true)');
  const baseQ = await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()");
  await evl(`window.__RR.shipQuat.set(${baseQ.join(',')}); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})`);
  await evl('window.__RR.setThrottle(28,1); window.__RR.parkPlayer()');
  await sleep(350);
  const eid = await evl('window.__RR.pinEnemyAhead(220,0,0)');
  const hull0 = await evl('window.__RR.enemies[' + eid + '].hull');
  log(label + ' eid=' + eid + ' hull0=' + hull0);
  await key('KeyS', true);
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    await sleep(200);
    await evl(`window.__RR.parkPlayer(); window.__RR.repinEnemy(${eid},220,0,0)`).catch(() => {});
    const g = await evl(`(()=>{const R=window.__RR; const e=R.enemies[${eid}]; const f=R.forward; const sp=R.shipPos.toArray();
      const toE=e.pos.map((v,i)=>v-sp[i]); const dl=Math.hypot(...toE);
      const dot=toE[0]*f.x+toE[1]*f.y+toE[2]*f.z;
      const perp=toE.map((v,i)=>v-f.toArray()[i]*dot);
      const pd=Math.hypot(perp[0],perp[1],perp[2]);
      return {hull:e.hull,dist:Math.round(dl),align:Math.round((dot/dl)*1000)/1000,perp:Math.round(pd*10)/10,
        evel:e.vel.map(v=>Math.round(v)),speed:Math.round(R.speed),boltsFired:R.boltsFired,
        bolts:R.bolts.filter(b=>!b.hostile).slice(0,2).map(b=>b.pos.map(v=>Math.round(v))),
        ePos:e.pos.map(v=>Math.round(v)), shipPos:sp.map(v=>Math.round(v))};})()`).catch(e => ({ err: e.message }));
    log(label + ' ' + JSON.stringify(g));
  }
  await key('KeyS', false);
  await sleep(500);
  const hull1 = await evl('window.__RR.enemies[' + eid + '].hull');
  log(label + ' RESULT hull ' + hull0 + '->' + hull1);
  await shot(label + '-end.png');
  await evl('window.__RR.unpinEnemy(' + eid + ')');
}
async function trialFrozen(label) {
  // Frozen target: repin every 250ms + zero its velocity after each repin
  // (repin already zeroes vel). If bolts still miss, geometry is broken.
  await evl('window.__RR.setAutoLevelEnabled(true)');
  const baseQ = await evl("(()=>{const R=window.__RR;const q=R.shipQuat;return[q.x,q.y,q.z,q.w];})()");
  await evl(`window.__RR.shipQuat.set(${baseQ.join(',')}); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})`);
  await sleep(350);
  const eid = await evl('window.__RR.pinEnemyAhead(220,0,0)');
  const hull0 = await evl('window.__RR.enemies[' + eid + '].hull');
  log(label + ' eid=' + eid + ' hull0=' + hull0);
  await key('KeyS', true);
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    await sleep(250);
    await evl('window.__RR.repinEnemy(' + eid + ',220,0,0)').catch(() => {});
    const g = await evl(`(()=>{const R=window.__RR; const e=R.enemies[${eid}]; const f=R.forward; const sp=R.shipPos.toArray();
      const toE=e.pos.map((v,i)=>v-sp[i]); const dl=Math.hypot(...toE);
      const perp=toE.map((v,i)=>v-(f.x*toE[0]+f.y*toE[1]+f.z*toE[2])*0 - (dl*(f.x*toE[0]+f.y*toE[1]+f.z*toE[2])/dl)*0);
      return {hull:e.hull,dist:Math.round(dl),align:Math.round(((toE[0]*f.x+toE[1]*f.y+toE[2]*f.z)/dl)*1000)/1000,
        evel:e.vel.map(v=>Math.round(v)),boltsFired:R.boltsFired};})()`).catch(e => ({ err: e.message }));
    log(label + ' ' + JSON.stringify(g));
  }
  await key('KeyS', false);
  await sleep(500);
  const hull1 = await evl('window.__RR.enemies[' + eid + '].hull');
  log(label + ' RESULT hull ' + hull0 + '->' + hull1);
  await shot(label + '-end.png');
  await evl('window.__RR.unpinEnemy(' + eid + ')');
}
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8093'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8093/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9231', '--user-data-dir=/tmp/rr-cdp-phdiag', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9231/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
  const page = list.find(t => t.type === 'page');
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
  await sleep(4000);
  const lb = await evl("(()=>{const e=document.getElementById('launchBtn');const b=e.getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}})()");
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  await sleep(90);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) { if (await evl('window.__RR.state()===2').catch(() => false)) break; await sleep(300); }
  log('state=' + await evl('window.__RR.state()'));
  await sleep(1500);
  await trialInvert('trial-invert');
  log('SUMMARY exceptions=' + exceptions.length + ' consoleErrs=' + consoleErrs.length);
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.log'), LOG.join('\n'));
  try { if (ws) ws.close(); } catch (_) {}
  try { if (chrome) chrome.kill(); } catch (_) {}
  try { if (server) server.kill(); } catch (_) {}
}
main().catch(e => { console.error(e); try { chrome && chrome.kill(); } catch (_) {} try { server && server.kill(); } catch (_) {} process.exit(2); });

