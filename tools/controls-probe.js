// Focused controls probe: real CDP key events only (Left/Right/Up/Down).
// Resets orientation to the race-start quaternion before each key, polls
// for the countdown to finish (headless fps is low), screenshots each turn.
// Verdicts: Left veers screen-left + banks in, Right mirrors, pitch follows
// the user stick-forward report (Up nose-down). Logs shots/controls-probe.log.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const LOG = []; const log = s => { const l = new Date().toISOString() + ' ' + s; LOG.push(l); console.log(l); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej); }); }
let server = null, chrome = null, ws = null, msgId = 0; const pending = new Map();
const exceptions = [], consoleErrs = [];
function send(m, p) { return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p || {} })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + m)); } }, 30000); }); }
async function evl(e) { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + ((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text)); return r.result ? r.result.value : undefined; }
async function waitFor(e, t, label) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await evl(e)) return true; } catch (_) {} await sleep(200); } log('TIMEOUT ' + label); return false; }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fmt = v => '[' + v.map(x => Math.round(x * 1000) / 1000).join(',') + ']';
async function snap() { return evl("(()=>{const R=window.__RR;const f=R.forward;const camF=new THREE.Vector3();R.camera.getWorldDirection(camF);const worldUp=new THREE.Vector3(0,1,0);const sr=new THREE.Vector3().crossVectors(camF,worldUp).normalize().negate();const su=new THREE.Vector3().crossVectors(camF,sr).normalize();const mu=R.modelUp;return{state:R.state(),speed:R.speed,fwd:f.toArray(),camFwd:camF.toArray(),screenRight:sr.toArray(),screenUp:su.toArray(),modelUp:mu.toArray(),quat:[R.shipQuat.x,R.shipQuat.y,R.shipQuat.z,R.shipQuat.w]};})()"); }
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
const KEYS = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40] };
async function key(c, d) { const k = KEYS[c]; await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] }); }
async function hold(c, ms) { await key(c, true); const t0 = Date.now(); let done = false; while (Date.now() - t0 < ms) { if (!done && Date.now() - t0 > ms * 0.6) { await shot('ctl-' + c.toLowerCase() + '.png'); done = true; } await sleep(120); } await key(c, false); await sleep(500); }
const results = {};
function verdict(n, p, d) { results[n] = { pass: !!p, detail: String(d) }; log((p ? 'PASS ' : 'FAIL ') + n + ' ' + d); }
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8093'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const t0 = Date.now(); while (Date.now() - t0 < 10000) { try { if ((await fetch('http://127.0.0.1:8093/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=960,600', '--remote-debugging-port=9223', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9223/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
  const page = list.find(t => t.type === 'page'); if (!page) throw new Error('no page target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result || {}); } else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; exceptions.push((d.exception && d.exception.description) || d.text); } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrs.push(m.params.args.map(a => a.value || a.description || '').join(' ')); }; });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8093/' });
  await sleep(3500);
  log('BOOT ' + JSON.stringify(await evl("(()=>{const R=window.__RR;return R?{state:R.state(),rr:true}:{rr:false}})()")));
  await evl("document.getElementById('launchBtn').click()");
  await waitFor('window.__RR.state()===2', 60000, 'race state');
  await sleep(800);
  const base = await snap(); const baseQ = base.quat;
  log('BASE fwd=' + fmt(base.fwd) + ' screenRight=' + fmt(base.screenRight) + ' state=' + base.state);
  async function probe(code, name) {
    // Level-orientation baseline for pitch keys: spawn already pitches the
    // nose up ~21deg, so measuring Up/Down from spawn conflates "level out"
    // with direction. Reset to identity (level, facing -Z world) first.
    if (code === 'ArrowUp' || code === 'ArrowDown') {
      await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,brake:false})');
      await sleep(700); // let chase cam settle on the level heading
    } else {
      await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,brake:false})');
      await sleep(250);
    }
    const before = await snap();
    await hold(code, 1400);
    const after = await snap();
    // Screen-space truth: screenRight = -(camFwd x worldUp) (three.js camera
    // right; verified against the chase-cam up), screenUp = right x camFwd.
    // Left key must veer NEGATIVE along screenRight (toward screen-left) and
    // the model's top must lean NEGATIVE (toward screen-left) = bank into turn.
    const veer = Math.round(dot(after.fwd, before.screenRight) * 1000);
    const leanB = Math.round(dot(before.modelUp, before.screenRight) * 1000), leanA = Math.round(dot(after.modelUp, before.screenRight) * 1000);
    const climbB = Math.round(dot(before.fwd, before.screenUp) * 1000), climbA = Math.round(dot(after.fwd, before.screenUp) * 1000);
    let pass;
    if (name === 'ctl-left') pass = veer < -120 && leanA < leanB - 120;
    else if (name === 'ctl-right') pass = veer > 120 && leanA > leanB + 120;
    else if (name === 'ctl-up') pass = climbA < climbB - 120;
    else pass = climbA > climbB + 120;
    verdict(name, pass, 'fwdB=' + fmt(before.fwd) + ' fwdA=' + fmt(after.fwd) + ' veerVsScreenRight(plus=right)=' + veer + '/1000 climbVsScreenUp B=' + climbB + ' A=' + climbA + '/1000 modelTopVsScreenRight B=' + leanB + ' A=' + leanA + '/1000 (bank-in: Left topA<topB, Right topA>topB)');
  }
  await probe('ArrowLeft', 'ctl-left');
  await probe('ArrowRight', 'ctl-right');
  await probe('ArrowUp', 'ctl-up');
  await probe('ArrowDown', 'ctl-down');
  verdict('console-zero-exceptions', exceptions.length === 0 && consoleErrs.length === 0, 'exceptions=' + exceptions.length + ' consoleErrors=' + consoleErrs.length);
  if (exceptions.length) log('EXCEPTIONS ' + JSON.stringify(exceptions));
  fs.writeFileSync(path.join(SHOTS, 'controls-results.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(SHOTS, 'controls-probe.log'), LOG.join('\n') + '\n');
}
function cleanup() { try { if (ws) ws.close(); } catch (_) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (_) {} try { if (server) server.kill('SIGKILL'); } catch (_) {} setTimeout(() => process.exit(0), 400); }
main().then(cleanup).catch(e => { log('FATAL ' + (e && e.stack || e)); try { fs.writeFileSync(path.join(SHOTS, 'controls-results.json'), JSON.stringify(results, null, 2)); fs.writeFileSync(path.join(SHOTS, 'controls-probe.log'), LOG.join('\n') + '\n'); } catch (_) {} cleanup(); });
