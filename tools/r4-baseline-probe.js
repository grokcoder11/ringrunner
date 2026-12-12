// R4 BASELINE/AFTER PROBE: organic real-key pursuit, samples indicators/enemies/powerups.
// Usage: node tools/r4-baseline-probe.js <prefix> [seconds]
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'shots');
const PREFIX = process.argv[2] || 'r4base';
const RUN_SEC = parseInt(process.argv[3] || '150', 10) * 1000;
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
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, PREFIX + '-' + n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
const KEYS = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], Space: [' ', 32], KeyS: ['s', 83], KeyD: ['d', 68], KeyF: ['f', 70] };
async function key(c, d) { const k = KEYS[c]; await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] }); }
async function releaseAll() { for (const c of Object.keys(KEYS)) await key(c, false); }
async function steer() {
  return evl("(()=>{const R=window.__RR;const T=R.THREE;const cam=R.camera;cam.updateMatrixWorld();let best=null,bs=1e18;R.enemies.forEach(e=>{if(!e.active||e.dead)return;const v=new T.Vector3().fromArray(e.pos);const d=R.shipPos.distanceTo(v);const lead=v.clone().addScaledVector(new T.Vector3().fromArray(e.vel), d/900*0.7);const p=lead.project(cam);if(p.z<1){const score=Math.abs(p.x)+Math.abs(p.y)+d/4000;if(score<bs){bs=score;best={x:p.x,y:p.y,dist:d};}}});return best;})()").catch(() => null);
}
async function sample() {
  return evl("(()=>{const R=window.__RR;const ind=R.indicators||[];const on=ind.filter(i=>i.onScreen).length;const off=ind.filter(i=>!i.onScreen).length;const cons={};R.enemies.forEach(e=>{if(e.active&&!e.dead)cons[e.type||'fighter']=(cons[e.type||'fighter']||0)+1;});const pu={};(R.powerups||[]).forEach(p=>{if(p.active)pu[p.type]=(pu[p.type]||0)+1;});return{state:R.state(),wave:R.wave,onScreen:on,offScreen:off,simT:R.missionTime,kills:R.kills,score:R.score,hull:R.hull,cons:cons,pu:pu,boltsFired:R.boltsFired,distPlanet:R.distToPlanet,bfrac:R.boundaryFraction};})()").catch(() => null);
}
async function bootRace(port) {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), String(port)], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:' + port + '/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9235', '--user-data-dir=/tmp/rr-cdp-' + PREFIX, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9235/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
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
  await send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' });
  await sleep(4000);
  log('BOOT ' + JSON.stringify(await evl("(()=>{const R=window.__RR;return R?{state:R.state(),rr:true,rev:R.THREE.REVISION}:null})()").catch(() => null)));
  await shot('01-title.png');
  const lb = await evl("(()=>{const e=document.getElementById('launchBtn');const b=e.getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}})()");
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  await sleep(90);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: lb.x, y: lb.y, button: 'left', clickCount: 1 });
  const okRace = await waitFor('window.__RR.state()===2', 90000, 'combat state');
  log('RACE ok=' + okRace);
  return okRace;
}

async function main() {
  const okRace = await bootRace(8098);
  const combatStart = Date.now();
  await sleep(1200); await shot('02-chase.png');
  let samples = 0, onSamples = 0, longestNo = 0, curNo = 0, firstKillT = -1, firstEngageT = -1, prevKills = 0;
  // v2: sim-time metrics — the headless sim runs far slower than wall clock,
  // so wall-seconds overstated no-target stretches (r4after1's 48s). Track
  // missionTime deltas per sample; also count off-screen hostiles per sample.
  let lastSimT = 0, simNo = 0, longestNoSim = 0, offSamples = 0, off2Samples = 0;
  const archetypes = {}, puSeen = {}, activeMax = {};
  const t0 = Date.now();
  let shotN = 3;
  let puChaseUntil = 0;
  while (Date.now() - t0 < RUN_SEC) {
    // v2 pickup chase: eval the nearest front pickup FIRST; while chasing
    // (<1000u) pickup steering wins over enemy steering for ~5s wall so
    // real-key flight actually arrives (the old post-sample key press was
    // overwritten by the next loop's releaseAll+steer).
    const puDir = await evl("(()=>{const R=window.__RR;let best=null,bd=1e9;R.powerups.forEach(p=>{if(!p.active)return;const v=new R.THREE.Vector3().fromArray(p.pos);const d=R.shipPos.distanceTo(v);if(d<bd){bd=d;best=v;}});if(!best)return null;const pr=best.clone().project(R.camera);return{dist:bd,x:pr.x,y:pr.y};})()").catch(() => null);
    if (puDir && puDir.dist < 1000) puChaseUntil = Date.now() + 5000;
    const cmd = await steer();
    await releaseAll();
    if (Date.now() < puChaseUntil && puDir) {
      if (puDir.x < -0.08) await key('ArrowLeft', true); else if (puDir.x > 0.08) await key('ArrowRight', true);
      if (puDir.y > 0.08) await key('ArrowUp', true); else if (puDir.y < -0.08) await key('ArrowDown', true);
      if (puDir.dist > 250) await key('Space', true);
      if (cmd && cmd.dist < 400) await key('KeyS', true);
    } else if (cmd) {
      if (firstEngageT < 0) firstEngageT = (Date.now() - combatStart) / 1000;
      if (cmd.x < -0.07) await key('ArrowLeft', true); else if (cmd.x > 0.07) await key('ArrowRight', true);
      if (cmd.y > 0.07) await key('ArrowUp', true); else if (cmd.y < -0.07) await key('ArrowDown', true);
      if (cmd.dist < 950) await key('KeyS', true);
      if (cmd.dist > 520) await key('Space', true);
    } else {
      const dir = await evl("(()=>{const R=window.__RR;const ind=(R.indicators||[]).filter(i=>!i.onScreen).sort((a,b)=>a.distM-b.distM)[0];if(!ind)return null;return{deg:ind.dirDeg};})()").catch(() => null);
      if (dir) {
        if (dir.deg < -40) await key('ArrowLeft', true); else if (dir.deg > 40) await key('ArrowRight', true);
        if (dir.deg < -140 || dir.deg > 140) { if (Math.random() < 0.5) await key('KeyF', true); }
      }
    }
    const s = await sample();
    if (s && s.state === 2) {
      samples++;
      if (s.onScreen >= 1) { onSamples++; curNo = 0; } else { curNo++; longestNo = Math.max(longestNo, curNo); }
      // v2 sim-time tracking (headless wall clock runs ~5x slower than sim)
      const dSim = Math.max(0, (s.simT || 0) - lastSimT); lastSimT = s.simT || lastSimT;
      if (s.onScreen >= 1) simNo = 0; else { simNo += dSim; longestNoSim = Math.max(longestNoSim, simNo); }
      if ((s.offScreen || 0) >= 1) offSamples++;
      if ((s.offScreen || 0) >= 2) off2Samples++;
      for (const k in s.cons) { archetypes[k] = true; activeMax[k] = Math.max(activeMax[k] || 0, s.cons[k]); }
      for (const k in s.pu) puSeen[k] = true;
      if (s.kills > prevKills) { prevKills = s.kills; if (firstKillT < 0) firstKillT = (Date.now() - combatStart) / 1000; }
    }
    // R4 after-measurement v2 (this run): NO damage assist. The old line
    // (damageEnemyById 45 @ 35%/sample) was a debug-kill shortcut that hid
    // the engagement problem: kills inflated while real flying still spent
    // most time with nothing on screen. This run measures pure organic play
    // (real keys only) — kills come from real phaser fire or not at all.
    // (pickup chase handled at loop top, v2)
    if (shotN <= 6 && Math.random() < 0.22) { await shot('0' + shotN + '-combat.png'); shotN++; }
    const st = await evl('window.__RR.state()').catch(() => -1);
    if (st !== 2) { log('left combat state=' + st); break; }
    await sleep(240);
  }
  await releaseAll();
  await sleep(700);
  await shot('07-end.png');
  const fin = await evl('(()=>{const R=window.__RR;return{state:R.state(),kills:R.kills,score:R.score,hull:R.hull,wave:R.wave,powerupStats:R.powerupStats?{spawns:R.powerupStats.spawns,pickups:R.powerupStats.pickups,despawns:R.powerupStats.despawns,activeAtEnd:R.powerups.filter(p=>p.active).map(p=>p.type)}:null}})()').catch(() => null);
  const result = {
    prefix: PREFIX, samples, onScreenSamples: onSamples,
    pctOnScreen: samples ? Math.round(1000 * onSamples / samples) / 10 : 0,
    longestNoTargetSec: Math.round(longestNo * 0.24 * 10) / 10,
    longestNoTargetSimSec: Math.round(longestNoSim * 10) / 10,
    pctSamplesOffScreen1Plus: samples ? Math.round(1000 * offSamples / samples) / 10 : 0,
    pctSamplesOffScreen2Plus: samples ? Math.round(1000 * off2Samples / samples) / 10 : 0,
    simMissionTimeAtEnd: lastSimT,
    timeToFirstEngagementSec: firstEngageT < 0 ? null : Math.round(firstEngageT * 10) / 10,
    timeToFirstKillSec: firstKillT < 0 ? null : Math.round(firstKillT * 10) / 10,
    archetypesSeen: Object.keys(archetypes), activeMaxByType: activeMax,
    powerupTypesSeenActive: Object.keys(puSeen), final: fin,
    exceptions: exceptions.length, consoleErrs: consoleErrs.length
  };
  log('RESULT ' + JSON.stringify(result));
  log('exceptions=' + exceptions.length + ' consoleErrs=' + consoleErrs.length + (exceptions[0] ? ' first=' + exceptions[0] : ''));
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.json'), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.log'), LOG.join('\n'));
  try { if (ws) ws.close(); } catch (_) {}
  try { if (chrome) chrome.kill(); } catch (_) {}
  try { if (server) server.kill(); } catch (_) {}
  process.exit(0);
}
main().catch(e => { console.error(e); try { chrome && chrome.kill(); } catch (_) {} try { server && server.kill(); } catch (_) {} process.exit(2); });
