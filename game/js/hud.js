/* HUD: radar (heading-up, enemy contacts), hull/shield/boost bars, throttle
   arc, weapon readouts, target brackets + lead pips, hit markers, flashes. */
window.RRHUD = (function () {
  'use strict';
  var RADAR_RANGE = 3000; // world units mapped to edge of scope (covers the course loop)

  function fmtTime(sec) {
    if (sec == null || isNaN(sec)) sec = 0;
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  }
  function fmtClock(sec) {
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  }

  function create() {
    var el = {
      hud: document.getElementById('hud'),
      radar: document.getElementById('radar'),
      raceTime: document.getElementById('raceTime'),
      lapInfo: document.getElementById('lapInfo'),
      scoreVal: document.getElementById('scoreVal'),
      comboVal: document.getElementById('comboVal'),
      shieldFill: document.getElementById('shieldFill'),
      hullFill: document.getElementById('hullFill'),
      boostFill: document.getElementById('boostFill'),
      speedFill: document.getElementById('speedFill'),
      speedVal: document.getElementById('speedVal'),
      killVal: document.getElementById('killVal'),
      throttleArc: document.getElementById('throttleArc'),
      throttleVal: document.getElementById('throttleVal'),
      throttleDir: document.getElementById('throttleDir'),
      missileVal: document.getElementById('missileVal'),
      phaserVal: document.getElementById('phaserVal'),
      lockVal: document.getElementById('lockVal'),
      targetLayer: document.getElementById('targetLayer'),
      hitMarker: document.getElementById('hitMarker'),
      flash: document.getElementById('flash'),
      subflash: document.getElementById('subflash'),
      warnTxt: document.getElementById('warnTxt'),
      countdown: document.getElementById('countdown'),
      dmgVin: document.getElementById('dmgVin'),
      lowVin: document.getElementById('lowVin'),
      popupLayer: document.getElementById('popupLayer'),
      flipVal: document.getElementById('flipVal'),
      buffVal: document.getElementById('buffVal'),
      boostVin: document.getElementById('boostVin'),
      hzLine: document.getElementById('hzLine'),
      hzTick: document.getElementById('hzTick'),
      horizonAid: document.getElementById('horizonAid'),
      edgeFlash: document.getElementById('edgeFlash')
    };
    var rctx = el.radar.getContext('2d');
    var tctx = el.throttleArc ? el.throttleArc.getContext('2d') : null;
    var dmgOpacity = 0;
    var targetEls = []; // pooled DOM brackets, grown on demand
    var edgeEls = []; // pooled off-screen edge arrows (Round 3 A1)

    function show() { el.hud.classList.remove('hidden'); }
    function hide() { el.hud.classList.add('hidden'); }

    function flash(main, sub, warn, dur) {
      el.flash.textContent = main || '';
      el.flash.className = warn ? 'warn show' : 'show';
      if (sub) {
        el.subflash.textContent = sub;
        el.subflash.className = 'show';
      } else {
        el.subflash.textContent = '';
        el.subflash.className = '';
      }
      void el.flash.offsetWidth;
      clearTimeout(flash._t);
      flash._t = setTimeout(function () {
        el.flash.className = warn ? 'warn' : '';
        el.subflash.className = '';
      }, dur || 1400);
    }

    function countdownShow(txt) {
      el.countdown.textContent = txt;
      el.countdown.classList.remove('pop');
      void el.countdown.offsetWidth;
      el.countdown.classList.add('pop');
    }

    function damageFlash() {
      dmgOpacity = 1;
      el.dmgVin.style.opacity = '1';
    }

    function update(state) {
      el.raceTime.textContent = fmtClock(state.time);
      var alive = state.hostilesAlive != null ? state.hostilesAlive : 0;
      var left = state.hostilesLeft != null ? state.hostilesLeft : alive;
      el.lapInfo.textContent = 'WAVE ' + state.wave + '/' + state.totalWaves +
        '  ·  HOSTILES ' + alive + (left > alive ? ' (+' + (left - alive) + ' inbound)' : '');
      el.scoreVal.textContent = state.score.toLocaleString('en-US');
      el.comboVal.textContent = state.combo > 1 ? 'COMBO x' + state.combo : '';
      if (el.killVal) el.killVal.textContent = 'KILLS ' + (state.kills || 0);
      if (el.hullFill) {
        el.hullFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, state.hull != null ? state.hull : 1)) + ')';
        el.hullFill.classList.toggle('low', (state.hull != null ? state.hull : 1) < 0.25);
      }
      el.shieldFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, state.shield)) + ')';
      el.boostFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, state.boost)) + ')';
      el.shieldFill.classList.toggle('low', state.shield < 0.25);
      el.boostFill.classList.toggle('low', state.boost < 0.15);
      var spdFrac = Math.max(0, Math.min(1, state.speed / 340));
      el.speedFill.style.height = (spdFrac * 100).toFixed(1) + '%';
      el.speedVal.textContent = Math.round(state.speed);
      updateThrottle(state);
      updateWeapons(state);
    }

    function updateThrottle(state) {
      if (!el.throttleVal) return;
      var thr = state.throttleSpeed != null ? state.throttleSpeed : 62;
      var pct = Math.round((thr - 28) / (212 - 28) * 100);
      el.throttleVal.textContent = 'THR ' + Math.round(thr) + ' · ' + pct + '%';
      var dirTxt;
      if (state.boosting) dirTxt = '⚡ BOOST ×1.6 — ' + Math.round(state.speed) + ' u/s';
      else if (state.throttleHeld) dirTxt = (state.throttleDir === 1 ? '▲ RAMPING UP' : '▼ RAMPING DOWN') + ' — HOLD CTRL';
      else dirTxt = (state.throttleDir === 1 ? '▲ NEXT: UP' : '▼ NEXT: DOWN') + ' — HOLD CTRL';
      el.throttleDir.textContent = dirTxt;
      el.throttleDir.classList.toggle('boosting', !!state.boosting);
      if (tctx) {
        var W = el.throttleArc.width, H = el.throttleArc.height;
        var cx = W / 2, cy = H / 2, R = W / 2 - 10;
        tctx.clearRect(0, 0, W, H);
        tctx.strokeStyle = 'rgba(125,249,255,0.22)'; tctx.lineWidth = 7;
        tctx.beginPath(); tctx.arc(cx, cy, R, Math.PI * 0.75, Math.PI * 2.25); tctx.stroke();
        tctx.fillStyle = 'rgba(160,230,255,0.8)'; tctx.font = '10px Consolas, monospace'; tctx.textAlign = 'center';
        tctx.fillText('28', cx - R - 2, cy + R * 0.72 + 12);
        tctx.fillText('212', cx + R + 2, cy + R * 0.72 + 12);
        var frac = Math.max(0, Math.min(1, (thr - 28) / (212 - 28)));
        tctx.strokeStyle = state.boosting ? '#ff9a3a' : '#7df9ff';
        tctx.lineWidth = 9; tctx.lineCap = 'round';
        tctx.shadowColor = state.boosting ? 'rgba(255,150,50,.9)' : 'rgba(80,220,255,.9)'; tctx.shadowBlur = 8;
        tctx.beginPath();
        tctx.arc(cx, cy, R, Math.PI * 0.75, Math.PI * 0.75 + frac * Math.PI * 1.5);
        tctx.stroke();
        tctx.shadowBlur = 0;
        var a = Math.PI * 0.75 + frac * Math.PI * 1.5;
        var tx = cx + Math.cos(a) * R, ty = cy + Math.sin(a) * R;
        tctx.fillStyle = '#ffffff';
        tctx.save(); tctx.translate(tx, ty); tctx.rotate(a + Math.PI / 2);
        tctx.beginPath(); tctx.moveTo(0, -5); tctx.lineTo(4, 4); tctx.lineTo(-4, 4); tctx.closePath(); tctx.fill();
        tctx.restore();
        tctx.fillStyle = 'rgba(191,234,255,0.9)'; tctx.font = '11px Consolas, monospace';
        tctx.fillText(state.throttleDir === 1 ? 'NEXT ▲' : 'NEXT ▼', cx, cy + 4);
      }
    }

    function updateWeapons(state) {
      if (!el.missileVal) return;
      var ammo = state.missileAmmo != null ? state.missileAmmo : 0;
      var pips = '';
      for (var i = 0; i < Math.min(ammo, 12); i++) pips += '▮';
      el.missileVal.textContent = 'MISSILES ' + pips + ' ' + ammo;
      el.missileVal.classList.toggle('empty', ammo <= 0);
      if (el.phaserVal) {
        if (state.rapidT > 0) {
          el.phaserVal.textContent = 'PHASER RAPID ' + state.rapidT.toFixed(0) + 's';
          el.phaserVal.classList.add('rapid');
        } else {
          el.phaserVal.textContent = 'PHASER READY';
          el.phaserVal.classList.remove('rapid');
        }
      }
      if (el.lockVal) {
        if (state.lockState === 'locked') el.lockVal.textContent = '⬢ LOCKED — PRESS D';
        else if (state.lockState === 'acquiring') el.lockVal.textContent = 'ACQUIRING…';
        else el.lockVal.textContent = state.missileCd > 0 ? 'RELOADING ' + state.missileCd.toFixed(1) + 's' : '';
      }
    }

    function hitMark() {
      if (!el.hitMarker) return;
      el.hitMarker.classList.remove('show');
      void el.hitMarker.offsetWidth;
      el.hitMarker.classList.add('show');
    }

    // Damage-number popup pool (juice pass): pooled divs, no per-hit alloc.
    var popupPool = [], popupIdx = 0;
    function popup(x, y, txt, cls) {
      if (!el.popupLayer) return;
      if (popupPool.length < 8) {
        var d = document.createElement('div');
        d.className = 'dmgPopup';
        el.popupLayer.appendChild(d);
        popupPool.push(d);
      }
      var d2 = popupPool[popupIdx++ % popupPool.length];
      d2.textContent = txt;
      d2.className = 'dmgPopup ' + (cls || '') + ' show';
      d2.style.left = x + 'px';
      d2.style.top = y + 'px';
    }

    function edgeFlash() {
      if (!el.edgeFlash) return;
      el.edgeFlash.classList.remove('show');
      void el.edgeFlash.offsetWidth;
      el.edgeFlash.classList.add('show');
    }

    function setFlip(cdFrac, active) {
      if (!el.flipVal) return;
      if (active) { el.flipVal.textContent = 'FLIP — TURNING…'; el.flipVal.classList.add('active'); }
      else if (cdFrac > 0) { el.flipVal.textContent = 'F — FLIP TURN (' + Math.ceil(cdFrac) + 's)'; el.flipVal.classList.remove('active'); }
      else { el.flipVal.textContent = 'F — FLIP TURN READY'; el.flipVal.classList.remove('active'); }
    }

    function setWarning(txt) {
      el.warnTxt.textContent = txt || '';
      el.warnTxt.style.opacity = txt ? '1' : '0';
    }

    function setLowShield(on) {
      el.lowVin.classList.toggle('on', !!on);
    }

    function tickVignettes(dt) {
      if (dmgOpacity > 0) {
        dmgOpacity = Math.max(0, dmgOpacity - dt * 1.6);
        el.dmgVin.style.opacity = dmgOpacity.toFixed(3);
      }
    }

    /* targets: on-screen brackets; offScreen: [{ex,ey,distM,locked,nearest,dirDeg}]
       ex/ey already clamped to screen edge by game.js (w<0 handled there). */
    function setTargets(targets, offScreen) {
      if (!el.targetLayer) return;
      while (targetEls.length < targets.length) {
        var d = document.createElement('div');
        d.className = 'targetBox hidden';
        d.innerHTML = '<div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>' +
          '<div class="tDist"></div><div class="tBar"><div class="tFill"></div></div><div class="tLead"></div>';
        el.targetLayer.appendChild(d);
        targetEls.push({
          root: d,
          dist: d.querySelector('.tDist'),
          fill: d.querySelector('.tFill'),
          lead: d.querySelector('.tLead')
        });
      }
      for (var i = 0; i < targetEls.length; i++) {
        var t = targets[i], e = targetEls[i];
        if (!t || !t.onScreen) { e.root.classList.add('hidden'); continue; }
        e.root.classList.remove('hidden');
        e.root.classList.toggle('locked', !!t.locked);
        e.root.classList.toggle('nearest', !!t.nearest);
        e.root.style.left = t.x + 'px';
        e.root.style.top = t.y + 'px';
        e.dist.textContent = Math.round(t.distM) + 'm';
        e.fill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, t.hullFrac)) + ')';
        if (t.leadX != null && t.leadOnScreen) {
          e.lead.style.display = 'block';
          e.lead.style.left = (t.leadX - t.x + 27) + 'px';
          e.lead.style.top = (t.leadY - t.y + 27) + 'px';
        } else e.lead.style.display = 'none';
      }
      var off = offScreen || [];
      while (edgeEls.length < off.length) {
        var ed = document.createElement('div');
        ed.className = 'edgeArrow hidden';
        ed.innerHTML = '<span class="arr">▲</span><div class="eDist"></div>';
        el.targetLayer.appendChild(ed);
        edgeEls.push({ root: ed, arr: ed.querySelector('.arr'), dist: ed.querySelector('.eDist') });
      }
      for (var j = 0; j < edgeEls.length; j++) {
        var o = off[j], ee = edgeEls[j];
        if (!o) { ee.root.classList.add('hidden'); continue; }
        ee.root.classList.remove('hidden');
        ee.root.classList.toggle('locked', !!o.locked);
        ee.root.classList.toggle('nearest', !!o.nearest);
        ee.root.style.left = o.ex + 'px';
        ee.root.style.top = o.ey + 'px';
        ee.arr.style.transform = 'rotate(' + (o.dirDeg || 0) + 'deg)';
        ee.dist.textContent = Math.round(o.distM) + 'm';
      }
    }

    function setHorizon(rollDeg, pitchFrac) {
      if (!el.hzLine) return;
      var r = Math.max(-40, Math.min(40, rollDeg || 0));
      var p = Math.max(-16, Math.min(16, (pitchFrac || 0) * 16));
      el.hzLine.style.transform = 'rotate(' + r.toFixed(1) + 'deg) translateY(' + p.toFixed(1) + 'px)';
      if (el.hzTick) el.hzTick.style.transform = 'rotate(' + r.toFixed(1) + 'deg)';
      if (el.horizonAid) el.horizonAid.style.opacity = '.55';
    }
    function setBuff(txt, cls) {
      if (!el.buffVal) return;
      el.buffVal.textContent = txt || '';
      el.buffVal.className = cls || '';
    }
    function setBoostVin(on) { if (el.boostVin) el.boostVin.classList.toggle('on', !!on); }

    function drawRadar(shipPos, headingVec, contacts, planetPos) {
      // contacts: [{pos:Vector3, locked:bool}] — enemy blips. The legacy
      // signature (rings, nextIdx) was replaced by the combat transformation.
      var W = el.radar.width, H = el.radar.height;
      var cx = W / 2, cy = H / 2, R = W / 2 - 6;
      var x = rctx;
      x.clearRect(0, 0, W, H);
      // Scope rings + cross
      x.strokeStyle = 'rgba(125,249,255,0.28)';
      x.lineWidth = 1;
      [0.33, 0.66, 1.0].forEach(function (f) {
        x.beginPath(); x.arc(cx, cy, R * f, 0, Math.PI * 2); x.stroke();
      });
      x.strokeStyle = 'rgba(125,249,255,0.16)';
      x.beginPath();
      x.moveTo(cx - R, cy); x.lineTo(cx + R, cy);
      x.moveTo(cx, cy - R); x.lineTo(cx, cy + R);
      x.stroke();

      // Heading-up basis: forward projects to scope-up.
      var fwd = headingVec.clone(); fwd.y = 0;
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
      fwd.normalize();
      // Screen-right in world space: forward rotated -90° about Y.
      // Test: fwd=+X (east). right should be... heading east, up on scope = east.
      // Your right hand points south = +Z in three.js (Y-up, right-handed: X east, Z toward viewer/south).
      // Cross(fwd, up0) where up0=+Y: X×Y = +Z. So right = cross(fwd, up).
      var right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));

      // Sweep wedge
      var t = performance.now() * 0.001;
      var sweepA = (t * 1.4) % (Math.PI * 2);
      x.save();
      x.translate(cx, cy);
      x.rotate(sweepA);
      var sg = x.createLinearGradient(0, 0, R, 0);
      sg.addColorStop(0, 'rgba(125,249,255,0)');
      sg.addColorStop(1, 'rgba(125,249,255,0.30)');
      x.fillStyle = sg;
      x.beginPath();
      x.moveTo(0, 0);
      x.arc(0, 0, R, -0.55, 0);
      x.closePath(); x.fill();
      x.restore();

      function project(worldPos) {
        var rel = worldPos.clone().sub(shipPos);
        var sx = rel.dot(right), sy = -rel.dot(fwd);
        var d = Math.sqrt(sx * sx + sy * sy);
        var sc = d > RADAR_RANGE ? (RADAR_RANGE / d) : 1;
        return {
          px: cx + (sx * sc / RADAR_RANGE) * R,
          py: cy + (sy * sc / RADAR_RANGE) * R,
          clamped: d > RADAR_RANGE
        };
      }
      function blip(worldPos, color, size, hollow) {
        var p = project(worldPos);
        x.strokeStyle = color;
        x.fillStyle = color;
        x.lineWidth = 1.6;
        x.beginPath(); x.arc(p.px, p.py, size, 0, Math.PI * 2);
        if (hollow) x.stroke(); else x.fill();
        if (p.clamped) {
          var ang = Math.atan2(p.py - cy, p.px - cx);
          x.beginPath();
          x.moveTo(cx + Math.cos(ang) * (R - 2), cy + Math.sin(ang) * (R - 2));
          x.lineTo(cx + Math.cos(ang) * (R - 9), cy + Math.sin(ang) * (R - 9));
          x.stroke();
        }
      }

      if (planetPos) blip(planetPos, 'rgba(255,205,130,0.9)', 8, true);
      var clist = contacts || [];
      for (var i = 0; i < clist.length; i++) {
        var c = clist[i];
        blip(c.pos, c.locked ? 'rgba(255,210,125,1)' : 'rgba(255,90,58,0.95)', c.locked ? 5 : 4, !c.locked);
        if (c.locked) {
          var p2 = project(c.pos);
          x.fillStyle = '#ffe27d';
          x.beginPath(); x.arc(p2.px, p2.py, 2, 0, Math.PI * 2); x.fill();
        }
      }
      // Ship chevron, scope-up = heading
      x.fillStyle = '#eafcff';
      x.beginPath();
      x.moveTo(cx, cy - 8); x.lineTo(cx - 6, cy + 6); x.lineTo(cx, cy + 3); x.lineTo(cx + 6, cy + 6);
      x.closePath(); x.fill();
      // North label
      x.fillStyle = 'rgba(160,230,255,0.8)';
      x.font = '11px Consolas, monospace';
      x.textAlign = 'center';
      x.fillText('N', cx, cy - R - 1 > 10 ? cy - R + 12 : 12);
    }
    return {
      el: el,
      show: show, hide: hide,
      flash: flash, countdownShow: countdownShow,
      damageFlash: damageFlash,
      update: update, setWarning: setWarning,
      drawRadar: drawRadar,
      setTargets: setTargets,
      setHorizon: setHorizon, setBuff: setBuff, setBoostVin: setBoostVin,
      hitMark: hitMark,
      popup: popup,
      edgeFlash: edgeFlash,
      setFlip: setFlip,
      tickVignettes: tickVignettes,
      setLowShield: setLowShield,
      fmtTime: fmtTime
    };
  }

  return { create: create, fmtTime: fmtTime };
})();
