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
  const okRace = await bootRace(8109);
  log('boot ok=' + okRace);
  await evl('window.__RR.skipToWave(3)');
  let samples=0,on=0,alive=0;
  const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    const cmd = await steer().catch(() => null);
    await releaseAll();
    if (cmd) {
      if (cmd.x < -0.07) await key('ArrowLeft', true); else if (cmd.x > 0.07) await key('ArrowRight', true);
      if (cmd.y > 0.07) await key('ArrowUp', true); else if (cmd.y < -0.07) await key('ArrowDown', true);
      if (cmd.dist < 1200) await key('KeyS', true);
      if (cmd.dist > 600) await key('Space', true);
    }
    const s = await evl("(()=>{const R=window.__RR;const ind=R.indicators||[];return{on:ind.filter(i=>i.onScreen).length,c:R.cruiser,alive:R.cruiserAlive}})()").catch(() => null);
    if (s) { samples++; if (s.on>=1) on++; if (s.alive) alive++; }
    const st = await evl('window.__RR.state()').catch(() => -1);
    if (st !== 2) { log('left combat state=' + st); break; }
    await sleep(300);
  }
  await releaseAll();
  await shot('cruiser-organic.png');
  const fin = await evl("(()=>{const R=window.__RR;return{cruiser:R.cruiser,kills:R.kills,hull:R.hull,wave:R.wave}})()").catch(() => null);
  log('CRUISER-ORGANIC samples=' + samples + ' onScreen=' + on + ' pct=' + (samples?Math.round(1000*on/samples)/10:0) + ' cruiserAliveSamples=' + alive + ' final=' + JSON.stringify(fin));
  log('exceptions=' + exceptions.length + ' consoleErrs=' + consoleErrs.length);
  try { if (ws) ws.close(); } catch (_) {}
  try { if (chrome) chrome.kill(); } catch (_) {}
  try { if (server) server.kill(); } catch (_) {}
  process.exit(0);
}
main().catch(e => { console.error(e); try { chrome && chrome.kill(); } catch (_) {} try { server && server.kill(); } catch (_) {} process.exit(2); });
