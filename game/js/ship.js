/* The fighter: lathe fuselage + twin nacelles, glowing engines, ribbon trails,
   and a pooled particle explosion. All procedural — no model files.
   Ship-local frame: nose = -Z (forward), engines exhaust toward +Z, up = +Y.
   The returned group is scaled x2.2 by the builder; game adds it to the scene
   directly (quaternion == world orientation). */
window.RRShip = (function () {
  'use strict';

  function makeTrail() {
    var MAX = 26;
    // Crossed ribbons: 2 verts/point for horizontal, 2 for vertical (stored in
    // the point record as u/v). The horizontal ribbon alone foreshortens to
    // nothing from directly behind — the vertical cross keeps the plume visible.
    var positions = new Float32Array(MAX * 4 * 3);
    var colors = new Float32Array(MAX * 4 * 3);
    var idx = [];
    for (var i = 0; i < MAX - 1; i++) {
      var a = i * 4, b = i * 4 + 1, c = i * 4 + 2, d = i * 4 + 3; // horizontal strip
      idx.push(a, b, c, b, d, c);
      var a2 = i * 4 + 2, b2 = i * 4 + 3;
      // vertical strip reuses verts 2/3 as its base pair and next point's 2/3
      var c2 = (i + 1) * 4 + 2, d2 = (i + 1) * 4 + 3;
      idx.push(a2, c2, b2, b2, c2, d2);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    var mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    // lastP: last emitted world anchor (distance-based emission beats frame-based
    // so trail length is speed-independent and never floods past the camera).
    return { mesh: mesh, geo: geo, MAX: MAX, positions: positions, colors: colors, pts: [], lastP: null };
  }

  // Emit a new ribbon point only once the nozzle has travelled EMIT_DIST.
  // Width tapers 0.5 -> 0.06 world units over ~70 units — a short core plume
  // behind each engine, matching the concept art (jets, not searchlights).
  // tintRGB: optional [r,g,b] 0..1 trail colour ratios (enemy = orange-red).
  var EMIT_DIST = 1.1;
  // rightVec/upVec: ship right/up at emission. camPos (optional): fade points
  // closer than 20u to the camera so the plume never floods the lens.
  function updateTrail(tr, headPos, rightVec, upVec, thrust, dt, camPos, tintRGB) {
    var need = !tr.lastP || tr.lastP.distanceTo(headPos) >= EMIT_DIST;
    if (need) {
      tr.pts.unshift({ p: headPos.clone(), r: rightVec.clone(), u: upVec ? upVec.clone() : rightVec.clone(), a: 0, th: thrust });
      if (tr.pts.length > tr.MAX) tr.pts.pop();
      tr.lastP = headPos.clone();
    }
    for (var i = 0; i < tr.pts.length; i++) tr.pts[i].a += dt;
    // Prune aged points from the tail
    while (tr.pts.length && tr.pts[tr.pts.length - 1].a > 0.50) tr.pts.pop();
    var pos = tr.positions, col = tr.colors;
    for (var j = 0; j < tr.MAX; j++) {
      var o = j * 12;
      if (j >= tr.pts.length) {
        // Collapse unused verts onto the newest point (colour 0): zero-filled
        // verts at world origin drew long streaks from ship to (0,0,0) while
        // the trail was still filling (title screen / after teleports).
        var hp = tr.pts.length ? tr.pts[0].p : headPos;
        for (var vtx = 0; vtx < 4; vtx++) {
          var vo = o + vtx * 3;
          pos[vo] = hp.x; pos[vo + 1] = hp.y; pos[vo + 2] = hp.z;
          col[vo] = col[vo + 1] = col[vo + 2] = 0;
        }
        continue;
      }
      var pt = tr.pts[j];
      var frac = tr.pts.length > 1 ? j / (tr.pts.length - 1) : 0;
      var w = 0.50 * (1 - frac * 0.88) * (0.45 + pt.th * 0.55);
      var fade = Math.max(0, 1 - pt.a / 0.50);
      if (camPos) {
        var dc = pt.p.distanceTo(camPos);
        if (dc < 10) fade *= Math.max(0, (dc - 4) / 6); // 0 at 4u, full at 10u (cam sits ~19u back)
      }
      // Squared falloff with a hard zero at the tail: no solid beam / tip artifact.
      var b = Math.pow(1 - frac, 2) * (0.05 + pt.th * 0.40) * fade;
      // verts: 0/1 = horizontal (±right), 2/3 = vertical (±up)
      pos[o] = pt.p.x + pt.r.x * w; pos[o + 1] = pt.p.y + pt.r.y * w; pos[o + 2] = pt.p.z + pt.r.z * w;
      pos[o + 3] = pt.p.x - pt.r.x * w; pos[o + 4] = pt.p.y - pt.r.y * w; pos[o + 5] = pt.p.z - pt.r.z * w;
      pos[o + 6] = pt.p.x + pt.u.x * w; pos[o + 7] = pt.p.y + pt.u.y * w; pos[o + 8] = pt.p.z + pt.u.z * w;
      pos[o + 9] = pt.p.x - pt.u.x * w; pos[o + 10] = pt.p.y - pt.u.y * w; pos[o + 11] = pt.p.z - pt.u.z * w;
      var cr, cg, cb;
      if (tintRGB) { cr = tintRGB[0] * b * 1.35; cg = tintRGB[1] * b * 1.35; cb = tintRGB[2] * b * 1.35; }
      else { cr = 0.30 * b; cg = 0.72 * b; cb = 1.0 * b; }
      col[o] = cr; col[o + 1] = cg; col[o + 2] = cb;
      col[o + 3] = cr; col[o + 4] = cg; col[o + 5] = cb;
      col[o + 6] = cr; col[o + 7] = cg; col[o + 8] = cb;
      col[o + 9] = cr; col[o + 10] = cg; col[o + 11] = cb;
    }
    tr.geo.attributes.position.needsUpdate = true;
    tr.geo.attributes.color.needsUpdate = true;
  }

  function makeExplosion(glowTex) {
    var MAXP = 420;
    var positions = new Float32Array(MAXP * 3);
    var colors = new Float32Array(MAXP * 3);
    var base = new Float32Array(MAXP * 3);
    var vel = new Float32Array(MAXP * 3);
    var life = new Float32Array(MAXP);
    var maxLife = new Float32Array(MAXP);
    var i;
    for (i = 0; i < MAXP; i++) positions[i * 3 + 1] = -99999;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    var mat = new THREE.PointsMaterial({
      size: 3.2, map: glowTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, vertexColors: true, sizeAttenuation: true
    });
    var points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 8;
    var light = new THREE.PointLight(0xffb36b, 0, 700, 1.1);
    var group = new THREE.Group();
    group.add(points); group.add(light);

    function reset() {
      for (var i2 = 0; i2 < MAXP; i2++) {
        life[i2] = 0;
        positions[i2 * 3 + 1] = -99999;
        colors[i2 * 3] = colors[i2 * 3 + 1] = colors[i2 * 3 + 2] = 0;
      }
      light.intensity = 0;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
    function spawn(center) {
      for (var i3 = 0; i3 < MAXP; i3++) {
        var th = Math.random() * Math.PI * 2;
        var ph = Math.acos(Math.random() * 2 - 1);
        var sp = 10 + Math.pow(Math.random(), 1.4) * 55;
        vel[i3 * 3] = Math.sin(ph) * Math.cos(th) * sp;
        vel[i3 * 3 + 1] = Math.cos(ph) * sp;
        vel[i3 * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
        positions[i3 * 3] = center.x + vel[i3 * 3] * 0.04;
        positions[i3 * 3 + 1] = center.y + vel[i3 * 3 + 1] * 0.04;
        positions[i3 * 3 + 2] = center.z + vel[i3 * 3 + 2] * 0.04;
        var t = Math.random();
        base[i3 * 3] = 1.0;
        base[i3 * 3 + 1] = 0.42 + t * 0.45;
        base[i3 * 3 + 2] = 0.10 + t * 0.38;
        maxLife[i3] = 0.7 + Math.random() * 1.4;
        life[i3] = maxLife[i3];
        colors[i3 * 3] = base[i3 * 3];
        colors[i3 * 3 + 1] = base[i3 * 3 + 1];
        colors[i3 * 3 + 2] = base[i3 * 3 + 2];
      }
      light.position.copy(center);
      light.intensity = 1.8;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
    function update(dt) {
      var drag = Math.max(0, 1 - 1.3 * dt);
      for (var i4 = 0; i4 < MAXP; i4++) {
        if (life[i4] <= 0) continue;
        life[i4] -= dt;
        var o = i4 * 3;
        if (life[i4] <= 0) {
          positions[o + 1] = -99999;
          colors[o] = colors[o + 1] = colors[o + 2] = 0;
          continue;
        }
        vel[o] *= drag; vel[o + 1] *= drag; vel[o + 2] *= drag;
        positions[o] += vel[o] * dt;
        positions[o + 1] += vel[o + 1] * dt;
        positions[o + 2] += vel[o + 2] * dt;
        var f = life[i4] / maxLife[i4];
        var b = f * (0.6 + 0.4 * f) * 0.55;
        colors[o] = base[o] * b;
        colors[o + 1] = base[o + 1] * b;
        colors[o + 2] = base[o + 2] * b;
      }
      light.intensity *= Math.exp(-5.5 * dt);
      if (light.intensity < 0.02) light.intensity = 0;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
    reset();
    return { group: group, spawn: spawn, update: update, reset: reset };
  }

  function wingGeom(points, thick) {
    // points: [[x,z],...] top-view polygon, counter-clockwise when viewed from above (+Y)
    var shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (var i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();
    var geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); // shape XY -> XZ plane, extrusion becomes -Y..0
    geo.translate(0, thick, 0);
    return geo;
  }

  function build(glowTex, opts) {
    // SAME builder/model for player and enemies. opts.hostile only swaps the
    // paint/material palette (dark rust-red hull tint, red canopy, orange
    // engines) so hostiles read instantly as hostile at combat range.
    opts = opts || {};
    var hostile = !!opts.hostile;
    var hullMat = new THREE.MeshStandardMaterial({
      map: hostile ? RRTex.hullHostile() : RRTex.hull(), roughnessMap: RRTex.hullRough(),
      bumpMap: hostile ? null : RRTex.hullBump(), bumpScale: 0.03,
      metalness: hostile ? 0.55 : 0.72, roughness: hostile ? 0.42 : 0.36,
      color: hostile ? 0xffffff : 0xffffff, emissive: 0x000000
    });
    var darkMat = new THREE.MeshStandardMaterial({ color: hostile ? 0x33222a : 0x232a33, metalness: 0.7, roughness: 0.5, emissive: 0x000000 });
    var metalMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, metalness: 0.9, roughness: 0.3 });
    var canopyMat = new THREE.MeshPhysicalMaterial({
      color: hostile ? 0xe85a3a : 0x59c8e8, metalness: 0.1, roughness: 0.08,
      transparent: true, opacity: 0.85, emissive: hostile ? 0x3d0d05 : 0x0a2e40
    });
    var redMat = new THREE.MeshStandardMaterial({ color: hostile ? 0xd8341e : 0xc03424, metalness: 0.4, roughness: 0.5, emissive: hostile ? 0x260500 : 0x000000 });
    // Wings: dedicated weathered plate texture (R4) — the hull texture's
    // orange bands UV-smeared across the extruded faces (the "salmon wing"
    // bug), so wings carry their own seam/scratch map instead.
    var wingMat = new THREE.MeshStandardMaterial({
      map: hostile ? null : RRTex.wing(), bumpMap: hostile ? null : RRTex.hullBump(), bumpScale: 0.02,
      color: hostile ? 0x8a6a5e : 0xe8edf0, metalness: hostile ? 0.5 : 0.66, roughness: hostile ? 0.45 : 0.38, emissive: 0x000000
    });

    var ship = new THREE.Group();

    // --- Fuselage: lathe profile, nose toward -Z (slimmed for art pass) ---
    var profile = [
      [0.001, -3.55], [0.13, -3.15], [0.24, -2.55], [0.33, -1.85], [0.38, -1.10],
      [0.40, -0.30], [0.40, 0.60], [0.36, 1.50], [0.29, 2.30], [0.21, 2.95], [0.17, 3.30]
    ];
    var pts = profile.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var fusGeo = new THREE.LatheGeometry(pts, 24);
    fusGeo.rotateX(Math.PI / 2); // lathe +Y axis -> -Z: profile start (nose) points -Z. Verified via screenshots.
    var fus = new THREE.Mesh(fusGeo, hullMat);
    fus.scale.set(1.5, 0.78, 1);
    fus.position.set(0, 0.05, 0.2);
    ship.add(fus);

    // --- Canopy: squashed sphere with a teardrop stretch ---
    var canopy = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), canopyMat);
    canopy.scale.set(0.78, 0.5, 2.1);
    canopy.position.set(0, 0.34, -1.35);
    ship.add(canopy);

    // Spine hump behind canopy
    var spine = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 1.9), darkMat);
    spine.position.set(0, 0.30, 0.35);
    ship.add(spine);

    // --- Twin engine nacelles (the signature rear view) ---
    var engineGlowMat = new THREE.MeshBasicMaterial({ color: hostile ? 0xe86a18 : 0x18b8e8 });
    var engineGlowMat2 = new THREE.MeshBasicMaterial({ color: hostile ? 0xffb36b : 0x7fdcff, transparent: true, opacity: 0.85 });
    var flameMat = new THREE.MeshBasicMaterial({
      color: hostile ? 0xff9a4a : 0x8fe8ff, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    var nacelles = [];

    [-1, 1].forEach(function (side) {
      var grp = new THREE.Group();
      grp.position.set(side * 0.98, -0.08, 0.55);

      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.52, 3.1, 18), hullMat);
      body.rotation.x = Math.PI / 2;
      grp.add(body);

      // Structured nozzle (art pass): metal lip, dark recessed throat,
      // inner glow ring, bright core. RingGeometry/CircleGeometry lie in XY
      // facing +Z (toward camera) — no Y-flip needed.
      var lip = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.095, 10, 28), metalMat);
      lip.position.z = 1.55;
      grp.add(lip);
      var throat = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.42, 28),
        new THREE.MeshStandardMaterial({ color: 0x11151a, metalness: 0.6, roughness: 0.7 }));
      throat.position.z = 1.54;
      grp.add(throat);
      var glowRing = new THREE.Mesh(new THREE.RingGeometry(0.235, 0.33, 28), engineGlowMat2);
      glowRing.position.z = 1.56;
      grp.add(glowRing);
      // glowing engine core (bright disc + halo sprite), facing the camera (+Z)
      var disc = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), engineGlowMat);
      disc.position.z = 1.57;
      grp.add(disc);
      var disc2 = new THREE.Mesh(new THREE.CircleGeometry(0.085, 20),
        new THREE.MeshBasicMaterial({ color: hostile ? 0xffe2b8 : 0xcfeeff }));
      disc2.position.z = 1.59;
      grp.add(disc2);

      var halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: hostile ? 0xff8a3a : 0x66d9ff, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      halo.scale.set(1.9, 1.9, 1);
      halo.position.set(0, 0, 1.85);
      grp.add(halo);

      // Nozzle ribs: 8 fins around the rear lip for silhouette detail
      for (var rib = 0; rib < 8; rib++) {
        var ra = (rib / 8) * Math.PI * 2;
        var ribMesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.18), darkMat);
        ribMesh.position.set(Math.cos(ra) * 0.46, Math.sin(ra) * 0.46, 1.5);
        ribMesh.rotation.z = ra + Math.PI / 2;
        grp.add(ribMesh);
      }

      // exhaust flame cone (additive, scaled by thrust at runtime) — R4:
      // volumetric GLSL plume (2 crossed feathered cones, FBM turbulence,
      // white-hot core -> cyan mid -> dissolving tail) replaces the solid cone.
      var flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.6, 18, 1, true), flameMat);
      flame.rotation.x = Math.PI / 2; // cone tip toward +Z? cone apex +Y -> rotateX(+90): +Y -> +Z... apex goes backward, base at nozzle. Good.
      flame.position.z = 2.35;
      flame.renderOrder = 6;
      flame.visible = false; // superseded by plume below; kept for setThrust scale compat
      grp.add(flame);
      var plumeGroup = new THREE.Group();
      plumeGroup.position.z = 1.62;
      grp.add(plumeGroup);
      var plumeMats = [];
      for (var pli = 0; pli < 2; pli++) {
        var pgeo = new THREE.CylinderGeometry(0.10, 0.42, 3.4, 14, 6, true); // narrow nozzle -> wide tail
        pgeo.translate(0, -1.7, 0); // origin at nozzle, extends -Y (top/radiusTop end at origin)
        pgeo.rotateX(-Math.PI / 2); // -Y -> +Z: exhaust trails BACKWARD from nozzle
        var pmat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 }, uThrust: { value: 0.4 },
            uHot: { value: new THREE.Color(hostile ? 0xffd9a8 : 0xeafcff) },
            uMid: { value: new THREE.Color(hostile ? 0xff7a2a : 0x2fb9ff) },
            uTail: { value: new THREE.Color(hostile ? 0x8a2a08 : 0x0a4a8a) },
            uSeed: { value: side * 3.7 + pli * 5.1 }
          },
          vertexShader: [
            'varying vec2 vUv; varying vec3 vN; varying vec3 vV;',
            'void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }'
          ].join('\n'),
          fragmentShader: [
            'uniform float uTime; uniform float uThrust; uniform vec3 uHot; uniform vec3 uMid; uniform vec3 uTail; uniform float uSeed;',
            'varying vec2 vUv; varying vec3 vN; varying vec3 vV;',
            RRTex.glslNoise,
            'void main(){',
            '  float axial = 1.0 - vUv.y; // cylinder uv.y=1 at the nozzle (top) .. 0 at tail',
            '  float ang = vUv.x * 6.2831;',
            '  float turb = fbm(vec3(cos(ang) * 1.6, sin(ang) * 1.6, axial * 3.2 - uTime * 5.5 + uSeed));',
            '  float turb2 = snoise(vec3(cos(ang) * 3.2, sin(ang) * 3.2, axial * 6.0 - uTime * 9.0 + uSeed * 2.0));',
            '  vec3 V = normalize(vV); float fres = abs(dot(normalize(vN), V));',
            '  float radial = pow(fres, 1.6); // soft silhouette dissolve (no hard edge)',
            '  float longitudinal = smoothstep(0.0, 0.10, axial) * (1.0 - smoothstep(0.45, 1.0, axial));',
            '  float body = 0.55 + turb * 0.55 + turb2 * 0.30;',
            '  float a = clamp(body * radial, 0.0, 1.0) * longitudinal * (0.25 + uThrust * 0.85);',
            '  vec3 col = mix(uHot, uMid, smoothstep(0.0, 0.35, axial));',
            '  col = mix(col, uTail, smoothstep(0.35, 0.95, axial));',
            '  col *= (1.6 - axial * 0.9) * (0.55 + uThrust * 1.15);',
            '  gl_FragColor = vec4(col, a);',
            '}'
          ].join('\n'),
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
        });
        var pm = new THREE.Mesh(pgeo, pmat);
        pm.rotation.z = pli * Math.PI / 2; // crossed layers for volume from all angles
        pm.renderOrder = 6;
        plumeGroup.add(pm);
        plumeMats.push(pmat);
      }
      // Exhaust spark emitter: fast embers trailing from the nozzle (pooled).
      var SPN = 60;
      var spPos = new Float32Array(SPN * 3), spCol = new Float32Array(SPN * 3);
      var spVel = new Float32Array(SPN * 3), spLife = new Float32Array(SPN), spSeed = new Float32Array(SPN);
      for (var spi = 0; spi < SPN; spi++) { spPos[spi * 3 + 1] = -9999; spLife[spi] = 0; spSeed[spi] = Math.random(); }
      var spGeo = new THREE.BufferGeometry();
      spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3).setUsage(THREE.DynamicDrawUsage));
      spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3).setUsage(THREE.DynamicDrawUsage));
      var spMat = new THREE.PointsMaterial({ size: 0.55, map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, sizeAttenuation: true });
      var sparksPts = new THREE.Points(spGeo, spMat);
      sparksPts.frustumCulled = false; sparksPts.renderOrder = 7;
      plumeGroup.add(sparksPts);
      var sparkState = { pos: spPos, col: spCol, vel: spVel, life: spLife, seed: spSeed, geo: spGeo, mat: spMat, cursor: 0, t: 0 };

      // pylon strut connecting nacelle to fuselage
      var strut = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 1.1), darkMat);
      strut.position.set(-side * 0.55, 0.08, -0.2);
      grp.add(strut);

      // Intake wedge on the outer flank (box + dark mouth plate)
      var intake = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 1.5), hullMat);
      intake.position.set(side * 0.52, 0.02, -0.55);
      grp.add(intake);
      var mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.4),
        new THREE.MeshStandardMaterial({ color: 0x0c0f13, roughness: 0.9 }));
      mouth.position.set(side * 0.52, 0.02, -1.31);
      mouth.rotation.y = Math.PI;
      grp.add(mouth);

      // Greebles: dorsal box, side tanks, pipe — silhouette detail at distance
      var gBox = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.9), darkMat);
      gBox.position.set(0, 0.5, -0.3);
      grp.add(gBox);
      var tank = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 10), metalMat);
      tank.rotation.x = Math.PI / 2;
      tank.position.set(-side * 0.5, -0.18, 0.5);
      grp.add(tank);
      var pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), metalMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(side * 0.3, 0.42, 0.4);
      grp.add(pipe);

      ship.add(grp);
      nacelles.push({ group: grp, halo: halo, flame: flame, disc: disc, disc2: disc2, side: side, plumeGroup: plumeGroup, plumeMats: plumeMats, sparkState: sparkState });
    });

    // --- Wings: swept GULL-WING (R4: upward-angled tips), red tips ---
    [-1, 1].forEach(function (side) {
      var pts = [
        [side * 0.55, -1.15], [side * 2.30, 0.30], [side * 2.48, 0.85],
        [side * 1.4, 1.15], [side * 0.55, 0.95]
      ];
      // Ensure CCW in XZ (shape uses x,y where y will map to -Z after rotateX(+90)).
      var wingPivot = new THREE.Group();
      wingPivot.position.set(side * 0.55, -0.10, 0.45);
      wingPivot.rotation.z = side * 0.20; // gull-wing cant: tips rise ~11.5deg
      ship.add(wingPivot);
      var wing = new THREE.Mesh(wingGeom(pts, 0.16), wingMat);
      wing.position.set(-side * 0.55, 0, 0);
      wingPivot.add(wing);
      // Wingtip upturn finlet (crisp red-accented tip plate angled up)
      var finlet = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.9), wingMat);
      finlet.position.set(side * 1.72, 0.14, 0.25);
      finlet.rotation.z = side * 0.55;
      wingPivot.add(finlet);
      // Red tip cap (moves with the canted wing)
      var tipPts = [
        [side * 2.02, 0.52], [side * 2.30, 0.30], [side * 2.48, 0.85], [side * 1.4, 1.15], [side * 1.95, 1.08]
      ];
      var tip = new THREE.Mesh(wingGeom(tipPts, 0.175), redMat);
      tip.position.set(-side * 0.55, 0, 0);
      wingPivot.add(tip);
      // Wingtip light emitter (small cyan dot + halo)
      var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8),
        new THREE.MeshBasicMaterial({ color: side > 0 ? 0xff5a4a : 0x52ff9a }));
      lamp.position.set(side * 2.18, -0.03, 1.35);
      ship.add(lamp);
    });

    // --- Lower fins (ventral, splayed like concept) ---
    [-1, 1].forEach(function (side) {
      var fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 1.45), darkMat);
      fin.position.set(side * 0.78, -0.68, 1.7);
      fin.rotation.z = side * 0.5;
      fin.rotation.x = 0.22;
      ship.add(fin);
      var finTip = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.3, 1.2), redMat);
      finTip.position.set(side * 1.05, -1.12, 1.82);
      finTip.rotation.z = side * 0.5;
      finTip.rotation.x = 0.22;
      ship.add(finTip);
    });

    // --- Tail fins (upper, canted) ---
    [-1, 1].forEach(function (side) {
      var fin = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.70, 1.0), hullMat);
      fin.position.set(side * 0.42, 0.5, 2.5);
      fin.rotation.z = -side * 0.35;
      ship.add(fin);
    });

    // --- Spine greebles: avionics boxes + antennae (rear-visible detail) ---
    var avBox = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.8), darkMat);
    avBox.position.set(0, 0.34, 1.35);
    ship.add(avBox);
    var avBox2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.55), metalMat);
    avBox2.position.set(0.1, 0.4, 2.15);
    ship.add(avBox2);
    [-0.18, 0.18].forEach(function (ax) {
      var ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.7, 6), metalMat);
      ant.position.set(ax, 0.62, 2.3);
      ant.rotation.x = 0.35;
      ship.add(ant);
    });

    // Canopy frame struts + reflection streak (Round 3 C1)
    [-0.16, 0.16].forEach(function (sx2) {
      var strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 1.15), darkMat);
      strut.position.set(sx2, 0.52, -1.3); ship.add(strut);
    });
    var streak = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    streak.position.set(0.1, 0.56, -1.55); streak.rotation.x = -0.5; streak.rotation.y = 0.3; ship.add(streak);
    // Wingtip running-light bloom sprites (Round 3 C1)
    [-1, 1].forEach(function (sd) {
      var bl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: sd > 0 ? 0xff6a5a : 0x52ffa0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      bl.scale.set(0.9, 0.9, 1); bl.position.set(sd * 2.18, -0.03, 1.35); ship.add(bl);
    });
    // Engine nozzle interior glow veins (thin emissive rings deeper in throat)
    nacelles.forEach(function (n) {
      var vein = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 6, 20),
        new THREE.MeshBasicMaterial({ color: hostile ? 0xff8a3a : 0x66d9ff }));
      vein.position.z = 1.38; n.group.add(vein);
    });

    // --- Nose spike + pitot ---
    var spike = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.02, 1.1, 8), metalMat);
    spike.rotation.x = -Math.PI / 2;
    spike.position.set(0, 0.02, -3.85);
    ship.add(spike);

    // --- Engine glow point light (lights nearby hull/planet rim) ---
    var engLight = new THREE.PointLight(hostile ? 0xff8a3a : 0x66ccff, 1.1, 22, 1.4);
    engLight.position.set(0, -0.05, 2.4);
    ship.add(engLight);

    // --- Nav lights sprites (tiny halos at wingtips) ---
    [new THREE.Vector3(-2.18, -0.03, 1.35), new THREE.Vector3(2.18, -0.03, 1.35)].forEach(function (p, k) {
      var s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: k === 0 ? 0x52ff9a : 0xff5a4a, transparent: true, opacity: 0.8,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      s.scale.set(0.55, 0.55, 1);
      s.position.copy(p);
      ship.add(s);
    });

    ship.scale.setScalar(2.2);
    // Hostile wing-light stripes (extra red emissive boxes on the tips) make
    // hostiles distinguishable from far below the paint-tint read distance.
    if (hostile) {
      var stripeMat = new THREE.MeshBasicMaterial({ color: 0xff2a18 });
      [-1, 1].forEach(function (side) {
        var st = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.22), stripeMat);
        st.position.set(side * 2.30, 0.02, 0.62);
        ship.add(st);
      });
    }
    return {
      group: ship,
      nacelles: nacelles,
      engLight: engLight,
      flameMat: flameMat,
      mats: { hullMat: hullMat, darkMat: darkMat, metalMat: metalMat, canopyMat: canopyMat, redMat: redMat, wingMat: wingMat },
      setThrust: function (thrust, t) {
        // thrust 0..1. Flame flickers with time so the exhaust feels alive.
        var fs = 0.42 + thrust * 0.95;
        var dtS = Math.min(0.05, Math.max(0, t - (this._lastT || t)));
        this._lastT = t;
        nacelles.forEach(function (n, i) {
          var fl = 1 + 0.14 * Math.sin(t * 23 + i * 2.4) + 0.07 * Math.sin(t * 41 + i);
          n.flame.scale.set((0.8 + thrust * 0.35) * (2 - fl) * 0.85, (0.8 + thrust * 0.35) * (2 - fl) * 0.85, fs * fl);
          n.halo.material.opacity = 0.16 + thrust * 0.18 + 0.03 * Math.sin(t * 19 + i * 1.7);
          var hs = 0.70 + thrust * 0.30;
          n.halo.scale.set(hs, hs, 1);
          // R4 volumetric plume: length/brightness follow thrust; FBM scrolls.
          n.plumeMats.forEach(function (pm) { pm.uniforms.uTime.value = t; pm.uniforms.uThrust.value = thrust; });
          var plen = 0.55 + thrust * 1.15;
          n.plumeGroup.scale.set(0.8 + thrust * 0.45, 0.8 + thrust * 0.45, plen * fl);
          // Spark embers: spawn rate + speed scale with thrust (pooled Points).
          var ss = n.sparkState;
          ss.acc = (ss.acc || 0) + dtS * (10 + thrust * 46);
          var spawnN = Math.min(6, Math.floor(ss.acc));
          ss.acc -= spawnN;
          for (var sn = 0; sn < spawnN; sn++) {
            var si = ss.cursor; ss.cursor = (ss.cursor + 1) % 60;
            var so = si * 3;
            var sa2 = Math.random() * Math.PI * 2, sr = Math.random() * 0.14;
            ss.pos[so] = Math.cos(sa2) * sr; ss.pos[so + 1] = Math.sin(sa2) * sr; ss.pos[so + 2] = 0.3;
            var spd = (1.6 + thrust * 4.2) * (0.6 + Math.random() * 0.8);
            ss.vel[so] = Math.cos(sa2) * spd * 0.35; ss.vel[so + 1] = Math.sin(sa2) * spd * 0.35; ss.vel[so + 2] = spd;
            ss.life[si] = 0.25 + Math.random() * 0.5;
            var warm = Math.random() > 0.5;
            ss.col[so] = warm ? 1.0 : 0.55; ss.col[so + 1] = warm ? 0.62 : 0.85; ss.col[so + 2] = warm ? 0.22 : 1.0;
          }
          var dragF = Math.max(0, 1 - 0.8 * dtS);
          for (var sj = 0; sj < 60; sj++) {
            if (ss.life[sj] <= 0) continue;
            ss.life[sj] -= dtS;
            var jo = sj * 3;
            if (ss.life[sj] <= 0) { ss.pos[jo + 1] = -9999; ss.col[jo] = ss.col[jo + 1] = ss.col[jo + 2] = 0; continue; }
            ss.vel[jo] *= dragF; ss.vel[jo + 1] *= dragF; ss.vel[jo + 2] *= dragF;
            ss.pos[jo] += ss.vel[jo] * dtS; ss.pos[jo + 1] += ss.vel[jo + 1] * dtS; ss.pos[jo + 2] += ss.vel[jo + 2] * dtS;
            var lf = Math.max(0, Math.min(1, ss.life[sj] / 0.6));
            var bb = lf * (0.4 + thrust * 0.8);
            // keep hue, scale brightness by life
            ss.col[jo] *= (0.92 + 0.08 * lf); ss.col[jo + 1] *= (0.92 + 0.08 * lf); ss.col[jo + 2] *= (0.92 + 0.08 * lf);
            void bb;
          }
          ss.geo.attributes.position.needsUpdate = true;
          ss.geo.attributes.color.needsUpdate = true;
        });
        engLight.intensity = 0.8 + thrust * 1.5;
      }
    };
  }

  // Nacelle nozzle anchor in ship-local units (pre-scale). Group at
  // (±0.98, -0.08, 0.55); disc at local z=1.56 => ship-local z = 2.11.
  var NOZZLE = { x: 0.98, y: -0.08, z: 2.11 };
  var SHIP_SCALE = 2.2;

  return {
    build: build,
    makeTrail: makeTrail,
    updateTrail: updateTrail,
    makeExplosion: makeExplosion,
    NOZZLE: NOZZLE,
    SHIP_SCALE: SHIP_SCALE
  };
})();
