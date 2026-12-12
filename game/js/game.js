/* RINGRUNNER — Kepler Combat. Main orchestrator (combat transformation).
   Owns: renderer/scene/camera, flight model + Ctrl throttle, chase cam,
   enemies/waves, phasers/missiles, powerups, hull/shield damage, states
   (title/countdown/combat/pause/finish/over), keyboard + touch input, HUD.
   The Round-7 ring course/laps are removed; planet scenery stays.
   Controls law (CONTROL_RULES.md, release-blocking):
     ArrowLeft screen-left, ArrowRight screen-right (yaw+bank into turn),
     ArrowUp nose-up/climb, ArrowDown nose-down/dive — proven in screen
     space by tools/control-regression.js with real CDP keys.
     S hold = phasers, D = homing missiles, Space/Shift = boost x1.6,
     Ctrl hold = throttle ramp (direction flips on release, loops at ends). */
(function () {
  'use strict';

  var TUN = {
    throttleMin: 28, throttleMax: 212, throttleStart: 62, throttleRate: 85,
    boostMult: 1.6, accel: 90, brakeAccel: 150, boostAccel: 140, decel: 70,
    pitchRate: 1.05, yawRate: 0.85, inputSmooth: 10, bankMax: 1.05,
    camBack: 19, camHeight: 4.8, camLag: 7.5, camLookAhead: 30,
    fovBase: 68, fovBoost: 78,
    boostDrain: 27, boostRegen: 3.2, boostUnlockAt: 25,
    shieldRegenDelay: 4, shieldRegenRate: 6,
    shipRadius: 5.2, enemyHitRadius: 11, playerHitRadius: 10.5,
    phaserCd: 0.11, phaserCdRapid: 0.05, phaserDmg: 9, boltSpeed: 1000, boltLife: 1.8,
    enemyBoltSpeed: 640, enemyBoltDmg: 7,
    missileCd: 1.1, missileDmg: 60, missileSplash: 48, missileAmmoStart: 6, missileAmmoMax: 12,
    lockTime: 0.55, lockRange: 1900, lockConeCos: 0.5, shakeDecay: 3.2, powerupRadius: 34,
    // Polish round 2 — codified juice / AI / flip constants (no magic numbers scattered)
    enemyAttackRange: 520, enemyBreakoffHp: 0.35, enemyBurstInterval: 4.2,
    enemyAimErrNear: 0.010, enemyAimErrFar: 0.038, enemyBoltDmgBase: 7,
    phaserHitRadius: 13, boltConvergeDist: 700,
    missileTurnRate: 2.6, missileSpeedMax: 460, missileFuze: 19, missileWarnRange: 700,
    flipBrakeTime: 0.55, flipTime: 1.5, flipCooldown: 2.5, flipBrakeMin: 26, flipBrakeAccel: 320,
    rockLiveCap: 240, rockDebrisLife: 25, rockScoreSmall: 25, rockSplashRadius: 130,
    nearMissDist: 85, nearMissScore: 50,
    streakWindow: 5.0, hitstopFrames: 2,
    waveClearHullReward: 0.08, waveClearShieldReward: 0.15,
    lowHullAt: 0.25, lowHullBeepEvery: 1.1,
    // Round 3: auto-level, indicators, powerups, cruiser
    levelRateIdle: 1.6, levelRateTurn: 0.55, levelRateFlip: 0.12, levelRatePitch: 1.1, levelRateGentle: 0.45,
    camRollIntoTurn: 0.22, edgeMargin: 52,
    overchargeT: 12, overchargeCd: 0.055, overchargeDmg: 14,
    aegisInvuln: 2.5, salvoDmg: 30, repairT: 3, repairAmt: 0.35, slowerT: 5, slowerScale: 0.35, magnetT: 8, magnetRadius: 320, magnetPull: 220,
    dropKillChance: 0.12, powerupPityT: 20,
    cruiserScore: 4000, cruiserHullSphere: 150, cruiserFireRange: 980,
    // ---- R4 Part 3/4/5 ----
    powerupRadiusR4: 58, powerupLife: 75, powerupLabelScale: 13,
    boundaryWarnAt: 2400, boundaryHardAt: 3200, boundaryPush: 90,
    directorBehindT: 0.8, directorFrontCos: 0.35,
    camLookYaw: 7.5, camLookPitch: 4.0,
    cruiserShieldHp: 420, cruiserShieldRegen: 7,
    cruiserVolleyCd: 3.4
  };
  var TOTAL_WAVES = 5;
  var WAVE_TOTALS = [5, 5, 4, 6, 7];
  var WAVE_CAPS = [3, 3, 3, 4, 4];
  var SPAWN_POS = new THREE.Vector3(0, 0, -1150);
  var SPAWN_LOOK = new THREE.Vector3(-350, 180, 1100);
  var ARENA_CENTER = new THREE.Vector3(-400, 200, 1200);

  // ---- R4 Part 2.4: selective bloom (r128 examples/js postprocessing).
  // UnrealBloomPass @ threshold .85 / strength .55 / radius .45; an HDR RT +
  // manual ACES output pass keeps the r128 sRGB pipeline honest (examples
  // OutputPass does not exist in 0.128). Falls back to direct render on any
  // missing piece so boot can never fail on the composer. ----
  var bloomComposer = null, bloomPass = null, bloomAvailable = false;
  function setupBloom(rendererRef, sceneRef, cameraRef) {
    try {
      if (!THREE.EffectComposer || !THREE.RenderPass || !THREE.UnrealBloomPass || !THREE.ShaderPass) return false;
      var size = rendererRef.getSize(new THREE.Vector2());
      var pr = rendererRef.getPixelRatio();
      var rt = new THREE.WebGLRenderTarget(size.width * pr, size.height * pr, {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat, type: THREE.HalfFloatType
      });
      var composer = new THREE.EffectComposer(rendererRef, rt);
      composer.addPass(new THREE.RenderPass(sceneRef, cameraRef));
      var bp = new THREE.UnrealBloomPass(new THREE.Vector2(size.width, size.height), 0.55, 0.45, 0.85);
      composer.addPass(bp);
      // Manual ACES + sRGB output (r128 has no OutputPass; renderer.toneMapping
      // only applies when rendering to screen, so reproduce in-shader).
      var outMat = new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, exposure: { value: 1.22 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: [
          'uniform sampler2D tDiffuse; uniform float exposure; varying vec2 vUv;',
          'vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }',
          'void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;',
          '  c = aces(c * exposure);',
          '  c = pow(c, vec3(0.4545));',
          '  gl_FragColor = vec4(c, 1.0); }'
        ].join('\n'),
        depthTest: false, depthWrite: false
      });
      var outPass = new THREE.ShaderPass(outMat);
      outPass.renderToScreen = true;
      composer.addPass(outPass);
      bloomComposer = composer; bloomPass = bp; bloomAvailable = true;
      return true;
    } catch (e) { bloomAvailable = false; return false; }
  }
  function renderFrame() {
    if (bloomAvailable && bloomComposer) {
      try { bloomComposer.render(); return; } catch (e) { bloomAvailable = false; }
    }
    renderer.render(scene, camera);
  }

  var container = document.getElementById('game');
  var titleScr = document.getElementById('titleScr');
  var pauseScr = document.getElementById('pauseScr');
  var finishScr = document.getElementById('finishScr');
  var overScr = document.getElementById('overScr');
  var touchUI = document.getElementById('touchUI');
  var touchSteer = document.getElementById('touchSteer');
  var touchBoostBtn = document.getElementById('touchBoost');
  var touchThrBtn = document.getElementById('touchThr');
  var touchPhaserBtn = document.getElementById('touchPhaser');
  var touchMissileBtn = document.getElementById('touchMissile');
  function detectTouch() {
    return ('ontouchstart' in window) || navigator.maxTouchPoints > 0 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }
  var isTouch = detectTouch();

  var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22; // bloom output pass mirrors this via its exposure uniform (sync on resize/dpr changes) // Round 3 C2: a touch hotter so ships/rocks read against nebula
  container.appendChild(renderer.domElement);
  // R4: emissive core boosts so selected surfaces cross the bloom threshold
  // (thruster white-hot core, muzzle tips, sun sprite — see setupBloom below).
  if (THREE.UnrealBloomPass) { /* bloom wired after scene/camera exist (below) */ }

  var scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x060b14, 0.00016);
  var camera = new THREE.PerspectiveCamera(TUN.fovBase, window.innerWidth / window.innerHeight, 0.5, 20000);

  var sunDir = new THREE.Vector3(0.42, 0.5, 0.76).normalize();
  var sun = new THREE.DirectionalLight(0xffe3b3, 1.55);
  sun.position.copy(sunDir.clone().multiplyScalar(1000));
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x8fb8d8, 0x1a2432, 0.7)); // Round 3 C2: hero ship never muddy-black
  var rim = new THREE.DirectionalLight(0x66c8ff, 0.85);
  rim.position.set(600, -300, 800);
  scene.add(rim);
  scene.add(new THREE.AmbientLight(0x334455, 0.35));

  var glowTex = RRTex.glow(128);
  setupBloom(renderer, scene, camera);
  var skyObj = RRWorld.makeSky(scene);
  var nearSkyMesh = (skyObj && skyObj.nearSky) ? skyObj.nearSky : null;
  RRWorld.makeStars(scene, glowTex);
  var planet = RRWorld.makePlanet(scene);
  RRWorld.makeSun(scene, glowTex);
  var asteroids = RRWorld.buildAsteroids(scene, glowTex);

  var shipBuilt = RRShip.build(glowTex);
  scene.add(shipBuilt.group);
  var trailL = RRShip.makeTrail(); scene.add(trailL.mesh);
  var trailR = RRShip.makeTrail(); scene.add(trailR.mesh);

  // Explosion pool (satisfying multi-site booms without reallocating)
  var explosions = [];
  for (var exI = 0; exI < 4; exI++) {
    var ex = RRShip.makeExplosion(glowTex);
    scene.add(ex.group);
    explosions.push(ex);
  }
  var explosionIdx = 0;
  function nextExplosion() { var e = explosions[explosionIdx++ % explosions.length]; return e; }

  var shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(11.5, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0x7df9ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    })
  );
  shieldBubble.renderOrder = 7;
  scene.add(shieldBubble);
  // Round 3 D1: wormhole + battlecruiser (hidden until Wave 3). NOTE: the
  // single `var cruiser/wormhole` declaration lives HERE — a second
  // `var cruiser = null` later in the file would re-run and wipe the build.
  var cruiser = null, wormhole = null;
  if (window.RRcruiser) {
    var cb = RRcruiser.build(glowTex);
    cruiser = { built: cb, group: cb.group, zones: cb.zones, alive: false, active: false };
    cruiser.group.visible = false; scene.add(cruiser.group);
    var wb = RRcruiser.buildWormhole(glowTex);
    wormhole = { built: wb, group: wb.group, rings: wb.rings, active: false };
    wormhole.group.visible = false; scene.add(wormhole.group);
  }

  var hud = RRHUD.create();

  // ---------------- temp vectors ----------------
  var _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
  var _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();
  var _dq = new THREE.Quaternion();
  var _e = new THREE.Euler();
  var _m4 = new THREE.Matrix4();
  // Pooled auto-level temps (Round 3 A2 — no per-frame allocation in flight).
  var _lvlRightT = new THREE.Vector3(), _lvlUpT = new THREE.Vector3(), _lvlH = new THREE.Vector3();
  var _lvlFrom = new THREE.Vector3(), _lvlTo = new THREE.Vector3(), _lvlFwdT = new THREE.Vector3();
  var _lvlQ = new THREE.Quaternion();
  var _camFwdT = new THREE.Vector3(), _camUpT = new THREE.Vector3(); // pooled (projectToScreen / camera)
  function quatToBasis(q) {
    _fwd.set(0, 0, -1).applyQuaternion(q);
    _right.set(1, 0, 0).applyQuaternion(q);
    _up.set(0, 1, 0).applyQuaternion(q);
  }
  function quatLookAt(fromPos, toPos, upVec) {
    _m4.lookAt(fromPos, toPos, upVec || _v4.set(0, 1, 0));
    return new THREE.Quaternion().setFromRotationMatrix(_m4);
  }
  // Fresh "lookAt"-style attitude with world +Y up (Matrix4.lookAt basis:
  // x = up x z, y = z x x, z = from-to => eye-at-from looking at to).
  // Used by auto-level/cruiser — NEVER mutates shared temp vectors.
  var _lookM4 = new THREE.Matrix4();
  var _lookQ = new THREE.Quaternion();
  function quatLookAtWorld(fromPos, toPos, outQ) {
    _lookM4.lookAt(fromPos, toPos, _upW2);
    return outQ.setFromRotationMatrix(_lookM4);
  }
  var _upW2 = new THREE.Vector3(0, 1, 0);
  function rand(a, b) { return a + Math.random() * (b - a); }

  // ---------------- FX pools: sparks / smoke / debris / shock / flashes ----------------
  function makeParticleSystem(max, size, additive, opacity) {
    var positions = new Float32Array(max * 3);
    var colors = new Float32Array(max * 3);
    var vel = new Float32Array(max * 3);
    var base = new Float32Array(max * 3);
    var life = new Float32Array(max);
    var maxLife = new Float32Array(max);
    var i;
    for (i = 0; i < max; i++) positions[i * 3 + 1] = -99999;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    var mat = new THREE.PointsMaterial({
      size: size, map: glowTex, transparent: true, opacity: opacity, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexColors: true, sizeAttenuation: true
    });
    var points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 8;
    scene.add(points);
    return { geo: geo, positions: positions, colors: colors, vel: vel, base: base, life: life, maxLife: maxLife, max: max, cursor: 0, drag: additive ? 1.3 : 0.4, grav: 0 };
  }
  function spawnParticle(sys, pos, vx, vy, vz, r, g, b, life) {
    var i = sys.cursor; sys.cursor = (sys.cursor + 1) % sys.max;
    var o = i * 3;
    sys.positions[o] = pos.x; sys.positions[o + 1] = pos.y; sys.positions[o + 2] = pos.z;
    sys.vel[o] = vx; sys.vel[o + 1] = vy; sys.vel[o + 2] = vz;
    sys.base[o] = r; sys.base[o + 1] = g; sys.base[o + 2] = b;
    sys.colors[o] = r; sys.colors[o + 1] = g; sys.colors[o + 2] = b;
    sys.life[i] = life; sys.maxLife[i] = life;
  }
  function updateParticles(sys, dt) {
    var dragF = Math.max(0, 1 - sys.drag * dt);
    for (var i = 0; i < sys.max; i++) {
      if (sys.life[i] <= 0) continue;
      sys.life[i] -= dt;
      var o = i * 3;
      if (sys.life[i] <= 0) { sys.positions[o + 1] = -99999; sys.colors[o] = sys.colors[o + 1] = sys.colors[o + 2] = 0; continue; }
      sys.vel[o] *= dragF; sys.vel[o + 1] *= dragF; sys.vel[o + 2] *= dragF;
      sys.positions[o] += sys.vel[o] * dt;
      sys.positions[o + 1] += sys.vel[o + 1] * dt;
      sys.positions[o + 2] += sys.vel[o + 2] * dt;
      var f = sys.life[i] / sys.maxLife[i];
      var bb = sys.drag > 1 ? f * (0.5 + 0.5 * f) : f * 0.8;
      sys.colors[o] = sys.base[o] * bb; sys.colors[o + 1] = sys.base[o + 1] * bb; sys.colors[o + 2] = sys.base[o + 2] * bb;
    }
    sys.geo.attributes.position.needsUpdate = true;
    sys.geo.attributes.color.needsUpdate = true;
  }
  function resetParticles(sys) {
    for (var i = 0; i < sys.max; i++) { sys.life[i] = 0; sys.positions[i * 3 + 1] = -99999; sys.colors[i * 3] = sys.colors[i * 3 + 1] = sys.colors[i * 3 + 2] = 0; }
    sys.geo.attributes.position.needsUpdate = true;
    sys.geo.attributes.color.needsUpdate = true;
  }
  var sparks = makeParticleSystem(420, 2.8, true, 0.95);
  var smoke = makeParticleSystem(480, 4.2, false, 0.30);
  function spawnSparks(pos, hex, count, speed, life) {
    var r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
    for (var i = 0; i < count; i++) {
      var th = Math.random() * Math.PI * 2;
      var ph = Math.acos(Math.random() * 2 - 1);
      var sp = speed * (0.25 + Math.random() * 0.95);
      var br = 0.6 + Math.random() * 0.7;
      spawnParticle(sparks, pos,
        Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp,
        r * br, g * br, b * br, life * (0.5 + Math.random() * 0.8));
    }
  }
  function spawnSmokePuff(pos, vx, vy, vz) {
    var g = rand(0.35, 0.62);
    spawnParticle(smoke, pos, vx + rand(-4, 4), vy + rand(-4, 4), vz + rand(-4, 4), g, g * 0.97, g * 0.92, rand(0.7, 1.3));
  }

  var debrisPool = [];
  (function initDebris() {
    var geo = new THREE.TetrahedronGeometry(1.6);
    var mat = new THREE.MeshStandardMaterial({ color: 0x5a4a42, metalness: 0.6, roughness: 0.55 });
    for (var i = 0; i < 26; i++) {
      var m = new THREE.Mesh(geo, mat);
      m.visible = false;
      scene.add(m);
      debrisPool.push({ mesh: m, vel: new THREE.Vector3(), ang: new THREE.Vector3(), life: 0, maxLife: 1, baseScale: 1 });
    }
  })();
  function spawnDebris(pos, count) {
    var spawned = 0;
    for (var i = 0; i < debrisPool.length && spawned < count; i++) {
      var d = debrisPool[i];
      if (d.life > 0) continue;
      spawned++;
      d.mesh.visible = true;
      d.mesh.position.copy(pos);
      var th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1);
      var sp = rand(14, 48);
      d.vel.set(Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp);
      d.ang.set(rand(-3, 3), rand(-3, 3), rand(-3, 3));
      d.life = d.maxLife = rand(1.5, 2.6);
      d.baseScale = rand(0.6, 1.9);
      d.mesh.scale.setScalar(d.baseScale);
    }
  }

  var shockPool = [];
  (function initShock() {
    var geo = new THREE.RingGeometry(0.86, 1.0, 48);
    for (var i = 0; i < 6; i++) {
      var mat = new THREE.MeshBasicMaterial({
        color: 0xffb36b, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
      });
      var m = new THREE.Mesh(geo, mat);
      m.visible = false; m.renderOrder = 9;
      scene.add(m);
      shockPool.push({ mesh: m, mat: mat, t: 99, maxR: 90 });
    }
  })();
  function spawnShock(pos, maxR) {
    for (var i = 0; i < shockPool.length; i++) {
      var s = shockPool[i];
      if (s.t < 1) continue;
      s.t = 0; s.maxR = maxR || 90;
      s.mesh.visible = true;
      s.mesh.position.copy(pos);
      s.mesh.lookAt(camera.position);
      return;
    }
  }

  var flashPool = [];
  (function initFlashes() {
    for (var i = 0; i < 8; i++) {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0x9beaff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      sp.visible = false; sp.renderOrder = 9;
      scene.add(sp);
      flashPool.push({ sp: sp, t: 99, big: 4 });
    }
  })();
  function spawnFlash(pos, color, big) {
    for (var i = 0; i < flashPool.length; i++) {
      var f = flashPool[i];
      if (f.t < 1) continue;
      f.t = 0; f.big = big || 4;
      f.sp.visible = true;
      f.sp.position.copy(pos);
      f.sp.material.color.setHex(color);
      f.sp.scale.set(f.big, f.big, 1);
      return;
    }
  }

  function explodeFX(pos, scale) {
    var e = nextExplosion();
    e.spawn(pos);
    spawnDebris(pos, Math.round(9 * scale));
    spawnShock(pos, 85 * scale);
    spawnSparks(pos, 0xffa050, Math.round(38 * scale), 55 * scale, 1.1);
    spawnFlash(pos, 0xffd9a0, 26 * scale);
    // Round 3 B1: escalation with target size — big targets throw a second
    // shock ring + a rising smoke column (pooled, no alloc).
    if (scale >= 1.4) {
      spawnShock(pos, 130 * scale);
      spawnFlash(pos, 0xffe9c0, 40 * scale);
    }
    if (scale >= 2.2) {
      spawnSparks(pos, 0xffd9a0, 60, 70 * scale, 1.4);
      for (var si = 0; si < 6; si++) spawnSmokePuff(pos, rand(-6, 6), rand(4, 12), rand(-6, 6));
    }
  }
  // ---------------- State ----------------
  var ST = { TITLE: 0, COUNT: 1, RACE: 2, PAUSE: 3, FINISH: 4, OVER: 5 };
  var state = ST.TITLE;
  var shipPos = new THREE.Vector3();
  var shipQuat = new THREE.Quaternion();
  var speed = 0;
  var boostFrac = 1, shieldFrac = 1, hullFrac = 1, boostLocked = false;
  var throttleSpeed = TUN.throttleStart;
  var throttleDir = 1; // +1 up, -1 down (stored; flips on Ctrl release)
  var throttleHeld = false;
  var invulnT = 0, shieldHitT = 99, shake = 0;
  var input = { pitch: 0, yaw: 0, boost: false, phaser: false, missile: false };
  var smInput = { pitch: 0, yaw: 0 };
  var missionTime = 0;
  var wave = 1, waveSpawned = 0, waveKilled = 0, kills = 0, score = 0, combo = 1, maxCombo = 1;
  var boosting = false;
  var camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camOffset = new THREE.Vector3();
  var elapsedGlobal = 0;
  var countT = 0, countStep = -1;
  var warnTimer = 0, lastWarnBeep = 0;
  var camInit = false;
  var deathT = 0, finishT = 0;
  var pausedFrom = ST.RACE, overShown = false, finishShown = false;
  var phaserCdT = 0, rapidT = 0, missileCdT = 0, missileAmmo = TUN.missileAmmoStart;
  var lockTarget = null, lockProgress = 0, lockState = 'none';
  var lockBeepT = 0;
  var boltsFired = 0, missilesFired = 0, missileSide = 1;
  // ---- Polish round 2 state ----
  var settings = { invertYaw: false, invertPitch: false };
  try {
    settings.invertYaw = localStorage.getItem('rrInvertYaw') === '1';
    settings.invertPitch = localStorage.getItem('rrInvertPitch') === '1';
  } catch (e) { /* localStorage unavailable (file:// quirks) — keep defaults */ }
  function saveSettings() {
    try {
      localStorage.setItem('rrInvertYaw', settings.invertYaw ? '1' : '0');
      localStorage.setItem('rrInvertPitch', settings.invertPitch ? '1' : '0');
    } catch (e) {}
  }
  // F-flip maneuver: brake -> pitch 180 + roll bank -> recover. velVec carries
  // momentum (rotates with the ship); `speed` is |velVec| kept in sync.
  var velVec = new THREE.Vector3();
  var flip = { active: false, t: 0, dur: TUN.flipTime, cd: 0, startQuat: null, pitchAxis: null, startVel: null, fovKick: 0 };
  var flipBank = 0, flipBrakeGlowT = 0;
  // Juice state
  var hitstopT = 0, edgeFlashT = 0, streakCount = 0, streakT = 0, lastKillT = -99;
  var nearMissCount = 0, playerHitsTaken = 0, hostileBoltsFired = 0, hostileHits = 0;
  var cruiserBoltsFired = 0; // R4 audit: distinguishes cruiser volleys from escort fire in the weapons-down verdict
  var evadeEnabled = true; // harness toggle for non-reacting missile trials (default on)
  var autoLevelEnabled = true; // A2 auto-level diagnostic toggle (default on)
  var lowHullT = 0, missileWarnT = 0, crosshairTickT = 0, flipsStarted = 0;
  var overchargeT = 0, aegisT = 0, salvoArmed = false, repairT = 0, slowerT = 0, magnetT = 0;
  var camRoll = 0, lastCamUp = null; // smoothed camera up (Round 3 A2)
  var camKick = 0; // phaser recoil kick, decays in updateCamera (Round 3 B1)
  var indicatorInfo = []; // last computed edge-indicator probe snapshot
  // (cruiser/wormhole declared above at build time — do NOT redeclare here.)
  var cruiserSpawned = false, cruiserDead = false, emergenceT = 0, cruiserFireCd = 3, cruiserDieT = 0, cruiserExplodeT = 0;
  var boundaryWarned = false, distToPlanetCache = 99999, boundaryFracCache = 0;
  var cruiserHome = new THREE.Vector3(), cruiserStart = new THREE.Vector3(), cruiserQuat = new THREE.Quaternion();
  var cruiserPatrolT = new THREE.Vector3(); // pooled absolute patrol anchor
  var cruiserSparksPool = null;
  var touchFlipBtn = document.getElementById('touchFlip');

  // ---------------- Projectiles ----------------
  var BOLT_MAX = 90;
  var bolts = [];
  (function initBolts() {
    // NOTE: bundled three.min.js is r128 — CapsuleGeometry (r131+) unavailable.
    // Bolts use cylinders (below); do not reference CapsuleGeometry.
    // Bolt readability (critic P1, round1 stills): at 230–900m a 9.5u/0.22r
    // bolt is sub-pixel and foreshortened head-on. Longer+thicker core/glow,
    // a big halo sprite, a per-bolt stretch along travel, and a particle
    // wake (updateBolts) keep twin bolts readable at combat range.
    var coreGeo = new THREE.CylinderGeometry(0.34, 0.34, 16, 6);
    coreGeo.rotateX(Math.PI / 2);
    var coreMatP = new THREE.MeshBasicMaterial({ color: 0xbffbff, blending: THREE.AdditiveBlending, transparent: true, opacity: 1.0, depthWrite: false });
    var coreMatE = new THREE.MeshBasicMaterial({ color: 0xffa04a, blending: THREE.AdditiveBlending, transparent: true, opacity: 1.0, depthWrite: false });
    var glowGeo = new THREE.CylinderGeometry(1.05, 1.05, 18, 6);
    glowGeo.rotateX(Math.PI / 2);
    var glowMatP = new THREE.MeshBasicMaterial({ color: 0x3fc8f8, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.5, depthWrite: false });
    var glowMatE = new THREE.MeshBasicMaterial({ color: 0xf87828, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.5, depthWrite: false });
    for (var i = 0; i < BOLT_MAX; i++) {
      var grp = new THREE.Group();
      var core = new THREE.Mesh(coreGeo, coreMatP);
      var glow = new THREE.Mesh(glowGeo, glowMatP);
      glow.renderOrder = 6; core.renderOrder = 6;
      grp.add(core); grp.add(glow);
      var sheenGeo = new THREE.CylinderGeometry(0.18, 0.18, 22, 6); sheenGeo.rotateX(Math.PI / 2);
      var sheen = new THREE.Mesh(sheenGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.95, depthWrite: false }));
      sheen.renderOrder = 6; grp.add(sheen);
      var halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0x66d9ff, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      halo.scale.set(7.5, 7.5, 1);
      grp.add(halo);
      grp.visible = false;
      scene.add(grp);
      bolts.push({
        group: grp, core: core, glow: glow, halo: halo,
        coreMatP: coreMatP, coreMatE: coreMatE, glowMatP: glowMatP, glowMatE: glowMatE, haloMatP: halo.material,
        active: false, hostile: false,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, dmg: 0
      });
    }
  })();
  function getBolt() {
    for (var i = 0; i < bolts.length; i++) if (!bolts[i].active) return bolts[i];
    return bolts[0];
  }
  var _q1 = new THREE.Quaternion();
  function setBoltHostile(b, hostile) {
    b.hostile = hostile;
    b.core.material = hostile ? b.coreMatE : b.coreMatP;
    b.glow.material = hostile ? b.glowMatE : b.glowMatP;
    b.halo.material.color.setHex(hostile ? 0xff8a3a : 0x66d9ff);
  }
  function fireBolt(fromPos, dirVec, hostile, dmg) {
    var b = getBolt();
    if (hostile) hostileBoltsFired++;
    setBoltHostile(b, hostile);
    b.active = true;
    b.group.visible = true;
    b.pos.copy(fromPos);
    b.vel.copy(dirVec).multiplyScalar(hostile ? TUN.enemyBoltSpeed : TUN.boltSpeed);
    _v1.copy(dirVec);
    _m4.lookAt(_v2.set(0, 0, 0), _v1, _v3.set(0, 1, 0));
    // Cylinder length axis is local Z after rotateX above? CylinderGeometry axis is Y;
    // rotateX(PI/2) maps Y->Z, so local +Z is the bolt length. lookAt orients -Z
    // toward target, which aligns the length axis with travel either way.
    _q1.setFromRotationMatrix(_m4);
    b.group.quaternion.copy(_q1);
    // Stretch along local Z (the bolt length axis) so fast bolts read as
    // glowing streaks instead of points from behind the chase camera.
    var stretch = hostile ? 1.5 : 1.9;
    b.group.scale.set(1, 1, stretch);
    b.group.position.copy(b.pos);
    b.life = TUN.boltLife;
    b.dmg = dmg;
    spawnFlash(fromPos, hostile ? 0xff8a3a : 0x9beaff, hostile ? 3.2 : 4.2);
    return b;
  }

  var MISSILE_MAX = 8;
  var missiles = [];
  (function initMissiles() {
    for (var i = 0; i < MISSILE_MAX; i++) {
      var grp = new THREE.Group();
      var bodyMat = new THREE.MeshStandardMaterial({ map: RRTex.missile(), color: 0xffffff, metalness: 0.7, roughness: 0.35 });
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 4.6, 10), bodyMat);
      body.rotation.x = Math.PI / 2;
      grp.add(body);
      var nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.9, 10),
        new THREE.MeshStandardMaterial({ color: 0xd8341e, metalness: 0.4, roughness: 0.4 }));
      nose.rotation.x = -Math.PI / 2;
      nose.position.z = -3.2;
      grp.add(nose);
      var finMat = new THREE.MeshStandardMaterial({ color: 0x8a929a, metalness: 0.6, roughness: 0.45 });
      for (var f = 0; f < 4; f++) {
        var fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 1.1), finMat);
        var fa = f * Math.PI / 2 + Math.PI / 4;
        fin.position.set(Math.cos(fa) * 0.75, Math.sin(fa) * 0.75, 1.9);
        fin.rotation.z = fa - Math.PI / 2;
        grp.add(fin);
      }
      var flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.6, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffa050, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      flame.rotation.x = Math.PI / 2;
      flame.position.z = 3.4;
      flame.renderOrder = 6;
      grp.add(flame);
      var halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0xffb36b, transparent: true, opacity: 0.8,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      halo.scale.set(4.5, 4.5, 1);
      halo.position.z = 2.8;
      grp.add(halo);
      grp.visible = false;
      scene.add(grp);
      missiles.push({
        group: grp, flame: flame, active: false, hostile: false,
        pos: new THREE.Vector3(), prevPos: new THREE.Vector3(), vel: new THREE.Vector3(),
        speed: 0, life: 0, target: null, smokeT: 0, dmg: 60
      });
    }
  })();
  function getMissile() {
    for (var i = 0; i < missiles.length; i++) if (!missiles[i].active) return missiles[i];
    return null;
  }

  // ---------------- Enemies (SAME builder as player, hostile paint) ----------------
  // R4 Part 5: archetypes ride the SAME pooled slots — type/behavior state is
  // set at spawn (hull/speed/fire params + silhouette attachments), so the
  // pool stays 5 slots and every __RR hook (enemies[]/place/pin) keeps working.
  var ENEMY_POOL = 7;
  var ARCH = {
    fighter:    { hullMul: 1.0, speedMul: 1.0,  scale: 1.0,  burst: 3, fireRange: 950, attackRange: 520 },
    interceptor:{ hullMul: 0.55, speedMul: 1.55, scale: 0.82, burst: 2, fireRange: 800, attackRange: 430 },
    gunship:    { hullMul: 2.4,  speedMul: 0.62, scale: 1.45, burst: 5, fireRange: 1050, attackRange: 640 },
    lancer:     { hullMul: 1.15, speedMul: 0.85, scale: 1.12, burst: 1, fireRange: 1500, attackRange: 1150 },
    drone:      { hullMul: 0.4,  speedMul: 1.2,  scale: 0.55, burst: 0, fireRange: 0, attackRange: 260 }
  };
  var ELITE_MUL = 1.7;
  var enemies = [];
  (function initEnemies() {
    for (var i = 0; i < ENEMY_POOL; i++) {
      var built = RRShip.build(glowTex, { hostile: true });
      var grp = built.group;
      grp.visible = false;
      scene.add(grp);
      var tL = RRShip.makeTrail(); scene.add(tL.mesh);
      var tR = RRShip.makeTrail(); scene.add(tR.mesh);
      // R4 silhouette attachments (toggled by archetype at spawn):
      //  gunship dorsal pod, lancer nose lance, elite gold halo ring, drone core.
      var pod = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 2.4),
        new THREE.MeshStandardMaterial({ color: 0x5a2e22, metalness: 0.6, roughness: 0.5, emissive: 0x1a0500 }));
      pod.position.set(0, 0.75, 0.4); pod.visible = false; grp.add(pod);
      var lance = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.16, 2.6, 8),
        new THREE.MeshStandardMaterial({ color: 0xffc98a, metalness: 0.85, roughness: 0.3, emissive: 0x663300 }));
      lance.rotation.x = Math.PI / 2; lance.position.set(0, 0.05, -4.6); lance.visible = false; grp.add(lance);
      var eliteRing = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.14, 8, 36),
        new THREE.MeshBasicMaterial({ color: 0xffd27d, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      eliteRing.rotation.x = Math.PI / 2; eliteRing.visible = false; grp.add(eliteRing);
      var droneCore = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0x7df9ff }));
      droneCore.position.set(0, 0.45, -0.6); droneCore.visible = false; grp.add(droneCore);
      enemies.push({
        built: built, group: grp, trailL: tL, trailR: tR,
        pod: pod, lance: lance, eliteRing: eliteRing, droneCore: droneCore,
        active: false, dead: false, dying: false, dieT: 0,
        pos: new THREE.Vector3(), quat: new THREE.Quaternion(),
        vel: new THREE.Vector3(), hatch: 0,
        hull: 100, maxHull: 100,
        type: 'fighter', elite: false, isDrone: false, cruiserDrone: false,
        behavior: 'orbit', passT: 0, chargeT: 0, repairTarget: null,
        orbitDir: 1, orbitPhase: Math.random() * Math.PI * 2,
        fireCd: rand(1.6, 3.2), burstLeft: 0, burstCd: 0, telegraphT: 0,
        evadeT: 0, evadeDir: new THREE.Vector3(),
        spawnT: 0, strafeSide: 1, muzzleSide: 1, seed: Math.random() * 100,
        burstCdBreak: 0
      });
    }
  })();
  function applyArchetype(e, type, elite) {
    var a = ARCH[type] || ARCH.fighter;
    e.type = type; e.elite = !!elite;
    e.isDrone = (type === 'drone');
    e.pod.visible = (type === 'gunship');
    e.lance.visible = (type === 'lancer');
    e.eliteRing.visible = !!elite;
    e.droneCore.visible = e.isDrone;
    e.group.scale.setScalar(2.2 * a.scale);
    e.behavior = e.isDrone ? 'repair' : (type === 'interceptor' ? 'strafe' : (type === 'lancer' ? 'kiter' : 'orbit'));
    e.passT = 0; e.chargeT = 0; e.repairTarget = null;
    // elite/variant paint: tint the shared hull material per-slot via emissive
    if (e.built && e.built.mats && e.built.mats.hullMat) {
      var hm = e.built.mats.hullMat;
      if (hm.emissive) hm.emissive.setHex(elite ? 0x331a00 : (type === 'gunship' ? 0x1a0800 : (type === 'interceptor' ? 0x00121a : 0x000000)));
    }
  }
  function aliveEnemies() {
    var n = 0;
    for (var i = 0; i < enemies.length; i++) if (enemies[i].active && !enemies[i].dead) n++;
    if (cruiser && cruiser.alive) n++; // Wave-3 cruiser counts toward wave clear (D2)
    return n;
  }
  // R4 Part 5 wave director: compositions vary in KIND per wave (not just count).
  var WAVE_COMP = [
    ['fighter', 'fighter', 'interceptor', 'fighter', 'fighter'],
    ['fighter', 'interceptor', 'fighter', 'gunship', 'interceptor'],
    ['fighter', 'interceptor', 'fighter', 'interceptor'], // cruiser escorts (gate stops spawns when hangar down)
    ['interceptor', 'gunship', 'fighter', 'lancer', 'interceptor', 'lancer'],
    ['fighter', 'interceptor', 'gunship', 'lancer', 'fighter', 'interceptor', 'lancer']
  ];
  function pickArchetype() {
    var comp = WAVE_COMP[Math.min(WAVE_COMP.length - 1, Math.max(0, wave - 1))];
    var idx = Math.min(comp.length - 1, waveSpawned);
    return comp[idx] || 'fighter';
  }
  function spawnEnemy(forceType, eliteFlag, frontBoost) {
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.active) continue;
      // R4 Part 4 engagement director: spawns in the FRONT QUARTER
      // (cos>=0.55, ~±57deg cone at 620-900u) so the fight starts in view.
      quatToBasis(shipQuat);
      var ang = rand(-0.62, 0.62); // ±35deg off the nose
      var dist = frontBoost ? rand(500, 720) : rand(560, 820);
      _v1.copy(shipPos)
        .addScaledVector(_fwd, Math.cos(ang) * dist)
        .addScaledVector(_right, Math.sin(ang) * dist);
      _v1.addScaledVector(_up, rand(-110, 130));
      if (_v1.distanceTo(planet.group.position) < 1500) _v1.copy(ARENA_CENTER).add(_v2.set(rand(-500, 500), rand(-100, 200), rand(-300, 300)));
      e.pos.copy(_v1);
      e.quat.copy(quatLookAt(e.pos, shipPos));
      e.vel.set(0, 0, 0);
      var type = forceType || pickArchetype();
      var elite = !!eliteFlag || (wave >= 4 && Math.random() < 0.18);
      applyArchetype(e, type, elite);
      var baseHull = 75 + (wave - 1) * 12;
      e.hull = e.maxHull = Math.round(baseHull * (ARCH[type] ? ARCH[type].hullMul : 1) * (elite ? ELITE_MUL : 1));
      e.active = true; e.dead = false; e.dying = false; e.dieT = 0; e.cruiserDrone = false;
      e.hatch = e.spawnT = rand(0.8, 1.6);
      e.orbitDir = Math.random() > 0.5 ? 1 : -1;
      e.orbitPhase = Math.random() * Math.PI * 2;
      e.strafeSide = Math.random() > 0.5 ? 1 : -1;
      e.fireCd = rand(2.2, 4.0); e.burstLeft = 0; e.burstCd = 0; e.telegraphT = 0; e.evadeT = 0;
      e.group.visible = true;
      e.group.position.copy(e.pos);
      e.group.quaternion.copy(e.quat);
      e.trailL.pts.length = 0; e.trailR.pts.length = 0;
      e.trailL.lastP = null; e.trailR.lastP = null;
      return e;
    }
    return null;
  }
  function spawnCruiserDrone() {
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.active) continue;
      applyArchetype(e, 'drone', false);
      e.cruiserDrone = true;
      e.pos.copy(cruiser.group.position).add(_v1.set(rand(-120, 120), rand(-60, 60), rand(-120, 120)));
      e.quat.copy(quatLookAt(e.pos, shipPos));
      e.vel.set(0, 0, 0);
      e.hull = e.maxHull = 30;
      e.active = true; e.dead = false; e.dying = false; e.dieT = 0;
      e.spawnT = 0.6; e.fireCd = 999; e.burstLeft = 0; e.telegraphT = 0;
      e.group.visible = true;
      e.group.position.copy(e.pos);
      e.group.quaternion.copy(e.quat);
      e.trailL.pts.length = 0; e.trailR.pts.length = 0;
      e.trailL.lastP = null; e.trailR.lastP = null;
      return e;
    }
    return null;
  }
  var _pop = { x: 0, y: 0 };
  // R4 Part 5 powerup audit counters + guaranteed cycling (see CRITIC_LOG).
  var powerupStats = { spawns: {}, pickups: {}, despawns: {}, drops: {}, rockDrops: 0 };
  var puPityT = 0; // R4: seconds since the last powerup hit the field; forces a guaranteed drop so a new player always SEES one
  var puCycleIdx = 0, puGuaranteedGiven = false;
  function puBump(map, type) { map[type] = (map[type] || 0) + 1; }
  function dropPowerupAt(pos, preferNew, forceType) { puPityT = 0;
    var type = forceType || null;
    if (!type) {
      // Guaranteed cycle: walk the 9-type list in order so every type is
      // obtainable in an ordinary run (pure RNG starved types before).
      type = POWERUP_TYPES[puCycleIdx % POWERUP_TYPES.length];
      puCycleIdx++;
    }
    for (var pi = 0; pi < powerups.length; pi++) {
      var pp = powerups[pi];
      if (pp.type === type && !pp.active) {
        pp.pos.copy(pos); pp.group.position.copy(pos); pp.group.visible = true;
        pp.active = true; pp.taken = false; pp.displayT = TUN.powerupLife; pp.dropT = TUN.powerupLife;
        puBump(powerupStats.spawns, type);
        return type;
      }
    }
    // type busy: fall back to any inactive pack (still counted).
    for (var pj = 0; pj < powerups.length; pj++) {
      var pq = powerups[pj];
      if (!pq.active) {
        pq.pos.copy(pos); pq.group.position.copy(pos); pq.group.visible = true;
        pq.active = true; pq.taken = false; pq.displayT = TUN.powerupLife; pq.dropT = TUN.powerupLife;
        puBump(powerupStats.spawns, pq.type);
        return pq.type;
      }
    }
    return null;
  }
  function popupAt(worldPos, txt, cls) {
    var p = projectToScreen(worldPos);
    if (p.onScreen) hud.popup(p.x, p.y, txt, cls);
    else hud.popup(window.innerWidth / 2, window.innerHeight / 2, txt, cls);
  }
  function damageEnemy(e, dmg, hitPos) {
    if (!e.active || e.dead) return;
    e.hull -= dmg;
    e.evadeT = Math.max(e.evadeT, 0.55);
    if (e.evadeDir.lengthSq() < 0.01) {
      _v1.copy(e.pos).sub(shipPos).normalize();
      _v2.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      e.evadeDir.copy(_v1).multiplyScalar(0.6).add(_v2).normalize();
    }
    spawnSparks(hitPos || e.pos, 0xffb36b, 14, 34, 0.7);
    spawnFlash(hitPos || e.pos, 0xffcf90, 5);
    if (e.hull > 0) {
      popupAt(hitPos || e.pos, '-' + Math.round(dmg), '');
      crosshairTickT = 0.12;
    }
    if (e.hull <= 0) killEnemy(e);
  }
  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true; e.dying = true; e.dieT = 0;
    kills++;
    waveKilled++;
    combo = Math.min(8, combo + 1);
    if (combo > maxCombo) maxCombo = combo;
    var pts = 250 * combo;
    score += pts;
    // Kill streak (rapid successive kills): escalating labels + pitch.
    if (elapsedGlobal - lastKillT <= TUN.streakWindow) streakCount++;
    else streakCount = 1;
    lastKillT = elapsedGlobal; streakT = TUN.streakWindow;
    var streakLabel = '';
    if (streakCount >= 5) streakLabel = 'RAMPAGE x' + streakCount;
    else if (streakCount === 4) streakLabel = 'TRIPLE KILL';
    else if (streakCount === 3) streakLabel = 'DOUBLE KILL';
    else if (streakCount === 2) streakLabel = 'DOUBLE KILL';
    if (streakCount >= 2) RRAudio.streak(streakCount);
    explodeFX(e.pos, 1.15);
    e.built.engLight.intensity = 3;
    RRAudio.explosionSmall();
    // Micro-hitstop + edge flash + score popup (kill juice).
    hitstopT = Math.max(hitstopT, TUN.hitstopFrames / 60);
    hud.edgeFlash(); edgeFlashT = 0.45;
    popupAt(e.pos, '+' + pts, 'score');
    hud.flash(streakLabel ? streakLabel + ' +' + pts : 'KILL +' + pts,
      combo > 1 ? 'COMBO x' + combo : (streakLabel ? '' : ''), false, 1100);
    if (lockTarget === e) { lockTarget = null; lockProgress = 0; lockState = 'none'; }
    var d = shipPos.distanceTo(e.pos);
    if (d < 420) shake = Math.max(shake, 0.55 * (1 - d / 420));
    // R4 Part 5 cadence: first kill guaranteed, then every 3rd kill drops,
    // elites always drop. Cycle guarantees all 9 types in ordinary play.
    if (!puGuaranteedGiven) { puGuaranteedGiven = true; dropPowerupAt(e.pos, false); }
    else if (e.elite) dropPowerupAt(e.pos, false);
    else if (kills % 3 === 0) dropPowerupAt(e.pos, false);
    else if (Math.random() < TUN.dropKillChance) dropPowerupAt(e.pos, false);
  }
  var _aim = new THREE.Vector3(), _desired = new THREE.Vector3(), _toPlayer = new THREE.Vector3(), _tang = new THREE.Vector3();
  var _upW = new THREE.Vector3(0, 1, 0);
  function updateEnemy(e, dt) {
    if (e.dying) {
      e.dieT += dt;
      e.pos.addScaledVector(e.vel, dt);
      e.vel.multiplyScalar(Math.max(0, 1 - 0.6 * dt));
      _dq.setFromAxisAngle(_v3.set(1, 0.4, 0.7).normalize(), dt * 2.2);
      e.quat.multiply(_dq).normalize();
      e.group.position.copy(e.pos);
      e.group.quaternion.copy(e.quat);
      e.built.setThrust(0.25, elapsedGlobal + e.seed);
      if (Math.random() < dt * 6) spawnSmokePuff(e.pos, e.vel.x * 0.1, e.vel.y * 0.1 + 2, e.vel.z * 0.1);
      if (e.dieT > 1.35) {
        e.active = false; e.dying = false;
        e.group.visible = false;
        e.trailL.pts.length = 0; e.trailR.pts.length = 0;
        e.trailL.lastP = null; e.trailR.lastP = null;
      }
      return;
    }
    if (e.spawnT > 0) e.spawnT -= dt;
    // NaN guard: a corrupted slot (e.g. revived mid-teardown) must never
    // poison the sim — re-insert it ahead of the player.
    if (!isFinite(e.pos.x + e.pos.y + e.pos.z) || !isFinite(e.vel.x + e.vel.y + e.vel.z)) {
      quatToBasis(shipQuat);
      e.pos.copy(shipPos).addScaledVector(_fwd, 800).addScaledVector(_right, rand(-200, 200));
      e.vel.set(0, 0, 0);
      e.spawnT = Math.max(e.spawnT, 0.8);
    }
    _toPlayer.copy(shipPos).sub(e.pos);
    var distP = _toPlayer.length();
    _toPlayer.normalize();
    // R4 Part 4 director v2 (strengthened A3): hostile behind front quarter
    // (dot < -0.15) >2.2s re-enters in the FRONT QUARTER, never on the nose.
    // v2 fixes the r4after1 regression (32.1% on-screen, 48s dry spell):
    // (a) spawn/hatch time no longer counts as "behind" (it churned every
    // fresh spawn through the teleport), (b) a re-entered hostile keeps its
    // velocity toward the player instead of vel=0 + spawnT park (it drifted
    // straight back out of the view cone), (c) front-quarter re-entry is
    // biased to the side the player is turning toward so the arrow turn
    // lands the target on screen.
    if (!e.isDrone) {
      quatToBasis(shipQuat);
      _v1.copy(e.pos).sub(shipPos); var _ebDist = _v1.length();
      var _ebAhead = _v1.normalize().dot(_fwd);
      if ((_ebAhead < TUN.directorFrontCos && _ebDist > 250) && e.spawnT <= 0) {
        e.behindT = (e.behindT || 0) + dt;
        if (e.behindT > TUN.directorBehindT) {
          e.behindT = 0;
          var _ra = rand(-0.45, 0.45);
          // Bias toward the player's current turn direction: yaw+1 turns
          // screen-left, i.e. the -_right side (same law as camera look-ahead).
          _ra += -smInput.yaw * 0.35;
          e.pos.copy(shipPos).addScaledVector(_fwd, Math.cos(_ra) * rand(520, 720)).addScaledVector(_right, Math.sin(_ra) * rand(520, 720)).addScaledVector(_up, rand(-90, 110));
          if (e.pos.distanceTo(planet.group.position) < 1550) e.pos.copy(ARENA_CENTER).add(_v2.set(rand(-400, 400), rand(-100, 200), rand(-300, 300)));
          // Re-engage velocity: fly AT the player from the front quarter
          // (telegraphed by the edge arrows, never teleported onto the nose).
          _v2.copy(shipPos).sub(e.pos);
          var _reD = _v2.length();
          if (_reD > 1) { _v2.multiplyScalar(1 / _reD); e.vel.copy(_v2).multiplyScalar((58 + wave * 3) * ((ARCH[e.type] || ARCH.fighter).speedMul || 1)); }
          e.spawnT = 0; // visible immediately — the whole point of re-entry
        }
      } else e.behindT = 0;
    }
    // Rubber-band: a full-throttle flee must not soft-lock the wave. If the
    // player has outrun this enemy by a huge margin, re-insert it ahead.
    if (distP > 2600 && !e.isDrone) {
      quatToBasis(shipQuat);
      e.pos.copy(shipPos).addScaledVector(_fwd, rand(950, 1250))
        .addScaledVector(_right, rand(-450, 450)).addScaledVector(_up, rand(-160, 200));
      if (e.pos.distanceTo(planet.group.position) < 1550) e.pos.copy(ARENA_CENTER).add(_v1.set(rand(-400, 400), rand(-100, 200), rand(-300, 300)));
      e.vel.copy(shipPos).sub(e.pos).normalize().multiplyScalar(80);
      e.spawnT = 0;
      e.fireCd = Math.max(e.fireCd, 2.0);
      distP = e.pos.distanceTo(shipPos);
      _toPlayer.copy(shipPos).sub(e.pos).normalize();
    }
    e.orbitPhase += dt * 0.35 * e.orbitDir;
    var orbitR = 300 + Math.sin(e.orbitPhase) * 60;
    _tang.copy(_toPlayer).cross(_upW).normalize();
    if (_tang.lengthSq() < 0.01) _tang.set(1, 0, 0);
    _tang.multiplyScalar(e.orbitDir);
    // R4 per-archetype pressure movement. Attack passes END in a front-quarter
    // re-approach (interceptor break-off aims back at the player's front),
    // never an endless orbit behind the player.
    var archNow = e.type ? (ARCH[e.type] || ARCH.fighter) : ARCH.fighter;
    var hurtFrac = e.maxHull > 0 ? e.hull / e.maxHull : 1;
    var breakingOff = hurtFrac < TUN.enemyBreakoffHp;
    var attackR = archNow.attackRange;
    var radial = 0, _passReapproach = false;
    if (e.isDrone) {
      var tgt = null;
      if (cruiser && cruiser.alive) {
        cruiser.zones.forEach(function (z) { if ((z.id === 'genL' || z.id === 'genR') && z.hp > 0 && z.hp < z.maxHp) tgt = z; });
      }
      if (tgt) {
        _v2.copy(tgt.local).applyQuaternion(cruiser.group.quaternion).add(cruiser.group.position);
        _desired.copy(_v2).sub(e.pos);
        var _dd = _desired.length();
        if (_dd > 1) _desired.multiplyScalar(1 / _dd);
        if (_dd < 170) {
          tgt.hp = Math.min(tgt.maxHp, tgt.hp + 6 * dt);
          if (Math.random() < dt * 10) spawnParticle(sparks, _v2, rand(-6, 6), rand(-6, 6), rand(-6, 6), 0.45, 1.0, 0.75, 0.5);
        }
      } else if (cruiser && cruiser.alive) {
        _desired.copy(cruiser.group.position).sub(e.pos).normalize();
      } else {
        _desired.copy(_toPlayer).multiplyScalar(-1);
      }
      e.behavior = 'repair';
    } else if (e.type === 'interceptor') {
      e.passT += dt;
      if (distP < 210) { _passReapproach = true; radial = -0.8; e.behavior = 'reapproach'; }
      else if (distP > attackR + 160) { radial = 1.0; e.behavior = 'approach'; }
      else if (distP > attackR - 90) { radial = 0.55; e.behavior = 'strafe'; }
      else { radial = 0.1; e.behavior = 'strafe'; }
    } else if (e.type === 'lancer') {
      e.behavior = 'kiter';
      radial = distP > 1180 ? 0.7 : (distP < 880 ? -0.75 : 0.12 * Math.sin(e.orbitPhase * 1.6));
    } else if (e.type === 'gunship') {
      e.behavior = 'standoff';
      radial = distP > attackR + 120 ? 0.65 : (distP < attackR - 140 ? -0.5 : 0.05 * Math.sin(e.orbitPhase * 2));
    } else {
      radial = breakingOff ? -0.9 : (distP > attackR + 80 ? 0.85 : distP < orbitR - 90 ? -0.45 : 0.08 * Math.sin(e.orbitPhase * 2));
      e.behavior = breakingOff ? 'breakoff' : 'orbit';
    }
    quatToBasis(shipQuat);
    if (e.isDrone) {
      _desired.addScaledVector(_toPlayer, radial * 0.2);
    } else if (_passReapproach) {
      _desired.copy(_fwd).addScaledVector(_right, e.strafeSide * 0.6).normalize();
    } else if (e.type === 'interceptor') {
      _desired.copy(_toPlayer).multiplyScalar(radial).addScaledVector(_tang, 0.7).addScaledVector(_right, e.strafeSide * 0.45);
    } else {
      _desired.copy(_tang).addScaledVector(_right, e.strafeSide * (e.type === 'gunship' ? 0.3 : 0.55)).addScaledVector(_toPlayer, radial);
      // R4 Part 4 v2: front-hemisphere bias for orbit/standoff types. Plain
      // tangent orbits carry hostiles behind the player for long stretches
      // (the operator's "60% hunting for FOV" complaint); when the player
      // heading has the hostile behind the front quarter, bend the velocity
      // toward the player's front so passes end in a front re-approach
      // instead of an endless orbit behind. The director teleport remains
      // the backstop, but at this bias it should rarely fire.
      quatToBasis(shipQuat);
      _v1.copy(e.pos).sub(shipPos);
      var _bd2 = _v1.length();
      if (_bd2 > 250 && _v1.normalize().dot(_fwd) < TUN.directorFrontCos) {
        _v2.copy(_fwd).addScaledVector(_right, e.strafeSide * 0.35);
        _desired.lerp(_v2, 0.45);
      }
    }
    _desired.y += Math.sin(elapsedGlobal * 0.7 + e.seed) * (e.type === 'interceptor' ? 0.35 : 0.22);
    if (e.burstCdBreak > 0) e.burstCdBreak -= dt;
    if (e.evadeT > 0) {
      e.evadeT -= dt;
      _desired.multiplyScalar(0.35).addScaledVector(e.evadeDir, 1.15);
      if (e.evadeT <= 0) e.evadeDir.set(0, 0, 0);
    }
    if (_desired.lengthSq() > 0.0001) _desired.normalize();
    var eSpeed = (58 + wave * 3) * archNow.speedMul * (e.elite ? 1.12 : 1);
    if (distP > 1100 && !e.isDrone) eSpeed = Math.max(eSpeed, 95 * archNow.speedMul);
    if (breakingOff) eSpeed = Math.max(eSpeed, 105);
    // No streaming fire while fleeing/breaking off.
    if (breakingOff) { e.burstLeft = 0; e.telegraphT = 0; }
    e.vel.lerp(_desired.multiplyScalar(eSpeed), 1 - Math.exp(-1.1 * dt));
    e.pos.addScaledVector(e.vel, dt);
    // Avoid planet body
    _v1.copy(e.pos).sub(planet.group.position);
    var pd = _v1.length();
    if (pd < 1550) { _v1.normalize(); e.pos.copy(planet.group.position).addScaledVector(_v1, 1550); }
    // Face velocity (or player when slow)
    _aim.copy(shipPos);
    if (e.vel.lengthSq() > 25) _aim.copy(e.pos).add(e.vel);
    var targetQ = quatLookAt(e.pos, _aim);
    e.quat.slerp(targetQ, 1 - Math.exp(-2.4 * dt));
    // Bank into orbit turn
    var bankQ = _dq.setFromAxisAngle(_v3.set(0, 0, 1), e.orbitDir * 0.35);
    e.group.position.copy(e.pos);
    e.group.quaternion.copy(e.quat).multiply(bankQ);
    var thrust = Math.max(0.3, Math.min(1, e.vel.length() / 110));
    e.built.setThrust(thrust, elapsedGlobal + e.seed);
    quatToBasis(e.quat);
    _v1.set(-RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(e.quat).multiplyScalar(RRShip.SHIP_SCALE).add(e.pos);
    _v2.set(RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(e.quat).multiplyScalar(RRShip.SHIP_SCALE).add(e.pos);
    RRShip.updateTrail(e.trailL, _v1, _right, _up, thrust, dt, camera.position, [1.0, 0.45, 0.15]);
    RRShip.updateTrail(e.trailR, _v2, _right, _up, thrust, dt, camera.position, [1.0, 0.45, 0.15]);
    // --- Enemy fire: LEAD-TARGET intercept aim, telegraphed bursts ---
    // Aim point = player pos + player vel * (distance / boltSpeed), with a
    // per-enemy aim error that shrinks inside ~180u (point-blank deadly,
    // long-range mostly misses moving targets — fair and readable).
    if (e.isDrone) { /* repair drones never fire; fireCd stays parked */ }
    else if (e.telegraphT > 0) {
      e.telegraphT -= dt;
      if (Math.random() < dt * 14) spawnFlash(e.pos, 0xff6a2a, 2.6);
      if (e.telegraphT <= 0) { e.burstLeft = archNow.burst; e.burstCd = 0; }
    } else if (e.burstLeft > 0) {
      e.burstCd -= dt;
      if (e.burstCd <= 0) {
        e.burstCd = 0.16;
        e.burstLeft--;
        quatToBasis(e.quat);
        var tof = distP / TUN.enemyBoltSpeed;
        _v1.copy(shipPos).addScaledVector(velVec, tof);
        var closeness = Math.max(0, Math.min(1, (950 - distP) / 770)); // 0 far .. 1 near(180u)
        var err = TUN.enemyAimErrFar + (TUN.enemyAimErrNear - TUN.enemyAimErrFar) * closeness;
        _v1.x += rand(-err, err) * distP; _v1.y += rand(-err, err) * distP; _v1.z += rand(-err, err) * distP;
        _v1.sub(e.pos).normalize();
        _v2.copy(e.pos).addScaledVector(_right, e.muzzleSide * 4.4).addScaledVector(_fwd, -7);
        var b = fireBolt(_v2, _v1, true, TUN.enemyBoltDmgBase + wave);
        e.muzzleSide *= -1;
        if (distP < 900) RRAudio.enemyLaser();
        if (e.burstLeft <= 0) {
          e.fireCd = TUN.enemyBurstInterval - wave * 0.18;
          e.burstCdBreak = 0.55; // short reposition pause — no streaming fire
        }
      }
    } else if (!e.isDrone && e.spawnT <= 0.5 && !breakingOff && e.burstCdBreak <= 0) {
      e.fireCd -= dt;
      if (e.fireCd <= 0 && distP > 130 && distP < archNow.fireRange) {
        // Lancer: 1.4s telegraphed charge lance (bait/dodge window), still burst=1.
        e.telegraphT = (e.type === 'lancer') ? 1.4 : 0.55;
        e.fireCd = TUN.enemyBurstInterval - wave * 0.18;
        if (distP < 700) RRAudio.hitMark(); // soft charge tick (readable warning)
      } else if (e.fireCd <= 0) e.fireCd = 0.8;
    }
  }
  function updateEnemies(dt) {
    // Missile-evasion: a locked missile inbound (<~120u) triggers a hard
    // perpendicular jink + speed burst (counterplay the player can feel).
    for (var mi = 0; mi < missiles.length; mi++) {
      var mm = missiles[mi];
      if (!mm.active || !mm.target || mm.target.dead) continue;
      var te = mm.target;
      var md = mm.pos.distanceTo(te.pos);
      if (evadeEnabled && te.evadeT <= 0 && md < 210) {
        // Hard perpendicular break (fixed side per missile — deterministic
        // enough to beat a capped-turn missile in a measurable fraction).
        _v1.copy(te.pos).sub(mm.pos).normalize();
        _v2.copy(_v1).cross(_upW);
        if (_v2.lengthSq() < 0.01) _v2.set(1, 0, 0);
        _v2.normalize();
        var sideSign = (mi % 2 === 0) ? 1 : -1;
        _v2.multiplyScalar(sideSign);
        _v2.addScaledVector(_v1, 0.15).normalize();
        te.evadeDir.copy(_v2);
        te.evadeT = 0.85;
        te.vel.addScaledVector(_v2, 85); // speed burst out of the jink
      }
    }
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      updateEnemy(e, dt);
    }
  }
  // ---------------- Powerups ----------------
  var POWERUP_TYPES = ['shield', 'missile', 'rapid', 'boost', 'overcharge', 'aegis', 'salvo', 'repair', 'magnet'];
  var POWERUP_COLORS = { shield: 0x52c8ff, missile: 0xffd27d, rapid: 0x52ff9a, boost: 0x2aff7a, overcharge: 0xff9a3a, aegis: 0x7df9ff, salvo: 0xff5a8a, repair: 0x52ff9a, magnet: 0xff9ad8 };
  var POWERUP_LABELS = { shield: '+ SHIELD', missile: '+ MISSILES', rapid: 'RAPID FIRE', boost: '+ BOOST', overcharge: 'OVERCHARGE', aegis: 'AEGIS SURGE', salvo: 'MISSILE SALVO', repair: 'REPAIR NANOBOTS', magnet: 'MAGNET' };
  var powerups = [];
  // R4 Part 5.1: baked text labels so pickups read at range (distinct
  // color/shape per type already existed; the label is the missing read).
  function powerupLabelSprite(type) {
    var c = document.createElement('canvas'); c.width = 256; c.height = 96;
    var x = c.getContext('2d');
    var fill = '#' + new THREE.Color(POWERUP_COLORS[type]).getHexString();
    x.font = 'bold 44px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = 'rgba(4,8,14,0.72)';
    var label = POWERUP_LABELS[type];
    var w = x.measureText(label).width + 26;
    x.fillRect(128 - w / 2, 48 - 30, w, 60);
    x.strokeStyle = fill; x.lineWidth = 3; x.strokeRect(128 - w / 2, 48 - 30, w, 60);
    x.fillStyle = fill; x.fillText(label, 128, 50);
    var t = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
    sp.scale.set(34, 12.75, 1);
    sp.position.y = 15;
    return sp;
  }
  (function initPowerups() {
    POWERUP_TYPES.forEach(function (type) {
      var nCopies = (type === 'overcharge' || type === 'aegis' || type === 'salvo' || type === 'repair' || type === 'magnet') ? 1 : 2;
      for (var i = 0; i < nCopies; i++) {
        var grp = new THREE.Group();
        var col = POWERUP_COLORS[type];
        var hexMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.28, metalness: 0.3, roughness: 0.35 });
        var hex = new THREE.Mesh(new THREE.OctahedronGeometry(3.4), hexMat);
        grp.add(hex);
        var core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 0),
          new THREE.MeshBasicMaterial({ color: 0xffffff }));
        grp.add(core);
        var halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTex, color: col, transparent: true, opacity: 0.6,
          blending: THREE.AdditiveBlending, depthWrite: false
        }));
        halo.scale.set(17, 17, 1);
        grp.add(halo);
        var ring = new THREE.Mesh(new THREE.TorusGeometry(5.4, 0.35, 8, 28),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 }));
        grp.add(ring);
        grp.add(powerupLabelSprite(type));
        grp.visible = false;
        scene.add(grp);
        powerups.push({
          type: type, group: grp, hex: hex, core: core, halo: halo, ring: ring,
          active: false, taken: false, pos: new THREE.Vector3(),
          phase: Math.random() * Math.PI * 2, respawnT: 0
        });
      }
    });
  })();
  function placePowerup(p, nearPos, minD, maxD) {
    // R4 Part 5 root-cause fix: respawns placed in a full random sphere
    // around the player (avg ~700u in ANY direction, often behind/inside
    // the planet-avoidance snap) — the pilot could be flying away from
    // them for minutes and never see one. Place in the FRONT hemisphere
    // instead (the direction of travel), so pickups are encountered in
    // normal flight. Counted as a spawn so the cadence audit is honest.
    quatToBasis(shipQuat);
    var ang = rand(-0.7, 0.7);
    var d = rand(minD, maxD);
    p.pos.copy(nearPos)
      .addScaledVector(_fwd, Math.cos(ang) * d)
      .addScaledVector(_right, Math.sin(ang) * d)
      .addScaledVector(_up, rand(-90, 110));
    if (p.pos.distanceTo(planet.group.position) < 1550) p.pos.copy(ARENA_CENTER).add(_v1.set(rand(-400, 400), rand(-120, 200), rand(-400, 400)));
    p.group.position.copy(p.pos);
    p.group.visible = true;
    p.active = true; p.taken = false; p.respawnT = 0;
    p.displayT = TUN.powerupLife; p.dropT = TUN.powerupLife;
    puBump(powerupStats.spawns, p.type);
  }
  function resetPowerups() {
    powerups.forEach(function (p) { p.active = false; p.taken = true; p.group.visible = false; p.respawnT = 0; });
    // One of each type near the arena at mission start (readable, limited).
    POWERUP_TYPES.forEach(function (type, idx) {
      var cands = powerups.filter(function (p) { return p.type === type && !p.active; });
      if (!cands.length) return;
      var p = cands[0];
      var th = idx * 1.7 + 0.6;
      p.pos.set(ARENA_CENTER.x + Math.cos(th) * rand(350, 650), ARENA_CENTER.y + rand(-120, 180), ARENA_CENTER.z + Math.sin(th) * rand(350, 650));
      p.group.position.copy(p.pos);
      p.group.visible = true;
      p.active = true; p.taken = false; p.respawnT = 0;
      p.displayT = TUN.powerupLife; p.dropT = TUN.powerupLife;
      puBump(powerupStats.spawns, p.type);
    });
  }
  function collectPowerup(p) {
    p.taken = true; p.active = false; p.group.visible = false; p.respawnT = rand(14, 22);
    puBump(powerupStats.pickups, p.type);
    score += 75;
    RRAudio.pickup();
    spawnFlash(p.pos, POWERUP_COLORS[p.type], 9);
    spawnSparks(p.pos, POWERUP_COLORS[p.type], 22, 26, 0.8);
    if (p.type === 'shield') {
      shieldFrac = Math.min(1, shieldFrac + 0.5);
      hud.flash('+ SHIELD', 'SHIELD ' + Math.round(shieldFrac * 100) + '%', false, 1000);
    } else if (p.type === 'missile') {
      missileAmmo = Math.min(TUN.missileAmmoMax, missileAmmo + 3);
      hud.flash('+3 MISSILES', 'AMMO ' + missileAmmo, false, 1000);
    } else if (p.type === 'rapid') {
      rapidT = 10;
      hud.flash('RAPID FIRE', 'PHASERS OVERDRIVE', false, 1100);
    } else if (p.type === 'boost') {
      boostFrac = Math.min(1, boostFrac + 0.45);
      if (boostLocked && boostFrac * 100 >= TUN.boostUnlockAt) boostLocked = false;
      hud.flash('+ BOOST ENERGY', '', false, 900);
    } else if (p.type === 'overcharge') {
      overchargeT = TUN.overchargeT;
      RRAudio.overcharge();
      hud.flash('OVERCHARGE', 'PHASERS HOT — 12s', false, 1100);
    } else if (p.type === 'aegis') {
      shieldFrac = 1; aegisT = TUN.aegisInvuln; invulnT = Math.max(invulnT, TUN.aegisInvuln);
      RRAudio.aegis();
      hud.flash('AEGIS SURGE', 'SHIELD FULL + INVULNERABLE', false, 1100);
    } else if (p.type === 'salvo') {
      salvoArmed = true;
      RRAudio.salvo();
      hud.flash('SALVO ARMED', 'NEXT MISSILE = FAN OF 3', false, 1100);
    } else if (p.type === 'repair') {
      repairT = TUN.repairT;
      RRAudio.repair();
      hud.flash('REPAIR NANOBOTS', 'HULL PATCHING', false, 1100);
    } else if (p.type === 'magnet') {
      magnetT = TUN.magnetT;
      RRAudio.magnet();
      hud.flash('MAGNET', 'SALVAGE PULL ACTIVE', false, 1100);
    }
  }
  function updatePowerups(dt) {
    puPityT += dt;
    if (state === ST.RACE && puPityT > TUN.powerupPityT) {
      var anyActive = false;
      for (var pti = 0; pti < powerups.length; pti++) if (powerups[pti].active) { anyActive = true; break; }
      if (!anyActive) {
        quatToBasis(shipQuat);
        _v1.copy(shipPos).addScaledVector(_fwd, 800).addScaledVector(_right, 160).addScaledVector(_up, 60);
        dropPowerupAt(_v1, true);
      }
    }
    for (var i = 0; i < powerups.length; i++) {
      var p = powerups[i];
      if (!p.active) {
        if (p.taken && state === ST.RACE) {
          p.respawnT -= dt;
          if (p.respawnT <= 0) placePowerup(p, shipPos, 500, 950);
        }
        continue;
      }
      // R4 audit lifecycle: drops live 75s (not the old 20s dropT bug where
      // respawnT doubled as a lifetime and starved the field), then DESPAWN
      // unclaimed and re-enter the cycle via the taken-respawn path above.
      if (p.displayT == null) p.displayT = TUN.powerupLife;
      p.displayT -= dt;
      if (p.displayT <= 0 && state === ST.RACE) {
        p.active = false; p.taken = true; p.group.visible = false; p.respawnT = rand(8, 14);
        puBump(powerupStats.despawns, p.type);
        continue;
      }
      p.group.rotation.y += dt * 1.4;
      p.group.rotation.x = Math.sin(elapsedGlobal * 0.9 + p.phase) * 0.35;
      p.hex.rotation.y += dt * 0.8;
      p.ring.rotation.x += dt * 0.9;
      p.ring.rotation.y += dt * 0.5;
      // Blink-out warning in the last 8s so despawns never feel like theft.
      var blink = p.displayT < 8 ? (Math.sin(elapsedGlobal * 10) > 0 ? 1 : 0.25) : 1;
      p.halo.material.opacity = 0.6 * blink;
      p.hex.material.emissiveIntensity = 0.28 * blink + 0.1;
      if (magnetT > 0) {
        _v1.copy(shipPos).sub(p.pos); var _md = _v1.length();
        if (_md > 1 && _md < TUN.magnetRadius) { _v1.normalize(); p.pos.addScaledVector(_v1, TUN.magnetPull * dt); p.group.position.copy(p.pos); }
      }
      var pulse = 16 + Math.sin(elapsedGlobal * 3 + p.phase) * 2.5;
      p.halo.scale.set(pulse, pulse, 1);
      if (state === ST.RACE && shipPos.distanceTo(p.pos) < TUN.powerupRadiusR4) collectPowerup(p);
    }
  }


  // ---------------- Wave-3 cruiser + wormhole (Round 3 D) ----------------
  function cruiserZoneWorld(z) { return _v4.copy(z.local).applyQuaternion(cruiser.group.quaternion).add(cruiser.group.position); }
  function cruiserTotalHp() { var t = 0; cruiser.zones.forEach(function (z) { t += Math.max(0, z.hp); }); return t; }
  function cruiserMaxHp() { var t = 0; cruiser.zones.forEach(function (z) { t += z.maxHp; }); return t; }
  // R4 Part 3 subsystem gating. Order: shieldgens -> weapons -> hangars ->
  // engines -> core. Locked zones are immune (SHIELDED feedback); the exposed
  // weak point pulses gold. Shield shell gates ALL hull damage first.
  function zoneById(id) { var f = null; cruiser.zones.forEach(function (z) { if (z.id === id) f = z; }); return f; }
  function shieldGensAlive() { var n = 0; cruiser.zones.forEach(function (z) { if (z.kind === 'shieldgen' && z.hp > 0) n++; }); return n; }
  function independentZoneAlive(kind) { var n = 0; cruiser.zones.forEach(function (z) { if (z.kind === kind && z.hp > 0) n++; }); return n; }
  function zoneExposed(z) {
    if (z.hp <= 0) return false;
    if (z.kind === 'shieldgen') return true;
    if (z.kind === 'weapons') return shieldGensAlive() === 0;
    if (z.kind === 'hangar') return independentZoneAlive('weapons') === 0;
    if (z.kind === 'engines') return independentZoneAlive('hangar') === 0;
    if (z.kind === 'core') return independentZoneAlive('engines') === 0;
    return true;
  }
  function currentExposedZone() {
    var order = ['genL', 'genR', 'bow', 'hangarL', 'hangarR', 'engines', 'core'];
    for (var i = 0; i < order.length; i++) { var z = zoneById(order[i]); if (z && z.hp > 0 && zoneExposed(z)) return z; }
    return null;
  }
  function shieldedFeedback(hitPos, label) {
    spawnSparks(hitPos, 0x8fd8ff, 14, 34, 0.7);
    spawnFlash(hitPos, 0x9beaff, 5);
    popupAt(hitPos, label || 'SHIELDED', '');
    if (cruiser.built && cruiser.built.shieldShell) cruiser.built.shieldShell.material.opacity = 0.30;
  }
  function damageCruiserZone(z, dmg, hitPos) {
    if (!cruiser || !cruiser.alive || z.hp <= 0) return;
    var hp0 = cruiser.group.position;
    var hx = hitPos || hp0;
    if (cruiser.shieldHp > 0) {
      cruiser.shieldHp -= dmg;
      if (cruiser.shieldHp < 0) cruiser.shieldHp = 0;
      shieldedFeedback(hx, 'SHIELDED');
      hud.hitMark(); RRAudio.hitMark();
      if (cruiser.shieldHp <= 0) { hud.flash('DEFLECTOR DOWN', 'SHIELD GENERATORS DESTROYED', false, 1400); RRAudio.shieldBreak(); }
      return;
    }
    if (!zoneExposed(z)) {
      shieldedFeedback(hx, 'LOCKED — STRIKE ' + (currentExposedZone() ? currentExposedZone().id.toUpperCase() : 'WEAK POINT'));
      hud.hitMark(); RRAudio.hitMark();
      return;
    }
    z.hp -= dmg;
    spawnSparks(hx, 0xffb36b, 16, 40, 0.8);
    spawnFlash(hx, 0xffcf90, 6);
    popupAt(hx, '-' + Math.round(dmg), '');
    hud.hitMark(); RRAudio.hitMark();
    if (z.hp <= 0) {
      z.hp = 0;
      hud.flash('ZONE DOWN — ' + z.id.toUpperCase(), '', false, 1000);
      explodeFX(hx, 1.6); RRAudio.explosionSmall();
      if (z.id === 'bow') { /* weapons down: volleys stop (checked in updateCruiser) */ }
      var heals = (z.kind === 'shieldgen') ? 1 : 0;
      void heals;
      cruiser.phase = cruiserPhaseNow();
    }
    if (cruiserTotalHp() <= 0) destroyCruiser();
  }
  function cruiserPhaseNow() {
    var tot = cruiserTotalHp(), mx = cruiserMaxHp();
    if (mx <= 0) return 1;
    var f = tot / mx;
    if (f > 0.75) return 1; if (f > 0.5) return 2; if (f > 0.25) return 3; return 4;
  }
  function damageCruiser(dmg, hitPos) {
    // distribute damage across EXPOSED alive zones only (missile direct-hit /
    // probe path): a heavy hit must not stop at the first zone — every EXPOSED
    // zone chips, so a 99999 debug hit (or a salvo) destroys the ship instead
    // of stalling, while organic play still works the gated sequence.
    if (cruiser.shieldHp > 0) {
      cruiser.shieldHp = Math.max(0, cruiser.shieldHp - dmg);
      shieldedFeedback(hitPos || cruiser.group.position, 'SHIELDED');
      return;
    }
    var alive = cruiser.zones.filter(function (z) { return z.hp > 0 && zoneExposed(z); });
    if (!alive.length) alive = cruiser.zones.filter(function (z) { return z.hp > 0; });
    if (!alive.length) return;
    var per = dmg / alive.length;
    alive.slice().forEach(function (z) { damageCruiserZone(z, per, hitPos); });
    cruiser.phase = cruiserPhaseNow();
  }
  function destroyCruiser() {
    if (!cruiser || cruiserDead) return;
    cruiserDead = true; cruiserDieT = 0; cruiserExplodeT = 0;
    score += TUN.cruiserScore; kills++;
    hud.flash('BATTLECRUISER DESTROYED', '+' + TUN.cruiserScore, false, 2600);
    hud.edgeFlash();
    explodeFX(cruiser.group.position, 3.2);
    RRAudio.explosion();
    shake = Math.max(shake, 0.9);
    // Guaranteed juicy drops around the wreck
    for (var di2 = 0; di2 < 3; di2++) { _v1.copy(cruiser.group.position).add(_v2.set(rand(-60, 60), rand(-40, 40), rand(-60, 60))); dropPowerupAt(_v1, true); }
    // aliveEnemies equivalent: cruiser counts in aliveEnemies() via cruiser.alive flag below;
    // mark dying so wave-clear waits for explosion finish then clears.
  }
  function startCruiserSequence() {
    if (!cruiser || cruiserSpawned) return;
    cruiserSpawned = true; cruiserDead = false; cruiserDieT = 0; emergenceT = 0;
    cruiser.zones.forEach(function (z) { z.hp = z.maxHp; });
    cruiser.shieldHp = TUN.cruiserShieldHp; cruiser.shieldMaxHp = TUN.cruiserShieldHp;
    cruiser.phase = 1; cruiser.escortCd = 6; cruiser.repairCd = 9; cruiser.lastPhase = 1;
    cruiser.shotsFiredByPlayer = 0;
    quatToBasis(shipQuat);
    cruiserStart.copy(shipPos).addScaledVector(_fwd, 1500).addScaledVector(_right, -120);
    cruiserHome.copy(shipPos).addScaledVector(_fwd, 1050).addScaledVector(_right, -80).addScaledVector(_up, 60);
    if (cruiserHome.distanceTo(planet.group.position) < 1700) cruiserHome.copy(ARENA_CENTER).add(_v1.set(0, 120, -200));
    cruiserStart.copy(cruiserHome).addScaledVector(_fwd, 450);
    cruiser.group.position.copy(cruiserStart);
    cruiserQuat.copy(quatLookAt(cruiserStart, shipPos));
    // Face player bow-first: bow is -Z local; lookAt orients -Z toward player -> bow toward player. Good.
    cruiser.group.quaternion.copy(cruiserQuat);
    cruiser.group.visible = true;
    cruiser.active = true; cruiser.alive = true;
    wormhole.group.position.copy(cruiserStart).add(_v1.copy(shipPos).sub(cruiserStart).normalize().multiplyScalar(-160));
    wormhole.group.quaternion.copy(cruiserQuat);
    // Wormhole ring plane faces player (ring in XY plane facing +Z local = toward player after lookAt? ensure visible: lookAt player)
    wormhole.group.lookAt(shipPos);
    wormhole.group.visible = true; wormhole.active = true;
    hud.flash('⚠ WORMHOLE BREACH', 'CAPITAL SIGNATURE DETECTED', true, 2400);
    RRAudio.wormhole();
  }
  function updateCruiser(dt) {
    if (!cruiser || !cruiserSpawned) return;
    var t = elapsedGlobal;
    // Wormhole anim (always while spawned)
    if (wormhole && wormhole.active) {
      wormhole.rings.forEach(function (r) { r.rotation.z += dt * (r.userData.dir || 1) * 0.5; });
      if (wormhole.built && wormhole.built.boltPlane) wormhole.built.boltPlane.material.opacity = 0.75 + Math.sin(t * 9) * 0.2;
      if (Math.random() < dt * 3) { _v1.copy(wormhole.group.position).add(_v2.set(rand(-140, 140), rand(-140, 140), rand(-20, 20))); spawnParticle(sparks, _v1, rand(-20, 20), rand(-20, 20), rand(-20, 20), 0.45, 0.75, 1.0, 0.7); }
    }
    if (cruiserDead) {
      cruiserDieT += dt; cruiserExplodeT -= dt;
      if (cruiserExplodeT <= 0) { cruiserExplodeT = 0.35; _v1.copy(cruiser.group.position).add(_v2.set(rand(-90, 90), rand(-40, 40), rand(-120, 120))); explodeFX(_v1, 1.4); RRAudio.explosionSmall(); }
      cruiser.group.rotation.z += dt * 0.08; // slow roll as it dies
      if (Math.random() < dt * 8) spawnSmokePuff(cruiser.group.position, rand(-6, 6), rand(0, 8), rand(-6, 6));
      if (cruiserDieT > 2.2) {
        cruiser.alive = false; cruiser.active = false; cruiser.group.visible = false;
        if (wormhole) { wormhole.active = false; wormhole.group.visible = false; }
      }
      return;
    }
    if (!cruiser.alive) return;
    emergenceT += dt;
    var emFrac = Math.min(1, emergenceT / 5); // ~5s emergence bow-first
    var ease = emFrac * emFrac * (3 - 2 * emFrac);
    if (emFrac < 1) {
      cruiser.group.position.lerpVectors(cruiserStart, cruiserHome, ease);
      cruiser.group.quaternion.copy(cruiserQuat);
      if (Math.random() < dt * 10) { _v1.copy(cruiserStart).add(_v2.set(rand(-120, 120), rand(-80, 80), rand(-40, 40))); spawnParticle(sparks, _v1, rand(-30, 30), rand(-30, 30), rand(-30, 30), 0.5, 0.8, 1.0, 0.8); }
    } else {
      // Station patrol: slow strafe, never rams; keep bearing toward player loosely.
      // Absolute anchor (sinusoid around cruiserHome) — no drift accumulation.
      cruiserPatrolT.set(
        cruiserHome.x + Math.sin(t * 0.14) * 160,
        cruiserHome.y + Math.sin(t * 0.11 + 1) * 70,
        cruiserHome.z + Math.cos(t * 0.09) * 120);
      cruiser.group.position.lerp(cruiserPatrolT, 1 - Math.exp(-0.6 * dt));
      quatToBasis(shipQuat);
      var tq = quatLookAt(cruiser.group.position, shipPos);
      cruiser.group.quaternion.slerp(tq, 1 - Math.exp(-0.4 * dt));
      // ---- R4 Part 3: shield regen (only while gens live), phase escalations,
      // escort/drone launches, gated volleys, marker pulses ----
      if (cruiser.shieldHp > 0 && shieldGensAlive() > 0) {
        cruiser.shieldHp = Math.min(cruiser.shieldMaxHp || TUN.cruiserShieldHp, cruiser.shieldHp + TUN.cruiserShieldRegen * dt * shieldGensAlive());
      }
      var shell = cruiser.built && cruiser.built.shieldShell;
      if (shell) {
        var so = cruiser.shieldHp > 0 ? 0.10 + 0.04 * Math.sin(t * 3) : 0;
        shell.material.opacity += (so - shell.material.opacity) * Math.min(1, dt * 4);
        shell.visible = cruiser.shieldHp > 0;
      }
      var markers = cruiser.built && cruiser.built.zoneMarkers;
      if (markers) {
        var cz7 = currentExposedZone();
        cruiser.zones.forEach(function (zz) {
          var mk = markers[zz.id];
          if (!mk) return;
          if (zz.hp <= 0) { mk.visible = false; return; }
          mk.visible = true;
          var exposed = zoneExposed(zz) && cruiser.shieldHp <= 0;
          var isCur = cz7 && zz.id === cz7.id;
          mk.material.color.setHex(isCur ? 0xffd27d : (exposed ? 0xffe9a8 : 0x4a7a9a));
          mk.material.opacity = isCur ? (0.65 + 0.35 * Math.sin(t * 6)) : (exposed ? 0.5 : 0.22);
          var baseS = zz.kind === 'core' ? 90 : 60;
          var sc = baseS * (isCur ? (1 + 0.16 * Math.sin(t * 6)) : 1);
          mk.scale.set(sc, sc, 1);
        });
      }
      var phNow = cruiserPhaseNow();
      cruiser.phase = phNow;
      if (phNow !== cruiser.lastPhase) {
        cruiser.lastPhase = phNow;
        hud.flash('CAPITAL PHASE ' + phNow, phNow === 2 ? 'BROADSIDE ENGAGED — ESCORTS INBOUND' : (phNow === 3 ? 'HULL BREACH — REPAIR DRONES ACTIVE' : 'CORE EXPOSED — FINISH IT'), false, 1800);
        RRAudio.explosionSmall();
        for (var pf = 0; pf < 3; pf++) { _v1.copy(cruiser.group.position).add(_v2.set(rand(-80, 80), rand(-30, 30), rand(-100, 100))); explodeFX(_v1, 1.3); }
      }
      // Escort launches while hangars live (stops when both hangars down).
      cruiser.escortCd = (cruiser.escortCd || 6) - dt;
      if (cruiser.escortCd <= 0 && independentZoneAlive('hangar') > 0 && emergenceT > 5) {
        cruiser.escortCd = phNow >= 3 ? 9 : 13;
        spawnEnemy(Math.random() > 0.5 ? 'interceptor' : 'fighter', false, true);
      }
      // Repair drones while a shield gen is damaged (killing them is the counterplay).
      cruiser.repairCd = (cruiser.repairCd || 9) - dt;
      var genHurt = (zoneById('genL') && zoneById('genL').hp > 0 && zoneById('genL').hp < zoneById('genL').maxHp) ||
        (zoneById('genR') && zoneById('genR').hp > 0 && zoneById('genR').hp < zoneById('genR').maxHp);
      if (cruiser.repairCd <= 0 && genHurt) {
        cruiser.repairCd = 11;
        spawnCruiserDrone();
      }
      // Damage-state list: roll grows with lost hull, fires/smoke escalate.
      var hullFracC = cruiserMaxHp() > 0 ? cruiserTotalHp() / cruiserMaxHp() : 1;
      cruiser.group.rotation.z += Math.sin(t * 0.3) * 0.0006 * (1 - hullFracC) * 60 * dt * 0.016;
      if (hullFracC < 0.5 && Math.random() < dt * (1 - hullFracC) * 14) {
        _v1.copy(cruiser.group.position).add(_v2.set(rand(-90, 90), rand(-30, 30), rand(-120, 120)));
        spawnSmokePuff(_v1, rand(-4, 4), rand(2, 6), rand(-4, 4));
        if (Math.random() < 0.35) spawnSparks(_v1, 0xff9a3a, 5, 22, 0.5);
      }
      // Telegraphed turret volleys — gated: weapons zone (bow) controls fire.
      cruiserFireCd -= dt;
      var distC = cruiser.group.position.distanceTo(shipPos);
      var weaponsAlive = zoneById('bow') && zoneById('bow').hp > 0;
      if (weaponsAlive && cruiserFireCd <= 0 && distC < TUN.cruiserFireRange && distC > 260) {
        cruiserFireCd = rand(TUN.cruiserVolleyCd - 0.5, TUN.cruiserVolleyCd + 0.3) * (phNow >= 3 ? 0.8 : 1);
        var zAlive = cruiser.zones.filter(function (z2) { return z2.hp > 0 && z2.kind !== 'core'; });
        if (zAlive.length) {
          var zf = zAlive[(Math.random() * zAlive.length) | 0];
          var zw = zf.local.clone().applyQuaternion(cruiser.group.quaternion).add(cruiser.group.position);
          RRAudio.cruiserVolley();
          hud.flash('⚠ CAPITAL FIRE', '', true, 700);
          for (var vi = 0; vi < 3; vi++) {
            _v1.copy(shipPos).addScaledVector(velVec, distC / TUN.enemyBoltSpeed * 0.8);
            _v1.x += rand(-0.02, 0.02) * distC; _v1.y += rand(-0.02, 0.02) * distC; _v1.z += rand(-0.02, 0.02) * distC;
            _v1.sub(zw).normalize();
            var bb = fireBolt(zw, _v1, true, 11);
            bb.group.scale.multiplyScalar(1.8);
            cruiserBoltsFired++;
          }
        }
      }
      // Damage smoke when zones lost
      var deadZones = cruiser.zones.filter(function (z3) { return z3.hp <= 0; }).length;
      if (deadZones > 0 && Math.random() < dt * (2 + deadZones * 2)) {
        var zd = cruiser.zones.filter(function (z4) { return z4.hp <= 0; })[0];
        _v1.copy(zd.local).applyQuaternion(cruiser.group.quaternion).add(cruiser.group.position);
        spawnSmokePuff(_v1, rand(-4, 4), rand(2, 6), rand(-4, 4));
        if (Math.random() < 0.4) spawnSparks(_v1, 0xff9a3a, 4, 18, 0.5);
      }
    }
    // Solid hull collision (generous sphere like asteroids: bounce + damage)
    _v1.copy(shipPos).sub(cruiser.group.position);
    var _hdl = _v1.length();
    if (_hdl < TUN.cruiserHullSphere + TUN.shipRadius && invulnT <= 0 && state === ST.RACE) {
      _v1.normalize(); shipPos.addScaledVector(_v1, TUN.cruiserHullSphere + TUN.shipRadius + 4 - _hdl);
      damagePlayer(22, shipPos); hud.flash('HULL IMPACT', '', true, 800);
    }
  }
  // ---------------- Waves ----------------
  var WAVE_SUBTITLES = {
    1: 'INITIAL SWARM — CHASERS + FIRST DARTER',
    2: 'MIXED STRIKE — DARTS AND HEAVY GUNSHIPS',
    3: 'CAPITAL CONTACT — STRIP ITS DEFENSES IN ORDER',
    4: 'ELITE WING — HEAVIES, LANCERS, DARTS',
    5: 'COMBINED FINALE — EVERYTHING AT ONCE'
  };
  function startWave(n) {
    wave = n;
    waveSpawned = 0; waveKilled = 0;
    var total = WAVE_TOTALS[n - 1];
    if (n === 3) {
      startCruiserSequence();
      hud.flash('WAVE 3 — CAPITAL CONTACT', WAVE_SUBTITLES[3], false, 2400);
    } else {
      hud.flash('WAVE ' + n, WAVE_SUBTITLES[n] || (total + ' HOSTILES INBOUND'), false, 2000);
    }
    RRAudio.lap();
  }
  function updateWaves(dt) {
    if (state !== ST.RACE) return;
    var cap = WAVE_CAPS[wave - 1];
    var total = WAVE_TOTALS[wave - 1];
    var fighterAlive = 0; for (var fai = 0; fai < enemies.length; fai++) if (enemies[fai].active && !enemies[fai].dead) fighterAlive++;
    var hangarDown = (wave === 3 && cruiser && cruiserSpawned && cruiser.zones && cruiser.zones.some(function (z) { return z.id === 'hangarL' && z.hp <= 0; }) && cruiser.zones.some(function (z) { return z.id === 'hangarR' && z.hp <= 0; }));
    // R4 BUGFIX (audit r4audit1): once the cruiser is dead the wave must clear
    // on remaining hostiles alone. The old gate demanded waveSpawned>=total
    // AND !cruiserAlive — but hangarDown blocks wave spawns forever, so a
    // cruiser killed with escorts still pending soft-locked Wave 3 (probe
    // showed wave stuck at 3 with alive=0 cruiser=false for 60s+).
    var cruiserDone = (wave === 3 && cruiser && cruiserSpawned && cruiserDead);
    if (waveSpawned < total && fighterAlive < cap && !hangarDown && !cruiserDone) {
      // trickle spawns in the front quarter (director). waveSpawned counts
      // only wave-composition spawns — cruiser escorts/drones ride slots but
      // are spawned by the cruiser itself and never increment this.
      if (spawnEnemy()) waveSpawned++;
    }
    if (((waveSpawned >= total && !cruiserDone) || cruiserDone) && aliveEnemies() === 0 && !(cruiser && cruiserSpawned && wave === 3 && !cruiserDead)) {
      score += 500 * wave;
      if (wave >= TOTAL_WAVES) { victory(); return; }
      // Wave-clear celebration: banner + spark burst + trickle reward.
      hud.flash('WAVE ' + wave + ' CLEAR', '+500 + HULL/SHIELD PATCH', false, 2200);
      spawnSparks(shipPos, 0x7df9ff, 36, 30, 1.0);
      spawnShock(shipPos, 70);
      RRAudio.fanfare();
      shieldFrac = Math.min(1, shieldFrac + TUN.waveClearShieldReward);
      hullFrac = Math.min(1, hullFrac + TUN.waveClearHullReward);
      missileAmmo = Math.min(TUN.missileAmmoMax, missileAmmo + 2);
      startWave(wave + 1);
    }
  }

  // ---------------- Lock-on ----------------
  var _lead = new THREE.Vector3();
  function updateLock(dt) {
    lockState = 'none';
    if (state !== ST.RACE) { lockTarget = null; lockProgress = 0; return; }
    quatToBasis(shipQuat);
    var best = null, bestScore = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active || e.dead) continue;
      _v1.copy(e.pos).sub(shipPos);
      var dist = _v1.length();
      if (dist > TUN.lockRange) continue;
      var aim = _v1.normalize().dot(_fwd);
      if (aim < TUN.lockConeCos) continue; // front hemisphere (60 deg cone)
      var sc = (1 - aim) * 3000 + dist * 0.06;
      if (sc < bestScore) { bestScore = sc; best = e; }
    }
    if (best && missileAmmo > 0) {
      if (lockTarget === best) {
        lockProgress += dt;
        lockState = lockProgress >= TUN.lockTime ? 'locked' : 'acquiring';
      } else {
        lockTarget = best;
        lockProgress = 0;
        lockState = 'acquiring';
        RRAudio.lock();
        lockBeepT = 0.22;
      }
      if (lockState === 'acquiring') {
        lockBeepT -= dt;
        if (lockBeepT <= 0) { RRAudio.lock(); lockBeepT = 0.24; }
      } else if (lockState === 'locked' && lockProgress >= TUN.lockTime && lockProgress < TUN.lockTime + dt + 0.001) {
        RRAudio.lockReady();
      }
    } else if (best) {
      lockTarget = best;
      lockState = 'none';
      lockProgress = 0;
    } else {
      lockTarget = null;
      lockProgress = 0;
    }
    if (lockTarget && (!lockTarget.active || lockTarget.dead)) { lockTarget = null; lockProgress = 0; lockState = 'none'; }
  }

  // ---------------- Weapons ----------------
  var _muzzleL = new THREE.Vector3(), _muzzleR = new THREE.Vector3(), _aimPt = new THREE.Vector3(), _bd = new THREE.Vector3();
  function updatePhasers(dt) {
    if (phaserCdT > 0) phaserCdT -= dt;
    if (rapidT > 0) rapidT -= dt;
    if (state !== ST.RACE || !input.phaser) return;
    if (phaserCdT > 0) return;
    phaserCdT = overchargeT > 0 ? TUN.overchargeCd : (rapidT > 0 ? TUN.phaserCdRapid : TUN.phaserCd);
    quatToBasis(shipQuat);
    // Crosshair convergence ONLY (polish (c)): bolts converge near the
    // crosshair ~700u ahead. NO lock-target leading/magnetism — shots go
    // where the nose points, so firing "not barely pointing at the enemy"
    // misses. (The HUD lead pip remains as aim assist info only.)
    // Round 3 fix (phdiag evidence): converge at min(700, dist-to-nearest-
    // hostile-in-cone). At 700u convergence a target at 220u sits ~2.8u from
    // each bolt line (muzzle offset ±2.16, fraction 220/700) — inside the
    // 13u hit radius only while the target stays EXACTLY dead-ahead; any
    // drift (enemy orbit, ship velocity lag) misses. Converging at the
    // target range keeps crosshair-true hits honest at combat range while
    // the 8deg off-target probe still misses by ~30u at 220u.
    var _convD = TUN.boltConvergeDist;
    for (var ci = 0; ci < enemies.length; ci++) {
      var ce = enemies[ci];
      if (!ce.active || ce.dead) continue;
      _v3.copy(ce.pos).sub(shipPos);
      var cd = _v3.length();
      if (cd > 0.01 && _v3.multiplyScalar(1 / cd).dot(_fwd) > 0.985 && cd < _convD) _convD = cd;
    }
    if (cruiser && cruiser.alive) {
      _v3.copy(cruiser.group.position).sub(shipPos);
      var ccd = _v3.length();
      if (ccd > 0.01 && _v3.multiplyScalar(1 / ccd).dot(_fwd) > 0.985 && ccd < _convD) _convD = ccd;
    }
    _aimPt.copy(shipPos).addScaledVector(_fwd, _convD);
    _muzzleL.set(-0.98, -0.08, -2.6).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    _muzzleR.set(0.98, -0.08, -2.6).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    var _pdmg = overchargeT > 0 ? TUN.overchargeDmg : TUN.phaserDmg;
    var _oc = overchargeT > 0;
    var _bl = fireBolt(_muzzleL, _bd.copy(_aimPt).sub(_muzzleL).normalize(), false, _pdmg);
    var _br = fireBolt(_muzzleR, _bd.copy(_aimPt).sub(_muzzleR).normalize(), false, _pdmg);
    if (_oc) { _bl.group.scale.multiplyScalar(1.5); _br.group.scale.multiplyScalar(1.5); }
    boltsFired += 2;
    RRAudio.laser();
    // Round 3 B1: muzzle flash at each wing + visible recoil.
    spawnFlash(_muzzleL, _oc ? 0xff9a3a : 0x9beaff, _oc ? 5.5 : 3.6);
    spawnFlash(_muzzleR, _oc ? 0xff9a3a : 0x9beaff, _oc ? 5.5 : 3.6);
    shake = Math.max(shake, _oc ? 0.16 : 0.10);
    camKick = Math.max(camKick, _oc ? 0.10 : 0.05); // decays in updateCamera
    velVec.addScaledVector(_fwd, _oc ? -3.2 : -1.6);
  }
  function fireMissile() {
    if (state !== ST.RACE) return false;
    if (missileAmmo <= 0 || missileCdT > 0) return false;
    var m = getMissile();
    if (!m) return false;
    missileAmmo--;
    missilesFired++;
    missileCdT = TUN.missileCd;
    quatToBasis(shipQuat);
    missileSide *= -1; // alternate wing rails
    _v1.set(0, 0, 0).copy(shipPos).addScaledVector(_right, 4.2 * missileSide).addScaledVector(_fwd, 2);
    m.pos.copy(_v1); m.prevPos.copy(_v1);
    m.vel.copy(_fwd).multiplyScalar(Math.max(90, speed * 0.9 + 40));
    m.speed = Math.max(90, speed * 0.9 + 40);
    m.target = (lockTarget && lockState === 'locked' && lockTarget.active && !lockTarget.dead) ? lockTarget : null;
    m.hostile = false;
    m.active = true;
    m.life = 7;
    m.smokeT = 0;
    m.group.visible = true;
    m.group.position.copy(m.pos);
    _m4.lookAt(_v2.set(0, 0, 0), _fwd, _up);
    m.group.quaternion.setFromRotationMatrix(_m4);
    if (salvoArmed) {
      salvoArmed = false;
      // Fan: this missile + 2 wing missiles with spread headings (reduced dmg each via salvo flag on missile)
      m.dmg = TUN.salvoDmg;
      for (var si2 = 0; si2 < 2; si2++) {
        var sm2 = getMissile();
        if (!sm2 || sm2 === m) break;
        sm2.pos.copy(m.pos).addScaledVector(_right, (si2 === 0 ? -6 : 6));
        sm2.prevPos.copy(sm2.pos);
        sm2.dmg = TUN.salvoDmg;
        _v2.copy(_fwd).addScaledVector(_right, si2 === 0 ? 0.35 : -0.35).addScaledVector(_up, si2 === 0 ? 0.12 : -0.12).normalize();
        sm2.vel.copy(_v2).multiplyScalar(m.speed); sm2.speed = m.speed;
        sm2.target = m.target; sm2.hostile = false; sm2.active = true; sm2.life = 7; sm2.smokeT = 0;
        sm2.group.visible = true; sm2.group.position.copy(sm2.pos);
        _m4.lookAt(_v4.set(0,0,0), _v2, _up); sm2.group.quaternion.setFromRotationMatrix(_m4);
        missilesFired++;
      }
      RRAudio.salvo();
    } else { m.dmg = TUN.missileDmg; }
    if (m.target) RRAudio.lockReady();
    RRAudio.missile();
    spawnFlash(m.pos, 0xffb36b, 6);
    // Round 3 B1: launch shake + a puff of smoke at the rail (whoosh in audio).
    shake = Math.max(shake, 0.22);
    spawnSmokePuff(m.pos, rand(-4, 4), rand(-2, 4), rand(-4, 4));
    return true;
  }
  function updateMissiles(dt) {
    if (missileCdT > 0) missileCdT -= dt;
    for (var i = 0; i < missiles.length; i++) {
      var m = missiles[i];
      if (!m.active) continue;
      m.life -= dt;
      if (m.life <= 0) { m.active = false; m.group.visible = false; continue; }
      // Accelerate along current velocity direction
      m.speed = Math.min(460, m.speed + 620 * dt);
      _v1.copy(m.vel);
      var spd = _v1.length() || 1;
      _v1.multiplyScalar(1 / spd);
      if (m.target) {
        if (!m.target.active || m.target.dead) m.target = null;
        else {
          // Lead 0.60 of intercept + capped turn rate (2.6 rad/s): a hard
          // last-moment break turn still defeats it (polish (c) baseline,
          // tuned against measured escape rates in tools/polish-probe.js).
          _lead.copy(m.target.pos).addScaledVector(m.target.vel, m.pos.distanceTo(m.target.pos) / Math.max(1, m.speed) * 0.6);
          _v2.copy(_lead).sub(m.pos).normalize();
          var maxTurn = TUN.missileTurnRate * dt;
          var ang = _v1.angleTo(_v2);
          if (ang > 0.0001) {
            var slerpF = Math.min(1, maxTurn / ang);
            _v1.lerp(_v2, slerpF).normalize();
          }
        }
      }
      m.vel.copy(_v1).multiplyScalar(m.speed);
      m.prevPos.copy(m.pos);
      m.pos.addScaledVector(m.vel, dt);
      m.group.position.copy(m.pos);
      _v3.copy(m.pos).add(_v1);
      _m4.lookAt(m.pos, _v3, _upW);
      m.group.quaternion.setFromRotationMatrix(_m4);
      m.flame.scale.set(1, 1, 0.8 + Math.random() * 0.5);
      m.smokeT -= dt;
      if (m.smokeT <= 0) {
        m.smokeT = 0.045;
        _v2.copy(m.pos).addScaledVector(_v1, -3.2);
        spawnSmokePuff(_v2, -_v1.x * 18, -_v1.y * 18 + 3, -_v1.z * 18);
        if (Math.random() < 0.5) spawnParticle(sparks, _v2, -_v1.x * 30, -_v1.y * 30, -_v1.z * 30, 1.0, 0.62, 0.25, 0.35);
      }
      // Proximity fuze — segment-swept: at 460u/s a missile covers ~8u/frame
      // and crossing targets move too; a 17u point test could tunnel past.
      var exploded = false;
      if (m.target) {
        if (!m.target.active || m.target.dead) m.target = null;
        else if (segPointDist(m.target.pos, m.prevPos, m.pos) < 19) {
          damageEnemy(m.target, m.dmg || TUN.missileDmg, m.pos); explodeFX(m.pos, 0.9); exploded = true; RRAudio.explosionSmall();
        }
      }
      if (!exploded && cruiser && cruiser.alive && !cruiserDead) {
        for (var czi = 0; czi < cruiser.zones.length; czi++) {
          var czz = cruiser.zones[czi];
          if (czz.hp <= 0) continue;
          _v2.copy(czz.local).applyQuaternion(cruiser.group.quaternion).add(cruiser.group.position);
          if (segPointDist(_v2, m.prevPos, m.pos) < czz.radius + 6) { damageCruiserZone(czz, m.dmg || TUN.missileDmg, m.pos); explodeFX(m.pos, 1.2); exploded = true; break; }
        }
      }
      // Missiles smash asteroids outright (+ splash to neighbours).
      if (!exploded) {
        for (var ra = 0; ra < asteroids.length; ra++) {
          var rast = asteroids[ra];
          if (rast.far || rast.dead) continue;
          if (segPointDist(rast.mesh.position, m.prevPos, m.pos) < rast.radius + 6) {
            damageAsteroid(rast, 9999, m.pos, true);
            explodeFX(m.pos, 0.8);
            exploded = true;
            break;
          }
        }
      }
      if (!exploded) {
        for (var j = 0; j < enemies.length; j++) {
          var e = enemies[j];
          if (!e.active || e.dead) continue;
          if (segPointDist(e.pos, m.prevPos, m.pos) < 19) {
            damageEnemy(e, m.dmg || TUN.missileDmg, m.pos);
            for (var k = 0; k < enemies.length; k++) {
              var e2 = enemies[k];
              if (e2 === e || !e2.active || e2.dead) continue;
              var d2 = m.pos.distanceTo(e2.pos);
              if (d2 < TUN.missileSplash) damageEnemy(e2, Math.round((m.dmg || TUN.missileDmg) * 0.55 * (1 - d2 / TUN.missileSplash)), m.pos);
            }
            explodeFX(m.pos, 0.9);
            RRAudio.explosionSmall();
            exploded = true;
            break;
          }
        }
      }
      if (exploded) { m.active = false; m.group.visible = false; }
    }
  }
  function segPointDist(p, a, b) {
    _v3.copy(b).sub(a);
    var len2 = _v3.lengthSq();
    var t = len2 > 0.0001 ? Math.max(0, Math.min(1, _v4.copy(p).sub(a).dot(_v3) / len2)) : 0;
    _v3.copy(a).addScaledVector(_v3, t);
    return _v3.distanceTo(p);
  }
  function updateBolts(dt) {
    for (var i = 0; i < bolts.length; i++) {
      var b = bolts[i];
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) { b.active = false; b.group.visible = false; continue; }
      _v1.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);
      b.group.position.copy(b.pos);
      // Glow wake: faint particles trail each bolt so twin phasers read as
      // streaks even when the core is nearly edge-on to the chase camera.
      if (Math.random() < 0.75) {
        if (b.hostile) spawnParticle(sparks, b.pos, -b.vel.x * 0.04, -b.vel.y * 0.04, -b.vel.z * 0.04, 1.0, 0.5, 0.15, 0.4);
        else spawnParticle(sparks, b.pos, -b.vel.x * 0.04, -b.vel.y * 0.04, -b.vel.z * 0.04, 0.4, 0.9, 1.0, 0.4);
      }
      if (!b.hostile) {
        for (var j = 0; j < enemies.length; j++) {
          var e = enemies[j];
          if (!e.active || e.dead) continue;
          if (segPointDist(e.pos, _v1, b.pos) < TUN.phaserHitRadius) {
            damageEnemy(e, b.dmg, e.pos);
            // Round 3 B1: impact flash scales with bolt damage (overcharge hits hotter).
            spawnFlash(b.pos, 0xffcf90, 3.2 + b.dmg * 0.28);
            hud.hitMark();
            RRAudio.hitMark();
            b.active = false; b.group.visible = false;
            break;
          }
        }
        if (b.active && cruiser && cruiser.alive && !cruiserDead) {
          var hitZone = null;
          for (var zi = 0; zi < cruiser.zones.length; zi++) {
            var zz = cruiser.zones[zi];
            if (zz.hp <= 0) continue;
            _v3.copy(zz.local).applyQuaternion(cruiser.group.quaternion).add(cruiser.group.position);
            if (segPointDist(_v3, _v1, b.pos) < zz.radius) { hitZone = zz; break; }
          }
          if (hitZone) { damageCruiserZone(hitZone, b.dmg, b.pos); b.active = false; b.group.visible = false; }
        }
        if (b.active) {
          for (var a2 = 0; a2 < asteroids.length; a2++) {
            var ast = asteroids[a2];
            if (ast.far || ast.dead) continue;
            if (segPointDist(ast.mesh.position, _v1, b.pos) < ast.radius) {
              damageAsteroid(ast, b.dmg, b.pos, false);
              b.active = false; b.group.visible = false;
              break;
            }
          }
        }
      } else {
        if (segPointDist(shipPos, _v1, b.pos) < TUN.playerHitRadius) {
          damagePlayer(b.dmg, b.pos);
          b.active = false; b.group.visible = false;
        }
      }
    }
  }
  // ---------------- Asteroids: destructible (polish (e)) ----------------
  function liveRockCount() {
    var n = 0;
    for (var i = 0; i < asteroids.length; i++) if (!asteroids[i].far && !asteroids[i].dead) n++;
    return n;
  }
  function damageAsteroid(a, dmg, hitPos, byMissile) {
    if (!a || a.far || a.dead) return;
    a.hp -= dmg;
    spawnSparks(hitPos || a.mesh.position, 0xffc98a, byMissile ? 22 : 10, byMissile ? 40 : 26, 0.6);
    spawnFlash(hitPos || a.mesh.position, 0xffcf90, byMissile ? 7 : 3.5);
    if (byMissile) RRAudio.explosionSmall(); else RRAudio.rockHit();
    if (a.hp > 0) { popupAt(hitPos || a.mesh.position, '-' + Math.round(dmg), ''); return; }
    destroyAsteroid(a, byMissile);
  }
  function destroyAsteroid(a, byMissile) {
    if (a.dead) return;
    a.dead = true;
    var pos = a.mesh.position.clone();
    var visR = a.radius / 1.45;
    var wasDebris = !!a.debris;
    scene.remove(a.mesh);
    spawnSparks(pos, 0xffb36b, 26, 42, 0.9);
    spawnFlash(pos, 0xffd9a0, 10);
    spawnShock(pos, 60);
    spawnDebris(pos, 5);
    RRAudio.explosionSmall();
    var small = wasDebris || visR < 6.5;
    if (!wasDebris && visR >= 6.5) {
      // Break apart into 3–5 smaller debris rocks (inherit spin, outward vel).
      var nKids = 3 + ((Math.random() * 3) | 0);
      for (var k = 0; k < nKids; k++) {
        if (liveRockCount() >= TUN.rockLiveCap) break;
        var th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1);
        var kidR = Math.max(2.2, visR * (0.32 + Math.random() * 0.18));
        var kidPos = pos.clone().add(_v1.set(Math.sin(ph) * Math.cos(th) * visR * 0.5, Math.cos(ph) * visR * 0.5, Math.sin(ph) * Math.sin(th) * visR * 0.5));
        var kidSpin = a.spin.clone().multiplyScalar(1.6);
        var kidVel = _v1.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)).multiplyScalar(rand(10, 26));
        if (a.drift) kidVel.add(a.drift);
        var kid = RRWorld.makeRock(kidPos, kidR, kidSpin, kidVel, true, TUN.rockDebrisLife);
        if (kid) asteroids.push(kid);
      }
    } else if (small) {
      // Smallest size: full burst + score bonus + ~20% pickup chance (R4:
      // rockDrops counted for the cadence audit log).
      score += TUN.rockScoreSmall;
      popupAt(pos, '+' + TUN.rockScoreSmall, 'score');
      if (Math.random() < 0.22) { dropPowerupAt(pos, false); powerupStats.rockDrops++; }
    }
    if (byMissile) {
      // Splash damages neighbouring rocks.
      for (var ni = 0; ni < asteroids.length; ni++) {
        var nb = asteroids[ni];
        if (nb === a || nb.far || nb.dead) continue;
        if (nb.mesh.position.distanceTo(pos) < TUN.rockSplashRadius) damageAsteroid(nb, 25, nb.mesh.position, false);
      }
    }
  }
  function tickAsteroidDebris(dt) {
    for (var i = asteroids.length - 1; i >= 0; i--) {
      var a = asteroids[i];
      if (a.far) continue;
      if (a.debris) {
        a.age += dt; // motion itself is in tickWorld (single integrator)
        if (a.life > 0 && a.age > a.life) {
          a.dead = true;
          scene.remove(a.mesh);
          asteroids.splice(i, 1);
          continue;
        }
        if (a.mesh.position.distanceTo(shipPos) > 3500) {
          a.dead = true;
          scene.remove(a.mesh);
          asteroids.splice(i, 1);
        }
      }
    }
  }
  // Near-miss bonus: passing within X of an enemy/rock without touching.
  var nearMissSet = (typeof Set !== 'undefined') ? new Set() : null;
  function nearMissKey(prefix, idx) { return prefix + idx; }
  function checkNearMiss(dt) {
    if (state !== ST.RACE) return;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active || e.dead) continue;
      var d = shipPos.distanceTo(e.pos);
      var key = nearMissKey('e', i);
      if (d < TUN.nearMissDist && d > TUN.playerHitRadius + 9) {
        if (nearMissSet && !nearMissSet.has(key)) {
          nearMissSet.add(key);
          score += TUN.nearMissScore; nearMissCount++;
          hud.flash('CLOSE! +' + TUN.nearMissScore, '', false, 700);
          RRAudio.nearMiss();
        }
      } else if (d > TUN.nearMissDist * 1.6 && nearMissSet) nearMissSet.delete(key);
    }
    for (var j = 0; j < asteroids.length; j++) {
      var a = asteroids[j];
      if (a.far || a.dead) continue;
      var d2 = shipPos.distanceTo(a.mesh.position);
      var key2 = nearMissKey('a', j);
      if (d2 < a.radius + TUN.nearMissDist && d2 > a.radius + TUN.shipRadius) {
        if (nearMissSet && !nearMissSet.has(key2)) {
          nearMissSet.add(key2);
          score += TUN.nearMissScore; nearMissCount++;
          hud.flash('CLOSE! +' + TUN.nearMissScore, '', false, 700);
          RRAudio.nearMiss();
        }
      } else if (d2 > a.radius + TUN.nearMissDist * 1.6 && nearMissSet) nearMissSet.delete(key2);
    }
  }
  // ---------------- Player damage / death / victory ----------------
  function damagePlayer(dmg, hitPos) {
    if (state !== ST.RACE || invulnT > 0 || (aegisT > 0 && invulnT > 0)) return;
    playerHitsTaken++;
    shieldHitT = 0;
    shake = Math.max(shake, 0.55);
    var remaining = dmg;
    if (shieldFrac > 0) {
      var absorbed = Math.min(shieldFrac * 100, remaining);
      shieldFrac -= absorbed / 100;
      remaining -= absorbed;
      RRAudio.shieldHit();
      spawnSparks(hitPos || shipPos, 0x7df9ff, 12, 30, 0.6);
      if (shieldFrac <= 0.01) {
        shieldFrac = 0;
        RRAudio.shieldBreak();
        hud.flash('SHIELD DOWN', '', true, 1000);
      }
    }
    if (remaining > 0) {
      hullFrac -= remaining / 100;
      hostileHits++;
      RRAudio.hullHit();
      spawnSparks(hitPos || shipPos, 0xff8a5a, 16, 36, 0.7);
    }
    hud.damageFlash();
    invulnT = 0.35;
    if (hullFrac <= 0) {
      hullFrac = 0;
      destroyShip();
    }
  }
  function destroyShip() {
    if (state !== ST.RACE) return;
    state = ST.OVER;
    deathT = 0;
    shipBuilt.group.visible = false;
    trailL.pts.length = 0; trailR.pts.length = 0;
    explodeFX(shipPos, 1.5);
    RRAudio.explosion();
    RRAudio.stopEngine();
    shake = 1;
    hud.setLowShield(false);
    document.getElementById('ovTime').textContent = hud.fmtTime(missionTime);
    document.getElementById('ovWave').textContent = 'Wave ' + wave;
    document.getElementById('ovKills').textContent = kills;
    document.getElementById('ovScore').textContent = score.toLocaleString('en-US');
  }
  function victory() {
    if (state !== ST.RACE) return;
    state = ST.FINISH;
    finishT = 0;
    var timeBonus = Math.max(0, Math.round((420 - missionTime) * 5));
    score += timeBonus;
    document.getElementById('finTime').textContent = hud.fmtTime(missionTime);
    document.getElementById('finKills').textContent = kills + ' / ' + WAVE_TOTALS.reduce(function (a, b) { return a + b; }, 0);
    document.getElementById('finScore').textContent = score.toLocaleString('en-US');
    document.getElementById('finCombo').textContent = 'x' + maxCombo;
    document.getElementById('finWaves').textContent = TOTAL_WAVES + '/' + TOTAL_WAVES;
    document.getElementById('gradeBig').textContent = gradeFor(missionTime, score, hullFrac);
    RRAudio.fanfare();
  }
  function gradeFor(time, sc, hull) {
    if (sc >= 9000 && hull > 0.6) return 'S';
    if (sc >= 6000) return 'A';
    if (sc >= 3500) return 'B';
    if (time < 300) return 'C';
    return 'D';
  }

  // ---------------- Reset / screens ----------------
  function clearCombatEntities() {
    enemies.forEach(function (e) {
      e.active = false; e.dead = false; e.dying = false; e.dieT = 0;
      e.group.visible = false;
      e.trailL.pts.length = 0; e.trailR.pts.length = 0;
      e.trailL.lastP = null; e.trailR.lastP = null;
    });
    bolts.forEach(function (b) { b.active = false; b.group.visible = false; });
    missiles.forEach(function (m) { m.active = false; m.group.visible = false; m.target = null; });
    debrisPool.forEach(function (d) { d.life = 0; d.mesh.visible = false; });
    shockPool.forEach(function (s) { s.t = 99; s.mesh.visible = false; });
    flashPool.forEach(function (f) { f.t = 99; f.sp.visible = false; });
    resetParticles(sparks); resetParticles(smoke);
    explosions.forEach(function (e) { e.reset(); });
  }
  function resetRace() {
    shipPos.copy(SPAWN_POS);
    shipQuat.copy(quatLookAt(shipPos, SPAWN_LOOK));
    speed = 0;
    boostFrac = 1; shieldFrac = 1; hullFrac = 1; boostLocked = false;
    throttleSpeed = TUN.throttleStart;
    throttleDir = 1;
    throttleHeld = false;
    invulnT = 0; shieldHitT = 99; shake = 0;
    missionTime = 0;
    wave = 1; waveSpawned = 0; waveKilled = 0; kills = 0; score = 0; combo = 1; maxCombo = 1;
    boosting = false;
    phaserCdT = 0; rapidT = 0; missileCdT = 0;
    missileAmmo = TUN.missileAmmoStart;
    lockTarget = null; lockProgress = 0; lockState = 'none';
    boltsFired = 0; missilesFired = 0; missileSide = 1;
    smInput.pitch = 0; smInput.yaw = 0;
    input.pitch = 0; input.yaw = 0; input.boost = false; input.phaser = false; input.missile = false;
    velVec.copy(_fwd.set(0, 0, -1).applyQuaternion(shipQuat)).multiplyScalar(0);
    flip.active = false; flip.t = 0; flip.cd = 0; flip.fovKick = 0; flipBank = 0; flipBrakeGlowT = 0;
    hitstopT = 0; edgeFlashT = 0; streakCount = 0; streakT = 0; lastKillT = -99;
    overchargeT = 0; aegisT = 0; salvoArmed = false; repairT = 0; slowerT = 0; magnetT = 0; camRoll = 0; lastCamUp = null; camKick = 0;
    cruiserSpawned = false; cruiserDead = false; emergenceT = 0; cruiserFireCd = 3;
    if (cruiser) { cruiser.alive = false; cruiser.active = false; cruiser.group.visible = false; cruiser.zones.forEach(function (z9) { z9.hp = z9.maxHp; }); cruiser.shieldHp = TUN.cruiserShieldHp; cruiser.shieldMaxHp = TUN.cruiserShieldHp; cruiser.phase = 1; cruiser.lastPhase = 1; cruiser.escortCd = 6; cruiser.repairCd = 9; }
    powerupStats = { spawns: {}, pickups: {}, despawns: {}, drops: {}, rockDrops: 0 };
    puCycleIdx = 0; puGuaranteedGiven = false; puPityT = 0; boundaryWarned = false; distToPlanetCache = 99999; boundaryFracCache = 0;
    if (wormhole) { wormhole.active = false; wormhole.group.visible = false; }
    nearMissCount = 0; playerHitsTaken = 0; hostileBoltsFired = 0; hostileHits = 0; cruiserBoltsFired = 0;
    lowHullT = 0; missileWarnT = 0; crosshairTickT = 0;
    if (nearMissSet) nearMissSet.clear();
    shipBuilt.group.visible = true;
    trailL.pts.length = 0; trailR.pts.length = 0;
    trailL.lastP = null; trailR.lastP = null;
    clearCombatEntities();
    resetPowerups();
    hud.setWarning('');
    hud.setLowShield(false);
    hud.setTargets([]);
    camInit = false;
    deathT = 0; finishT = 0;
    overShown = false; finishShown = false;
  }
  function showScreen(which) {
    isTouch = detectTouch();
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
    startWave(1);
  }
  function startRace() { startCountdown(); }
  function restartRace() { resetRace(); startCountdown(); }
  function toTitle() {
    state = ST.TITLE;
    showScreen('title');
    hud.hide();
    RRAudio.stopEngine();
    resetRace();
  }

  // ---------------- Flight (Round-7 core, spec signs) ----------------
  function updateThrottle(dt) {
    if (throttleHeld) {
      throttleSpeed += throttleDir * TUN.throttleRate * dt;
      if (throttleSpeed >= TUN.throttleMax) {
        throttleSpeed = TUN.throttleMax;
        throttleDir = -1;
      } else if (throttleSpeed <= TUN.throttleMin) {
        throttleSpeed = TUN.throttleMin;
        throttleDir = 1;
      }
    }
  }
  var _flipQ = new THREE.Quaternion(), _flipQ2 = new THREE.Quaternion();
  function startFlip() {
    if (state !== ST.RACE || flip.active || flip.cd > 0) return false;
    quatToBasis(shipQuat);
    flip.startQuat = shipQuat.clone();
    flip.pitchAxis = _right.clone();
    if (velVec.lengthSq() < 0.01) velVec.copy(_fwd).multiplyScalar(Math.max(speed, TUN.throttleMin));
    flip.startVel = velVec.clone();
    flip.active = true; flip.t = 0; flip.dur = TUN.flipTime; flip.cd = TUN.flipCooldown;
    flip.fovKick = 0;
    flipsStarted++;
    flipBank = 0.9; // roll INTO the flip (visual, decays)
    flipBrakeGlowT = 0.6;
    RRAudio.whoosh();
    spawnFlash(shipPos, 0xff9a3a, 5);
    return true;
  }
  function updateFlight(dt) {
    var k = 1 - Math.exp(-TUN.inputSmooth * dt);
    smInput.pitch += (input.pitch - smInput.pitch) * k;
    smInput.yaw += (input.yaw - smInput.yaw) * k;
    if (flip.cd > 0) flip.cd -= dt;
    if (streakT > 0) { streakT -= dt; if (streakT <= 0) streakCount = 0; }
    if (crosshairTickT > 0) crosshairTickT -= dt;

    /* Screen-space control law (proven by tools/control-regression.js).
       At spawn the ship/local frame (+X right, +Y up, forward=-Z local)
       maps to world such that local +X is SCREEN-LEFT (spawn heading is
       roughly world +Z; camera sits behind). Round-7 empirically settled:
       - Euler Y = -yaw*rate makes ArrowLeft (yaw+1) turn screen-left.
       - Pitch: CONTROL_RULES.md + spec require ArrowUp = nose-UP/climb
         (Round-7 shipped stick-forward for pitch, which the mission spec
         reverses). Rx(+theta) raises the -Z nose (verified in probe:
         ArrowUp -> fwd . screenUp increases). So pitch term is
         EULER X = +pitch*rate (up=+1 climbs), Euler Y = -yaw*rate.
       Bank: Rz(-yaw*bank) rolls top into the turn (Left => top tilts left).
       Touch: drag right => yaw-1 (right), drag up => pitch+1 (climb). */
    var flipSteerScale = 1;
    if (flip.active) {
      flip.t += dt;
      var fp = Math.min(1, flip.t / flip.dur);
      var brakePhase = Math.min(1, flip.t / TUN.flipBrakeTime);
      // Steering heavily damped during the flip (cinematic, not twitchy).
      flipSteerScale = 0.15;
      smInput.pitch *= 0.5; smInput.yaw *= 0.5;
      // Tight fast pitch flip about the START right-axis (continuous rotation,
      // slerp from captured start quat to startQuat * 180° pitch). Roll bank
      // is applied visually below (flipBank), so heading math stays a pure
      // pitch — dot(fwdAfter, fwdBefore) = -1 exactly at completion.
      var ease = fp * fp * (3 - 2 * fp); // smoothstep
      _dq.setFromAxisAngle(flip.pitchAxis, ease * Math.PI);
      _flipQ.copy(flip.startQuat).multiply(_dq);
      shipQuat.copy(_flipQ).normalize();
      // Velocity rotates WITH the ship through the flip (momentum carries).
      velVec.copy(flip.startVel).applyQuaternion(_dq);
      // Rapid deceleration toward near-stop during brake phase (drift
      // continues — no instant velocity zero), then re-accelerate.
      if (brakePhase < 1) {
        var brakeTarget = Math.max(TUN.flipBrakeMin, speed - TUN.flipBrakeAccel * dt);
        if (speed > brakeTarget) {
          velVec.multiplyScalar(brakeTarget / Math.max(0.001, speed));
          speed = brakeTarget;
        }
      } else {
        // Re-accelerate along the (now reversed) velocity direction.
        var wantSpd = throttleSpeed;
        if (speed < wantSpd) {
          speed = Math.min(wantSpd, speed + TUN.accel * 1.4 * dt);
          if (velVec.lengthSq() > 0.001) velVec.normalize().multiplyScalar(speed);
          else { quatToBasis(shipQuat); velVec.copy(_fwd).multiplyScalar(speed); }
        }
      }
      flip.fovKick = Math.sin(fp * Math.PI) * 9; // apex kick
      flipBank *= Math.exp(-2.2 * dt);
      if (fp >= 1) {
        flip.active = false; flip.fovKick = 0;
        // Exact 180: heading is now opposite (pure pitch quaternion above).
        quatToBasis(shipQuat);
        if (velVec.lengthSq() < 0.01 || velVec.dot(_fwd) < 0) velVec.copy(_fwd).multiplyScalar(Math.max(speed, TUN.throttleMin));
        speed = velVec.length();
      }
    } else {
      _e.set(smInput.pitch * TUN.pitchRate * dt * flipSteerScale, -smInput.yaw * TUN.yawRate * dt * flipSteerScale, 0);
      _dq.setFromEuler(_e);
      shipQuat.multiply(_dq).normalize();
    }
    // AUTO-LEVEL (Round 3 A2): bleed roll AND extreme pitch back toward wings-level.
    // Euler signs above are FROZEN (CONTROL_RULES.md); this never steers for the
    // player, it only removes accumulated disorientation:
    //  (a) roll: slerp toward the wings-level attitude that shares the CURRENT
    //      forward vector (preserves any deliberate climb/dive exactly);
    //  (b) pitch recovery: hands-off only (no pitch input), and only when the
    //      nose is past ~55deg from horizontal, slerp gently toward horizontal
    //      flight at the same heading (yaw preserved). While the player holds
    //      pitch, (b) is OFF so loops/climbs feel deliberate; the F-flip is
    //      exempt entirely. All temps are module-pooled (no per-frame alloc).
    if (dt > 0 && !flip.active && autoLevelEnabled) {
      quatToBasis(shipQuat);
      var _turnMag = Math.min(1, Math.abs(smInput.yaw) + Math.abs(smInput.pitch) * 0.6);
      var _lvlRate = TUN.levelRateIdle + (TUN.levelRateTurn - TUN.levelRateIdle) * _turnMag;
      var _lvlF = 1 - Math.exp(-_lvlRate * dt);
      // (a) roll removal at constant forward.
      _lvlRightT.crossVectors(_fwd, _upW);
      if (_lvlRightT.lengthSq() > 1e-4) {
        _lvlRightT.normalize();
        _lvlUpT.crossVectors(_lvlRightT, _fwd).normalize();
        _lvlQ.setFromRotationMatrix(_m4.makeBasis(_lvlRightT, _lvlUpT, _v4.copy(_fwd).multiplyScalar(-1)));
        shipQuat.slerp(_lvlQ, _lvlF);
        shipQuat.normalize();
        quatToBasis(shipQuat);
      }
      // (b) extreme-pitch recovery, hands-off-pitch only. Threshold |fwd.y|>0.57
      // (~35deg) keeps ordinary climbs/dives (<35deg) fully deliberate; past
      // that the nose eases back toward horizontal so the ship can never sit
      // nose-vertical forever and the horizon always returns.
      // (b) hands-off pitch easing. Hands-off = NO pitch AND NO yaw input
      // (yawing hands-off would fight turn continuation; pitch-input hands
      // must never be fought). Rates: extreme nose (>35deg from horizontal)
      // recovers at 1.1/s; moderate nose (17-35deg) eases at 0.45/s — slow
      // enough to feel deliberate, fast enough that up.y > 0.9 within ~2s
      // of going hands-off at any attitude except near-vertical (guarded).
      if (Math.abs(smInput.pitch) < 0.05 && Math.abs(smInput.yaw) < 0.05 && Math.abs(_fwd.y) > 0.30) {
        _lvlH.copy(_fwd); _lvlH.y = 0;
        if (_lvlH.lengthSq() > 1e-4) {
          _lvlH.normalize();
          _lvlFrom.copy(shipPos);
          _lvlTo.copy(shipPos).add(_lvlH);
          quatLookAtWorld(_lvlFrom, _lvlTo, _lvlQ);
          var _pr = Math.abs(_fwd.y) > 0.57 ? TUN.levelRatePitch : TUN.levelRateGentle;
          shipQuat.slerp(_lvlQ, 1 - Math.exp(-_pr * dt));
          shipQuat.normalize();
          quatToBasis(shipQuat);
        }
      }
    }

    quatToBasis(shipQuat);

    updateThrottle(dt);
    var wantBoost = input.boost && !boostLocked && boostFrac > 0.001 && !flip.active;
    boosting = !!wantBoost;
    if (!flip.active) {
      var target = boosting ? throttleSpeed * TUN.boostMult : throttleSpeed;
      var accel = boosting ? TUN.boostAccel : TUN.accel;
      if (speed < target) speed = Math.min(target, speed + accel * dt);
      else speed = Math.max(target, speed - TUN.decel * dt);
      // Velocity steers with the nose (arcade: heading == velocity, lightly lagged).
      if (!isFinite(speed)) speed = 0;
      if (speed > 0.01 || velVec.lengthSq() > 0.01) {
        velVec.lerp(_v3.copy(_fwd).multiplyScalar(speed), 1 - Math.exp(-8 * dt));
        var vl = velVec.length();
        if (isFinite(vl) && vl > 0.001) velVec.multiplyScalar(speed / vl); else velVec.copy(_fwd).multiplyScalar(speed);
      } else velVec.copy(_fwd).multiplyScalar(speed);
      if (!isFinite(velVec.x + velVec.y + velVec.z)) velVec.copy(_fwd).multiplyScalar(speed);
    }

    if (boosting) {
      boostFrac -= TUN.boostDrain * dt / 100;
      if (boostFrac <= 0) { boostFrac = 0; boostLocked = true; }
    } else {
      boostFrac += TUN.boostRegen * dt / 100;
      if (boostFrac > 1) boostFrac = 1;
    }
    if (boostLocked && boostFrac * 100 >= TUN.boostUnlockAt) boostLocked = false;

    shipPos.addScaledVector(velVec, dt);

    if (invulnT > 0) invulnT -= dt;
    shieldHitT += dt;
    if (shieldHitT > TUN.shieldRegenDelay && shieldFrac < 1) {
      shieldFrac = Math.min(1, shieldFrac + TUN.shieldRegenRate * dt / 100);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * TUN.shakeDecay);

    // Visual-only banking: roll INTO the turn (measured by probe modelUp).
    // Full-strength bank (bankMax) so the roll reads even with input smoothing.
    // During F-flip add roll banking INTO the flip (flipBank).
    _dq.setFromAxisAngle(_v3.set(0, 0, 1), -smInput.yaw * TUN.bankMax + (flip.active ? flipBank * 0.7 : 0));
    shipBuilt.group.position.copy(shipPos);
    shipBuilt.group.quaternion.copy(shipQuat).multiply(_dq);
    var thrust = Math.max(0, Math.min(1, speed / 340));
    if (boosting) thrust = Math.max(thrust, 0.85);
    if (flipBrakeGlowT > 0) { flipBrakeGlowT -= dt; thrust = Math.min(1, thrust + 0.45); }
    shipBuilt.setThrust(thrust, elapsedGlobal);

    _v1.set(-RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    _v2.set(RRShip.NOZZLE.x, RRShip.NOZZLE.y, RRShip.NOZZLE.z).applyQuaternion(shipQuat).multiplyScalar(RRShip.SHIP_SCALE).add(shipPos);
    RRShip.updateTrail(trailL, _v1, _right, _up, thrust, dt, camera.position);
    RRShip.updateTrail(trailR, _v2, _right, _up, thrust, dt, camera.position);

    var bubbleO = 0;
    if (invulnT > 0) bubbleO = Math.max(bubbleO, 0.30 * Math.min(1, invulnT / 0.6));
    if (shieldFrac < 0.3 && shieldFrac > 0) bubbleO = Math.max(bubbleO, 0.10 + 0.06 * Math.sin(elapsedGlobal * 9));
    shieldBubble.material.opacity = bubbleO;
    shieldBubble.position.copy(shipPos);
    shieldBubble.quaternion.copy(shipQuat);

    RRAudio.setEngine(thrust, dt, boosting);
  }

  // ---------------- Camera (Round-7 offset-space chase, world-up) ----------------
  function updateCamera(dt) {
    quatToBasis(shipQuat);
    var desired = _v1.copy(_fwd).multiplyScalar(-TUN.camBack).addScaledVector(_up, TUN.camHeight);
    if (!camInit) { camOffset.copy(desired); camInit = true; }
    var k = 1 - Math.exp(-TUN.camLag * dt);
    camOffset.lerp(desired, k);
    camPos.copy(shipPos).add(camOffset);
    var spdFrac = Math.max(0, Math.min(1, (speed - TUN.throttleMin) / (340 - TUN.throttleMin)));
    var targetFov = TUN.fovBase + (boosting ? (TUN.fovBoost - TUN.fovBase) : 0) + spdFrac * 2.5 + (flip.active ? flip.fovKick : 0);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
    camera.updateProjectionMatrix();
    // Round 3 B1: phaser recoil kick — camera nudges back/down briefly.
    if (camKick > 0.001) {
      camKick *= Math.exp(-9 * dt);
      camPos.addScaledVector(_fwd, camKick * 4).addScaledVector(_up, -camKick * 1.5);
    }
    if (shake > 0.01) {
      camera.position.set(
        camPos.x + (Math.random() - 0.5) * shake * 3.2,
        camPos.y + (Math.random() - 0.5) * shake * 3.2,
        camPos.z + (Math.random() - 0.5) * shake * 3.2
      );
    } else {
      camera.position.copy(camPos);
    }
    // R4 Part 4 camera look-ahead: offset+rotate slightly INTO the turn so
    // the direction of travel reveals the target being turned toward.
    // (No flight-sign change; screen-space law verified by regression.)
    // R4 audit: the old code computed _lookYaw/_lookPitch here but never used
    // them (dead locals), and offset the look point along +_right for left
    // input — i.e. AWAY from the turn. Screen-space law: input.yaw=+1 means
    // turning screen-LEFT, so the look point must swing toward _right*-1...
    // _right is the ship's right basis; yaw-left input should shift the look
    // point in the LEFT direction (-_right). TUN.camLookYaw (deg) scaled by
    // the look distance gives the metres of sideways look-ahead that reveals
    // the target the player is turning toward. Signs verified by the
    // control-regression suite (21/21) after this change.
    var _lookDist = TUN.camLookAhead;
    var _lookYawM = -smInput.yaw * Math.tan(TUN.camLookYaw * Math.PI / 180) * _lookDist;
    var _lookPitchM = smInput.pitch * Math.tan(TUN.camLookPitch * Math.PI / 180) * _lookDist;
    camLook.copy(shipPos).addScaledVector(_fwd, _lookDist).addScaledVector(_up, 1.2)
      .addScaledVector(_right, _lookYawM)
      .addScaledVector(_up, _lookPitchM);
    // Smooth world-up reference (Round 3 A2): blend world-up with ship-consistent up as
    // |fwd.y| -> 1 (no |fwd.y|>0.97 hard switch / snap). Plus small roll INTO turn.
    _v2.set(0, 1, 0);
    var _vert = Math.max(0, Math.min(1, (Math.abs(_fwd.y) - 0.80) / 0.20));
    _camUpT.crossVectors(_right, _fwd).normalize(); // cam-consistent when vertical (pooled)
    if (_camUpT.lengthSq() > 0.01) _v2.lerp(_camUpT, _vert * _vert);
    if (lastCamUp) lastCamUp.lerp(_v2, 1 - Math.exp(-8 * dt)); else lastCamUp = _v2.clone();
    camera.up.copy(lastCamUp);
    camera.lookAt(camLook);
    var _targetRoll = -smInput.yaw * TUN.camRollIntoTurn;
    camRoll += (_targetRoll - camRoll) * (1 - Math.exp(-6 * dt));
    if (Math.abs(camRoll) > 0.0005) camera.rotateZ(camRoll);
  }
  // ---------------- Collisions: asteroids / enemies / planet ----------------
  function checkAsteroids(dt) {
    var step = Math.max(1, Math.ceil((speed * dt) / 6));
    for (var s = 0; s < step; s++) {
      if (invulnT > 0) return;
      for (var i = 0; i < asteroids.length; i++) {
        var a = asteroids[i];
        if (a.far || a.dead) continue;
        if (shipPos.distanceTo(a.mesh.position) < a.radius + TUN.shipRadius) { onAsteroidHit(a); return; }
      }
    }
  }
  function onAsteroidHit(a) {
    damagePlayer(26, a.mesh.position);
    _v1.copy(shipPos).sub(a.mesh.position).normalize();
    shipPos.addScaledVector(_v1, a.radius + TUN.shipRadius + 2);
    combo = 1;
    if (state === ST.RACE) hud.flash('IMPACT', 'HULL ' + Math.round(hullFrac * 100) + '%', true, 800);
  }
  function checkEnemyCollisions() {
    if (invulnT > 0) return;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active || e.dead) continue;
      if (shipPos.distanceTo(e.pos) < TUN.playerHitRadius + 9) {
        damageEnemy(e, 45, e.pos);
        damagePlayer(30, e.pos);
        _v1.copy(shipPos).sub(e.pos).normalize();
        shipPos.addScaledVector(_v1, 22);
        return;
      }
    }
  }
  function checkPlanet() {
    _v1.copy(shipPos).sub(planet.group.position);
    var d = _v1.length();
    distToPlanetCache = d;
    if (d < 760) {
      _v1.normalize();
      shipPos.copy(planet.group.position).addScaledVector(_v1, 760);
      if (invulnT <= 0) { damagePlayer(20, shipPos); hud.flash('ATMOSPHERE', '', true, 700); }
    }
  }
  // R4 Part 4 invisible-corner fix: far-field guidance sphere around the
  // arena. Inside R=3200 the player is free (no wall). Approaching the warn
  // band (2400-3200) shows an early readable warning + gentle inward push;
  // past the hard radius the push firming prevents a dead-end pocket — there
  // is never a sudden stop or a wall to face. HUD text only (no layout change).
  function checkBoundary(dt) {
    if (state !== ST.RACE) { boundaryFracCache = 0; return; }
    _v1.copy(shipPos).sub(ARENA_CENTER);
    var d = _v1.length();
    boundaryFracCache = Math.max(0, Math.min(1, (d - TUN.boundaryWarnAt) / (TUN.boundaryHardAt - TUN.boundaryWarnAt)));
    if (d > TUN.boundaryWarnAt) {
      if (!boundaryWarned) {
        boundaryWarned = true;
        hud.flash('⚠ LEAVING COMBAT ZONE', 'TURN BACK — HOSTILES BEHIND YOU', true, 1600);
      }
      _v1.normalize();
      var push = TUN.boundaryPush * (0.35 + boundaryFracCache * 1.3);
      shipPos.addScaledVector(_v1, -push * dt);
      // steer velocity gently inward so the nose follows the turn-back
      quatToBasis(shipQuat);
      _v2.copy(shipPos).sub(ARENA_CENTER).normalize().multiplyScalar(-1);
      velVec.lerp(_v2.multiplyScalar(Math.max(speed, 40)), 1 - Math.exp(-1.2 * dt));
      var vl = velVec.length();
      if (vl > 0.001 && isFinite(vl)) velVec.multiplyScalar(speed / vl);
    } else {
      boundaryWarned = false;
    }
  }

  // ---------------- World ambient tick ----------------
  function tickWorld(dt, t) {
    planet.sphere.rotation.y += dt * 0.004;
    if (nearSkyMesh) nearSkyMesh.rotation.y += dt * 0.0016; // parallax drift (C2)
    for (var i = 0; i < asteroids.length; i++) {
      var a = asteroids[i];
      if (a.dead) continue;
      a.mesh.rotation.x += a.spin.x * dt;
      a.mesh.rotation.y += a.spin.y * dt;
      a.mesh.rotation.z += a.spin.z * dt;
      if (!a.far && !a.debris) {
        if (!a.home) a.home = a.mesh.position.clone();
        _v1.copy(a.home).addScaledVector(a.drift, Math.sin(t * 0.25 + i) * 6);
        a.mesh.position.copy(_v1);
      } else if (a.debris) {
        // Debris rocks free-fly with their break-apart velocity (see tickAsteroidDebris).
        a.mesh.position.addScaledVector(a.drift, dt);
      }
    }
    for (var di = 0; di < debrisPool.length; di++) {
      var d = debrisPool[di];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) { d.mesh.visible = false; continue; }
      d.mesh.position.addScaledVector(d.vel, dt);
      d.vel.multiplyScalar(Math.max(0, 1 - 0.25 * dt));
      d.mesh.rotation.x += d.ang.x * dt;
      d.mesh.rotation.y += d.ang.y * dt;
      d.mesh.rotation.z += d.ang.z * dt;
      var lf = d.life / d.maxLife;
      if (lf < 0.3) d.mesh.scale.setScalar(Math.max(0.05, d.baseScale * lf / 0.3));
    }
    for (var si = 0; si < shockPool.length; si++) {
      var sh = shockPool[si];
      if (sh.t >= 1) { if (sh.mesh.visible) sh.mesh.visible = false; continue; }
      sh.t += dt * 2.0;
      var f2 = Math.min(1, sh.t);
      var r = 4 + (sh.maxR - 4) * (1 - Math.pow(1 - f2, 2.2));
      sh.mesh.scale.set(r, r, 1);
      sh.mesh.material.opacity = 0.65 * (1 - f2);
      sh.mesh.lookAt(camera.position);
    }
    for (var fi = 0; fi < flashPool.length; fi++) {
      var fl = flashPool[fi];
      if (fl.t >= 1) { if (fl.sp.visible) fl.sp.visible = false; continue; }
      fl.t += dt * 7;
      var ff = Math.min(1, fl.t);
      var sc = fl.big * (1 + ff * 1.6);
      fl.sp.scale.set(sc, sc, 1);
      fl.sp.material.opacity = 0.85 * (1 - ff);
    }
    updateParticles(sparks, dt);
    updateParticles(smoke, dt);
    for (var ei = 0; ei < explosions.length; ei++) explosions[ei].update(dt);
  }

  // ---------------- Target brackets / radar / warnings ----------------
  function projectToScreen(worldPos) {
    _v1.copy(worldPos).project(camera);
    // Behind-camera test via camera basis (project() flips x/y when w<0):
    camera.getWorldDirection(_camFwdT);
    var _camFwd = _camFwdT;
    var _behind = _v3.copy(worldPos).sub(camera.position).dot(_camFwd) < 0;
    var onScreen = !_behind && _v1.z < 1 && Math.abs(_v1.x) < 1.18 && Math.abs(_v1.y) < 1.18;
    return {
      x: (_v1.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_v1.y * 0.5 + 0.5) * window.innerHeight,
      rawX: _v1.x, rawY: -_v1.y,
      behind: _behind,
      onScreen: onScreen
    };
  }
  function updateTargetHUD() {
    var list = [], offList = [];
    indicatorInfo = [];
    var W = window.innerWidth, H = window.innerHeight;
    var m = TUN.edgeMargin;
    // nearest hostile distance (emphasis)
    var nearestD = Infinity;
    var i0;
    for (i0 = 0; i0 < enemies.length; i0++) { var e0 = enemies[i0]; if (e0.active && !e0.dead) { var dd0 = shipPos.distanceTo(e0.pos); if (dd0 < nearestD) nearestD = dd0; } }
    if (cruiser && cruiser.alive) { var dc0 = shipPos.distanceTo(cruiser.group.position); if (dc0 < nearestD) nearestD = dc0; }
    function addTarget(pos, hullFracVal, locked, leadPos) {
      var pr = projectToScreen(pos);
      var distM = shipPos.distanceTo(pos);
      var isNearest = Math.abs(distM - nearestD) < 1;
      if (pr.onScreen) {
        var entry = { x: pr.x, y: pr.y, onScreen: true, distM: distM, hullFrac: hullFracVal, locked: locked, nearest: isNearest, leadX: null, leadY: null, leadOnScreen: false };
        if (leadPos) { var lp = projectToScreen(leadPos); entry.leadX = lp.x; entry.leadY = lp.y; entry.leadOnScreen = lp.onScreen; }
        list.push(entry);
        indicatorInfo.push({ onScreen: true, x: pr.x, y: pr.y, ex: pr.x, ey: pr.y, dirDeg: 0, distM: distM, locked: locked, nearest: isNearest });
      } else {
        // Edge clamp from RAW projective direction. BEHIND camera (pr.behind): mirror
        // x/y (classic w<0 flip) so behind-left points left, behind-right right.
        var dx = pr.rawX, dy = pr.rawY;
        if (pr.behind) { dx = -dx; dy = -dy; }
        var ex, ey, ang;
        if (!isFinite(dx) || !isFinite(dy) || (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6)) {
          // dead-center behind: point down (turn around either way, deterministic)
          ex = W / 2; ey = H - m; ang = 180;
        } else {
          var t = Infinity;
          if (Math.abs(dx) > 1e-9) t = Math.min(t, (dx > 0 ? (W - m) - W / 2 : m - W / 2) / dx);
          if (Math.abs(dy) > 1e-9) t = Math.min(t, (dy > 0 ? (H - m) - H / 2 : m - H / 2) / dy);
          if (!isFinite(t) || t < 0) t = 0;
          ex = W / 2 + dx * t; ey = H / 2 + dy * t;
          ex = Math.max(m, Math.min(W - m, ex)); ey = Math.max(m, Math.min(H - m, ey));
          ang = Math.atan2(dy, dx) * 180 / Math.PI + 90; // 0deg = up
        }
        offList.push({ ex: ex, ey: ey, distM: distM, locked: locked, nearest: isNearest, dirDeg: ang });
        indicatorInfo.push({ onScreen: false, x: pr.x, y: pr.y, ex: ex, ey: ey, dirDeg: ang, distM: distM, locked: locked, nearest: isNearest, behind: pr.behind });
      }
    }
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active || e.dead) continue;
      var leadP = null;
      if (projectToScreen(e.pos).onScreen) { leadP = _lead.copy(e.pos).addScaledVector(e.vel, shipPos.distanceTo(e.pos) / TUN.boltSpeed * 0.85).clone(); }
      addTarget(e.pos, Math.max(0, e.hull / e.maxHull), lockTarget === e && lockState === 'locked', leadP);
    }
    if (cruiser && cruiser.alive) {
      var totHp = 0, totMax = 0;
      cruiser.zones.forEach(function (z) { totHp += Math.max(0, z.hp); totMax += z.maxHp; });
      addTarget(cruiser.group.position, totMax ? totHp / totMax : 0, false, null);
    }
    hud.setTargets(list, offList);
    // Horizon aid: roll of ship up vs camera up + pitch frac
    quatToBasis(shipQuat);
    var camUpX = camera.up.x, camUpY = camera.up.y, camUpZ = camera.up.z;
    var rollDot = _right.x * camUpX * 0 + (_up.x * camUpX + _up.y * camUpY + _up.z * camUpZ);
    var rollSin = _right.x * camUpX + _right.y * camUpY + _right.z * camUpZ;
    var rollDeg = Math.atan2(rollSin, rollDot) * 180 / Math.PI;
    hud.setHorizon(-rollDeg, _fwd.y);
    // Buff line + boost vignette
    var buffs = [];
    if (overchargeT > 0) buffs.push('OVERCHARGE ' + overchargeT.toFixed(0) + 's');
    if (rapidT > 0) buffs.push('RAPID ' + rapidT.toFixed(0) + 's');
    if (aegisT > 0) buffs.push('AEGIS ' + aegisT.toFixed(0) + 's');
    if (salvoArmed) buffs.push('SALVO ARMED');
    if (repairT > 0) buffs.push('REPAIR');
    if (slowerT > 0) buffs.push('SLO-MO ' + slowerT.toFixed(0) + 's');
    if (magnetT > 0) buffs.push('MAGNET ' + magnetT.toFixed(0) + 's');
    // Round 3 B1: persistent kill-streak display (decays with streakT).
    if (streakCount >= 2 && streakT > 0) buffs.push('STREAK x' + streakCount + ' ' + Math.max(0, streakT).toFixed(0) + 's');
    hud.setBuff(buffs.join('  ·  '), overchargeT > 0 ? 'gold' : (magnetT > 0 ? 'pink' : (aegisT > 0 ? 'blue' : '')));
    hud.setBoostVin(boosting);
  }
  function radarContacts() {
    var list = [];
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active || e.dead) continue;
      list.push({ pos: e.pos, locked: lockTarget === e });
    }
    return list;
  }
  function updateWarnings(dt) {
    // Incoming-missile warning beep + HUD cue (player has no homing missiles
    // fired AT them in normal waves; this also covers probe-fired threats).
    var missileThreat = false;
    for (var mi = 0; mi < missiles.length; mi++) {
      var mm = missiles[mi];
      if (mm.active && mm.hostile && shipPos.distanceTo(mm.pos) < TUN.missileWarnRange) { missileThreat = true; break; }
    }
    missileWarnT -= (dt || 0);
    if (missileThreat && missileWarnT <= 0) { missileWarnT = 0.9; RRAudio.missileWarn(); }
    var warn = '';
    if (missileThreat) warn = '⚠ INCOMING MISSILE — BREAK!';
    else if (hullFrac < TUN.lowHullAt) warn = '⚠ HULL CRITICAL';
    else if (shieldFrac < 0.25 && shieldFrac > 0) warn = '⚠ SHIELD LOW';
    else if (shieldFrac <= 0) warn = '⚠ SHIELD DOWN — HULL EXPOSED';
    else if (boostLocked) warn = 'BOOST DEPLETED — GRAB CELLS';
    else if (missileAmmo <= 0) warn = 'MISSILES EMPTY — FIND ✦ GOLD';
    // Boundary warning outranks generic hints while in the warn band (the
    // LEAVING COMBAT ZONE flash is one-shot; keep the readable text up).
    if (boundaryFracCache > 0) warn = '⚠ LEAVING COMBAT ZONE — TURN BACK';
    hud.setWarning(warn);
    hud.setLowShield((shieldFrac < 0.25 || hullFrac < TUN.lowHullAt) && state === ST.RACE);
    // Low-hull heartbeat: vignette pulses via hud.setLowShield; alarm tick here.
    if (state === ST.RACE && hullFrac < TUN.lowHullAt && hullFrac > 0) {
      lowHullT -= (dt || 0);
      if (lowHullT <= 0) { lowHullT = TUN.lowHullBeepEvery; RRAudio.heartbeat(); }
    } else lowHullT = 0;
    if (warn && elapsedGlobal - lastWarnBeep > 2.2 && !missileThreat && hullFrac >= TUN.lowHullAt) {
      lastWarnBeep = elapsedGlobal;
      RRAudio.warn();
    }
    hud.setFlip(Math.max(0, flip.cd), flip.active);
  }
  function hudState() {
    return {
      time: missionTime, wave: wave, totalWaves: TOTAL_WAVES,
      hostilesAlive: aliveEnemies(),
      hostilesLeft: WAVE_TOTALS[wave - 1] - waveKilled + ((cruiser && cruiser.alive && wave === 3) ? 1 : 0),
      score: score, combo: combo, kills: kills,
      shield: shieldFrac, hull: hullFrac, boost: boostFrac, speed: speed,
      throttleSpeed: throttleSpeed, throttleDir: throttleDir, throttleHeld: throttleHeld,
      boosting: boosting, boostLocked: boostLocked,
      missileAmmo: missileAmmo, missileCd: Math.max(0, missileCdT),
      rapidT: Math.max(0, rapidT), lockState: lockState
    };
  }

  // ---------------- Title / countdown ----------------
  function titleCamera(t) {
    var a = Math.PI * 0.82 + Math.sin(t * 0.11) * 0.55;
    _v1.set(Math.sin(a) * 24, 6 + Math.sin(t * 0.19) * 2.5, Math.cos(a) * 24).add(shipPos);
    camera.position.copy(_v1);
    camera.up.set(0, 1, 0);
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
      updateEnemies(dt);
      updateCountdown(dt);
      hud.update(hudState());
      quatToBasis(shipQuat);
      hud.drawRadar(shipPos, _fwd, radarContacts(), planet.group.position);
      updateTargetHUD();
    } else if (state === ST.RACE) {
      // Kill micro-hitstop: freeze sim for 2–3 frames (camera/world still tick).
      var simDt = dt;
      // Timed powerup effects (Round 3 B2) tick on real dt (not hitstop-frozen)
      if (overchargeT > 0) overchargeT = Math.max(0, overchargeT - dt);
      if (aegisT > 0) aegisT = Math.max(0, aegisT - dt);
      if (slowerT > 0) slowerT = Math.max(0, slowerT - dt);
      if (magnetT > 0) magnetT = Math.max(0, magnetT - dt);
      if (repairT > 0) { repairT = Math.max(0, repairT - dt); hullFrac = Math.min(1, hullFrac + TUN.repairAmt / TUN.repairT * dt); if (Math.random() < dt * 20) spawnParticle(sparks, shipPos, rand(-14, 14), rand(-14, 14), rand(-14, 14), 0.35, 1.0, 0.7, 0.5); }
      if (hitstopT > 0) { hitstopT -= dt; simDt = 0; }
      // TIME DILATION (B2, ships but probe-guarded): world steps at
      // slowerScale while the player's OWN flight/weapons step at full simDt,
      // so the player effectively moves faster relative to the world.
      var worldDt = simDt;
      if (simDt > 0 && slowerT > 0) worldDt = simDt * TUN.slowerScale;
      if (edgeFlashT > 0) edgeFlashT -= dt;
      missionTime += simDt;
      updateFlight(simDt);
      updateLock(simDt);
      updatePhasers(simDt);
      if (input.missile) fireMissile();
      updateMissiles(worldDt);
      updateBolts(worldDt);
      updateEnemies(worldDt);
      updateCruiser(worldDt);
      updateWaves(simDt);
      updatePowerups(simDt);
      checkAsteroids(simDt);
      checkEnemyCollisions();
      checkPlanet();
      checkBoundary(simDt);
      checkNearMiss(simDt);
      tickAsteroidDebris(simDt);
      if (state === ST.RACE || state === ST.FINISH) updateCamera(dt);
      tickWorld(dt, elapsedGlobal);
      updateWarnings(dt);
      hud.tickVignettes(dt, shieldFrac);
      hud.update(hudState());
      updateTargetHUD();
      radarAcc += dt;
      if (radarAcc > 0.05) {
        radarAcc = 0;
        quatToBasis(shipQuat);
        hud.drawRadar(shipPos, _fwd, radarContacts(), planet.group.position);
      }
    } else if (state === ST.PAUSE) {
      // frozen frame
    } else if (state === ST.FINISH) {
      finishT += dt;
      speed *= Math.exp(-1.2 * dt);
      if (speed < 0.5) speed = 0;
      updateCamera(dt);
      quatToBasis(shipQuat);
      shipPos.addScaledVector(_fwd, speed * dt);
      shipBuilt.group.position.copy(shipPos);
      shipBuilt.setThrust(Math.max(0, Math.min(1, speed / 340)), elapsedGlobal);
      updateEnemies(dt);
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
    renderFrame();
  }

  // ---------------- Input: keyboard (spec scheme, arrows only for steering) ----------------
  var keys = {};
  var ctrlHeldCodes = 0; // count of physical Ctrl keys held (Left+Right)
  function refreshKeyboardInput() {
    var left = keys['ArrowLeft'];
    var right = keys['ArrowRight'];
    var up = keys['ArrowUp'];
    var down = keys['ArrowDown'];
    // INVERT TOGGLES (polish (a)): user preference layered on the PROVEN
    // screen-space signs. Negate yaw/pitch HERE only — updateFlight Euler
    // signs are frozen per CONTROL_RULES.md. Touch flows through below.
    input.yaw = ((left ? 1 : 0) - (right ? 1 : 0)) * (settings.invertYaw ? -1 : 1);
    input.pitch = ((up ? 1 : 0) - (down ? 1 : 0)) * (settings.invertPitch ? -1 : 1);
    input.boost = !!(keys['ShiftLeft'] || keys['ShiftRight'] || keys['Space']);
    input.phaser = !!keys['KeyS'];
    input.missile = !!keys['KeyD'];
    throttleHeld = ctrlHeldCodes > 0;
    if (touch.active) {
      // Touch drag respects the same invert toggles.
      input.pitch = touch.pitch * (settings.invertPitch ? -1 : 1);
      input.yaw = touch.yaw * (settings.invertYaw ? -1 : 1);
      input.boost = touch.boost;
      input.phaser = touch.phaser;
      input.missile = touch.missile;
      throttleHeld = throttleHeld || touch.throttle;
    }
  }
  function togglePause() {
    if (state === ST.RACE || state === ST.COUNT) {
      pausedFrom = state;
      state = ST.PAUSE;
      showScreen('pause');
      RRAudio.setEngine(0.15, 0.1);
    } else if (state === ST.PAUSE) {
      state = pausedFrom;
      showScreen(null);
    }
  }
  window.addEventListener('keydown', function (ev) {
    var isCtrl = (ev.code === 'ControlLeft' || ev.code === 'ControlRight');
    if (isCtrl) {
      ev.preventDefault();
      if (!ev.repeat && !keys[ev.code]) {
        ctrlHeldCodes++;
      }
      keys[ev.code] = true;
      refreshKeyboardInput();
      return;
    }
    keys[ev.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(ev.code) >= 0) ev.preventDefault();
    refreshKeyboardInput();
    if (ev.code === 'KeyM') { RRAudio.ensure(); RRAudio.setMuted(!RRAudio.isMuted()); }
    if (ev.code === 'KeyF' && !ev.repeat) startFlip();
    if (ev.code === 'KeyP' || ev.code === 'Escape') togglePause();
    if (ev.code === 'KeyR') {
      if (state === ST.RACE || state === ST.COUNT || state === ST.PAUSE || state === ST.OVER || state === ST.FINISH) restartRace();
    }
    if ((ev.code === 'Enter' || ev.code === 'Space') && state === ST.TITLE) { resetRace(); startRace(); }
  });
  window.addEventListener('keyup', function (ev) {
    var isCtrl = (ev.code === 'ControlLeft' || ev.code === 'ControlRight');
    if (isCtrl) {
      ev.preventDefault();
      if (keys[ev.code]) ctrlHeldCodes = Math.max(0, ctrlHeldCodes - 1);
      keys[ev.code] = false;
      if (ctrlHeldCodes === 0) throttleDir *= -1; // flip stored direction for next press
      refreshKeyboardInput();
      return;
    }
    keys[ev.code] = false;
    refreshKeyboardInput();
  });
  window.addEventListener('blur', function () {
    keys = {};
    ctrlHeldCodes = 0;
    refreshKeyboardInput();
    if (state === ST.RACE || state === ST.COUNT) togglePause();
  });

  // ---------------- Input: touch ----------------
  var touch = { active: false, pitch: 0, yaw: 0, boost: false, phaser: false, missile: false, throttle: false, id: null, sx: 0, sy: 0 };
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
        // Drag right = turn right, drag up = climb (screen-space law).
        touch.yaw = Math.max(-1, Math.min(1, -(t.clientX - touch.sx) / 90));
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

  function bindHold(btn, prop, onExtra, onRelease) {
    if (!btn) return;
    function on(ev) { ev.preventDefault(); touch[prop] = true; btn.classList.add('active'); if (onExtra) onExtra(); refreshKeyboardInput(); }
    function off(ev) { ev.preventDefault(); if (!touch[prop]) return; touch[prop] = false; btn.classList.remove('active'); if (onRelease) onRelease(); refreshKeyboardInput(); }
    btn.addEventListener('touchstart', on, { passive: false });
    btn.addEventListener('touchend', off);
    btn.addEventListener('touchcancel', off);
    btn.addEventListener('mousedown', on);
    btn.addEventListener('mouseup', off);
    btn.addEventListener('mouseleave', off);
  }
  bindHold(touchBoostBtn, 'boost');
  bindHold(touchPhaserBtn, 'phaser');
  bindHold(touchMissileBtn, 'missile');
  bindHold(touchThrBtn, 'throttle', null, function () { throttleDir *= -1; });
  if (touchFlipBtn) {
    touchFlipBtn.addEventListener('touchstart', function (ev) { ev.preventDefault(); touchFlipBtn.classList.add('active'); startFlip(); }, { passive: false });
    touchFlipBtn.addEventListener('touchend', function (ev) { ev.preventDefault(); touchFlipBtn.classList.remove('active'); });
    touchFlipBtn.addEventListener('mousedown', function () { startFlip(); });
  }

  function bindTapThrottle(btn) {
    // Tap toggles a 1.2s throttle ramp in the stored direction, then flips.
    if (!btn) return;
    var tapRampUntil = 0;
    btn.addEventListener('touchstart', function (ev) {
      ev.preventDefault();
      touch.throttle = true;
      btn.classList.add('active');
      tapRampUntil = elapsedGlobal + 1.2;
      refreshKeyboardInput();
    }, { passive: false });
    btn.addEventListener('touchend', function (ev) {
      ev.preventDefault();
      // ramp continues briefly after release? No: spec touch = hold ramp.
      // Keep held state until timer expires via interval check below.
      setTimeout(function () {
        if (elapsedGlobal >= tapRampUntil) { touch.throttle = false; btn.classList.remove('active'); throttleDir *= -1; refreshKeyboardInput(); }
      }, 1250);
    });
  }
  // (touchThr also bound via bindHold above for mouse/keyboard parity;
  // the tap helper is intentionally unused to avoid double-flip conflicts.)

  // ---------------- Buttons ----------------
  document.getElementById('launchBtn').addEventListener('click', function () {
    RRAudio.ensure();
    resetRace();
    startRace();
  });
  // ---- Settings toggles (title + pause, synced, persisted) ----
  function refreshSettingsButtons() {
    var yIds = ['invYawBtnTitle', 'invYawBtnPause'], pIds = ['invPitchBtnTitle', 'invPitchBtnPause'];
    yIds.forEach(function (id) {
      var b = document.getElementById(id);
      if (b) { b.textContent = 'Invert Left/Right: ' + (settings.invertYaw ? 'ON' : 'OFF'); b.classList.toggle('on', !!settings.invertYaw); }
    });
    pIds.forEach(function (id) {
      var b = document.getElementById(id);
      if (b) { b.textContent = 'Invert Up/Down: ' + (settings.invertPitch ? 'ON' : 'OFF'); b.classList.toggle('on', !!settings.invertPitch); }
    });
  }
  function bindInvert(id, key) {
    var b = document.getElementById(id);
    if (!b) return;
    b.addEventListener('click', function () {
      settings[key] = !settings[key];
      saveSettings();
      refreshSettingsButtons();
      refreshKeyboardInput();
    });
  }
  bindInvert('invYawBtnTitle', 'invertYaw');
  bindInvert('invYawBtnPause', 'invertYaw');
  bindInvert('invPitchBtnTitle', 'invertPitch');
  bindInvert('invPitchBtnPause', 'invertPitch');
  refreshSettingsButtons();
  document.getElementById('resumeBtn').addEventListener('click', togglePause);
  document.getElementById('restartBtn1').addEventListener('click', restartRace);
  document.getElementById('againBtn').addEventListener('click', restartRace);
  document.getElementById('retryBtn').addEventListener('click', restartRace);

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (bloomComposer && bloomComposer.setSize) { try { bloomComposer.setSize(window.innerWidth, window.innerHeight); } catch (e) {} }
  });

  // ---------------- Boot + probes ----------------
  resetRace();
  showScreen('title');
  hud.hide();
  window.__RR = {
    state: function () { return state; },
    hud: hud, planet: planet,
    shipPos: shipPos, shipQuat: shipQuat,
    camera: camera,
    THREE: THREE,
    get speed() { return speed; },
    get score() { return score; },
    get missionTime() { return missionTime; },
    get wave() { return wave; },
    get kills() { return kills; },
    get combo() { return combo; },
    get shield() { return shieldFrac; },
    get hull() { return hullFrac; },
    get boost() { return boostFrac; },
    get boosting() { return boosting; },
    get throttleSpeed() { return throttleSpeed; },
    get throttleDir() { return throttleDir; },
    get throttleHeld() { return throttleHeld; },
    get targetSpeed() { return boosting ? throttleSpeed * TUN.boostMult : throttleSpeed; },
    get missileAmmo() { return missileAmmo; },
    get missileCd() { return Math.max(0, missileCdT); },
    get rapidT() { return Math.max(0, rapidT); },
    get lockState() { return lockState; },
    get lockProgress() { return lockProgress; },
    get lockTarget() { return lockTarget; },
    get lockTargetId() {
      if (!lockTarget) return -1;
      return enemies.indexOf(lockTarget);
    },
    get phaserCd() { return Math.max(0, phaserCdT); },
    get boltsFired() { return boltsFired; },
    get missilesFired() { return missilesFired; },
    get activeBolts() { return bolts.filter(function (b) { return b.active; }).length; },
    get bolts() {
      return bolts.filter(function (b) { return b.active; }).map(function (b) {
        return { pos: b.pos.toArray(), hostile: b.hostile, life: b.life };
      });
    },
    get activeMissiles() { return missiles.filter(function (m) { return m.active; }).length; },
    get enemiesAlive() { return aliveEnemies(); },
    get waveSpawned() { return waveSpawned; },
    get waveKilled() { return waveKilled; },
    get hostilesLeft() { var n = WAVE_TOTALS[wave - 1] - waveKilled; if (cruiser && cruiser.alive && wave === 3) n += 1; return n; },
    get enemies() {
      return enemies.map(function (e, i) {
        return {
          id: i, active: e.active, dead: e.dead, dying: e.dying,
          hull: e.hull, maxHull: e.maxHull, type: e.type || 'fighter',
          elite: !!e.elite, isDrone: !!e.isDrone, behavior: e.behavior || 'orbit',
          pos: e.pos.toArray(), vel: e.vel.toArray()
        };
      });
    },
    get powerupStats() { return powerupStats; },
    get distToPlanet() { return distToPlanetCache; },
    get boundaryFraction() { return boundaryFracCache; },
    get turnAssist() { return { yawBias: -smInput.yaw * TUN.camLookYaw, pitchBias: smInput.pitch * TUN.camLookPitch }; },
    get waveTotals() { return WAVE_TOTALS.slice(); },
    get waveComp() { return WAVE_COMP; },
    get powerups() {
      return powerups.map(function (p) {
        return { type: p.type, active: p.active, pos: p.pos.toArray(), displayT: p.displayT };
      });
    },
    get input() {
      return { pitch: input.pitch, yaw: input.yaw, boost: input.boost, phaser: input.phaser, missile: input.missile };
    },
    get settings() { return { invertYaw: settings.invertYaw, invertPitch: settings.invertPitch }; },
    setInvert: function (yaw, pitch) {
      if (yaw !== undefined && yaw !== null) settings.invertYaw = !!yaw;
      if (pitch !== undefined && pitch !== null) settings.invertPitch = !!pitch;
      saveSettings(); refreshSettingsButtons(); refreshKeyboardInput();
    },
    get vel() { return velVec.toArray(); },
    get flipActive() { return flip.active; },
    get flipsStarted() { return flipsStarted; },
    get flipCd() { return Math.max(0, flip.cd); },
    get flipProgress() { return flip.active ? Math.min(1, flip.t / flip.dur) : 0; },
    get streak() { return streakCount; },
    get nearMissCount() { return nearMissCount; },
    get playerHits() { return playerHitsTaken; },
    get hostileBoltsFired() { return hostileBoltsFired; },
    get cruiserBoltsFired() { return cruiserBoltsFired; },
    get hostileHits() { return hostileHits; },
    get missiles() {
      return missiles.filter(function (m) { return m.active; }).map(function (m) {
        return { pos: m.pos.toArray(), hostile: !!m.hostile, targetId: m.target ? enemies.indexOf(m.target) : -1, life: m.life };
      });
    },
    get rocks() {
      return asteroids.filter(function (a) { return !a.far; }).map(function (a, i) {
        return { idx: i, pos: a.mesh.position.toArray(), radius: a.radius, hp: a.hp, maxHp: a.maxHp, dead: !!a.dead, debris: !!a.debris };
      });
    },
    get rockCount() { return liveRockCount(); },
    get forward() { quatToBasis(shipQuat); return _fwd.clone(); },
    get right() { quatToBasis(shipQuat); return _right.clone(); },
    get upVec() { quatToBasis(shipQuat); return _up.clone(); },
    get camPos() { return camera.position.clone(); },
    get modelUp() { return _v3.set(0, 1, 0).applyQuaternion(shipBuilt.group.quaternion).clone(); },
    get camOffsetLen() { return camOffset.length(); },
    get pausedFrom() { return pausedFrom; },
    TUN: TUN, ST: ST, TOTAL_WAVES: TOTAL_WAVES,
    get overchargeT() { return Math.max(0, overchargeT); },
    get aegisT() { return Math.max(0, aegisT); },
    get salvoArmed() { return salvoArmed; },
    get repairT() { return Math.max(0, repairT); },
    get magnetT() { return Math.max(0, magnetT); },
    get slowerT() { return Math.max(0, slowerT); },
    get indicators() { return indicatorInfo; },
    get cruiser() { if (!cruiser) return { pos: null, hp: 0, maxHp: 0, zones: [], emergence: 0, dead: cruiserDead, shieldHp: 0, shieldMaxHp: 0, phase: 0, exposedZone: null }; return cruiser.alive ? { pos: cruiser.group.position.toArray(), hp: cruiserTotalHp(), maxHp: cruiserMaxHp(), shieldHp: cruiser.shieldHp || 0, shieldMaxHp: cruiser.shieldMaxHp || 0, phase: cruiser.phase || cruiserPhaseNow(), exposedZone: (function () { var cz = currentExposedZone(); return cz ? cz.id : null; })(), dronesAlive: enemies.filter(function (e2) { return e2.active && e2.isDrone; }).length, zones: cruiser.zones.map(function (z) { return { id: z.id, hp: z.hp, maxHp: z.maxHp, kind: z.kind, exposed: zoneExposed(z) }; }), emergence: Math.min(1, emergenceT / 5), dead: cruiserDead } : { pos: null, hp: 0, maxHp: 0, zones: [], emergence: 0, dead: cruiserDead, shieldHp: 0, shieldMaxHp: 0, phase: 0, exposedZone: null }; },
    get cruiserAlive() { return !!(cruiser && cruiser.alive); },
    get cruiserMeshCount() { return cruiser ? cruiser.built.meshCount : 0; },
    restart: restartRace, toTitle: toTitle, togglePause: togglePause,
    startFlip: function () { return startFlip(); },
    setEvadeEnabled: function (on) { evadeEnabled = !!on; return evadeEnabled; },
    // Diagnostic toggle (Round 3): disable auto-level for A/B probes.
    setAutoLevelEnabled: function (on) { autoLevelEnabled = !!on; return autoLevelEnabled; },
    get autoLevelEnabled() { return autoLevelEnabled; },
    get evadeEnabled() { return evadeEnabled; },
    fireHostileMissileAtPlayer: function () {
      var m = getMissile();
      if (!m) return -1;
      quatToBasis(shipQuat);
      m.pos.copy(shipPos).addScaledVector(_fwd, 620).addScaledVector(_right, 180).addScaledVector(_up, 60);
      m.prevPos.copy(m.pos);
      m.vel.copy(shipPos).sub(m.pos).normalize().multiplyScalar(240);
      m.speed = 240; m.target = null; m.hostile = true; m.active = true; m.life = 7; m.smokeT = 0;
      m.group.visible = true; m.group.position.copy(m.pos);
      return 1;
    },
    parkPlayer: function () { velVec.set(0, 0, 0); speed = 0; return 1; },
    jinkEnemy: function (id, side) {
      var e = enemies[id];
      if (!e || !e.active) return -1;
      _v1.copy(e.pos).sub(shipPos).normalize();
      _v2.copy(_v1).cross(_upW);
      if (_v2.lengthSq() < 0.01) _v2.set(1, 0, 0);
      _v2.normalize().multiplyScalar(side || 1);
      e.evadeDir.copy(_v2);
      e.evadeT = Math.max(e.evadeT, 0.6);
      e.vel.addScaledVector(_v2, 70);
      return id;
    },
    jinkStep: function (side) {
      // Hard perpendicular break turn for soak/missile probes (simulated pilot).
      quatToBasis(shipQuat);
      velVec.copy(_right).multiplyScalar((side || 1) * TUN.throttleSpeed * 0.9).addScaledVector(_fwd, TUN.throttleSpeed * 0.35);
      speed = velVec.length();
      return 1;
    },
    setInput: function (o) {
      if (o.pitch !== undefined) input.pitch = o.pitch;
      if (o.yaw !== undefined) input.yaw = o.yaw;
      if (o.boost !== undefined) input.boost = !!o.boost;
      if (o.phaser !== undefined) input.phaser = !!o.phaser;
      if (o.missile !== undefined) input.missile = !!o.missile;
      if (o.throttleHeld !== undefined) throttleHeld = !!o.throttleHeld;
    },
    setThrottle: function (v, dir) {
      throttleSpeed = v;
      if (dir !== undefined) throttleDir = dir;
    },
    setAmmo: function (n) { missileAmmo = n; },
    setShield: function (f) { shieldFrac = f; shieldHitT = 0; },
    setBoost: function (f) { boostFrac = f; if (boostLocked && f * 100 >= TUN.boostUnlockAt) boostLocked = false; },
    armEnemyFire: function (id) { var e4 = enemies[id]; if (e4) { e4.spawnT = 0; e4.fireCd = 0.25; e4.telegraphT = 0; e4.burstLeft = 0; } },
    repinEnemy: function (id, dist, offRight, offUp) {
      var e5 = enemies[id];
      if (!e5) return -1;
      quatToBasis(shipQuat);
      e5.pos.copy(shipPos).addScaledVector(_fwd, dist || 230);
      if (offRight) e5.pos.addScaledVector(_right, offRight);
      if (offUp) e5.pos.addScaledVector(_up, offUp);
      e5.vel.set(0, 0, 0);
      e5.evadeT = 0; e5.evadeDir.set(0, 0, 0); // placement resets motion state (fire state untouched — gauntlet relies on that)
      e5.quat.copy(quatLookAt(e5.pos, shipPos));
      e5.group.position.copy(e5.pos);
      e5.group.quaternion.copy(e5.quat);
      return id;
    },
    setHull: function (f) { hullFrac = f; },
    setState: function (s) { state = s; },
    setScore: function (n) { score = n; },
    skipCountdown: function () { countT = 0.01; },
    teleportAhead: function (dist, upOff, rightOff) {
      quatToBasis(shipQuat);
      shipPos.addScaledVector(_fwd, dist || 300);
      if (upOff) shipPos.addScaledVector(_up, upOff);
      if (rightOff) shipPos.addScaledVector(_right, rightOff);
      camInit = false;
    },
    placeEnemyAhead: function (dist, offRight, offUp) {
      var e = null;
      for (var i = 0; i < enemies.length; i++) if (!enemies[i].active && !enemies[i].dying) { e = enemies[i]; break; }
      if (!e) return -1;
      quatToBasis(shipQuat);
      e.pos.copy(shipPos).addScaledVector(_fwd, dist || 260);
      if (offRight) e.pos.addScaledVector(_right, offRight);
      if (offUp) e.pos.addScaledVector(_up, offUp);
      e.vel.set(0, 0, 0);
      e.quat.copy(quatLookAt(e.pos, shipPos));
      applyArchetype(e, 'fighter', false);
      e.hull = e.maxHull = 75;
      e.active = true; e.dead = false; e.dying = false; e.dieT = 0;
      e.spawnT = 0; e.fireCd = 3.5; e.burstLeft = 0; e.telegraphT = 0; e.evadeT = 0;
      e.group.visible = true;
      e.group.position.copy(e.pos);
      e.group.quaternion.copy(e.quat);
      e.trailL.pts.length = 0; e.trailR.pts.length = 0;
      e.trailL.lastP = null; e.trailR.lastP = null;
      return enemies.indexOf(e);
    },
    placePowerupAhead: function (type, dist, offRight, offUp) {
      var p = null;
      for (var i = 0; i < powerups.length; i++) if (powerups[i].type === type && !powerups[i].active) { p = powerups[i]; break; }
      if (!p) for (var j = 0; j < powerups.length; j++) if (powerups[j].type === type) { p = powerups[j]; break; } // reuse active pack: reposition it
      if (!p) return -1;
      quatToBasis(shipQuat);
      p.pos.copy(shipPos).addScaledVector(_fwd, dist || 120);
      if (offRight) p.pos.addScaledVector(_right, offRight);
      if (offUp) p.pos.addScaledVector(_up, offUp);
      p.group.position.copy(p.pos);
      p.group.visible = true;
      p.active = true; p.taken = false; p.respawnT = 0;
      return powerups.indexOf(p);
    },
    pinEnemyAhead: function (dist, offRight, offUp) {
      var id = this.placeEnemyAhead(dist, offRight, offUp);
      if (id >= 0) { var e2 = enemies[id]; e2.vel.set(0, 0, 0); e2.fireCd = 999; e2.spawnT = 999; }
      return id;
    },
    unpinEnemy: function (id) { var e3 = enemies[id]; if (e3) { e3.fireCd = 2.5; e3.spawnT = 0; } },
    restoreEnemy: function (id) {
      var e6 = enemies[id];
      if (!e6) return -1;
      applyArchetype(e6, 'fighter', false);
      e6.active = true; e6.dead = false; e6.dying = false; e6.dieT = 0;
      e6.hull = e6.maxHull = 75;
      e6.spawnT = 999; e6.fireCd = 999; e6.burstLeft = 0; e6.telegraphT = 0; e6.evadeT = 0;
      e6.group.visible = true;
      e6.trailL.pts.length = 0; e6.trailR.pts.length = 0;
      e6.trailL.lastP = null; e6.trailR.lastP = null;
      return id;
    },
    placeRockAhead: function (dist, offRight, offUp, visR) {
      var R = visR || 9;
      quatToBasis(shipQuat);
      var p = shipPos.clone().addScaledVector(_fwd, dist || 260);
      if (offRight) p.addScaledVector(_right, offRight);
      if (offUp) p.addScaledVector(_up, offUp);
      var rock = RRWorld.makeRock(p, R, new THREE.Vector3(0.1, 0.15, 0.08), new THREE.Vector3(0, 0, 0), false, 0);
      if (!rock) return -1;
      asteroids.push(rock);
      // __RR.rocks / damageRock / repinRockAhead index the NON-FAR filtered
      // list; the placed rock is its last entry (far rocks trail the array).
      return asteroids.filter(function (a) { return !a.far; }).length - 1;
    },
    repinRockAhead: function (idx, dist) {
      var cand = asteroids.filter(function (a) { return !a.far; });
      var a = cand[idx];
      if (!a) return -1;
      quatToBasis(shipQuat);
      a.mesh.position.copy(shipPos).addScaledVector(_fwd, dist || 240);
      a.home = a.mesh.position.clone();
      return idx;
    },
    damageRock: function (idx, dmg) {
      var cand = asteroids.filter(function (a) { return !a.far; });
      var a = cand[idx];
      if (a) damageAsteroid(a, dmg != null ? dmg : 9999, a.mesh.position, false);
      return a ? 1 : -1;
    },
    damage: function (dmg) { damagePlayer(dmg != null ? dmg : 10, shipPos); },
    damageEnemyById: function (id, dmg) {
      var e = enemies[id];
      if (e) damageEnemy(e, dmg != null ? dmg : 999, e.pos);
    },
    skipToWave: function (n) { wave = Math.max(1, Math.min(TOTAL_WAVES, n | 0)); waveSpawned = 0; waveKilled = 0; if (wave >= 3) startCruiserSequence(); return wave; },
    damageCruiser: function (dmg, zoneId) {
      if (!cruiser || !cruiser.alive) return -1;
      var z = null; cruiser.zones.forEach(function (zc) { if (!zoneId || zc.id === zoneId) z = zc; });
      if (z) damageCruiserZone(z, dmg != null ? dmg : 999, cruiser.group.position); else damageCruiser(dmg != null ? dmg : 999, cruiser.group.position);
      return cruiserTotalHp();
    },
    // R4 Part 3 probe helpers: drain the deflector directly (tests the gated
    // sequence without 420 shield HP of headless time), spawn a repair drone.
    debugShieldDown: function () { if (cruiser) { cruiser.shieldHp = 0; return 0; } return -1; },
    debugSpawnDrone: function () { return spawnCruiserDrone() ? 1 : -1; },
    debugSpawnEnemy: function (type, elite) {
      var e = spawnEnemy(type || 'fighter', !!elite, true);
      return e ? enemies.indexOf(e) : -1;
    },
    get bloomAvailable() { return bloomAvailable; },
    get bloomPass() { return bloomPass; },
    collectPowerupAt: function (type) {
      var p = null; for (var i = 0; i < powerups.length; i++) if (powerups[i].type === type) { p = powerups[i]; break; }
      if (!p) return -1;
      p.pos.copy(shipPos); p.group.position.copy(shipPos); p.active = true; p.taken = false; p.group.visible = true; collectPowerup(p);
      return 1;
    },
    setCruiserEmergence: function (f) { emergenceT = Math.max(0, Math.min(1, f)) * 5; if (emergenceT >= 5 && cruiser) { cruiser.group.position.copy(cruiserHome); } return emergenceT; },
    forceDeath: function () { hullFrac = 0.01; shieldFrac = 0; invulnT = 0; damagePlayer(50, shipPos); },
    forceVictory: function () { victory(); },
    showOver: function () {
      document.getElementById('ovTime').textContent = hud.fmtTime(missionTime);
      document.getElementById('ovWave').textContent = 'Wave ' + wave;
      document.getElementById('ovKills').textContent = kills;
      document.getElementById('ovScore').textContent = score.toLocaleString('en-US');
      overShown = true;
      showScreen('over');
    },
    showFinish: function () { victory(); }
  };
  animate();
})();
