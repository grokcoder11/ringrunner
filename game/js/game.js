/* RINGRUNNER — Kepler Drift. Main orchestrator.
   Owns: renderer/scene/camera, flight model, chase cam, collisions,
   ring/lap/score logic, states (title/countdown/race/pause/finish/over),
   keyboard + touch input, game<->HUD wiring. */
(function () {
  'use strict';

  // ---------------- Tunables (designer ratios: cruise 60 : boost 110 : brake 28) ----------------
  var TUN = {
    cruise: 62, boostMax: 212, brakeMin: 26,
    accel: 90, brakeAccel: 150, boostAccel: 130,
    pitchRate: 1.05, yawRate: 0.85,
    inputSmooth: 10, bankMax: 0.9,
    camBack: 19, camHeight: 4.8, camLag: 7.5, camLookAhead: 30,
    fovBase: 68, fovBoost: 78,
    boostDrain: 27, boostRegen: 3.2,
    boostUnlockAt: 25,
    shieldRegenDelay: 4, shieldRegenRate: 6,
    hitDamage: 26, invulnTime: 1.2,
    shakeDecay: 3.2, shipRadius: 5.2
  };
  var TOTAL_LAPS = 3;

  // ---------------- DOM ----------------
  var container = document.getElementById('game');
  var titleScr = document.getElementById('titleScr');
  var pauseScr = document.getElementById('pauseScr');
  var finishScr = document.getElementById('finishScr');
  var overScr = document.getElementById('overScr');
  var touchUI = document.getElementById('touchUI');
  var touchSteer = document.getElementById('touchSteer');
  var touchBoostBtn = document.getElementById('touchBoost');
  var touchBrakeBtn = document.getElementById('touchBrake');
  function detectTouch() {
    return ('ontouchstart' in window) || navigator.maxTouchPoints > 0 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }
  var isTouch = detectTouch();

  // ---------------- Renderer / scene ----------------
  var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x060b14, 0.00016);
  var camera = new THREE.PerspectiveCamera(TUN.fovBase, window.innerWidth / window.innerHeight, 0.5, 20000);

  // Spawn heading is +Z-ish; screen-left = world +X. Sun ahead-left-up (concept).
  var sunDir = new THREE.Vector3(0.42, 0.5, 0.76).normalize();
  var sun = new THREE.DirectionalLight(0xffe3b3, 1.55);
  sun.position.copy(sunDir.clone().multiplyScalar(1000));
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x8fb8d8, 0x1a2432, 0.55));
  var rim = new THREE.DirectionalLight(0x66c8ff, 0.85);
  rim.position.set(600, -300, 800);
  scene.add(rim);
  scene.add(new THREE.AmbientLight(0x334455, 0.35));

  // ---------------- World ----------------
  var glowTex = RRTex.glow(128);
  RRWorld.makeSky(scene);
  RRWorld.makeStars(scene, glowTex);
  var planet = RRWorld.makePlanet(scene);
  RRWorld.makeSun(scene, glowTex);
  var course = RRWorld.buildCourse(scene, glowTex);
  var asteroids = RRWorld.buildAsteroids(scene, course, glowTex);
  var pickups = RRWorld.buildPickups(scene, course, glowTex);

  // ---------------- Ship + trails + explosion ----------------
  var shipBuilt = RRShip.build(glowTex);
  scene.add(shipBuilt.group);
  var trailL = RRShip.makeTrail(); scene.add(trailL.mesh);
  var trailR = RRShip.makeTrail(); scene.add(trailR.mesh);
  var explosion = RRShip.makeExplosion(glowTex);
  scene.add(explosion.group);

  var shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(11.5, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0x7df9ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    })
  );
  shieldBubble.renderOrder = 7;
  scene.add(shieldBubble);

  var hud = RRHUD.create();

  // ---------------- State ----------------
  var ST = { TITLE: 0, COUNT: 1, RACE: 2, PAUSE: 3, FINISH: 4, OVER: 5 };
  var state = ST.TITLE;
  var shipPos = new THREE.Vector3();
  var shipQuat = new THREE.Quaternion();
  var speed = 0;
  var boostFrac = 1, shieldFrac = 1, boostLocked = false;
  var invulnT = 0, shieldHitT = 99, shake = 0;
  var input = { pitch: 0, yaw: 0, boost: false, brake: false };
  var smInput = { pitch: 0, yaw: 0 };
  var raceTime = 0, lapTime = 0, bestLap = Infinity;
  var lap = 1, nextRing = 0, score = 0, combo = 1, maxCombo = 1, ringsCleared = 0;
  var boosting = false;
  var camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camOffset = new THREE.Vector3();
  var elapsedGlobal = 0;
  var countT = 0, countStep = -1;
  var warnTimer = 0, lastWarnBeep = 0;
  var camInit = false;
  var deathT = 0, finishT = 0;
  var pausedFrom = ST.RACE, overShown = false, finishShown = false;
  var ringPulse = [];

  var _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
  var _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();
  var _dq = new THREE.Quaternion();
  var _e = new THREE.Euler();

  function quatToBasis(q) {
    _fwd.set(0, 0, -1).applyQuaternion(q);
    _right.set(1, 0, 0).applyQuaternion(q);
    _up.set(0, 1, 0).applyQuaternion(q);
  }

  function setRingVisual(ring, mode) {
    var m = ring.mesh;
    if (mode === 'next') {
      m.coreMat.color.setHex(0x5fdcff);
      m.glowMat.color.setHex(0x2fd4f0);
      m.glowMat.opacity = 0.24;
      m.segMat.color.setHex(0xaef4ff);
    } else if (mode === 'idle') {
      m.coreMat.color.setHex(0x5fb6d8);
      m.glowMat.color.setHex(0x1f7fa8);
      m.glowMat.opacity = 0.16;
      m.segMat.color.setHex(0x6fc4e0);
    } else {
      m.coreMat.color.setHex(0x2aff7a);
      m.glowMat.color.setHex(0x2aff7a);
      m.glowMat.opacity = 0.10;
      m.segMat.color.setHex(0x2aff7a);
    }
  }

  function updateRingVisuals() {
    course.rings.forEach(function (r, i) {
      if (r.cleared) setRingVisual(r, 'cleared');
      else if (i === nextRing) setRingVisual(r, 'next');
      else setRingVisual(r, 'idle');
    });
  }

  function resetRace() {
    shipPos.copy(course.startPos);
    // Drive-out heading: aim at ring 0's center (curve u=0) so the first gate
    // sits dead-center at spawn. Aiming at u=1/12 left ring 0 ~25deg off-axis
    // (Round 7 screenshot), guaranteeing a missed first ring when flying straight.
    _v1.copy(course.curve.getPointAt(0));
    var m = new THREE.Matrix4().lookAt(shipPos, _v1, new THREE.Vector3(0, 1, 0));
    shipQuat.setFromRotationMatrix(m);
    speed = 0;
    boostFrac = 1; shieldFrac = 1; boostLocked = false;
    invulnT = 0; shieldHitT = 99; shake = 0;
    raceTime = 0; lapTime = 0; bestLap = Infinity;
    lap = 1; nextRing = 0; score = 0; combo = 1; maxCombo = 1; ringsCleared = 0;
    boosting = false;
    smInput.pitch = 0; smInput.yaw = 0;
    input.pitch = 0; input.yaw = 0; input.boost = false; input.brake = false;
    explosion.reset();
    shipBuilt.group.visible = true;
    trailL.pts.length = 0; trailR.pts.length = 0;
    course.rings.forEach(function (r) { r.cleared = false; r.wasBehind = false; });
    pickups.forEach(function (pk) { pk.taken = false; pk.group.visible = true; });
    ringPulse.length = 0;
    hud.setWarning('');
    hud.setLowShield(false);
    updateRingVisuals();
    camInit = false;
    deathT = 0; finishT = 0;
    overShown = false; finishShown = false;
  }

  function showScreen(which) {
    isTouch = detectTouch(); // re-evaluate: emulation/devices can gain touch after boot
    titleScr.classList.toggle('hidden', which !== 'title');
    pauseScr.classList.toggle('hidden', which !== 'pause');
    finishScr.classList.toggle('hidden', which !== 'finish');
    overScr.classList.toggle('hidden', which !== 'over');
    touchUI.classList.toggle('hidden', !(isTouch && (which === null || which === 'hud')));
  }

  function startCountdown() {
    state = ST.COUNT;
    countT = 3.6; countStep = -1;
    showScreen(null);
    hud.show();
    RRAudio.ensure();
    RRAudio.startEngine();
  }

  function startRace() { startCountdown(); }

  function restartRace() {
    resetRace();
    startCountdown();
  }

  function toTitle() {
    state = ST.TITLE;
    showScreen('title');
    hud.hide();
    RRAudio.stopEngine();
    resetRace();
  }

  // ---------------- Flight ----------------
  function updateFlight(dt) {
    var k = 1 - Math.exp(-TUN.inputSmooth * dt);
    smInput.pitch += (input.pitch - smInput.pitch) * k;
    smInput.yaw += (input.yaw - smInput.yaw) * k;

    // DIRECTION FIX v3 (Round 7 real-key CDP probe, tools/controls-probe.js):
    // settled empirically AGAINST the camera basis (screenRight = up x camFwd),
    // not world axes: at spawn the ship flies toward +Z-ish world coords, so
    // world +X is SCREEN-LEFT (local +X points left). Pre-fix (Euler Y +) the
    // Left key moved fwd x 0.024 -> +0.319 = veered SCREEN-RIGHT (inverted),
    // bank top leaning screen-right (outward). The fix negates yaw+bank at the
    // source so Left turns/banks screen-left. Pitch stick-forward unchanged
    // (Up fy 0.364 -> ~0, Down climbs) per the user's report.
    _e.set(-smInput.pitch * TUN.pitchRate * dt, -smInput.yaw * TUN.yawRate * dt, 0);
    _dq.setFromEuler(_e);
    shipQuat.multiply(_dq).normalize();

    quatToBasis(shipQuat);

    var wantBoost = input.boost && !input.brake && !boostLocked && boostFrac > 0.001;
    boosting = !!wantBoost;
    var target, accel;
    if (input.brake) { target = TUN.brakeMin; accel = TUN.brakeAccel; }
    else if (boosting) { target = TUN.boostMax; accel = TUN.boostAccel; }
    else { target = TUN.cruise; accel = TUN.accel; }
    if (speed < target) speed = Math.min(target, speed + accel * dt);
    else speed = Math.max(target, speed - (input.brake ? TUN.brakeAccel : 60) * dt);

    if (boosting) {
      boostFrac -= TUN.boostDrain * dt / 100;
      if (boostFrac <= 0) { boostFrac = 0; boostLocked = true; }
    } else {
      boostFrac += TUN.boostRegen * dt / 100;
      if (boostFrac > 1) boostFrac = 1;
    }
    if (boostLocked && boostFrac * 100 >= TUN.boostUnlockAt) boostLocked = false;

    shipPos.addScaledVector(_fwd, speed * dt);

    if (invulnT > 0) invulnT -= dt;
    shieldHitT += dt;
    if (shieldHitT > TUN.shieldRegenDelay && shieldFrac < 1) {
      shieldFrac = Math.min(1, shieldFrac + TUN.shieldRegenRate * dt / 100);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * TUN.shakeDecay);

    // Visual-only banking: roll INTO the turn. Rz(+t) leans the model top
    // toward screen-RIGHT at this heading, so a left turn (yaw +1) needs -t.
    _dq.setFromAxisAngle(_v3.set(0, 0, 1), -smInput.yaw * TUN.bankMax * 0.85);
    shipBuilt.group.position.copy(shipPos);
    shipBuilt.group.quaternion.copy(shipQuat).multiply(_dq);
    var thrust = Math.max(0, Math.min(1, speed / TUN.boostMax));
    if (boosting) thrust = Math.max(thrust, 0.85);
    shipBuilt.setThrust(thrust, elapsedGlobal);

    _v1.set(-RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    _v2.set(RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    RRShip.updateTrail(trailL, _v1, _right, _up, thrust, dt, camera.position);
    RRShip.updateTrail(trailR, _v2, _right, _up, thrust, dt, camera.position);

    var bubbleO = 0;
    if (invulnT > 0) bubbleO = Math.max(bubbleO, 0.30 * Math.min(1, invulnT / 0.6));
    if (shieldFrac < 0.3) bubbleO = Math.max(bubbleO, 0.10 + 0.06 * Math.sin(elapsedGlobal * 9));
    shieldBubble.material.opacity = bubbleO;
    shieldBubble.position.copy(shipPos);
    shieldBubble.quaternion.copy(shipQuat);

    RRAudio.setEngine(thrust, dt);
  }

  // ---------------- Camera ----------------
  function updateCamera(dt) {
    quatToBasis(shipQuat);
    // Offset-space chase cam: smooth the desired OFFSET (rotates with the ship),
    // then anchor to shipPos. Distance stays camBack at ANY speed (world-pos
    // lerp + feedforward either lagged 28u at boost or overshot past the ship).
    var desired = _v1.copy(_fwd).multiplyScalar(-TUN.camBack).addScaledVector(_up, TUN.camHeight);
    if (!camInit) { camOffset.copy(desired); camInit = true; }
    var k = 1 - Math.exp(-TUN.camLag * dt);
    camOffset.lerp(desired, k);
    camPos.copy(shipPos).add(camOffset);

    var targetFov = TUN.fovBase + (boosting ? (TUN.fovBoost - TUN.fovBase) : 0);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
    camera.updateProjectionMatrix();

    if (shake > 0.01) {
      camera.position.set(
        camPos.x + (Math.random() - 0.5) * shake * 3.2,
        camPos.y + (Math.random() - 0.5) * shake * 3.2,
        camPos.z + (Math.random() - 0.5) * shake * 3.2
      );
    } else {
      camera.position.copy(camPos);
    }
    camLook.copy(shipPos).addScaledVector(_fwd, TUN.camLookAhead).addScaledVector(_up, 1.2);
    // World-up camera (no chase roll): banking/turning must not whirl the
    // horizon. Round 7 screenshots showed the frame rolling ~90deg on a yaw
    // input because camera.up followed the ship's rolled up-vector.
    _v2.set(0, 1, 0);
    if (Math.abs(_fwd.y) > 0.97) _v2.copy(_right).cross(_fwd);
    camera.up.copy(_v2);
    camera.lookAt(camLook);
  }

  // ---------------- Rings / laps / pickups / asteroids ----------------
  function radialDist(shipP, ring) {
    _v1.copy(shipP).sub(ring.pos);
    var along = _v1.dot(ring.tangent);
    var rad = _v2.copy(_v1).addScaledVector(ring.tangent, -along).length();
    return { along: along, radial: rad };
  }

  function checkRingCrossing() {
    var ring = course.rings[nextRing];
    if (!ring) return;
    var d = radialDist(shipPos, ring);
    if (d.along < 0) {
      ring.wasBehind = false;
      return;
    }
    if (d.along > 0 && !ring.wasBehind) {
      ring.wasBehind = true;
      if (d.radial < ring.radius + 3) onRingCleared(ring);
      else onRingMissed(ring);
    }
  }

  function onRingCleared(ring) {
    ring.cleared = true;
    ringsCleared++;
    combo = Math.min(8, combo + 1);
    if (combo > maxCombo) maxCombo = combo;
    var d = radialDist(shipPos, ring);
    var edge = (d.radial / ring.radius > 0.72) ? 50 : 0;
    var pts = (100 + edge) * combo;
    score += pts;
    RRAudio.ring(combo);
    ringPulse.push({ ring: ring, t: 0 });
    hud.flash(edge ? 'EDGE! +' + pts : 'RING ' + (ring.index + 1) + '  +' + pts,
      combo > 1 ? 'COMBO x' + combo : '', false, edge ? 950 : 1400);
    advanceRing();
  }

  function onRingMissed(ring) {
    ring.cleared = true; // advanced for lap flow, but NOT counted as cleared
    combo = 1;
    hud.flash('MISSED', 'COMBO LOST', true, 1200);
    RRAudio.warn();
    advanceRing();
  }

  function advanceRing() {
    nextRing++;
    if (nextRing >= course.rings.length) {
      if (lapTime < bestLap) bestLap = lapTime;
      lapTime = 0;
      if (lap >= TOTAL_LAPS) { finishRace(); return; }
      lap++;
      course.rings.forEach(function (r) { r.cleared = false; r.wasBehind = false; });
      nextRing = 0;
      RRAudio.lap();
      hud.flash('LAP ' + lap, 'BEST ' + hud.fmtTime(bestLap), false, 1800);
      score += 500 * lap;
    }
    updateRingVisuals();
  }

  function checkPickups() {
    for (var i = 0; i < pickups.length; i++) {
      var pk = pickups[i];
      if (pk.taken) continue;
      if (shipPos.distanceTo(pk.pos) < 13) {
        pk.taken = true;
        pk.group.visible = false;
        boostFrac = Math.min(1, boostFrac + 0.35);
        if (boostLocked && boostFrac * 100 >= TUN.boostUnlockAt) boostLocked = false;
        score += 75;
        RRAudio.pickup();
        hud.flash('+ BOOST', '', false, 700);
      }
    }
  }

  function checkAsteroids() {
    if (invulnT > 0) return;
    for (var i = 0; i < asteroids.length; i++) {
      var a = asteroids[i];
      if (a.far) continue;
      var d = shipPos.distanceTo(a.mesh.position);
      if (d < a.radius + TUN.shipRadius) { onAsteroidHit(a); return; }
    }
  }

  function onAsteroidHit(a) {
    shieldFrac -= TUN.hitDamage / 100;
    invulnT = TUN.invulnTime;
    shieldHitT = 0;
    combo = 1;
    shake = 1;
    hud.damageFlash();
    _v1.copy(shipPos).sub(a.mesh.position).normalize();
    shipPos.addScaledVector(_v1, a.radius + TUN.shipRadius + 2);
    if (shieldFrac <= 0) {
      shieldFrac = 0;
      RRAudio.shieldBreak();
      hud.flash('SHIELD DOWN', '', true, 900);
      destroyShip();
      return;
    }
    RRAudio.hit();
    hud.flash('IMPACT', 'SHIELD ' + Math.round(shieldFrac * 100) + '%', true, 800);
  }

  function destroyShip() {
    if (state !== ST.RACE) return;
    state = ST.OVER;
    deathT = 0;
    shipBuilt.group.visible = false;
    trailL.pts.length = 0; trailR.pts.length = 0;
    explosion.spawn(shipPos);
    RRAudio.explosion();
    RRAudio.stopEngine();
    shake = 1;
    hud.setLowShield(false);
    document.getElementById('ovTime').textContent = hud.fmtTime(raceTime);
    document.getElementById('ovRing').textContent = 'Lap ' + lap + ' · Ring ' + (nextRing + 1) + '/12';
    document.getElementById('ovScore').textContent = score.toLocaleString('en-US');
    // Panel delayed 1.4s (deathT in animate) so the explosion reads first.
  }

  function finishRace() {
    if (lapTime < bestLap) bestLap = lapTime;
    state = ST.FINISH;
    finishT = 0;
    var timeBonus = Math.max(0, Math.round((300 - raceTime) * 10));
    score += timeBonus;
    document.getElementById('finTime').textContent = hud.fmtTime(raceTime);
    document.getElementById('finBestLap').textContent = hud.fmtTime(bestLap);
    document.getElementById('finScore').textContent = score.toLocaleString('en-US');
    document.getElementById('finCombo').textContent = 'x' + maxCombo;
    document.getElementById('finRings').textContent = ringsCleared + '/' + (TOTAL_LAPS * 12);
    document.getElementById('gradeBig').textContent = gradeFor(raceTime, score);
    RRAudio.fanfare();
    // Panel delayed 1.2s (finishT in animate); speed decays meanwhile.
  }

  function gradeFor(time, sc) {
    if (time < 145 && sc >= 9000) return 'S';
    if (time < 175) return 'A';
    if (time < 215) return 'B';
    if (time < 280) return 'C';
    return 'D';
  }

  // ---------------- World ambient tick ----------------
  function tickWorld(dt, t) {
    planet.sphere.rotation.y += dt * 0.004;
    for (var i = 0; i < asteroids.length; i++) {
      var a = asteroids[i];
      a.mesh.rotation.x += a.spin.x * dt;
      a.mesh.rotation.y += a.spin.y * dt;
      a.mesh.rotation.z += a.spin.z * dt;
      if (!a.far) {
        if (!a.home) a.home = a.mesh.position.clone();
        _v1.copy(a.home).addScaledVector(a.drift, Math.sin(t * 0.25 + i) * 6);
        a.mesh.position.copy(_v1);
      }
    }
    for (var j = 0; j < pickups.length; j++) {
      var pk = pickups[j];
      if (pk.taken) continue;
      pk.group.rotation.y += dt * 1.6;
      pk.group.rotation.x = Math.sin(t * 0.9 + pk.phase) * 0.35;
      pk.hex.rotation.y += dt * 0.7;
      pk.core.rotation.y -= dt * 2.2;
    }
    for (var k = 0; k < ringPulse.length; k++) {
      var rp = ringPulse[k];
      rp.t += dt * 1.4;
      var s = 1 + Math.sin(Math.min(1, rp.t) * Math.PI) * 0.18;
      rp.ring.mesh.group.scale.setScalar(s);
      rp.ring.mesh.glowMat.opacity = 0.62 * (1 - rp.t) + 0.16;
    }
    ringPulse = ringPulse.filter(function (rp) {
      if (rp.t >= 1) { rp.ring.mesh.group.scale.setScalar(1); return false; }
      return true;
    });
    course.rings.forEach(function (r) {
      r.mesh.group.rotation.z += dt * 0.04;
    });
    explosion.update(dt);
  }

  // ---------------- Ring marker projection ----------------
  function updateRingMarker() {
    var ring = course.rings[nextRing];
    if (!ring || state !== ST.RACE) { hud.setRingMarker(0, 0, 0, false); return; }
    _v1.copy(ring.pos).project(camera);
    var dist = shipPos.distanceTo(ring.pos);
    var behind = _v1.z > 1;
    var onScreen = !behind && Math.abs(_v1.x) < 1.05 && Math.abs(_v1.y) < 1.05;
    if (onScreen) {
      var sx = (_v1.x * 0.5 + 0.5) * window.innerWidth;
      var sy = (-_v1.y * 0.5 + 0.5) * window.innerHeight;
      hud.setRingMarker(sx, sy, dist, true);
    } else {
      var dirX = behind ? -_v1.x : _v1.x;
      var dirY = behind ? -_v1.y : _v1.y;
      var len = Math.sqrt(dirX * dirX + dirY * dirY) || 1;
      var mx = 0.92, my = 0.86;
      var cx2 = dirX / len, cy2 = dirY / len;
      var scale = Math.min(mx / Math.max(Math.abs(cx2), 0.001), my / Math.max(Math.abs(cy2), 0.001), 1);
      if (Math.abs(cx2) < 0.15 && Math.abs(cy2) < 0.15) { cx2 = 0; cy2 = -1; scale = my; }
      var px = (0.5 + cx2 * scale * 0.5) * window.innerWidth;
      var py = (0.5 - cy2 * scale * 0.5) * window.innerHeight;
      hud.setRingMarker(px, py, dist, true);
    }
  }

  function updateWarnings() {
    var warn = '';
    if (shieldFrac < 0.25) warn = '⚠ SHIELD CRITICAL';
    else if (boostLocked) warn = 'BOOST DEPLETED — GRAB CELLS';
    hud.setWarning(warn);
    hud.setLowShield(shieldFrac < 0.25 && state === ST.RACE);
    if (warn && elapsedGlobal - lastWarnBeep > 2.2) {
      lastWarnBeep = elapsedGlobal;
      RRAudio.warn();
    }
  }

  // ---------------- Title orbit cam ----------------
  function titleCamera(t) {
    // Slow orbit around the SHIP (rear three-quarter), so the hero fills the
    // frame beside the title panel (panel anchored left; ship right-of-center).
    var a = Math.PI * 0.82 + Math.sin(t * 0.11) * 0.55; // bias behind-left of ship
    _v1.set(Math.sin(a) * 24, 6 + Math.sin(t * 0.19) * 2.5, Math.cos(a) * 24).add(shipPos);
    camera.position.copy(_v1);
    camera.up.set(0, 1, 0);
    // Aim left of the ship (ship-local -right) so the ship sits right-of-center,
    // clear of the left-anchored title panel.
    _v2.set(-13, 1.5, 0).applyQuaternion(shipQuat).add(shipPos);
    camera.lookAt(_v2.x, _v2.y, _v2.z);
    if (camera.fov !== TUN.fovBase) { camera.fov = TUN.fovBase; camera.updateProjectionMatrix(); }
    shipBuilt.group.position.copy(shipPos);
    shipBuilt.group.quaternion.copy(shipQuat);
    shipBuilt.setThrust(0.35 + 0.1 * Math.sin(t * 2.1), t);
    quatToBasis(shipQuat);
    _v1.set(-RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    _v2.set(RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    RRShip.updateTrail(trailL, _v1, _right, _up, 0.4, 0.016, camera.position);
    RRShip.updateTrail(trailR, _v2, _right, _up, 0.4, 0.016, camera.position);
    shieldBubble.material.opacity = 0;
  }

  function updateCountdown(dt) {
    countT -= dt;
    var step = Math.ceil(countT);
    if (step !== countStep) {
      countStep = step;
      if (step === 3) { hud.countdownShow('3'); RRAudio.countBeep(false); }
      else if (step === 2) { hud.countdownShow('2'); RRAudio.countBeep(false); }
      else if (step === 1) { hud.countdownShow('1'); RRAudio.countBeep(false); }
      else if (step <= 0) {
        hud.countdownShow('GO!');
        RRAudio.countBeep(true);
        state = ST.RACE;
      }
    }
    shipBuilt.group.position.copy(shipPos);
    shipBuilt.group.quaternion.copy(shipQuat);
    shipBuilt.setThrust(0.5 + 0.2 * Math.sin(elapsedGlobal * 7), elapsedGlobal);
    RRAudio.setEngine(0.45, dt);
    updateCamera(dt);
  }

  // ---------------- Main loop ----------------
  var clock = new THREE.Clock();
  var radarAcc = 0;

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    elapsedGlobal += dt;

    if (state === ST.TITLE) {
      titleCamera(elapsedGlobal);
      tickWorld(dt, elapsedGlobal);
    } else if (state === ST.COUNT) {
      tickWorld(dt, elapsedGlobal);
      updateCountdown(dt);
      hud.update({
        time: raceTime, lap: lap, totalLaps: TOTAL_LAPS,
        ringIdx: nextRing, ringCount: course.rings.length,
        score: score, combo: combo,
        shield: shieldFrac, boost: boostFrac, speed: speed
      });
      quatToBasis(shipQuat);
      hud.drawRadar(shipPos, _fwd, course.rings, nextRing, planet.group.position);
      updateRingMarker();
    } else if (state === ST.RACE) {
      raceTime += dt; lapTime += dt;
      updateFlight(dt);
      checkRingCrossing();
      checkPickups();
      checkAsteroids();
      if (state === ST.RACE || state === ST.FINISH) updateCamera(dt);
      tickWorld(dt, elapsedGlobal);
      updateWarnings();
      updateRingMarker();
      hud.tickVignettes(dt, shieldFrac);
      hud.update({
        time: raceTime, lap: lap, totalLaps: TOTAL_LAPS,
        ringIdx: nextRing, ringCount: course.rings.length,
        score: score, combo: combo,
        shield: shieldFrac, boost: boostFrac, speed: speed
      });
      radarAcc += dt;
      if (radarAcc > 0.05) {
        radarAcc = 0;
        quatToBasis(shipQuat);
        hud.drawRadar(shipPos, _fwd, course.rings, nextRing, planet.group.position);
      }
    } else if (state === ST.PAUSE) {
      // frozen frame
    } else if (state === ST.FINISH) {
      finishT += dt;
      speed *= Math.exp(-1.2 * dt); // coast to a stop behind the delayed panel
      if (speed < 0.5) speed = 0;
      updateCamera(dt);
      shipPos.addScaledVector(_fwd, speed * dt);
      shipBuilt.group.position.copy(shipPos);
      shipBuilt.setThrust(Math.max(0, Math.min(1, speed / TUN.boostMax)), elapsedGlobal);
      tickWorld(dt, elapsedGlobal);
      hud.tickVignettes(dt, shieldFrac);
      if (!finishShown && finishT >= 1.2) { finishShown = true; showScreen('finish'); }
    } else if (state === ST.OVER) {
      deathT += dt;
      tickWorld(dt, elapsedGlobal);
      if (shake > 0) shake = Math.max(0, shake - dt * 0.8);
      camera.position.copy(camPos);
      camera.lookAt(shipPos);
      hud.tickVignettes(dt, shieldFrac);
      if (!overShown && deathT >= 1.4) { overShown = true; showScreen('over'); }
    }

    renderer.render(scene, camera);
  }

  // ---------------- Input: keyboard ----------------
  var keys = {};
  function refreshKeyboardInput() {
    var left = keys['ArrowLeft'] || keys['KeyA'];
    var right = keys['ArrowRight'] || keys['KeyD'];
    var up = keys['ArrowUp'] || keys['KeyW'];
    var down = keys['ArrowDown'] || keys['KeyS'];
    input.yaw = (left ? 1 : 0) - (right ? 1 : 0);
    // Euler audit: rotation about +X by +θ pitches -Z forward DOWN (y' = -sinθ·z...
    // forward (0,0,-1) -> (0, +sinθ·... ) actually Rx(θ)·(0,0,-1) = (0, sinθ, -cosθ):
    // +θ raises the nose. So ArrowUp must be +pitch, ArrowDown -pitch.
    input.pitch = (up ? 1 : 0) - (down ? 1 : 0);
    input.boost = !!(keys['ShiftLeft'] || keys['ShiftRight'] || keys['Space']);
    input.brake = !!(keys['ControlLeft'] || keys['ControlRight'] || keys['KeyC']);
    if (touch.active) {
      input.pitch = touch.pitch;
      input.yaw = touch.yaw;
      input.boost = touch.boost;
      input.brake = touch.brake;
    }
  }

  function togglePause() {
    if (state === ST.RACE || state === ST.COUNT) {
      pausedFrom = state; // resume returns to countdown if paused mid-countdown (GO not skipped)
      state = ST.PAUSE;
      showScreen('pause');
      RRAudio.setEngine(0.15, 0.1);
    } else if (state === ST.PAUSE) {
      state = pausedFrom;
      showScreen(null);
    }
  }

  window.addEventListener('keydown', function (ev) {
    keys[ev.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(ev.code) >= 0) ev.preventDefault();
    refreshKeyboardInput();
    if (ev.code === 'KeyM') { RRAudio.ensure(); RRAudio.setMuted(!RRAudio.isMuted()); }
    if (ev.code === 'KeyP' || ev.code === 'Escape') togglePause();
    if (ev.code === 'KeyR') {
      if (state === ST.RACE || state === ST.COUNT || state === ST.PAUSE || state === ST.OVER || state === ST.FINISH) restartRace();
    }
    if ((ev.code === 'Enter' || ev.code === 'Space') && state === ST.TITLE) { resetRace(); startRace(); }
  });
  window.addEventListener('keyup', function (ev) {
    keys[ev.code] = false;
    refreshKeyboardInput();
  });
  window.addEventListener('blur', function () {
    keys = {};
    refreshKeyboardInput();
    if (state === ST.RACE || state === ST.COUNT) togglePause();
  });

  // ---------------- Input: touch ----------------
  var touch = { active: false, pitch: 0, yaw: 0, boost: false, brake: false, id: null, sx: 0, sy: 0 };
  touchSteer.addEventListener('touchstart', function (ev) {
    ev.preventDefault();
    var t = ev.changedTouches[0];
    touch.id = t.identifier; touch.sx = t.clientX; touch.sy = t.clientY;
    touch.active = true;
  }, { passive: false });
  touchSteer.addEventListener('touchmove', function (ev) {
    ev.preventDefault();
    for (var i = 0; i < ev.changedTouches.length; i++) {
      var t = ev.changedTouches[i];
      if (t.identifier === touch.id) {
        // Drag right = turn right, drag left = turn left (matches fixed yaw).
        touch.yaw = Math.max(-1, Math.min(1, (t.clientX - touch.sx) / 90));
        // Drag up = climb (non-inverted, matches keyboard): pitch+ raises nose.
        touch.pitch = Math.max(-1, Math.min(1, -(t.clientY - touch.sy) / 90));
      }
    }
    refreshKeyboardInput();
  }, { passive: false });
  function touchEnd(ev) {
    for (var i = 0; i < ev.changedTouches.length; i++) {
      if (ev.changedTouches[i].identifier === touch.id) {
        touch.active = false; touch.id = null; touch.pitch = 0; touch.yaw = 0;
      }
    }
    refreshKeyboardInput();
  }
  touchSteer.addEventListener('touchend', touchEnd);
  touchSteer.addEventListener('touchcancel', touchEnd);

  function bindHold(btn, prop) {
    function on(ev) { ev.preventDefault(); touch[prop] = true; btn.classList.add('active'); refreshKeyboardInput(); }
    function off(ev) { ev.preventDefault(); touch[prop] = false; btn.classList.remove('active'); refreshKeyboardInput(); }
    btn.addEventListener('touchstart', on, { passive: false });
    btn.addEventListener('touchend', off);
    btn.addEventListener('touchcancel', off);
    btn.addEventListener('mousedown', on);
    btn.addEventListener('mouseup', off);
    btn.addEventListener('mouseleave', off);
  }
  bindHold(touchBoostBtn, 'boost');
  bindHold(touchBrakeBtn, 'brake');

  // ---------------- Buttons ----------------
  document.getElementById('launchBtn').addEventListener('click', function () {
    RRAudio.ensure();
    resetRace();
    startRace();
  });
  document.getElementById('resumeBtn').addEventListener('click', togglePause);
  document.getElementById('restartBtn1').addEventListener('click', restartRace);
  document.getElementById('againBtn').addEventListener('click', restartRace);
  document.getElementById('retryBtn').addEventListener('click', restartRace);

  // ---------------- Resize ----------------
  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---------------- Boot ----------------
  resetRace();
  showScreen('title');
  hud.hide();
  // Debug/testing handle (also handy for the gauntlet critic)
  window.__RR = {
    state: function () { return state; },
    hud: hud, course: course, planet: planet,
    shipPos: shipPos, shipQuat: shipQuat,
    get speed() { return speed; },
    get lap() { return lap; },
    get score() { return score; },
    get raceTime() { return raceTime; },
    get forward() { quatToBasis(shipQuat); return _fwd.clone(); },
    get camPos() { return camera.position.clone(); },
    get camera() { return camera; },
    get modelUp() { return _v3.set(0, 1, 0).applyQuaternion(shipBuilt.group.quaternion).clone(); },
    get camOffsetLen() { return camOffset.length(); },
    get nextRing() { return nextRing; },
    get shield() { return shieldFrac; },
    get boost() { return boostFrac; },
    TUN: TUN, ST: ST,
    restart: restartRace, toTitle: toTitle,
    setInput: function (o) {
      if (o.pitch !== undefined) input.pitch = o.pitch;
      if (o.yaw !== undefined) input.yaw = o.yaw;
      if (o.boost !== undefined) input.boost = !!o.boost;
      if (o.brake !== undefined) input.brake = !!o.brake;
    },
    teleportToRing: function (idx, back) {
      var r = course.rings[idx];
      nextRing = idx;
      shipPos.copy(r.pos).addScaledVector(r.tangent, -(back || 120));
      var look = _v1.copy(r.pos);
      var m = new THREE.Matrix4().lookAt(shipPos, look, new THREE.Vector3(0, 1, 0));
      shipQuat.setFromRotationMatrix(m);
      speed = TUN.cruise;
      camInit = false;
      updateRingVisuals();
    },
    damage: function () { onAsteroidHit(asteroids[0]); },
    setShield: function (f) { shieldFrac = f; shieldHitT = 0; },
    setState: function (s) { state = s; },
    // Gauntlet probes: exercise rarely-hit paths deterministically.
    forceDeath: function () { shieldFrac = 0.05; invulnT = 0; onAsteroidHit(asteroids[0]); },
    forceFinish: function () {
      lap = TOTAL_LAPS;
      nextRing = course.rings.length - 1;
      onRingCleared(course.rings[course.rings.length - 1]);
    },
    showFinish: function () { finishRace(); },
    showOver: function () {
      document.getElementById('ovTime').textContent = hud.fmtTime(raceTime);
      document.getElementById('ovRing').textContent = 'Lap ' + lap + ' · Ring ' + (nextRing + 1) + '/12';
      document.getElementById('ovScore').textContent = score.toLocaleString('en-US');
      overShown = true;
      showScreen('over');
    },
    togglePause: togglePause,
    get pausedFrom() { return pausedFrom; },
    get ringsCleared() { return ringsCleared; }
  };

  animate();
})();
