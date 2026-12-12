/* Wave-3 wormhole + battlecruiser (Round 3 D1). Procedural, r128-safe.
   Cruiser local frame: bow = -Z, up = +Y, starboard = +X. ~260u long. */
window.RRcruiser = (function () {
  'use strict';
  function box(parent, mat, w, h, d, x, y, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); parent.add(m); return m;
  }
  function build(glowTex) {
    var armor = new THREE.MeshStandardMaterial({
      map: RRTex.cruiser(), emissiveMap: RRTex.cruiserEmissive(), emissive: 0xffffff, emissiveIntensity: 0.85,
      metalness: 0.62, roughness: 0.46
    });
    var dark = new THREE.MeshStandardMaterial({ color: 0x4a5158, metalness: 0.7, roughness: 0.5 }); // Round 3 D-visual: lighter so broadside greebles read (was silhouette-black)
    var darker = new THREE.MeshStandardMaterial({ color: 0x33383e, metalness: 0.65, roughness: 0.58 });
    var gold = new THREE.MeshStandardMaterial({ color: 0xc9973a, metalness: 0.85, roughness: 0.32, emissive: 0x2a1c05 });
    var bayMat = new THREE.MeshBasicMaterial({ color: 0xff9a3a });
    var bayDeep = new THREE.MeshBasicMaterial({ color: 0xffd27d });
    var keelMat = new THREE.MeshStandardMaterial({ color: 0x454b52, metalness: 0.6, roughness: 0.5 });
    var g = new THREE.Group();
    var count = 0;
    function B(mat, w, h, d, x, y, z) { count++; return box(g, mat, w, h, d, x, y, z); }
    B(armor, 95, 34, 150, 0, 0, -20);
    B(armor, 105, 28, 70, 0, 2, -118);
    B(gold, 106, 4, 72, 0, 15, -118);
    B(gold, 106, 3, 72, 0, -12, -118);
    B(armor, 80, 40, 60, 0, 0, 78);
    B(dark, 105, 10, 150, 0, -20, -20);
    B(keelMat, 60, 12, 180, 0, -26, -10);
    B(armor, 70, 18, 80, 0, 26, -40);
    B(dark, 52, 14, 56, -8, 40, -48);
    B(gold, 54, 3, 58, -8, 47, -48);
    B(armor, 44, 22, 44, 14, 28, 55);
    B(darker, 30, 10, 30, 14, 44, 55);
    B(gold, 31, 2.5, 31, 14, 49, 55);
    [-1, 1].forEach(function (s) {
      var tur = new THREE.Group(); tur.position.set(s * 26, 10, -150); g.add(tur); count++;
      var base = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 8, 10), dark); base.rotation.x = Math.PI / 2; tur.add(base);
      for (var b = 0; b < 3; b++) { var bar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 26, 6), darker); bar.rotation.x = Math.PI / 2; bar.position.set((b - 1) * 4, 2, -14); tur.add(bar); count++; }
      var tip = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), bayDeep); tip.position.set(0, 2, -27); tur.add(tip);
    });
    var engGlows = [];
    [-32, -11, 11, 32].forEach(function (ex) {
      B(darker, 16, 16, 10, ex, 0, 110);
      var glow = new THREE.Mesh(new THREE.CircleGeometry(5.5, 16), new THREE.MeshBasicMaterial({ color: 0xbfeaff }));
      glow.position.set(ex, 0, 115.5); g.add(glow); count++; engGlows.push(glow);
      var halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x7fd4ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(26, 26, 1); halo.position.set(ex, 0, 118); g.add(halo); count++; engGlows.push(halo);
      var ring = new THREE.Mesh(new THREE.TorusGeometry(7.5, 1.2, 8, 20), gold); ring.position.set(ex, 0, 114); g.add(ring); count++;
    });
    var bays = [];
    [-1, 1].forEach(function (s) {
      [-70, -10, 50].forEach(function (bz) {
        // Round 3 D-visual: bays now proud of the hull face (x=±53) with a dark
        // frame ring + interior strips so they read as lit hangars, not decals.
        var bay = new THREE.Group(); bay.position.set(s * 53, 2, bz); bay.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(bay);
        var frame = new THREE.Mesh(new THREE.PlaneGeometry(44, 24), darker); frame.position.z = -0.4; bay.add(frame); count++;
        var mouth = new THREE.Mesh(new THREE.PlaneGeometry(38, 18), bayMat); bay.add(mouth); count++;
        var inner = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), bayDeep); inner.position.z = 0.6; bay.add(inner); count++;
        for (var p = 0; p < 3; p++) { var pil = new THREE.Mesh(new THREE.BoxGeometry(2.2, 18, 1.2), dark); pil.position.set(-12 + p * 12, 0, 1); bay.add(pil); count++; }
        // interior light strips (verticals) sell depth inside the bay mouth
        for (var q = 0; q < 2; q++) { var ls = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 12), bayDeep); ls.position.set(q === 0 ? -13 : 13, 0, 0.9); bay.add(ls); count++; }
        var sill = new THREE.Mesh(new THREE.BoxGeometry(40, 2.4, 1.4), gold); sill.position.set(0, -10, 1); bay.add(sill); count++;
        var lintel = new THREE.Mesh(new THREE.BoxGeometry(40, 2.4, 1.4), gold); lintel.position.set(0, 10, 1); bay.add(lintel); count++;
        bays.push(bay);
      });
    });
    [-1, 1].forEach(function (s) {
      for (var r2 = 0; r2 < 4; r2++) B(darker, 3, 16, 26, s * 50, 14, -90 + r2 * 40);
      B(gold, 4, 3, 170, s * 50, 22, -20);
    });
    for (var r3 = 0; r3 < 5; r3++) B(darker, 46, 3, 8, 0, 36, -80 + r3 * 34);
    var i;
    for (i = 0; i < 10; i++) {
      var side = i % 2 ? 1 : -1;
      var tank = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 8), i % 3 ? dark : gold);
      tank.rotation.x = Math.PI / 2; tank.position.set(side * (30 + (i % 4) * 4), 20 + (i % 3) * 4, -90 + i * 13); g.add(tank); count++;
    }
    for (i = 0; i < 5; i++) {
      var ant = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.7, 14 + (i % 3) * 5, 5), darker);
      ant.position.set(-30 + i * 7, 52, -60 + (i % 4) * 40); g.add(ant); count++;
      var tip2 = new THREE.Mesh(new THREE.SphereGeometry(1, 6, 5), bayDeep); tip2.position.set(-30 + i * 7, 60 + (i % 3) * 5, -60 + (i % 4) * 40); g.add(tip2); count++;
    }
    [-20, 0, 20].forEach(function (dx) {
      var dome = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 8), keelMat); dome.position.set(dx, 20, -120); dome.scale.y = 0.55; g.add(dome); count++;
    });
    B(gold, 3, 18, 60, 0, -8, -140);
    [-1, 1].forEach(function (s) { B(dark, 30, 3, 44, s * 52, -16, 95); });
    [-1, 1].forEach(function (s) {
      var strip = new THREE.Mesh(new THREE.PlaneGeometry(150, 4), bayDeep);
      strip.position.set(s * 53.5, 12, -20); strip.rotation.y = s * Math.PI / 2; g.add(strip); count++;
    });
    // R4 Part 3 gated zones (order enforced in game.js): shield generators
    // first (drops the deflector), then weapons, then hangars, then engines,
    // then the exposed core. Legacy R3 ids (bow/hangarL/hangarR/engines) are
    // kept and re-pointed: bow = weapon batteries, engines = propulsion.
    var zones = [
      { id: 'genL', local: new THREE.Vector3(-38, 26, -46), radius: 34, hp: 150, maxHp: 150, kind: 'shieldgen' },
      { id: 'genR', local: new THREE.Vector3(38, 26, -46), radius: 34, hp: 150, maxHp: 150, kind: 'shieldgen' },
      { id: 'bow', local: new THREE.Vector3(0, 8, -125), radius: 58, hp: 260, maxHp: 260, kind: 'weapons' },
      { id: 'hangarL', local: new THREE.Vector3(-52, 2, -10), radius: 62, hp: 240, maxHp: 240, kind: 'hangar' },
      { id: 'hangarR', local: new THREE.Vector3(52, 2, -10), radius: 62, hp: 240, maxHp: 240, kind: 'hangar' },
      { id: 'engines', local: new THREE.Vector3(0, 0, 95), radius: 55, hp: 220, maxHp: 220, kind: 'engines' },
      { id: 'core', local: new THREE.Vector3(0, 0, 10), radius: 40, hp: 400, maxHp: 400, kind: 'core' }
    ];
    // Zone marker sprites (pulsing gold = exposed weak point, dim cyan = locked).
    var zoneMarkers = {};
    zones.forEach(function (z) {
      var gold2 = z.kind === 'core' || z.kind === 'shieldgen';
      var sm = new THREE.SpriteMaterial({
        map: glowTex, color: gold2 ? 0xffd27d : 0x7df9ff, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      var sp = new THREE.Sprite(sm);
      sp.position.copy(z.local);
      sp.scale.set(z.kind === 'core' ? 90 : 60, z.kind === 'core' ? 90 : 60, 1);
      sp.renderOrder = 8;
      g.add(sp); count++;
      zoneMarkers[z.id] = sp;
    });
    // Deflector shield shell (transparent fresnel-ish sphere, scaled to hull).
    // R4 audit: a flat-opacity sphere read as a solid disc from broadside.
    // Fresnel shader: alpha only near the rim (dot(view, normal) -> 0),
    // centre transparent, so the hull shows through and only the shield
    // EDGE reads. r128-safe ShaderMaterial, no new allocations per frame.
    var shieldShell = new THREE.Mesh(new THREE.SphereGeometry(145, 32, 22),
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0.10 } },
        vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform float uOpacity; varying vec3 vN; varying vec3 vV; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float rim = pow(1.0 - f, 2.4); gl_FragColor = vec4(vec3(0.56, 0.85, 1.0), rim * uOpacity * 2.6); }',
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
      }));
    shieldShell.scale.set(0.85, 0.5, 1.55);
    shieldShell.position.set(0, 2, -10);
    shieldShell.renderOrder = 7;
    g.add(shieldShell); count++;
    return { group: g, zones: zones, bays: bays, engGlows: engGlows, zoneMarkers: zoneMarkers, shieldShell: shieldShell, mats: { armor: armor, gold: gold, dark: dark }, meshCount: count };
  }
  function buildWormhole(glowTex) {
    var g = new THREE.Group();
    var rings = [];
    var core = new THREE.Mesh(new THREE.CircleGeometry(120, 40),
      new THREE.MeshBasicMaterial({ color: 0x1438a8, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    g.add(core);
    var coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x2a5fd8, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false }));
    coreGlow.scale.set(240, 240, 1); coreGlow.material.opacity = 0.16; g.add(coreGlow);
    var lt = RRTex.lightning();
    var boltPlane = new THREE.Mesh(new THREE.PlaneGeometry(330, 330),
      new THREE.MeshBasicMaterial({ map: lt, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    boltPlane.position.z = 2; g.add(boltPlane); rings.push(boltPlane);
    var ringDefs = [
      { r: 128, tube: 1.8, col: 0x8fd8ff, op: 0.42, dir: 1 },
      { r: 142, tube: 1.1, col: 0x3a8bff, op: 0.34, dir: -1 },
      { r: 158, tube: 1.4, col: 0xbfeaff, op: 0.28, dir: 1 },
      { r: 178, tube: 1.1, col: 0x2a6fe8, op: 0.24, dir: -1 },
      { r: 202, tube: 0.8, col: 0x5ab0ff, op: 0.20, dir: 1 }
    ];
    ringDefs.forEach(function (d, idx) {
      var ring = new THREE.Mesh(new THREE.TorusGeometry(d.r, d.tube, 8, 72),
        new THREE.MeshBasicMaterial({ color: d.col, transparent: true, opacity: d.op, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.position.z = 1 + idx * 1.2; ring.userData.dir = d.dir; g.add(ring); rings.push(ring);
    });
    var rim = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x6fc4ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    rim.scale.set(300, 300, 1); rim.material.opacity = 0.12; g.add(rim);
    return { group: g, rings: rings, core: core, coreGlow: coreGlow, boltPlane: boltPlane };
  }
  return { build: build, buildWormhole: buildWormhole };
})();
