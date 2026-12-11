/* World: nebula sky, starfield, the ringed giant, combat arena dressing,
   asteroids. The old cyan checkpoint-ring course was REMOVED in the combat
   transformation — the banded planet scenery remains. Kept exports:
   makeSky/makeStars/makePlanet/makeSun/buildAsteroids. */
window.RRWorld = (function () {
  'use strict';

  var RING_COLOR = 0x5fe8ff;

  function makeSky(scene) {
    var tex = RRTex.nebula();
    var mat = new THREE.MeshBasicMaterial({
      map: tex, side: THREE.BackSide, depthWrite: false, fog: false
    });
    var sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 20), mat);
    sky.renderOrder = -10;
    scene.add(sky);
    return sky;
  }

  function makeStars(scene, glowTex) {
    function layer(count, dist, size, color, opacity) {
      var pos = new Float32Array(count * 3);
      for (var i = 0; i < count; i++) {
        var th = Math.random() * Math.PI * 2;
        var ph = Math.acos(Math.random() * 2 - 1);
        var r = dist * (0.85 + Math.random() * 0.3);
        pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
        pos[i * 3 + 1] = r * Math.cos(ph);
        pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      var mat = new THREE.PointsMaterial({
        size: size, map: glowTex, transparent: true, opacity: opacity,
        color: color, depthWrite: false, sizeAttenuation: false,
        blending: THREE.AdditiveBlending
      });
      var pts = new THREE.Points(geo, mat);
      pts.renderOrder = -9;
      pts.frustumCulled = false;
      scene.add(pts);
      return pts;
    }
    var far = layer(2600, 8200, 1.8, 0xcfe9ff, 0.8);
    var near = layer(900, 7800, 2.6, 0xffffff, 0.9);
    return [far, near];
  }

  // Drive-out heading ≈ (0.65, 0.15, 0.75). Critic R2 measured 33° off-axis =
  // disc half-clipped at the edge. This placement targets ≤22° (fully in frame),
  // radius 680 keeps the ringed giant heroic; clear of the course loop.
  var PLANET_POS = new THREE.Vector3(-1650, 980, 2250);

  function planetGroup(scene) {
    var grp = new THREE.Group();
    grp.position.copy(PLANET_POS);
    grp.rotation.z = -0.28; // diagonal ring plane like the concept vista

    var pTex = RRTex.planet();
    var sphere = new THREE.Mesh(
      new THREE.SphereGeometry(680, 64, 48),
      new THREE.MeshStandardMaterial({
        map: pTex, emissiveMap: pTex, emissive: 0x6b5b43, emissiveIntensity: 0.5,
        roughness: 0.95, metalness: 0.0, fog: false
      })
    );
    grp.add(sphere);

    var ringMat = new THREE.MeshBasicMaterial({
      map: RRTex.planetRing(), transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false
    });
    var rings = new THREE.Mesh(new THREE.RingGeometry(755, 1180, 128, 1), ringMat);
    rings.rotation.x = -Math.PI / 2 + 0.32; // tilted, catching light like the concept
    rings.renderOrder = 1;
    grp.add(rings);

    // Faint outer dust ring
    var ring2Mat = new THREE.MeshBasicMaterial({
      color: 0xbfae90, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false, fog: false
    });
    var rings2 = new THREE.Mesh(new THREE.RingGeometry(1210, 1500, 96, 1), ring2Mat);
    rings2.rotation.copy(rings.rotation);
    rings2.renderOrder = 1;
    grp.add(rings2);

    // Atmosphere rim shell (fresnel-ish additive)
    var atmo = new THREE.Mesh(
      new THREE.SphereGeometry(710, 48, 32),
      new THREE.MeshBasicMaterial({
        color: 0x6fb7d8, transparent: true, opacity: 0.06,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false
      })
    );
    grp.add(atmo);

    scene.add(grp);
    return { group: grp, sphere: sphere, rings: rings };
  }

  /* 12-ring course: closed Catmull-Rom loop. Points hand-tuned so the loop
     wraps near the planet's ring plane; heights vary ±340. startPos/startDir
     are derived from the curve (tangent at u=0). */
  function coursePoints() {
    var raw = [
      [0, 0, -1150], [340, 60, -820], [560, 130, -260], [430, 230, 360],
      [80, 300, 780], [-360, 210, 1080], [-700, 60, 820], [-820, -160, 140],
      [-620, -300, -560], [-240, -330, -980], [120, -220, -1220], [330, -120, -1280]
    ];
    return raw.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); });
  }

  function makeRingMesh(radius, glowTex) {
    var grp = new THREE.Group();
    // Per-ring materials! Sharing one material across all 12 rings meant
    // setRingVisual() recolored every ring at once (the "next" state bled
    // onto the whole course). Each ring owns its core/glow materials now.
    var coreMat = new THREE.MeshBasicMaterial({ color: 0xbdf6ff });
    var core = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.15, 8, 72), coreMat);
    grp.add(core);
    var glowMat = new THREE.MeshBasicMaterial({
      color: RING_COLOR, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    var glow = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.9, 8, 72), glowMat);
    glow.renderOrder = 3;
    grp.add(glow);
    // Segment blocks like the concept's segmented ring (per-ring material too)
    var segMat = new THREE.MeshStandardMaterial({ color: 0xdffaff, metalness: 0.2, roughness: 0.4 });
    var nSeg = 8;
    for (var i = 0; i < nSeg; i++) {
      var a = (i / nSeg) * Math.PI * 2;
      var seg = new THREE.Mesh(new THREE.BoxGeometry(1.7, 4.2, 4.2), segMat);
      seg.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      seg.rotation.z = a;
      grp.add(seg);
    }
    return { group: grp, coreMat: coreMat, glowMat: glowMat, segMat: segMat, core: core };
  }

  function hexPickupGeometry() {
    var s = new THREE.Shape();
    var R = 4.2;
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      var px = Math.cos(a) * R, py = Math.sin(a) * R;
      if (i === 0) s.moveTo(px, py); else s.lineTo(px, py);
    }
    s.closePath();
    var g = new THREE.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 1 });
    g.center();
    return g;
  }

  function makePickup(glowTex) {
    var grp = new THREE.Group();
    var hexMat = new THREE.MeshStandardMaterial({
      color: 0x2aff7a, emissive: 0x0c5a2e, metalness: 0.3, roughness: 0.35
    });
    var hex = new THREE.Mesh(hexPickupGeometry(), hexMat);
    grp.add(hex);
    var coreMat = new THREE.MeshBasicMaterial({ color: 0xd8ffe6 });
    var core = new THREE.Mesh(new THREE.OctahedronGeometry(1.5), coreMat);
    grp.add(core);
    var halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0x4dff8f, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    halo.scale.set(16, 16, 1);
    grp.add(halo);
    // Rotating outer shards
    var shardGrp = new THREE.Group();
    for (var i = 0; i < 3; i++) {
      var shard = new THREE.Mesh(new THREE.TetrahedronGeometry(1.4), hexMat);
      var a = (i / 3) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 5.4, Math.sin(a) * 5.4, 0);
      shardGrp.add(shard);
    }
    grp.add(shardGrp);
    return { group: grp, hex: hex, core: core, halo: halo, shards: shardGrp, taken: false };
  }

  function buildCourse(scene, glowTex) {
    var pts = coursePoints();
    var curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
    var rings = [];
    var i;
    for (i = 0; i < 12; i++) {
      var u = i / 12;
      var pos = curve.getPointAt(u);
      var tan = curve.getTangentAt(u).normalize();
      var radius = 30 + (i % 3) * 3.5; // 30, 33.5, 37 repeating
      var rm = makeRingMesh(radius, glowTex);
      rm.group.position.copy(pos);
      // Orient ring plane perpendicular to travel direction
      var zAxis = tan.clone();
      var xAxis = new THREE.Vector3(0, 1, 0).cross(zAxis).normalize();
      if (xAxis.lengthSq() < 0.01) xAxis.set(1, 0, 0);
      var yAxis = zAxis.clone().cross(xAxis).normalize();
      var m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
      rm.group.quaternion.setFromRotationMatrix(m);
      scene.add(rm.group);
      rings.push({
        mesh: rm, pos: pos, tangent: tan, radius: radius,
        index: i, u: u, cleared: false, wasBehind: false
      });
    }
    // Start pose: at u=0 tangent, backed off so ring 0 is ahead
    var startPos = curve.getPointAt(0);
    var startDir = curve.getTangentAt(0).normalize();
    var shipStart = startPos.clone().addScaledVector(startDir, -140);
    var nextU = 1 / 12;
    var firstLook = curve.getPointAt(nextU);
    return {
      curve: curve, rings: rings,
      startPos: shipStart, startDir: startDir,
      startLook: firstLook
    };
  }

  function buildPickups(scene, course, glowTex) {
    var pickups = [];
    for (var i = 0; i < 12; i++) {
      var u = (i + 0.5) / 12;
      var center = course.curve.getPointAt(u);
      var tan = course.curve.getTangentAt(u).normalize();
      var side = new THREE.Vector3(0, 1, 0).cross(tan).normalize();
      var up = tan.clone().cross(side).normalize();
      var a = (i * 2.4) % (Math.PI * 2);
      var p = center.clone()
        .addScaledVector(side, Math.cos(a) * 16)
        .addScaledVector(up, Math.sin(a) * 16);
      var pk = makePickup(glowTex);
      pk.group.position.copy(p);
      scene.add(pk.group);
      pk.pos = p;
      pk.phase = Math.random() * Math.PI * 2;
      pickups.push(pk);
    }
    return pickups;
  }

  /* Combat arena spawn (fixed, deterministic): open space near the planet
     with a clear spawn corridor ahead of the player. */
  var ARENA_CENTER = new THREE.Vector3(-400, 200, 1200);
  var SPAWN_POS = new THREE.Vector3(0, 0, -1150);

  function buildAsteroids(scene, course, glowTex) {
    // `course` arg ignored in combat build (kept for call-shape compatibility).
    var rockTex = RRTex.rock();
    var rockMat = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.95, metalness: 0.05 });
    var geos = [];
    for (var g = 0; g < 5; g++) geos.push(RRTex.asteroidGeometry(1.7 + g * 3.1));
    var asteroids = [];
    var placed = 0, guard = 0;
    function randVec() {
      var v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (v.lengthSq() < 0.05) v.set(1, 0.3, 0.2);
      return v.normalize();
    }
    while (placed < 150 && guard++ < 4000) {
      var R = 4 + Math.random() * 9;
      var p = new THREE.Vector3(
        ARENA_CENTER.x + (Math.random() * 2 - 1) * 1600,
        ARENA_CENTER.y + (Math.random() * 2 - 1) * 800,
        ARENA_CENTER.z + (Math.random() * 2 - 1) * 1600
      );
      // Keep out of the planet body, the spawn corridor, and the player spawn
      if (p.distanceTo(PLANET_POS) < 1450) continue;
      if (p.distanceTo(SPAWN_POS) < 400) continue;
      var spawnDir = new THREE.Vector3(0.35, 0.12, 0.93).normalize();
      var toP = p.clone().sub(SPAWN_POS);
      if (toP.dot(spawnDir) > 0 && toP.distanceTo(spawnDir.clone().multiplyScalar(toP.dot(spawnDir)).add(SPAWN_POS)) < 220) continue;
      var mesh = new THREE.Mesh(geos[(Math.random() * geos.length) | 0], rockMat);
      mesh.scale.setScalar(R);
      mesh.position.copy(p);
      mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      scene.add(mesh);
      asteroids.push({
        mesh: mesh, radius: R * 1.45,
        spin: new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5),
        drift: randVec().multiplyScalar(0.6 + Math.random() * 1.6)
      });
      placed++;
    }
    // Ambient far field (non-colliding dressing)
    for (var j = 0; j < 60; j++) {
      var far = new THREE.Mesh(geos[(Math.random() * geos.length) | 0], rockMat);
      var fr = 14 + Math.random() * 30;
      far.scale.setScalar(fr);
      far.position.set((Math.random() - 0.5) * 3600, (Math.random() - 0.5) * 1800 + 200, (Math.random() - 0.5) * 3600 - 600);
      far.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      if (far.position.distanceTo(PLANET_POS) < 900) continue;
      scene.add(far);
      asteroids.push({
        mesh: far, radius: fr * 1.05, far: true,
        spin: new THREE.Vector3((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12),
        drift: randVec().multiplyScalar(0.3)
      });
    }
    return asteroids;
  }

  function makeSun(scene, glowTex) {
    var grp = new THREE.Group();
    var dir = new THREE.Vector3(0.42, 0.5, 0.76).normalize(); // ahead-left-up of spawn heading (+Z), matches game.js sunDir
    grp.position.copy(dir.clone().multiplyScalar(7200));
    var core = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xfff3d0, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    core.scale.set(520, 520, 1);
    grp.add(core);
    var halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffcf8a, transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    halo.scale.set(1400, 1400, 1);
    grp.add(halo);
    core.renderOrder = -8; halo.renderOrder = -8;
    scene.add(grp);
    return grp;
  }

  return {
    makeSky: makeSky,
    makeStars: makeStars,
    makePlanet: planetGroup,
    PLANET_POS: PLANET_POS,
    ARENA_CENTER: ARENA_CENTER,
    SPAWN_POS: SPAWN_POS,
    buildAsteroids: buildAsteroids,
    makeSun: makeSun
  };
})();
