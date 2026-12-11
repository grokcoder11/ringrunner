// PIXEL-SPACE CONTROL TRUTH probe (CONTROL_RULES.md ground truth):
// project (shipPos + forward*300) with the REAL camera -> NDC before/after
// a real CDP key hold. NDC x decreasing = nose moved toward SCREEN-LEFT.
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
  return evl("(()=>{const R=window.__RR;const cam=R.camera;cam.updateMatrixWorld();cam.updateProjectionMatrix();const f=R.forward.clone();const ahead=R.planet.group.position.clone();const p=ahead.clone().project(cam);const me=cam.matrixWorld.elements;return{state:R.state(),ndcX:p.x,ndcY:p.y,fwd:f.toArray(),camRightX:[me[0],me[1],me[2]],modelUp:R.modelUp.toArray(),quat:[R.shipQuat.x,R.shipQuat.y,R.shipQuat.z,R.shipQuat.w]};})()");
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
  const base = await snapPx();
  const baseQ = base.quat;
  log('BASE ndcX=' + base.ndcX.toFixed(3) + ' ndcY=' + base.ndcY.toFixed(3) + ' fwd=' + JSON.stringify(base.fwd.map(v => Math.round(v * 1000) / 1000)) + ' camRightX=' + JSON.stringify(base.camRightX.map(v => Math.round(v * 1000) / 1000)));
  async function probePx(code, name, level) {
    if (level) await evl('window.__RR.shipQuat.identity(); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    else await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
    await key('ArrowLeft', false); await key('ArrowRight', false); await key('ArrowUp', false); await key('ArrowDown', false);
    await sleep(level ? 900 : 400);
    const before = await snapPx();
    await key(code, true);
    await sleep(1800);
    await shot('pixel-' + name + '.png');
    await key(code, false);
    await sleep(400);
    const after = await snapPx();
    const dx = Math.round((after.ndcX - before.ndcX) * 1000) / 1000;
    const dy = Math.round((after.ndcY - before.ndcY) * 1000) / 1000;
    let pass;
    if (name === 'left') pass = dx < -0.05;
    else if (name === 'right') pass = dx > 0.05;
    else if (name === 'up') pass = dy > 0.05;
    else pass = dy < -0.05;
    verdict('px-' + name, pass, 'dNdcX=' + dx + ' dNdcY=' + dy + ' B=(' + before.ndcX.toFixed(3) + ',' + before.ndcY.toFixed(3) + ') A=(' + after.ndcX.toFixed(3) + ',' + after.ndcY.toFixed(3) + ')');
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
