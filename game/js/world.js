/* World: nebula sky, starfield, the ringed giant, combat arena dressing,
   asteroids. The old cyan checkpoint-ring course was REMOVED in the combat
   transformation — the banded planet scenery remains. Kept exports:
   makeSky/makeStars/makePlanet/makeSun/buildAsteroids. */
window.RRWorld = (function () {
  'use strict';

  /* R4 Part 2: GLSL FBM nebula sky — deep teal/cyan dust + warm amber/gold
     clouds radiating from the sun dir (top-left key light), sun corona in-shader.
     The canvas nebula texture remains the fallback if the shader fails. */
  var NEBULA_FRAG = [
    'uniform float uTime;',
    'uniform vec3 uSunDir;',
    'varying vec3 vDir;',
    RRTex.glslNoise,
    'void main(){',
    '  vec3 d = normalize(vDir);',
    '  float n1 = fbm(d * 2.1 + vec3(0.0, 0.0, uTime * 0.004));',
    '  float n2 = fbm(d * 4.3 - vec3(0.0, uTime * 0.006, 1.7));',
    '  float n3 = snoise(d * 9.0 + vec3(3.1, 1.2, 0.0));',
    '  float dust = clamp(0.52 + n1 * 0.85 + n2 * 0.35, 0.0, 1.0);',
    '  float sunAmt = pow(max(dot(d, uSunDir), 0.0), 2.4);',
    '  vec3 deep = vec3(0.004, 0.018, 0.036);',
    '  vec3 teal = vec3(0.02, 0.20, 0.23);',
    '  vec3 cyan = vec3(0.04, 0.30, 0.34);',
    '  vec3 amber = vec3(0.42, 0.22, 0.08);',
    '  vec3 gold = vec3(0.55, 0.38, 0.16);',
    '  vec3 col = deep + teal * dust * dust * 0.9 + cyan * pow(dust, 3.0) * 0.5;',
    '  float warm = clamp(sunAmt * 1.5 + n2 * 0.22 * sunAmt + 0.10 * pow(max(d.y, 0.0), 2.0) * sunAmt, 0.0, 1.0);',
    '  col = mix(col, amber * (0.30 + dust * 0.85), warm * 0.65);',
    '  col += gold * pow(max(dot(d, uSunDir), 0.0), 18.0) * 0.45;',
    '  col += vec3(1.0, 0.88, 0.66) * pow(max(dot(d, uSunDir), 0.0), 90.0) * 1.1;',
    '  col += vec3(0.65, 0.85, 1.0) * smoothstep(0.55, 0.95, n3) * 0.05; // cold pockets',
    '  col *= 0.92 + 0.08 * n3;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');
  var NEBULA_VERT = 'varying vec3 vDir; void main(){ vDir = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; }';

  function makeSky(scene) {
    var tex = RRTex.nebula();
    var mat;
    try {
      mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.42, 0.5, 0.76).normalize() } },
        vertexShader: NEBULA_VERT, fragmentShader: NEBULA_FRAG,
        side: THREE.BackSide, depthWrite: false, fog: false
      });
    } catch (e) {
      mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, fog: false });
    }
    var sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 20), mat);
    sky.renderOrder = -10;
    sky.userData.shaderMat = mat;
    scene.add(sky);
    // Near dust-wisps (Round 3 C2): a nearer, slowly-rotating transparent
    // shell with its own nebula puffs gives parallax depth against the far
    // sky. Same texture family, lower opacity, depthWrite off.
    var nearMat = new THREE.MeshBasicMaterial({
      map: RRTex.nebulaNear(), transparent: true, opacity: 0.16,
      side: THREE.BackSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending
    });
    var nearSky = new THREE.Mesh(new THREE.SphereGeometry(7000, 24, 16), nearMat);
    nearSky.renderOrder = -9;
    scene.add(nearSky);
    return { sky: sky, nearSky: nearSky };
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
    var warm = layer(420, 8000, 2.2, 0xffd9a0, 0.75); // R4: warm-amber tinted stars
    return [far, near, warm];
  }

  // Distant banded ringed planet scenery (kept from the racer; the cyan
  // checkpoint-ring course itself was removed). Placed ahead-right of the
  // spawn heading so it frames the combat arena without blocking it.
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

  /* Combat arena spawn (fixed, deterministic): open space near the planet
     with a clear spawn corridor ahead of the player. */
  var ARENA_CENTER = new THREE.Vector3(-400, 200, 1200);
  var SPAWN_POS = new THREE.Vector3(0, 0, -1150);

  // Module-level rock resources so game.js can spawn break-apart debris rocks
  // with the same geometries/material (set by buildAsteroids).
  var _rockGeos = null, _rockMat = null, _rockScene = null;
  function makeRock(pos, visualRadius, spinVec, driftVec, isDebris, lifeSec) {
    if (!_rockScene) return null;
    var mesh = new THREE.Mesh(_rockGeos[(Math.random() * _rockGeos.length) | 0], _rockMat);
    mesh.scale.setScalar(visualRadius);
    mesh.position.copy(pos);
    mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    _rockScene.add(mesh);
    var hp = Math.max(3, Math.round(visualRadius * 1.6));
    return {
      mesh: mesh, radius: visualRadius * 1.45,
      spin: spinVec ? spinVec.clone() : new THREE.Vector3(),
      drift: driftVec ? driftVec.clone() : new THREE.Vector3(),
      hp: hp, maxHp: hp, dead: false, debris: !!isDebris,
      life: lifeSec || 0, age: 0, home: pos.clone()
    };
  }

  function buildAsteroids(scene, glowTex) {
    var rockTex = RRTex.rock();
    var rockMat = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.95, metalness: 0.05 });
    var geos = [];
    for (var g = 0; g < 6; g++) geos.push(RRTex.asteroidGeometry(g === 5 ? 13.7 : 1.7 + g * 3.1)); // last = shard
    _rockGeos = geos; _rockMat = rockMat; _rockScene = scene;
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
      var hp0 = Math.max(3, Math.round(R * 1.6));
      asteroids.push({
        mesh: mesh, radius: R * 1.45,
        spin: new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5),
        drift: randVec().multiplyScalar(0.6 + Math.random() * 1.6),
        hp: hp0, maxHp: hp0, dead: false, debris: false, life: 0, age: 0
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
    // Lens-ghost sprites along sun axis (Round 3 C2)
    for (var gi = 0; gi < 3; gi++) {
      var ghost = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: gi === 1 ? 0x8fd8ff : 0xffcf8a, transparent: true, opacity: 0.10,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      ghost.scale.set(160 + gi * 90, 160 + gi * 90, 1);
      ghost.position.set(-1400 - gi * 1300, -500 - gi * 300, -1800);
      ghost.renderOrder = -8;
      grp.add(ghost);
    }
    // Distant secondary moon for parallax depth (Round 3 C2)
    var moon = new THREE.Mesh(new THREE.SphereGeometry(150, 24, 16),
      new THREE.MeshStandardMaterial({ map: RRTex.planet(), emissiveMap: null, color: 0x8fa8bc, roughness: 0.9, fog: false }));
    moon.position.set(-4200, 1500, 5200);
    scene.add(moon);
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
    makeSun: makeSun,
    makeRock: makeRock
  };
})();
