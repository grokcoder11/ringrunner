// ORGANIC PLAYTHROUGH — Round 6 endurance evidence: NO teleport/pin probes.
// Real CDP arrow steering pursues the nearest live enemy's screen position;
// S/D fired with real keys; Space boost used organically. Proves a playable
// human loop: deal damage, kill, survive. Shots -> shots/organic-*.png.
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
const KEYS = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], Space: [' ', 32], KeyS: ['s', 83], KeyD: ['d', 68] };
async function key(c, d) { const k = KEYS[c]; await send('Input.dispatchKeyEvent', { type: d ? 'keyDown' : 'keyUp', code: c, key: k[0], windowsVirtualKeyCode: k[1], nativeVirtualKeyCode: k[1] }); }
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, n), Buffer.from(r.data, 'base64')); log('SHOT ' + n); }
const results = {};
function verdict(n, p, d) { results[n] = { pass: !!p, detail: String(d) }; log((p ? 'PASS ' : 'FAIL ') + n + ' ' + d); }
async function steerCmd() {
  return evl("(()=>{const R=window.__RR;const T=R.THREE;const cam=R.camera;cam.updateMatrixWorld();let best=null,bs=1e18;R.enemies.forEach(e=>{if(!e.active||e.dead)return;const v=new T.Vector3().fromArray(e.pos);const d=R.shipPos.distanceTo(v);const lead=v.clone().addScaledVector(new T.Vector3().fromArray(e.vel), d/900*0.7);const p=lead.project(cam);if(p.z<1){const score=Math.abs(p.x)+Math.abs(p.y)+d/4000;if(score<bs){bs=score;best={x:p.x,y:p.y,dist:d,hull:e.hull};}}});return best?{dx:best.x,dy:best.y,dist:best.dist,hull:best.hull}:null;})()").catch(()=>null);
}
async function steerCmdOld() {
  return evl("(()=>{const R=window.__RR;const T=R.THREE;const cam=R.camera;cam.updateMatrixWorld();let best=null,bd=1e18;R.enemies.forEach(e=>{if(!e.active||e.dead)return;const v=new T.Vector3().fromArray(e.pos);const d=R.shipPos.distanceTo(v);const p=v.clone().project(cam);if(d<bd&&p.z<1){bd=d;best={x:p.x,y:p.y,d:bd,hull:e.hull};}});return best?{dx:best.x,dy:best.y,dist:best.d,hull:best.hull}:null;})()");
}
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8108'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8108/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9254', '--user-data-dir=/tmp/rr-cdp-r4end5', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9254/json/list'); if (list && list.length && list.find(t=>t.type==='page')) break; } catch (_) {} await sleep(300); }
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
  await send('Page.navigate', { url: 'http://127.0.0.1:8108/' });
  await sleep(3500);
  log('BOOT ' + JSON.stringify(await evl("(()=>{const R=window.__RR;return R?{state:R.state(),rr:true}:{rr:false}})()")));
  await evl("document.getElementById('launchBtn').click()");
  const okRace = await waitFor('window.__RR.state()===2', 70000, 'combat');
  verdict('organic-boot-combat', okRace, 'reached state 2=' + okRace);
  await sleep(1500);
  await shot('organic-01-start.png');
  let killsSeen = 0, hullMin = 1, shotsTaken = 0, missileUsed = false, boostUsed = false;
  const t0 = Date.now();
  let shotIdx = 2;
  while (Date.now() - t0 < 1200000) {
    const cmd = await steerCmd().catch(() => null);
    const st = await evl('(()=>{const R=window.__RR;return{state:R.state(),kills:R.kills,hull:R.hull,shield:R.shield,speed:R.speed,lock:R.lockState,ammo:R.missileAmmo}})()').catch(() => null);
    if (!st) break;
    if (st.state !== 2) { log('ORGANIC state left combat: ' + st.state); break; }
    killsSeen = Math.max(killsSeen, st.kills);
    hullMin = Math.min(hullMin, st.hull);
    for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await key(c, false);
    if (cmd) {
      if (cmd.dx < -0.06) await key('ArrowLeft', true);
      else if (cmd.dx > 0.06) await key('ArrowRight', true);
      if (cmd.dy > 0.06) await key('ArrowUp', true);
      else if (cmd.dy < -0.06) await key('ArrowDown', true);
      if (cmd.dist < 950) { await key('KeyS', true); shotsTaken++; } else await key('KeyS', false);
      if (st.lock === 'locked' && st.ammo > 0 && cmd.dist < 900) { await key('KeyD', true); missileUsed = true; } else await key('KeyD', false);
    }
    if (cmd && cmd.dist > 450) { await key('Space', true); boostUsed = true; } else if (Math.random() < 0.25) { await key('Space', true); boostUsed = true; } else await key('Space', false);
    if (shotIdx <= 5 && Math.random() < 0.3) { await shot('organic-0' + shotIdx + '-pursuit.png'); shotIdx++; }
    if (Date.now() - t0 > 1150000) break;
    await sleep(220);
  }
  for (const c of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyS', 'KeyD', 'Space']) await key(c, false);
  await sleep(600);
  await shot('organic-06-end.png');
  const fin = await evl('(()=>{const R=window.__RR;return{state:R.state(),kills:R.kills,score:R.score,hull:R.hull,wave:R.wave,speed:R.speed}})()');
  log('ORGANIC FINAL ' + JSON.stringify(fin) + ' hullMin=' + hullMin.toFixed(2) + ' missileUsed=' + missileUsed + ' boostUsed=' + boostUsed);
  verdict('organic-damage-dealt', killsSeen >= 1 || fin.score > 0, 'kills=' + fin.kills + ' score=' + fin.score + ' (pure arrow pursuit + S/D)');
  verdict('organic-survived-playable', fin.state === 2 || fin.state === 4 || fin.state === 5, 'endState=' + fin.state + ' hullMin=' + hullMin.toFixed(2) + ' wave=' + fin.wave);
  verdict('organic-weapons-used', shotsTaken > 0 && boostUsed, 'phaserTicks=' + shotsTaken + ' missileUsed=' + missileUsed + ' boostUsed=' + boostUsed);
  verdict('console-zero-exceptions', exceptions.length === 0 && consoleErrs.length === 0, 'exceptions=' + exceptions.length + ' consoleErrors=' + consoleErrs.length);
  fs.writeFileSync(path.join(SHOTS, 'r4endurance-results.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(SHOTS, 'r4endurance.log'), LOG.join('\n') + '\n');
  const fails = Object.keys(results).filter(k => !results[k].pass);
  log('SUMMARY pass=' + (Object.keys(results).length - fails.length) + '/' + Object.keys(results).length + ' fails=' + fails.join(','));
  process.exitCode = fails.length ? 1 : 0;
}
function cleanup() { try { if (ws) ws.close(); } catch (_) {} try { if (server) server.kill('SIGKILL'); } catch (_) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (_) {} setTimeout(() => process.exit(process.exitCode || 0), 400); }
main().then(cleanup).catch(e => { log('FATAL ' + (e && e.stack || e)); try { fs.writeFileSync(path.join(SHOTS, 'r4endurance.log'), LOG.join('\n') + '\n'); } catch (_) {} process.exitCode = 1; cleanup(); });
