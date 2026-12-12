/* Synthesized WebAudio — zero audio assets. Engine hum + all SFX generated. */
window.RRAudio = (function () {
  'use strict';
  var ctx = null, master = null, engineOsc = null, engineOsc2 = null, engineGain = null;
  var noiseBuf = null, muted = false, engineNodes = null;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx.state === 'running'; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    // 2s white-noise buffer reused by every noise-based effect
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  function startEngine() {
    if (!ensure() || engineNodes) return;
    var gain = ctx.createGain(); gain.gain.value = 0.028;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 2;
    var osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 58;
    var osc2 = ctx.createOscillator(); osc2.type = 'triangle'; osc2.frequency.value = 116;
    var g2 = ctx.createGain(); g2.gain.value = 0.5;
    // Wind noise through bandpass, quiet at cruise
    var windSrc = ctx.createBufferSource(); windSrc.buffer = noiseBuf; windSrc.loop = true;
    var windF = ctx.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 500; windF.Q.value = 0.6;
    var windG = ctx.createGain(); windG.gain.value = 0.012;
    osc.connect(filter); osc2.connect(g2); g2.connect(filter);
    windSrc.connect(windF); windF.connect(windG); windG.connect(gain);
    filter.connect(gain); gain.connect(master);
    osc.start(); osc2.start(); windSrc.start();
    engineNodes = {
      gain: gain, filter: filter, osc: osc, osc2: osc2,
      windSrc: windSrc, windGain: windG, windFilter: windF
    };
  }

  function setEngine(throttle, dt, boosting) {
    if (!engineNodes || !ctx) return;
    if (!isFinite(throttle)) throttle = 0;
    var t = Math.max(0, Math.min(1, throttle)); // 0..1 (speed / maxBoost)
    // Doppler-ish pitch lift while boosting (juice pass): +18% on the hum.
    var f = (52 + t * 150) * (boosting ? 1.18 : 1);
    var n = engineNodes;
    n.osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.08);
    n.osc2.frequency.setTargetAtTime(f * 2.01, ctx.currentTime, 0.08);
    n.filter.frequency.setTargetAtTime(360 + t * 1600, ctx.currentTime, 0.1);
    n.gain.gain.setTargetAtTime(0.024 + t * 0.05, ctx.currentTime, 0.1);
    n.windGain.gain.setTargetAtTime(0.008 + t * 0.06, ctx.currentTime, 0.12);
    n.windFilter.frequency.setTargetAtTime(380 + t * 1400, ctx.currentTime, 0.12);
  }

  function stopEngine() {
    if (!engineNodes || !ctx) return;
    var n = engineNodes;
    engineNodes = null;
    try {
      n.osc.stop(); n.osc2.stop(); n.windSrc.stop();
      n.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      setTimeout(function () { try { n.gain.disconnect(); } catch (e) {} }, 300);
    } catch (e) { /* already stopped */ }
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    if (!ensure()) return;
    var t0 = ctx.currentTime + (delay || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol || 0.16, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol, filterFreq, type, delay) {
    if (!ensure()) return;
    var t0 = ctx.currentTime + (delay || 0);
    var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    var f = ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = filterFreq || 800;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  return {
    ensure: ensure,
    setMuted: function (m) {
      muted = m;
      if (master) master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.05);
    },
    isMuted: function () { return muted; },
    startEngine: startEngine,
    setEngine: setEngine,
    stopEngine: stopEngine,
    ring: function (combo) {
      var base = 660 * Math.pow(1.059, Math.min(combo || 0, 12));
      tone(base, 0.34, 'sine', 0.2);
      tone(base * 1.5, 0.28, 'sine', 0.14, null, 0.05);
      tone(base * 3, 0.18, 'triangle', 0.08, null, 0.09);
    },
    pickup: function () {
      tone(880, 0.1, 'sine', 0.16);
      tone(1320, 0.16, 'sine', 0.16, null, 0.07);
    },
    hit: function () {
      noise(0.32, 0.5, 900, 'lowpass');
      tone(150, 0.3, 'square', 0.18, 55);
    },
    warn: function () { tone(1180, 0.09, 'square', 0.08); tone(1180, 0.09, 'square', 0.08, null, 0.14); },
    shieldBreak: function () {
      noise(0.5, 0.4, 2600, 'highpass');
      tone(1200, 0.4, 'sawtooth', 0.14, 160);
    },
    countBeep: function (go) {
      if (go) { tone(880, 0.5, 'sine', 0.22); tone(1320, 0.5, 'sine', 0.1); }
      else tone(440, 0.22, 'sine', 0.18);
    },
    lap: function () {
      [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.24, 'triangle', 0.16, null, i * 0.1); });
    },
    explosion: function () {
      noise(1.4, 0.9, 420, 'lowpass');
      tone(90, 1.2, 'sine', 0.5, 32);
      noise(0.5, 0.3, 3000, 'highpass', 0.12);
    },
    fanfare: function () {
      [523, 523, 523, 659, 784, 1046, 784, 1046].forEach(function (f, i) {
        tone(f, 0.3, 'triangle', 0.16, null, i * 0.13);
      });
    },
    // ---- Combat SFX (all synthesized, zero assets) ----
    laser: function () {
      if (!ensure()) return;
      tone(1350, 0.11, 'sawtooth', 0.07, 420);
      noise(0.05, 0.05, 3400, 'highpass');
    },
    enemyLaser: function () {
      if (!ensure()) return;
      tone(820, 0.13, 'sawtooth', 0.045, 300);
    },
    hitMark: function () {
      tone(1900, 0.05, 'square', 0.06);
    },
    missile: function () {
      noise(0.9, 0.32, 1200, 'bandpass');
      tone(220, 0.8, 'sawtooth', 0.1, 560);
    },
    lock: function () {
      tone(1560, 0.09, 'sine', 0.12);
      tone(1560, 0.09, 'sine', 0.12, null, 0.13);
    },
    lockReady: function () {
      tone(1046, 0.08, 'sine', 0.1);
      tone(1568, 0.14, 'sine', 0.12, null, 0.07);
    },
    explosionSmall: function () {
      noise(0.8, 0.55, 700, 'lowpass');
      tone(120, 0.7, 'sine', 0.3, 40);
    },
    shieldHit: function () {
      tone(720, 0.14, 'triangle', 0.12, 380);
      noise(0.1, 0.08, 2400, 'highpass');
    },
    hullHit: function () {
      noise(0.22, 0.35, 700, 'lowpass');
      tone(140, 0.2, 'square', 0.14, 60);
    },
    // ---- Polish-round juice SFX ----
    whoosh: function () { // F-flip wind rush: bandpass noise sweeping up then down
      noise(0.9, 0.30, 900, 'bandpass');
      tone(180, 0.85, 'sine', 0.10, 620);
    },
    missileWarn: function () { // incoming hostile missile beep (2 quick ticks)
      tone(1560, 0.07, 'square', 0.10);
      tone(1560, 0.07, 'square', 0.10, null, 0.11);
    },
    rockHit: function () { // phaser chip on asteroid: gritty tick
      noise(0.08, 0.16, 1800, 'bandpass');
      tone(340, 0.07, 'triangle', 0.10, 190);
    },
    streak: function (n) { // escalating kill-streak chirp (pitch rises with streak)
      var base = 740 * Math.pow(1.122, Math.min(Math.max(0, n), 9));
      tone(base, 0.14, 'triangle', 0.16);
      tone(base * 1.5, 0.18, 'sine', 0.13, null, 0.06);
    },
    nearMiss: function () {
      noise(0.22, 0.14, 1400, 'bandpass');
      tone(980, 0.16, 'sine', 0.10, 1440);
    },
    heartbeat: function () { // low-hull alarm tick
      tone(196, 0.10, 'sine', 0.13, 150);
      tone(196, 0.09, 'sine', 0.10, 150, 0.16);
    },
    // ---- Round 3 SFX ----
    wormhole: function () { // rift tear: rising shimmer + deep boom
      noise(1.6, 0.4, 2400, 'bandpass'); tone(80, 1.6, 'sine', 0.4, 320); tone(1560, 1.2, 'sine', 0.12, 3200, 0.1);
    },
    aegis: function () { tone(520, 0.25, 'triangle', 0.2); tone(1040, 0.4, 'sine', 0.18, null, 0.08); noise(0.3, 0.12, 3000, 'highpass'); },
    overcharge: function () { tone(300, 0.3, 'sawtooth', 0.16, 1400); tone(1500, 0.2, 'square', 0.08, null, 0.1); },
    repair: function () { [660, 880, 1100].forEach(function (f, i) { tone(f, 0.18, 'sine', 0.12, null, i * 0.07); }); },
    magnet: function () { tone(440, 0.5, 'sine', 0.14, 1200); },
    salvo: function () { noise(0.7, 0.28, 1400, 'bandpass'); tone(200, 0.6, 'sawtooth', 0.1, 700); },
    cruiserVolley: function () { tone(180, 0.3, 'sawtooth', 0.14, 60); noise(0.25, 0.2, 900, 'lowpass'); }
  };
})();
