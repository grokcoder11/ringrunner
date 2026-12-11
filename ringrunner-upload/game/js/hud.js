/* HUD: radar (heading-up), bars, timer, flashes, warnings, ring marker. */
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
      boostFill: document.getElementById('boostFill'),
      speedFill: document.getElementById('speedFill'),
      speedVal: document.getElementById('speedVal'),
      ringMarker: document.getElementById('ringMarker'),
      ringDist: document.getElementById('ringDist'),
      flash: document.getElementById('flash'),
      subflash: document.getElementById('subflash'),
      warnTxt: document.getElementById('warnTxt'),
      countdown: document.getElementById('countdown'),
      dmgVin: document.getElementById('dmgVin'),
      lowVin: document.getElementById('lowVin')
    };
    var rctx = el.radar.getContext('2d');
    var dmgOpacity = 0;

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
      el.lapInfo.textContent = 'LAP ' + state.lap + '/' + state.totalLaps + '  ·  RING ' +
        Math.min(state.ringIdx + 1, state.ringCount) + '/' + state.ringCount;
      el.scoreVal.textContent = state.score.toLocaleString('en-US');
      el.comboVal.textContent = state.combo > 1 ? 'COMBO x' + state.combo : '';
      el.shieldFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, state.shield)) + ')';
      el.boostFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, state.boost)) + ')';
      el.shieldFill.classList.toggle('low', state.shield < 0.25);
      el.boostFill.classList.toggle('low', state.boost < 0.15);
      var spdFrac = Math.max(0, Math.min(1, state.speed / 240));
      el.speedFill.style.height = (spdFrac * 100).toFixed(1) + '%';
      el.speedVal.textContent = Math.round(state.speed);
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

    function setRingMarker(screenX, screenY, distM, visible) {
      if (!visible) { el.ringMarker.classList.add('hidden'); return; }
      el.ringMarker.classList.remove('hidden');
      el.ringMarker.style.left = screenX + 'px';
      el.ringMarker.style.top = (screenY - 14) + 'px';
      el.ringDist.textContent = Math.round(distM) + ' m';
    }

    function drawRadar(shipPos, headingVec, rings, nextIdx, planetPos) {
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
      for (var i = 0; i < rings.length; i++) {
        var isNext = (i === nextIdx);
        blip(rings[i].pos, isNext ? 'rgba(125,249,255,1)' : 'rgba(125,249,255,0.45)', isNext ? 6 : 3.5, true);
        if (isNext) {
          var p2 = project(rings[i].pos);
          x.fillStyle = '#d9fdff';
          x.beginPath(); x.arc(p2.px, p2.py, 1.8, 0, Math.PI * 2); x.fill();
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
      setRingMarker: setRingMarker,
      tickVignettes: tickVignettes,
      setLowShield: setLowShield,
      fmtTime: fmtTime
    };
  }

  return { create: create, fmtTime: fmtTime };
})();
