// R4 STRETCH PROBE (Part 4.3/4.4): steep-pitch recovery + boundary corner.
// Usage: node tools/r4-stretch-probe.js <prefix>
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'shots');
const PREFIX = process.argv[2] || 'r4stretch';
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
const KEYS = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], Space: [' ', 32], KeyS: ['s', 83] };
async function key(c, d) { const k = KEYS[c]; await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] }); }
async function releaseAll() { for (const c of Object.keys(KEYS)) await key(c, false); }
const results = {};
function verdict(n, p, d) { results[n] = { pass: !!p, detail: String(d) }; log((p ? 'PASS ' : 'FAIL ') + n + ' ' + d); }
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8105'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8105/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9238', '--user-data-dir=/tmp/rr-cdp-' + PREFIX, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9238/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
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
  await send('Page.navigate', { url: 'http://127.0.0.1:8105/' });
  await sleep(4000);
  await evl("document.getElementById('launchBtn').click()");
  const ok = await waitFor('window.__RR.state()===2', 90000, 'combat');
  log('RACE ok=' + ok);
  await sleep(1200);
  // Steep pitch (polar) recovery: hold ArrowUp to near-vertical, release,
  // auto-level must restore up.y > 0.85 (horizon readability returns).
  await evl("window.__RR.setThrottle(160,1); window.__RR.setAutoLevelEnabled(true)");
  await key('ArrowUp', true);
  let maxFy = 0;
  const tp0 = Date.now();
  while (Date.now() - tp0 < 25000) {
    const f = await evl("window.__RR.forward.y").catch(() => 0);
    maxFy = Math.max(maxFy, f || 0);
    if (f > 0.93) break;
    await sleep(250);
  }
  await releaseAll();
  await shot('pitch-steep.png');
  const up0 = await evl("window.__RR.upVec.y").catch(() => null);
  let upRec = up0;
  const tr0 = Date.now();
  while (Date.now() - tr0 < 20000) {
    await sleep(400);
    upRec = await evl("window.__RR.upVec.y").catch(() => upRec);
    if (upRec > 0.85) break;
  }
  verdict('steep-pitch-recovery', maxFy > 0.8 && upRec > 0.85, 'maxFwdY=' + maxFy.toFixed(2) + ' upY@release=' + (up0 != null ? up0.toFixed(2) : '?') + ' upYrecovered=' + (upRec != null ? upRec.toFixed(2) : '?'));
  await shot('pitch-recovered.png');
  // Boundary: aim directly away from ARENA_CENTER, full throttle+boost.
  // Warning must show, fraction must rise, distance must plateau (gentle
  // push, no dead-end pocket, no NaN, no sudden stop).
  await evl("(()=>{const R=window.__RR;const T=R.THREE;const c=new T.Vector3(-400,200,1200);const out=R.shipPos.clone().sub(c).normalize();const tgt=R.shipPos.clone().addScaledVector(out,1000);const m=new T.Matrix4().lookAt(R.shipPos,tgt,new T.Vector3(0,1,0));R.shipQuat.setFromRotationMatrix(m);R.setThrottle(340,1);return 1;})()");
  await key('Space', true);
  let maxBfrac = 0, sawWarn = false, maxCenterDist = 0, nan = false;
  const tb0 = Date.now();
  while (Date.now() - tb0 < 60000) {
    await sleep(500);
    const s = await evl("(()=>{const R=window.__RR;const d=R.shipPos.distanceTo(new R.THREE.Vector3(-400,200,1200));return{bf:R.boundaryFraction,cd:d,sp:R.speed,warn:(document.getElementById('warnTxt')||{}).textContent||'',finite:isFinite(R.shipPos.x+R.shipPos.y+R.shipPos.z)}})()").catch(() => null);
    if (s) {
      maxBfrac = Math.max(maxBfrac, s.bf || 0);
      maxCenterDist = Math.max(maxCenterDist, s.cd || 0);
      if (s.warn && /COMBAT ZONE|TURN BACK/.test(s.warn)) sawWarn = true;
      if (!s.finite) nan = true;
    }
    if (maxBfrac > 0.9) break;
  }
  await releaseAll();
  await shot('boundary.png');
  verdict('boundary-warn-and-plateau', maxBfrac > 0.5 && sawWarn && !nan && maxCenterDist < 6000, 'maxBfrac=' + maxBfrac.toFixed(2) + ' sawWarn=' + sawWarn + ' maxCenterDist=' + Math.round(maxCenterDist) + ' nan=' + nan);
  verdict('zero-exceptions', exceptions.length === 0 && consoleErrs.length === 0, 'exceptions=' + exceptions.length + ' consoleErrs=' + consoleErrs.length);
  const passes = Object.values(results).filter(r => r.pass).length;
  log('STRETCH RESULT ' + passes + '/' + Object.keys(results).length + ' PASS');
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.json'), JSON.stringify({ results, exceptions, consoleErrs }, null, 2));
  fs.writeFileSync(path.join(SHOTS, PREFIX + '.log'), LOG.join('\n'));
  try { if (ws) ws.close(); } catch (_) {}
  try { if (chrome) chrome.kill(); } catch (_) {}
  try { if (server) server.kill(); } catch (_) {}
  process.exit(passes === Object.keys(results).length ? 0 : 1);
}
main().catch(e => { console.error(e); try { chrome && chrome.kill(); } catch (_) {} try { server && server.kill(); } catch (_) {} process.exit(2); });
