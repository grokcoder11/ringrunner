// Focused debug: why do lead-aimed hostile bolts miss a straight-flying
// player in combat-gauntlet geometry? Samples every hostile bolt's closest
// approach to the player over one soak window.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej); }); }
let server = null, chrome = null, ws = null, msgId = 0;
const pending = new Map();
function send(m, p) { return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p || {} })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + m)); } }, 30000); }); }
async function evl(e) { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + ((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text)); return r.result ? r.result.value : undefined; }
async function main() {
  server = spawn('node', [path.join(ROOT, 'game', 'serve.js'), '8098'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const t0s = Date.now();
  while (Date.now() - t0s < 10000) { try { if ((await fetch('http://127.0.0.1:8098/')).ok) break; } catch (_) {} await sleep(250); }
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1280,720', '--remote-debugging-port=9228', '--user-data-dir=/tmp/rr-cdp-debugef', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  let list = null; const c0 = Date.now();
  while (Date.now() - c0 < 15000) { try { list = await getJson('http://127.0.0.1:9228/json/list'); if (list && list.length) break; } catch (_) {} await sleep(300); }
  const page = list.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result || {}); } }; });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:8098/' });
  await sleep(3500);
  await evl("document.getElementById('launchBtn').click()");
  const t00 = Date.now();
  while (Date.now() - t00 < 70000) { if ((await evl('window.__RR.state()').catch(() => -1)) === 2) break; await sleep(300); }
  await evl('window.__RR.setHull(1)'); await evl('window.__RR.setShield(0)'); await evl('window.__RR.setInvert(false,false)');
  await sleep(600);
  // Exact gauntlet replica: heading reset to current quat, pin fresh slot
  // (fallback revive best-hull slot), arm once. Then NO repositioning.
  const bq = await evl("(()=>{const R=window.__RR;return[R.shipQuat.x,R.shipQuat.y,R.shipQuat.z,R.shipQuat.w]})()");
  await evl('window.__RR.shipQuat.set(' + bq.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,phaser:false,missile:false})');
  await sleep(400);
  let fe = await evl('window.__RR.pinEnemyAhead(420,120,40)');
  if (fe < 0) fe = await evl("(()=>{const R=window.__RR;let best=0,bh=-1;R.enemies.forEach((e,i)=>{if(e.hull>bh){bh=e.hull;best=i}});R.restoreEnemy(best);R.repinEnemy(best,420,120,40);return best})()");
  await evl('window.__RR.armEnemyFire(' + fe + ')');
  console.log('fe=' + fe);
  // Instrument: poll hostile bolts + player pos + enemy pos/vel every 150ms
  // for 60s wall; compute closest approach per bolt by tracking positions.
  const seen = new Map();
  const t0 = Date.now(); let minApproach = 1e9; const approaches = [];
  let lastBoltMin = 1e9, lastBoltT = 0;
  while (Date.now() - t0 < 120000) {
    const s = await evl("(()=>{const R=window.__RR;const pp=R.shipPos.toArray();const es=R.enemies.map(function(e){return{pos:e.pos,vel:e.vel,active:e.active}});const bs=R.bolts.filter(function(b){return b.hostile}).map(function(b){return{pos:b.pos,life:b.life}});return{pp:pp,es:es,bs:bs,hull:R.hull,hits:R.playerHits,vel:R.vel,enFired:R.hostileBoltsFired}})()").catch(() => null);
    if (!s) break;
    let frameMin = 1e9;
    for (const b of s.bs) {
      const d = Math.hypot(b.pos[0] - s.pp[0], b.pos[1] - s.pp[1], b.pos[2] - s.pp[2]);
      if (d < minApproach) minApproach = d;
      if (d < frameMin) frameMin = d;
    }
    if (frameMin < lastBoltMin) lastBoltMin = frameMin;
    if (s.bs.length === 0 && lastBoltMin < 1e8) { approaches.push(Math.round(lastBoltMin)); lastBoltMin = 1e9; }
    if (s.hits > 0) { console.log('HIT at ' + Math.round((Date.now() - t0) / 1000) + 's minApproach=' + Math.round(minApproach)); break; }
    await sleep(150);
  }
  const fin = await evl("(()=>{const R=window.__RR;return{hull:R.hull,hits:R.playerHits,fired:R.hostileBoltsFired,vel:R.vel,speed:R.speed,en:R.enemies.map(function(e){return{pos:e.pos.map(function(x){return Math.round(x)}),vel:e.vel.map(function(x){return Math.round(x)}),active:e.active}})}})()");
  console.log('FIN ' + JSON.stringify(fin) + ' minApproach=' + Math.round(minApproach) + ' perBoltApproaches=' + approaches.join(','));
}
function cleanup() { try { if (ws) ws.close(); } catch (_) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (_) {} try { if (server) server.kill('SIGKILL'); } catch (_) {} setTimeout(() => process.exit(0), 400); }
main().then(cleanup).catch(e => { console.log('FATAL ' + (e && e.stack || e)); cleanup(); });
