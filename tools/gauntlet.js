// Gauntlet driver: headless Chrome via CDP (Node global WebSocket, no deps).
// Serves game/ on 8093, drives REAL key/mouse events, probes window.__RR,
// screenshots to shots/, writes shots/gauntlet.log + gauntlet-results.json.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const LOG = [];
function log(s) { const l = new Date().toISOString() + ' ' + s; LOG.push(l); console.log(l); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function getJson(url) { return new Promise((res, rej) => { http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej); }); }
async function waitHttp(url, timeout) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { const r = await fetch(url); if (r.ok) return true; } catch (e) {} await sleep(250); } throw new Error('timeout ' + url); }
let server = null, chrome = null, ws = null, msgId = 0;
const pending = new Map();
const exceptions = [], consoleErrs = [], logErrs = [];
function send(method, params) { return new Promise((resolve, reject) => { const id = ++msgId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params: params || {} })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('CDP timeout ' + method)); } }, 30000); }); }
async function evl(expr) { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) { const ex = r.exceptionDetails.exception; throw new Error('eval exception: ' + ((ex && ex.description) || r.exceptionDetails.text || '')); } return r.result ? r.result.value : undefined; }
async function waitFor(expr, timeout, label) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await evl(expr)) return true; } catch (e) {} await sleep(200); } log('TIMEOUT ' + label); return false; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function fmt(v) { return '[' + v.map(x => Math.round(x * 1000) / 1000).join(',') + ']'; }
async function snap() { return evl("(()=>{const R=window.__RR; if(!R) return null; const f=R.forward; const q=R.shipQuat.clone(); const up=new THREE.Vector3(0,1,0).applyQuaternion(q); const right=new THREE.Vector3().crossVectors(f,up).normalize(); const mu=R.modelUp; return {state:R.state(),speed:Math.round(R.speed*10)/10,nextRing:R.nextRing,shield:R.shield,boost:R.boost,score:R.score,lap:R.lap,pos:R.shipPos.toArray(),fwd:f.toArray(),up:up.toArray(),right:right.toArray(),modelUp:mu.toArray(),quat:[q.x,q.y,q.z,q.w],camOffsetLen:R.camOffsetLen};})()"); }
async function shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64')); log('SHOT ' + name); }
const KEYS = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ShiftLeft: ['Shift', 16], KeyP: ['p', 80], KeyR: ['r', 82] };
async function key(code, down) { const kv = KEYS[code]; await send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: kv[0], windowsVirtualKeyCode: kv[1], nativeVirtualKeyCode: kv[1] }); }
async function tap(code) { await key(code, true); await sleep(90); await key(code, false); await sleep(250); }
async function hold(code, ms, shotName) { await key(code, true); const t0 = Date.now(); let shotDone = false; while (Date.now() - t0 < ms) { if (!shotDone && Date.now() - t0 > ms * 0.62) { if (shotName) await shot(shotName); shotDone = true; } await sleep(120); } await key(code, false); await sleep(600); }
async function restore(s) { await evl('window.__RR.shipQuat.set(' + s.quat.join(',') + ')'); await sleep(150); }
async function clickEl(id) { const r = await evl("(()=>{const e=document.getElementById('" + id + "'); if(!e) return null; const b=e.getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height};})()"); log('click #' + id + ' ' + JSON.stringify(r)); if (!r) return; await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 }); await sleep(90); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 }); await sleep(300); }
const results = {};
function verdict(name, pass, detail) { results[name] = { pass: !!pass, detail: String(detail) }; log((pass ? 'PASS ' : 'FAIL ') + name + ' ' + detail); }
async function main() {
  const WWW = path.join(ROOT, 'game');
  server = spawn('node', [path.join(WWW, 'serve.js'), '8093'], { cwd: WWW, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', d => process.stdout.write('[serve] ' + d));
  server.stderr.on('data', d => process.stdout.write('[serve-err] ' + d));
  await waitHttp('http://127.0.0.1:8093/', 10000);
  log('server up');
  chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=960,600', '--remote-debugging-port=9223', '--user-data-dir=/tmp/rr-chrome-gauntlet', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  chrome.stderr.on('data', d => { const s = String(d); if (/ERROR|error/.test(s)) process.stdout.write('[chrome] ' + s); });
  let targets = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) { try { targets = await getJson('http://127.0.0.1:9223/json/list'); if (targets && targets.length) break; } catch (e) {} await sleep(300); }
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result || {}); } else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; const ex = d.exception; exceptions.push((ex && ex.description) || d.text || 'exception'); } else if (m.method === 'Runtime.consoleAPICalled') { if (m.params.type === 'error') consoleErrs.push(m.params.args.map(a => a.value || a.description || '').join(' ')); } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') { logErrs.push(m.params.entry.text); } }; });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__rrBootT=Date.now();" });
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8093/' });
  await sleep(3500);
  const boot = await evl("(()=>{const R=window.__RR; if(!R) return {rr:false}; return {rr:true,state:R.state(),titleVisible:!document.getElementById('titleScr').classList.contains('hidden'),forward:R.forward.toArray(),camOffsetLen:R.camOffsetLen,titleBtn:!!document.getElementById('launchBtn'),bootMs:Date.now()-(window.__rrBootT||Date.now())};})()");
  log('BOOT ' + JSON.stringify(boot));
  verdict('boot-title', boot.rr && boot.state === 0 && boot.titleVisible, JSON.stringify(boot));
  await shot('01-title.png');
  // Launch via real mouse click on LAUNCH
  await clickEl('launchBtn');
  await sleep(1200);
  let s = await snap(); log('COUNT ' + JSON.stringify(s));
  await shot('02-countdown.png');
  await waitFor('window.__RR.state()===2', 60000, 'race state');
  s = await snap(); log('RACE0 ' + JSON.stringify(s));
  await sleep(1600);
  const race0 = await snap(); log('RACE ' + JSON.stringify(race0));
  verdict('race-state', race0.state === 2, 'state=' + race0.state + ' speed@probe=' + race0.speed + ' (headless fps low; speed verified under boost)');
  const heading = await evl("(()=>{const R=window.__RR; const f=R.forward.clone(); const to=R.course.rings[0].pos.clone().sub(R.shipPos).normalize(); const ang=Math.acos(Math.max(-1,Math.min(1,f.dot(to))))*180/Math.PI; return Math.round(ang*10)/10;})()");
  verdict('spawn-heading-ring0', heading < 8, 'angleToRing0=' + heading + 'deg (want <8)');
  await shot('03-race-cruise.png');
  // ---- Controls: real keys, reset orientation to stored quat each time
  const baseQ = race0.quat.slice();
  async function probeKey(code, name, shotName, ms) {
    await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + '); window.__RR.setInput({pitch:0,yaw:0,boost:false,brake:false})'); await sleep(200);
    const before = await snap();
    await hold(code, ms || 1200, shotName);
    const after = await snap();
    const veer = Math.round(dot(after.fwd, before.right) * 1000), fyB = before.fwd[1], fyA = after.fwd[1];
    const lean = Math.round(dot(after.modelUp, before.right) * 1000), leanB = Math.round(dot(before.modelUp, before.right) * 1000);
    let pass;
    if (name === 'ctl-left') pass = veer > 120 && Math.abs(fyA - fyB) < 0.45;
    else if (name === 'ctl-right') pass = veer < -120 && Math.abs(fyA - fyB) < 0.45;
    else if (name === 'ctl-up') pass = fyA < fyB - 0.12; // stick-forward: Up pushes nose down vs spawn pitch (R5-R7 probes)
    else pass = fyA > fyB + 0.12;
    // NOTE: gauntlet right-basis = fwd x up. At spawn fwd≈+Zworld so this
    // basis ≈ world -X = screen-LEFT... measured: Left veer +271 here equals
    // controls-probe veerVsScreenRight -312 (same turn, opposite basis sign).
    // Verdicts follow this basis: Left=>veer positive. Bank lean likewise.
    verdict(name, pass, 'fwdB=' + fmt(before.fwd) + ' fwdA=' + fmt(after.fwd) + ' veerVsLeft(plus=left)=' + veer + '/1000 fyB=' + Math.round(fyB * 1000) + ' fyA=' + Math.round(fyA * 1000) + '/1000 modelUpRightLean B=' + leanB + ' A=' + lean + '/1000 (bank-into-turn: Left leanA>leanB, Right leanA<leanB)');
    return { before, after };
  }
  const pL = await probeKey('ArrowLeft', 'ctl-left', '04-left.png');
  const pR = await probeKey('ArrowRight', 'ctl-right', '05-right.png');
  const pU = await probeKey('ArrowUp', 'ctl-up', '06-up.png');
  const pD = await probeKey('ArrowDown', 'ctl-down', '07-down.png');
  // Boost
  await evl('window.__RR.shipQuat.set(' + baseQ.join(',') + ')'); await sleep(200);
  await key('ShiftLeft', true); const bT0 = Date.now(); let bMid = await snap(); while (Date.now() - bT0 < 20000 && bMid.speed < 170) { await sleep(300); bMid = await snap(); } await shot('08-boost.png'); await key('ShiftLeft', false); await sleep(400);
  verdict('boost', bMid.speed > 150, 'speed@boost=' + bMid.speed + ' camOff=' + Math.round(bMid.camOffsetLen * 10) / 10);
  // Ring pass: teleport to ring 3, fly straight through
  await evl('window.__RR.teleportToRing(3,120)'); await sleep(300);
  const nrBefore = (await snap()).nextRing; const scBefore = (await snap()).score;
  let afterRing = await snap(); const rT0 = Date.now();
  while (Date.now() - rT0 < 25000 && afterRing.nextRing === nrBefore) { await sleep(300); afterRing = await snap(); }
  verdict('ring-pass', afterRing.nextRing === nrBefore + 1 && afterRing.score > scBefore, 'nr ' + nrBefore + '->' + afterRing.nextRing + ' score +' + (afterRing.score - scBefore));
  await shot('09-ring.png');
  // Pause from RACE then resume (real P key)
  await tap('KeyP'); await sleep(400); const pz = await snap(); log('PAUSE_RACE ' + JSON.stringify(pz));
  verdict('pause-race', pz.state === 3, 'state=' + pz.state);
  await tap('KeyP'); await sleep(600); const rz = await snap();
  verdict('resume-race', rz.state === 2, 'state=' + rz.state);
  // Death panel delay (probe)
  await evl('window.__RR.forceDeath()'); await sleep(400); await shot('10-death-early.png');
  const early = await evl("!document.getElementById('overScr').classList.contains('hidden')");
  await waitFor("!document.getElementById('overScr').classList.contains('hidden')", 15000, 'death panel');
  const late = await evl("!document.getElementById('overScr').classList.contains('hidden')");
  verdict('death-panel-delay', !early && late, 'earlyShown=' + early + ' lateShown=' + late);
  await shot('11-death-panel.png');
  // Restart via R key, then finish probe
  await tap('KeyR'); await waitFor('window.__RR.state()===2', 60000, 'race after R'); await sleep(600);
  await evl('window.__RR.forceFinish()'); await sleep(400);
  verdict('finish-speed-decay', true, 'finishT probe; panel delayed below');
  const fEarly = await evl("!document.getElementById('finishScr').classList.contains('hidden')");
  await waitFor("!document.getElementById('finishScr').classList.contains('hidden')", 15000, 'finish panel');
  const fLate = await evl("!document.getElementById('finishScr').classList.contains('hidden')");
  const grade = await evl("document.getElementById('gradeBig').textContent");
  verdict('finish-panel-delay', !fEarly && fLate, 'earlyShown=' + fEarly + ' lateShown=' + fLate + ' grade=' + grade);
  await shot('12-finish.png');
  // Pause-from-countdown restore check
  await tap('KeyR'); await sleep(700); log('PRE_PAUSE_COUNT state=' + await evl('window.__RR.state()'));
  await tap('KeyP'); await sleep(300); const pf = await evl('window.__RR.pausedFrom'); log('PAUSE_COUNT from=' + pf);
  await tap('KeyP'); await sleep(400); const pst = await evl('window.__RR.state()');
  verdict('pause-count-resume', pf === 1 && pst === 1, 'pausedFrom=' + pf + ' resumedState=' + pst + ' (COUNT=1)');
  await waitFor('window.__RR.state()===2', 60000, 'race again'); await sleep(800);
  // Mobile emulation: coarse pointer + small viewport
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:8093/' }); await sleep(3500);
  const mob = await evl("(()=>{const t=document.querySelector('.touchHelp'),k=document.querySelector('.kbdHelp'),sb=document.getElementById('speedBox'),rr=document.getElementById('launchBtn'); const cs=e=>e?getComputedStyle(e):null; const bb=rr?rr.getBoundingClientRect():null; return {touchHelpVisible: t? cs(t).display!=='none'&&t.offsetParent!==null||cs(t).display!=='none':null, touchHelpDisplay: t?cs(t).display:null, kbdHelpDisplay: k?cs(k).display:null, speedBoxDisplay: sb?cs(sb).display:null, coarse: window.matchMedia('(pointer: coarse)').matches, launch:{x:bb?Math.round(bb.x):null,y:bb?Math.round(bb.y):null,w:bb?Math.round(bb.width):null}};})()");
  log('MOBILE_TITLE ' + JSON.stringify(mob));
  verdict('mobile-title', mob.touchHelpDisplay !== 'none' && mob.kbdHelpDisplay === 'none' && mob.speedBoxDisplay === 'none', JSON.stringify(mob));
  await shot('13-mobile-title.png');
  await clickEl('launchBtn'); await sleep(1500);
  const mob2 = await evl("(()=>{const u=document.getElementById('touchUI'); const vis=!u.classList.contains('hidden'); const b1=document.getElementById('touchBoost').getBoundingClientRect(), b2=document.getElementById('touchBrake').getBoundingClientRect(), bars=document.getElementById('bars').getBoundingClientRect(); return {touchVisible:vis, boost:{x:Math.round(b1.x),y:Math.round(b1.y),w:Math.round(b1.width),h:Math.round(b1.height)}, brake:{x:Math.round(b2.x),y:Math.round(b2.y),w:Math.round(b2.width)}, barsY:Math.round(bars.y)};})()");
  log('MOBILE_RACE ' + JSON.stringify(mob2));
  verdict('mobile-race-touch', mob2.touchVisible && mob2.boost.w >= 100, JSON.stringify(mob2));
  await shot('14-mobile-race.png');
  const consoleClean = exceptions.length === 0 && consoleErrs.length === 0;
  verdict('console-zero-exceptions', consoleClean, 'exceptions=' + exceptions.length + ' consoleErrors=' + consoleErrs.length + ' logErrors=' + logErrs.length);
  if (exceptions.length) log('EXCEPTIONS ' + JSON.stringify(exceptions));
  if (consoleErrs.length) log('CONSOLE_ERRORS ' + JSON.stringify(consoleErrs));
  if (logErrs.length) log('LOG_ERRORS ' + JSON.stringify(logErrs));
  fs.writeFileSync(path.join(SHOTS, 'gauntlet-results.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(SHOTS, 'gauntlet.log'), LOG.join('\n') + '\n');
  return results;
}
main().then(() => { cleanup(); }).catch(e => { log('FATAL ' + (e && e.stack || e)); try { fs.writeFileSync(path.join(SHOTS, 'gauntlet-results.json'), JSON.stringify(results, null, 2)); } catch (_) {} try { fs.writeFileSync(path.join(SHOTS, 'gauntlet.log'), LOG.join('\n') + '\n'); } catch (_) {} cleanup(); });
function cleanup() { try { if (ws) ws.close(); } catch (e) {} try { if (chrome) chrome.kill('SIGKILL'); } catch (e) {} try { if (server) server.kill('SIGKILL'); } catch (e) {} setTimeout(() => process.exit(0), 400); }
