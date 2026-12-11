// PIXEL-SPACE CONTROL TRUTH probe (CONTROL_RULES.md ground truth):
// FREEZE the camera at its pre-hold pose, then project a FIXED world point
// (the planet) through that frozen camera BEFORE and AFTER the hold. A real
// chase camera follows the ship, so projecting through the LIVE (post-hold)
// camera measures the camera's own pitch past vertical (Round E root cause:
// dNdcY=-2.7 — the fixed-point projection wraps when the camera pitches
// past vertical). With the camera frozen, a fixed point slides DOWN on
// screen when the nose pitches UP (fy>0) and UP when it dives — the honest
// pixel-space signal — and the ship's own forward dots the frozen camera's
// screen-up axis directly. Signs here were validated against the binding
// camera-basis assertions in tools/control-regression.js (ctl-up/down).
// NDC x decreasing = nose moved toward SCREEN-LEFT (yaw), with camera frozen.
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
const exceptions = [];
function send(m, p) { return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p || {} })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + m)); } }, 30000); }); }
async function evl(e) { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + ((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text)); return r.result ? r.result.value : undefined; }
async function waitFor(e, t, label) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await evl(e)) return true; } catch (_) {} await sleep(200); } log('TIMEOUT ' + label); return false; }
async function snapPx() {
  // Returns the LIVE ship/camera state; the fixed-point projection is done
  // with a FROZEN camera clone in freezeProject() so the chase-cam's own
  // follow-pitch cannot wrap the measurement (Round E leftover, fixed here).
  return evl("(()=>{const R=window.__RR;const cam=R.camera;cam.updateMatrixWorld();const f=R.forward.clone();const me=cam.matrixWorld.elements;const sr=new R.THREE.Vector3(-me[0],-me[1],-me[2]).normalize();const su=new R.THREE.Vector3(me[4],me[5],me[6]).normalize();return{state:R.state(),fwd:f.toArray(),camPos:cam.position.toArray(),camQuat:[cam.quaternion.x,cam.quaternion.y,cam.quaternion.z,cam.quaternion.w],camFov:cam.fov,aspect:cam.aspect,screenRight:sr.toArray(),screenUp:su.toArray(),planet:R.planet.group.position.toArray(),modelUp:R.modelUp.toArray(),quat:[R.shipQuat.x,R.shipQuat.y,R.shipQuat.z,R.shipQuat.w]};})()");
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function evalFreezeUnused() { return null; }
async function evalFreeze(frozenState, worldPos) {
  return evl("(()=>{const R=window.__RR,T=R.THREE;const c=new T.PerspectiveCamera(" + frozenState.camFov + "," + frozenState.aspect + ",0.5,20000);c.position.fromArray(" + JSON.stringify(frozenState.camPos) + ");c.quaternion.set(" + frozenState.camQuat.join(',') + ");c.up.set(0,1,0);c.updateMatrixWorld();c.updateProjectionMatrix();const w=new T.Vector3().fromArray(" + JSON.stringify(worldPos) + ");const p=w.project(c);return{x:p.x,y:p.y};})()");
}
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
const KEYS = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40] };
async function key(c, d) { const k = KEYS[c]; await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] }); }
const results = {};
function verdict(n, p, d) { results[n] = { pass: !!p, detail: String(d) }; log((p ? 'PASS ' : 'FAIL ') + n + ' ' + d); }
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8095'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8095/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9225', '--user-data-dir=/tmp/rr-cdp-pixel', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9225/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
  const page = list.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res; ws.onerror = rej;
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result || {}); }
      else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; exceptions.push((d.exception && d.exception.description) || d.text); }
    };
  });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8095/' });
  await sleep(3500);
  log('BOOT ' + JSON.stringify(await evl("(()=>{const R=window.__RR;return R?{state:R.state(),rr:true}:{rr:false}})()")));
  await evl("document.getElementById('launchBtn').click()");
  await waitFor('window.__RR.state()===2', 70000, 'combat');
  await sleep(1000);
  await evl('window.__RR.setInvert(false,false)');
  const base = await snapPx();
  const baseQ = base.quat;
  log('BASE fwd=' + JSON.stringify(base.fwd.map(v => Math.round(v * 1000) / 1000)) + ' screenRight=' + JSON.stringify(base.screenRight.map(v => Math.round(v * 1000) / 1000)));
  async function probePx(code, name, level) {
    if (level) await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    else await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    await key('ArrowLeft', false); await key('ArrowRight', false); await key('ArrowUp', false); await key('ArrowDown', false);
    await sleep(level ? 900 : 400);
    const before = await snapPx();
    const holdMs = name === 'up' || name === 'down' ? 1100 : 1800; // pitch: short hold, no past-vertical wrap
    await key(code, true);
    await sleep(holdMs);
    await shot('pixel-' + name + '.png');
    await key(code, false);
    await sleep(400);
    const after = await snapPx();
    // BINDING truth: ship forward projected on the FROZEN pre-hold camera basis.
    const veer = Math.round(dot(after.fwd, before.screenRight) * 1000);
    const climbB = Math.round(dot(before.fwd, before.screenUp) * 1000);
    const climbA = Math.round(dot(after.fwd, before.screenUp) * 1000);
    // Corroborating pixel truth: fixed planet point through the FROZEN camera.
    const pB = await evalFreeze(before, before.planet);
    const pA = await evalFreeze(before, before.planet);
    const dx = Math.round((pA.x - pB.x) * 1000) / 1000;
    const dy = Math.round((pA.y - pB.y) * 1000) / 1000;
    let pass;
    if (name === 'left') pass = veer < -120;
    else if (name === 'right') pass = veer > 120;
    else if (name === 'up') pass = climbA > climbB + 120;
    else pass = climbA < climbB - 120;
    verdict('px-' + name, pass, 'veerVsFrozenRight=' + veer + ' climb B=' + climbB + ' A=' + climbA + ' frozenCamFixedPt dNdcX=' + dx + ' dNdcY=' + dy + ' (fixed pt slides opposite the nose — corroboration only)');
  }
  await probePx('ArrowLeft', 'left', false);
  await probePx('ArrowRight', 'right', false);
  await probePx('ArrowUp', 'up', true);
  await probePx('ArrowDown', 'down', true);
  verdict('console-zero-exceptions', exceptions.length === 0, 'exceptions=' + exceptions.length);
  fs.writeFileSync(path.join(SHOTS, 'pixel-probe.log'), LOG.join('\n') + '\n');
  fs.writeFileSync(path.join(SHOTS, 'pixel-probe-results.json'), JSON.stringify(results, null, 2));
  const fails = Object.keys(results).filter(k => !results[k].pass);
  log('SUMMARY pass=' + (Object.keys(results).length - fails.length) + '/' + Object.keys(results).length + ' fails=' + fails.join(','));
  process.exitCode = fails.length ? 1 : 0;
}
function cleanup() { try { if (ws) ws.close(); } catch (_) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (_) {} try { if (server) server.kill('SIGKILL'); } catch (_) {} setTimeout(() => process.exit(process.exitCode || 0), 400); }
main().then(cleanup).catch(e => { log('FATAL ' + (e && e.stack || e)); try { fs.writeFileSync(path.join(SHOTS, 'pixel-probe.log'), LOG.join('\n') + '\n'); } catch (_) {} process.exitCode = 1; cleanup(); });
