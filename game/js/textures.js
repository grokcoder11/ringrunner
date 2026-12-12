/* Procedural canvas textures — every visual asset is generated at runtime. */
(function () {
  'use strict';

  function cnv(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function tex(c, srgb) {
    var t = new THREE.CanvasTexture(c);
    if (srgb && THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
    return t;
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  /* Seeded RNG for reproducible sky generation (R4 audit fix). When a seed
     is active, Math.random is swapped to it only inside nebulaTexture. */

  /* Soft radial glow — tinted per-sprite/material. The fake-bloom workhorse. */
  function glowTexture(size) {
    size = size || 128;
    var c = cnv(size, size), x = c.getContext('2d');
    var g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, size, size);
    return tex(c, false);
  }

  /* Banded gas-giant surface (Saturn/Jupiter hybrid, tan + blue-grey like the concept). */
  function planetTexture() {
    var W = 1024, H = 512, c = cnv(W, H), x = c.getContext('2d');
    var stops = [
      [0.00, '#576575'], [0.05, '#7e8fa3'], [0.11, '#a9b6bd'], [0.17, '#c9b596'],
      [0.25, '#e9ddc1'], [0.33, '#b3946f'], [0.41, '#86664a'], [0.48, '#dcc9a2'],
      [0.55, '#f0e4cb'], [0.62, '#bda27e'], [0.69, '#93775a'], [0.75, '#cfc0a4'],
      [0.81, '#a3b0b8'], [0.89, '#7c8a97'], [1.00, '#576575']
    ];
    var g = x.createLinearGradient(0, 0, 0, H);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);

    // Horizontal turbulence streaks
    var i, sx, sy, w, h;
    for (i = 0; i < 950; i++) {
      sy = Math.random() * H; w = rnd(50, 320); h = rnd(1, 3.4); sx = Math.random() * W;
      var light = Math.random() > 0.5;
      x.fillStyle = light
        ? 'rgba(255,244,220,' + rnd(0.03, 0.12).toFixed(3) + ')'
        : 'rgba(38,24,14,' + rnd(0.03, 0.12).toFixed(3) + ')';
      x.save(); x.translate(sx, sy); x.rotate(rnd(-0.012, 0.012));
      x.fillRect(-w / 2, -h / 2, w, h); x.restore();
    }
    // Storm ovals
    for (i = 0; i < 8; i++) {
      sx = Math.random() * W; sy = H * rnd(0.24, 0.74); var r = rnd(14, 52);
      var rg = x.createRadialGradient(sx, sy, 2, sx, sy, r);
      rg.addColorStop(0, 'rgba(246,234,210,0.5)');
      rg.addColorStop(0.6, 'rgba(214,178,132,0.26)');
      rg.addColorStop(1, 'rgba(214,178,132,0)');
      x.fillStyle = rg;
      x.beginPath(); x.ellipse(sx, sy, r * 1.8, r, 0, 0, Math.PI * 2); x.fill();
    }
    // Polar darkening
    var pg = x.createLinearGradient(0, 0, 0, H);
    pg.addColorStop(0, 'rgba(8,12,18,0.55)');
    pg.addColorStop(0.14, 'rgba(8,12,18,0)');
    pg.addColorStop(0.86, 'rgba(8,12,18,0)');
    pg.addColorStop(1, 'rgba(8,12,18,0.55)');
    x.fillStyle = pg; x.fillRect(0, 0, W, H);
    // Grain
    for (i = 0; i < 2400; i++) {
      x.fillStyle = 'rgba(' + (Math.random() > 0.5 ? '255,240,210' : '28,18,10') + ',' + rnd(0, 0.07).toFixed(3) + ')';
      x.fillRect(Math.random() * W, Math.random() * H, 1.6, 1.6);
    }
    var t = tex(c, true);
    t.anisotropy = 4;
    return t;
  }

  /* Concentric ring bands drawn on a square canvas (RingGeometry UVs are planar). */
  function planetRingTexture() {
    var S = 1024, c = cnv(S, S), x = c.getContext('2d');
    var shades = ['#d8c6a4', '#b49b78', '#efe3cb', '#9b8465', '#c9b28a', '#8f7a5e', '#e2d2b2'];
    var r = 326; // inner edge fraction for RingGeometry(755,1180): 755/1180*512 ≈ 328
    while (r < 508) {
      var bw = rnd(2.5, 15);
      if (Math.random() < 0.16) { r += rnd(3, 11); continue; } // Cassini-style gap
      x.globalAlpha = rnd(0.35, 0.97);
      x.strokeStyle = shades[(Math.random() * shades.length) | 0];
      x.lineWidth = bw;
      x.beginPath(); x.arc(S / 2, S / 2, r + bw / 2, 0, Math.PI * 2); x.stroke();
      r += bw + rnd(0, 2.5);
    }
    x.globalAlpha = 1;
    // Fine speckle along the bands
    for (var i = 0; i < 2600; i++) {
      var a = Math.random() * Math.PI * 2, rr = rnd(328, 508);
      x.fillStyle = 'rgba(240,226,196,' + rnd(0.05, 0.3).toFixed(3) + ')';
      x.fillRect(S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr, 1.6, 1.6);
    }
    var t = tex(c, true);
    t.anisotropy = 4;
    return t;
  }

  /* Nebula sky dome — equirect canvas, BackSide sphere. Amber upper-left, teal right. */
  /* R4 audit fix: the canvas nebula is now generated from a FIXED seed so
     the far sky and the near dust shell share the SAME cloud field (the
     previous independent Math.random draws double-exposed two uncorrelated
     fields -> blotchy camouflage). Callers may pass a seed to bake variants. */
  var _seedState = 987654321;
  function srand(seed) { _seedState = seed >>> 0 || 1; }
  function srandom() {
    _seedState = (_seedState * 1664525 + 1013904223) >>> 0;
    return _seedState / 4294967296;
  }
  function nebulaTexture(seed) {
    var _save = _seedState;
    if (seed != null) srand(seed);
    var W = 2048, H = 1024, c = cnv(W, H), x = c.getContext('2d');
    var base = x.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, '#060a14'); base.addColorStop(0.5, '#081423'); base.addColorStop(1, '#04060e');
    x.fillStyle = base; x.fillRect(0, 0, W, H);

    function cloud(cx, cy, r, color, alpha) {
      var g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, color.replace('A', String(alpha)));
      g.addColorStop(0.55, color.replace('A', String(alpha * 0.45)));
      g.addColorStop(1, color.replace('A', '0'));
      x.fillStyle = g;
      x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    }
    var i;
    // Amber nebula, upper-left region of the sky (Round 3 C2: toned down so
    // the spawn vista reads teal-dominant like the refs, not flat orange).
    for (i = 0; i < 46; i++) {
      cloud(W * 0.16 + rnd(-260, 260), H * 0.16 + rnd(-150, 190), rnd(70, 300),
        'rgba(255,150,70,A)', rnd(0.03, 0.13));
    }
    for (i = 0; i < 16; i++) {
      cloud(W * 0.16 + rnd(-160, 200), H * 0.16 + rnd(-90, 120), rnd(40, 140),
        'rgba(255,214,150,A)', rnd(0.05, 0.16));
    }
    // Teal nebula, right / lower region
    for (i = 0; i < 52; i++) {
      cloud(W * 0.78 + rnd(-380, 380), H * 0.55 + rnd(-260, 300), rnd(80, 340),
        'rgba(30,190,190,A)', rnd(0.04, 0.2));
    }
    for (i = 0; i < 20; i++) {
      cloud(W * 0.62 + rnd(-300, 300), H * 0.72 + rnd(-200, 200), rnd(50, 180),
        'rgba(90,220,240,A)', rnd(0.05, 0.18));
    }
    // Wrapping puffs so the seam at u=0/1 has no hard edge. Partners SHARE
    // radius/alpha/offset so tones match across the wrap (independent rnd
    // left a visible brightness step at the seam).
    for (i = 0; i < 22; i++) {
      var cy2 = rnd(60, H - 60), col = srandom() > 0.5 ? 'rgba(40,180,190,A)' : 'rgba(255,160,80,A)';
      var pairR = rnd(60, 200), pairA = rnd(0.05, 0.16), pairOff = rnd(0, 90);
      cloud(-20 + pairOff, cy2, pairR, col, pairA);
      cloud(W + 20 - pairOff, cy2, pairR, col, pairA);
    }
    // Dark dust lanes (subtractive feel via near-black translucent blobs)
    for (i = 0; i < 26; i++) {
      cloud(srandom() * W, srandom() * H, rnd(90, 280), 'rgba(2,4,8,A)', rnd(0.12, 0.3));
    }
    // Bright star cores baked into the sky (plus 3D points layer on top).
    // Keep sky stars subtle — the 3D points layer carries the sparkle.
    for (i = 0; i < 900; i++) {
      var sx = srandom() * W, sy = srandom() * H, sr = rnd(0.4, 1.4);
      x.fillStyle = 'rgba(220,238,255,' + rnd(0.2, 0.65).toFixed(2) + ')';
      x.beginPath(); x.arc(sx, sy, sr, 0, Math.PI * 2); x.fill();
      // (Cross arms deleted: at sky distance they read as plus-signs. The 3D
      // points layer + glow sprites carry the sparkle now.)
    }
    // Seam post-pass: blend left/right edges so the equirect wrap is invisible.
    var blend = 90;
    var leftData = x.getImageData(0, 0, blend, H);
    var rightData = x.getImageData(W - blend, 0, blend, H);
    var ld = leftData.data, rd = rightData.data;
    for (var yy = 0; yy < H; yy++) {
      for (var xx = 0; xx < blend; xx++) {
        var f = xx / blend; // 0 at edge -> 1 inward
        var li = ((yy * blend) + xx) * 4;
        var ri = ((yy * blend) + xx) * 4;
        for (var ch = 0; ch < 3; ch++) {
          var lv = ld[li + ch], rv = rd[ri + ch];
          var mid = (lv + rv) * 0.5;
          ld[li + ch] = Math.round(mid + (lv - mid) * f);
          rd[ri + ch] = Math.round(mid + (rv - mid) * f);
        }
      }
    }
    x.putImageData(leftData, 0, 0);
    x.putImageData(rightData, W - blend, 0);
    var t = tex(c, true);
    _seedState = _save + 7919;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  /* Near dust-wisp layer (Round 3 C2): sparse teal/amber puffs on a fully
     transparent canvas, used on the nearer additive sky shell for parallax. */
  function nebulaNearTexture() {
    var W = 1024, H = 512, c = cnv(W, H), x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    function puff(cx, cy, r, color, alpha) {
      var g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, color.replace('A', String(alpha)));
      g.addColorStop(0.55, color.replace('A', String(alpha * 0.4)));
      g.addColorStop(1, color.replace('A', '0'));
      x.fillStyle = g;
      x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    }
    var i;
    for (i = 0; i < 46; i++) {
      var teal = Math.random() > 0.3;
      puff(Math.random() * W, Math.random() * H, rnd(30, 150),
        teal ? 'rgba(40,190,205,A)' : 'rgba(255,170,90,A)', rnd(0.05, 0.2));
    }
    // Seam partners (shared radius/alpha) like the far sky.
    for (i = 0; i < 10; i++) {
      var cy2 = rnd(40, H - 40), pr = rnd(40, 120), pa = rnd(0.06, 0.16), po = rnd(0, 60);
      var cc = Math.random() > 0.4 ? 'rgba(50,195,210,A)' : 'rgba(255,170,90,A)';
      puff(-10 + po, cy2, pr, cc, pa); puff(W + 10 - po, cy2, pr, cc, pa);
    }
    var t = tex(c, true);
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  /* Icosahedron vertex-noise displacement — deterministic per-vertex noise. */
  function asteroidGeometry(seed) {
    var geo = new THREE.IcosahedronGeometry(1, 1);
    var pos = geo.attributes.position;
    var v = new THREE.Vector3();
    function n3(p) {
      return Math.sin(p.x * 5.1 + seed) * 0.35 +
        Math.sin(p.y * 6.7 + seed * 1.7) * 0.3 +
        Math.sin(p.z * 4.3 + seed * 2.9) * 0.35 +
        Math.sin((p.x + p.y) * 9.1 + seed * 0.6) * 0.18 +
        Math.cos((p.y - p.z) * 7.3 + seed) * 0.16;
    }
    var shard = seed > 12; // elongated shard variant (Round 3 C3 variety)
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      var n = v.clone().normalize();
      var d = 1 + n3(n) * 0.42;
      v.multiplyScalar(d);
      if (shard) pos.setXYZ(i, v.x * 1.85, v.y * 0.55, v.z * 0.8);
      else pos.setXYZ(i, v.x, v.y * 0.82, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function rockTexture() {
    var W = 512, H = 256, c = cnv(W, H), x = c.getContext('2d');
    x.fillStyle = '#6f6259'; x.fillRect(0, 0, W, H);
    var i;
    for (i = 0; i < 2600; i++) {
      var shades = ['#57493f', '#857768', '#94826d', '#463a33'];
      x.fillStyle = shades[(Math.random() * 4) | 0];
      x.globalAlpha = rnd(0.15, 0.6);
      var rx = Math.random() * W, ry = Math.random() * H, rr = rnd(2, 16);
      x.beginPath(); x.ellipse(rx, ry, rr, rr * rnd(0.4, 0.9), Math.random() * 3, 0, Math.PI * 2); x.fill();
    }
    x.globalAlpha = 1;
    x.strokeStyle = 'rgba(22,16,12,0.55)'; x.lineWidth = 1.4;
    for (i = 0; i < 40; i++) {
      var px = Math.random() * W, py = Math.random() * H;
      x.beginPath(); x.moveTo(px, py);
      for (var s = 0; s < 5; s++) { px += rnd(-26, 26); py += rnd(-14, 14); x.lineTo(px, py); }
      x.stroke();
    }
    for (i = 0; i < 26; i++) {
      var cx = Math.random() * W, cy = Math.random() * H, cr = rnd(5, 20);
      x.fillStyle = 'rgba(30,24,19,0.45)';
      x.beginPath(); x.arc(cx, cy, cr, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(190,170,145,0.5)'; x.lineWidth = 2;
      x.beginPath(); x.arc(cx - 1, cy - 1, cr, Math.PI * 0.9, Math.PI * 1.9); x.stroke();
    }
    return tex(c, true);
  }

  /* Fighter hull (R4 Part 2): 1024 procedural weathering set — etched panel
     seams, plating variation, micro-scratches, rivet lines. map/bump/rough
     all generated together in hullSet(); hullTexture() stays as the color leg
     for back-compat. */
  function hullTexture() {
    var W = 1024, H = 1024, c = cnv(W, H), x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#8d9399'); g.addColorStop(0.28, '#c3c9cd');
    g.addColorStop(0.5, '#aab1b6'); g.addColorStop(0.72, '#c9ced1'); g.addColorStop(1, '#878e94');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    var i, px, py;
    // Plating variation: large soft tonal tiles so armor reads as fitted plates.
    for (i = 0; i < 90; i++) {
      px = Math.random() * W; py = Math.random() * H;
      var tw = rnd(70, 220), th = rnd(50, 160);
      var tone = Math.random() > 0.5 ? '255,255,255' : '38,48,58';
      x.fillStyle = 'rgba(' + tone + ',' + rnd(0.03, 0.11).toFixed(3) + ')';
      x.fillRect(px, py, tw, th);
    }
    // Etched panel seams (double-stroke: dark groove + faint top highlight).
    x.strokeStyle = 'rgba(14,20,28,0.9)'; x.lineWidth = 3;
    for (i = 1; i < 16; i++) {
      x.beginPath(); x.moveTo(0, (H / 16) * i); x.lineTo(W, (H / 16) * i); x.stroke();
      x.beginPath(); x.moveTo((W / 16) * i, 0); x.lineTo((W / 16) * i, H); x.stroke();
    }
    x.strokeStyle = 'rgba(235,242,248,0.20)'; x.lineWidth = 1;
    for (i = 1; i < 16; i++) {
      x.beginPath(); x.moveTo(0, (H / 16) * i + 2); x.lineTo(W, (H / 16) * i + 2); x.stroke();
      x.beginPath(); x.moveTo((W / 16) * i + 2, 0); x.lineTo((W / 16) * i + 2, H); x.stroke();
    }
    // Rivet lines along the seams.
    x.fillStyle = 'rgba(24,30,38,0.85)';
    for (i = 1; i < 16; i++) {
      for (var rj = 0; rj < 42; rj++) {
        var rr = (rj + 0.5) * (W / 42);
        x.beginPath(); x.arc(rr, (H / 16) * i - 5, 1.6, 0, Math.PI * 2); x.fill();
        x.beginPath(); x.arc((W / 16) * i - 5, rr, 1.6, 0, Math.PI * 2); x.fill();
      }
    }
    x.fillStyle = 'rgba(40,46,54,0.5)';
    for (i = 0; i < 1400; i++) x.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    // Micro-scratches + scuffs (weathering).
    for (i = 0; i < 260; i++) {
      px = Math.random() * W; py = Math.random() * H;
      var sl = rnd(6, 46), sa = Math.random() * Math.PI;
      x.strokeStyle = Math.random() > 0.45 ? 'rgba(232,240,246,' + rnd(0.10, 0.30).toFixed(2) + ')' : 'rgba(30,34,40,' + rnd(0.12, 0.30).toFixed(2) + ')';
      x.lineWidth = rnd(0.7, 1.6);
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(sa) * sl, py + Math.sin(sa) * sl); x.stroke();
    }
    for (i = 0; i < 90; i++) {
      x.fillStyle = 'rgba(52,48,44,' + rnd(0.05, 0.2).toFixed(2) + ')';
      x.fillRect(Math.random() * W, Math.random() * H, rnd(14, 90), rnd(2, 7));
    }
    // (Orange accent bands removed in the R2 art pass — they smeared salmon
    // across the extruded wings. Accent color now lives on tip caps/fins.)
    x.fillStyle = '#15181c';
    x.fillRect(W * 0.30, H * 0.40, W * 0.14, H * 0.20);
    x.fillRect(W * 0.56, H * 0.40, W * 0.14, H * 0.20);
    x.fillStyle = 'rgba(120,140,160,0.5)';
    for (i = 0; i < 6; i++) {
      x.fillRect(W * 0.302, H * (0.42 + i * 0.032), W * 0.136, 3);
      x.fillRect(W * 0.562, H * (0.42 + i * 0.032), W * 0.136, 3);
    }
    x.fillStyle = '#2b3a4a';
    x.fillRect(W * 0.08, H * 0.12, 64, 22);
    x.fillStyle = '#e8eef2'; x.font = 'bold 17px monospace';
    x.fillText('RR-07', W * 0.09, H * 0.12 + 16);
    return tex(c, true);
  }

  /* Hostile hull: same paneling language, rust-red/dark charcoal with
     warning stripes — differentiated paint for enemies built by the SAME
     RRShip.build() model (opts.hostile). */
  function hullHostileTexture() {
    var W = 512, H = 512, c = cnv(W, H), x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#4a3430'); g.addColorStop(0.28, '#6e4a3e');
    g.addColorStop(0.5, '#593a34'); g.addColorStop(0.72, '#7a5244'); g.addColorStop(1, '#44302c');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    var i;
    x.strokeStyle = 'rgba(12,8,8,0.9)'; x.lineWidth = 3;
    for (i = 1; i < 8; i++) {
      x.beginPath(); x.moveTo(0, (H / 8) * i); x.lineTo(W, (H / 8) * i); x.stroke();
      x.beginPath(); x.moveTo((W / 8) * i, 0); x.lineTo((W / 8) * i, H); x.stroke();
    }
    x.fillStyle = 'rgba(20,12,10,0.65)';
    for (i = 0; i < 320; i++) x.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    for (i = 0; i < 60; i++) {
      x.fillStyle = 'rgba(30,16,12,' + rnd(0.05, 0.22).toFixed(2) + ')';
      x.fillRect(Math.random() * W, Math.random() * H, rnd(14, 90), rnd(2, 7));
    }
    // Hazard chevrons
    x.fillStyle = '#c8341e';
    for (i = 0; i < 6; i++) {
      var y = H * 0.30 + i * 26;
      x.beginPath();
      x.moveTo(0, y); x.lineTo(70, y + 13); x.lineTo(0, y + 26); x.lineTo(24, y + 13);
      x.closePath(); x.fill();
      x.beginPath();
      x.moveTo(W, y); x.lineTo(W - 70, y + 13); x.lineTo(W, y + 26); x.lineTo(W - 24, y + 13);
      x.closePath(); x.fill();
    }
    x.fillStyle = '#1a1214';
    x.fillRect(W * 0.30, H * 0.40, W * 0.14, H * 0.20);
    x.fillRect(W * 0.56, H * 0.40, W * 0.14, H * 0.20);
    x.fillStyle = '#2b1a1a';
    x.fillRect(W * 0.08, H * 0.12, 64, 22);
    x.fillStyle = '#ffd9c9'; x.font = 'bold 17px monospace';
    x.fillText('HX-09', W * 0.09, H * 0.12 + 16);
    return tex(c, true);
  }

  function hullRoughTexture() {
    var W = 1024, H = 1024, c = cnv(W, H), x = c.getContext('2d');
    x.fillStyle = '#5c5c5c'; x.fillRect(0, 0, W, H); // ~0.36 base roughness (matches material scalar)
    for (var i = 0; i < 2200; i++) { var v = (Math.random() * 110 + 55) | 0; x.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; x.fillRect(Math.random() * W, Math.random() * H, rnd(3, 26), rnd(2, 9)); }
    // Seams rougher (etched), scratches smoother/polished.
    x.strokeStyle = 'rgba(210,210,210,.85)'; x.lineWidth = 3;
    for (i = 1; i < 16; i++) { x.beginPath(); x.moveTo(0, H / 16 * i); x.lineTo(W, H / 16 * i); x.stroke(); x.beginPath(); x.moveTo(W / 16 * i, 0); x.lineTo(W / 16 * i, H); x.stroke(); }
    x.strokeStyle = 'rgba(70,70,70,.5)'; x.lineWidth = 1.2;
    for (i = 0; i < 180; i++) { var sx = Math.random() * W, sy = Math.random() * H, sa = Math.random() * Math.PI, sl = rnd(8, 44); x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(sa) * sl, sy + Math.sin(sa) * sl); x.stroke(); }
    return tex(c, false);
  }
  /* Hull bump (R4 Part 2): seams recessed dark, panels mid, rivets raised —
     paired with the color map's seams so directional light catches edges. */
  function hullBumpTexture() {
    var W = 1024, H = 1024, c = cnv(W, H), x = c.getContext('2d');
    x.fillStyle = '#808080'; x.fillRect(0, 0, W, H);
    var i;
    for (i = 0; i < 90; i++) {
      x.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
      x.fillRect(Math.random() * W, Math.random() * H, rnd(70, 220), rnd(50, 160));
    }
    x.strokeStyle = 'rgba(0,0,0,0.95)'; x.lineWidth = 4;
    for (i = 1; i < 16; i++) { x.beginPath(); x.moveTo(0, H / 16 * i); x.lineTo(W, H / 16 * i); x.stroke(); x.beginPath(); x.moveTo(W / 16 * i, 0); x.lineTo(W / 16 * i, H); x.stroke(); }
    x.fillStyle = 'rgba(255,255,255,0.85)';
    for (i = 1; i < 16; i++) {
      for (var rj = 0; rj < 42; rj++) {
        var rr = (rj + 0.5) * (W / 42);
        x.beginPath(); x.arc(rr, H / 16 * i - 5, 1.8, 0, Math.PI * 2); x.fill();
        x.beginPath(); x.arc(W / 16 * i - 5, rr, 1.8, 0, Math.PI * 2); x.fill();
      }
    }
    for (i = 0; i < 200; i++) { var sx = Math.random() * W, sy = Math.random() * H, sa = Math.random() * Math.PI, sl = rnd(6, 42); x.strokeStyle = 'rgba(40,40,40,0.55)'; x.lineWidth = 1.3; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(sa) * sl, sy + Math.sin(sa) * sl); x.stroke(); }
    return tex(c, false);
  }
  /* Wing armor (R4 Part 2): light-gray plate texture with seams/scratches so
     the extruded gull wings carry the same weathering (no more flat slab). */
  function wingTexture() {
    var W = 512, H = 512, c = cnv(W, H), x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#cfd6db'); g.addColorStop(0.5, '#b7bfc6'); g.addColorStop(1, '#ccd2d8');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    var i;
    for (i = 0; i < 50; i++) { x.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(40,50,60,0.06)'; x.fillRect(Math.random() * W, Math.random() * H, rnd(40, 140), rnd(30, 100)); }
    x.strokeStyle = 'rgba(18,24,32,0.55)'; x.lineWidth = 1.4;
    for (i = 1; i < 4; i++) { x.beginPath(); x.moveTo(0, H / 4 * i); x.lineTo(W, H / 4 * i); x.stroke(); x.beginPath(); x.moveTo(W / 4 * i, 0); x.lineTo(W / 4 * i, H); x.stroke(); }
    x.fillStyle = 'rgba(24,30,38,0.8)';
    for (i = 0; i < 120; i++) x.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    for (i = 0; i < 110; i++) { var sx = Math.random() * W, sy = Math.random() * H, sa = Math.random() * Math.PI, sl = rnd(6, 38); x.strokeStyle = 'rgba(236,244,250,' + rnd(0.12, 0.3).toFixed(2) + ')'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(sa) * sl, sy + Math.sin(sa) * sl); x.stroke(); }
    return tex(c, true);
  }
  function missileTexture() {
    var W = 256, H = 128, c = cnv(W, H), x = c.getContext('2d');
    x.fillStyle = '#b9bfc4'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#d8341e'; x.fillRect(0, 0, W, 18);
    x.fillStyle = '#2b3a4a'; x.fillRect(W * 0.45, 0, 14, H); x.fillRect(W * 0.7, 0, 8, H);
    x.fillStyle = 'rgba(255,255,255,.85)'; x.font = 'bold 20px monospace'; x.fillText('MK-IV', 10, 62);
    x.fillStyle = 'rgba(40,40,40,.5)'; for (var i = 0; i < 60; i++) x.fillRect(Math.random() * W, Math.random() * H, rnd(4, 20), 2);
    return tex(c, true);
  }
  function cruiserTexture() {
    var W = 1024, H = 512, c = cnv(W, H), x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#3a3f45'); g.addColorStop(0.5, '#2b2f34'); g.addColorStop(1, '#23262b');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    var i;
    for (i = 0; i < 260; i++) { x.strokeStyle = 'rgba(10,12,14,' + rnd(0.3, 0.8).toFixed(2) + ')'; x.lineWidth = rnd(1, 3); x.strokeRect(Math.random() * W, Math.random() * H, rnd(30, 150), rnd(14, 60)); }
    for (i = 0; i < 40; i++) { x.fillStyle = 'rgba(120,130,140,' + rnd(0.04, 0.12).toFixed(2) + ')'; x.fillRect(Math.random() * W, Math.random() * H, rnd(30, 160), rnd(10, 50)); }
    x.fillStyle = '#c9973a'; x.fillRect(0, H * 0.18, W, 8); x.fillRect(0, H * 0.34, W, 5);
    x.fillStyle = '#e8bc62'; x.fillRect(0, H * 0.18, W, 3);
    x.fillStyle = '#8a6a28'; x.fillRect(0, H * 0.72, W, 6);
    for (i = 0; i < 520; i++) { x.fillStyle = Math.random() > 0.35 ? 'rgba(255,205,120,' + rnd(0.55, 1).toFixed(2) + ')' : 'rgba(20,26,32,.9)'; x.fillRect(Math.random() * W, H * 0.42 + (Math.random() * 22 - 11), rnd(3, 7), 2.5); }
    for (i = 0; i < 320; i++) { x.fillStyle = Math.random() > 0.4 ? 'rgba(160,225,255,' + rnd(0.4, 0.9).toFixed(2) + ')' : 'rgba(16,20,24,.9)'; x.fillRect(Math.random() * W, H * 0.60 + (Math.random() * 18 - 9), rnd(2, 5), 2); }
    for (i = 0; i < 120; i++) { x.fillStyle = 'rgba(8,8,10,' + rnd(0.08, 0.3).toFixed(2) + ')'; x.fillRect(Math.random() * W, Math.random() * H, rnd(4, 60), rnd(2, 6)); }
    x.fillStyle = 'rgba(200,210,220,.35)'; for (i = 0; i < 800; i++) x.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    x.strokeStyle = 'rgba(255,150,50,.55)'; x.lineWidth = 4;
    x.strokeRect(W * 0.08, H * 0.28, W * 0.22, H * 0.30); x.strokeRect(W * 0.62, H * 0.28, W * 0.26, H * 0.30);
    var t = tex(c, true); t.anisotropy = 4; return t;
  }
  function cruiserEmissiveTexture() {
    var W = 1024, H = 512, c = cnv(W, H), x = c.getContext('2d');
    x.fillStyle = '#000000'; x.fillRect(0, 0, W, H);
    var i;
    for (i = 0; i < 520; i++) { if (Math.random() > 0.35) { x.fillStyle = 'rgba(255,205,120,' + rnd(0.4, 1).toFixed(2) + ')'; x.fillRect(Math.random() * W, H * 0.42 + (Math.random() * 22 - 11), 5, 2.5); } }
    for (i = 0; i < 320; i++) { if (Math.random() > 0.4) { x.fillStyle = 'rgba(140,215,255,' + rnd(0.3, 0.8).toFixed(2) + ')'; x.fillRect(Math.random() * W, H * 0.60 + (Math.random() * 18 - 9), 4, 2); } }
    function bay(bx, by, bw, bh) {
      var g2 = x.createRadialGradient(bx + bw / 2, by + bh / 2, 4, bx + bw / 2, by + bh / 2, bw * 0.6);
      g2.addColorStop(0, 'rgba(255,190,90,0.95)'); g2.addColorStop(0.5, 'rgba(255,120,30,0.55)'); g2.addColorStop(1, 'rgba(120,40,5,0)');
      x.fillStyle = g2; x.fillRect(bx - 10, by - 10, bw + 20, bh + 20);
      x.fillStyle = 'rgba(255,220,150,.9)'; for (var s2 = 0; s2 < 6; s2++) x.fillRect(bx + 8, by + 8 + s2 * bh / 6, bw - 16, 3);
    }
    bay(W * 0.08, H * 0.28, W * 0.22, H * 0.30); bay(W * 0.62, H * 0.28, W * 0.26, H * 0.30);
    return tex(c, false);
  }
  function lightningTexture() {
    var S = 512, c = cnv(S, S), x = c.getContext('2d');
    x.clearRect(0, 0, S, S);
    var cx = S / 2, cy = S / 2;
    function bolt(radius, jag, col, wdt, alpha) {
      x.strokeStyle = col; x.lineWidth = wdt; x.globalAlpha = alpha; x.shadowColor = 'rgba(110,190,255,.9)'; x.shadowBlur = 12;
      x.beginPath(); var steps = 90;
      for (var i = 0; i <= steps; i++) { var a = i / steps * Math.PI * 2; var r = radius + Math.sin(a * 7 + radius) * jag + Math.sin(a * 13 + 1.7) * jag * 0.6 + (Math.random() - 0.5) * jag * 1.6; var px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r; if (i === 0) x.moveTo(px, py); else x.lineTo(px, py); }
      x.closePath(); x.stroke(); x.globalAlpha = 1; x.shadowBlur = 0;
    }
    bolt(210, 22, 'rgba(190,235,255,1)', 5, 0.95); bolt(196, 30, 'rgba(90,170,255,0.8)', 9, 0.5); bolt(232, 14, 'rgba(120,200,255,0.55)', 3, 0.7);
    x.shadowBlur = 8;
    for (var i = 0; i < 26; i++) { var a = Math.random() * Math.PI * 2, r0 = 190, r1 = 240 + Math.random() * 40; x.strokeStyle = 'rgba(160,220,255,' + rnd(0.3, 0.8).toFixed(2) + ')'; x.lineWidth = rnd(1, 3); x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); x.lineTo(cx + Math.cos(a + 0.12) * (r0 + r1) * 0.5, cy + Math.sin(a + 0.12) * (r0 + r1) * 0.5); x.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); x.stroke(); }
    x.shadowBlur = 0;
    return tex(c, false);
  }

  /* --- R4 Part 2 shared GLSL chunks (sky + thruster shaders) --- */
  var GLSL_NOISE = [
    'vec3 mod289(vec3 x){return x - floor(x*(1.0/289.0))*289.0;}',
    'vec4 mod289(vec4 x){return x - floor(x*(1.0/289.0))*289.0;}',
    'vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}',
    'vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472090914*r;}',
    'float snoise(vec3 v){',
    '  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);',
    '  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);',
    '  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);',
    '  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;',
    '  i=mod289(i);',
    '  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));',
    '  float n_=0.142857142857;',
    '  vec4 j=p-49.0*floor(p*(n_*n_));',
    '  vec4 x_=floor(j*n_); vec4 y_=floor(j-7.0*x_);',
    '  vec4 x=x_*n_+vec4(0.5,0.0,0.5,0.0)+vec4(0.0,0.5,0.0,0.5); vec4 y=y_*n_+vec4(0.5,0.0,0.5,0.0)+vec4(0.0,0.5,0.0,0.5); vec4 h=1.0-abs(x)-abs(y);',
    '  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);',
    '  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));',
    '  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;',
    '  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);',
    '  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));',
    '  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;',
    '  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;',
    '  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));',
    '}',
    'float fbm(vec3 p){ float f=0.0; float a=0.5; for(int i=0;i<4;i++){ f+=a*snoise(p); p*=2.03; a*=0.55; } return f; }'
  ].join('\n');

  window.RRTex = {
    glow: glowTexture,
    glslNoise: GLSL_NOISE,
    hullBump: hullBumpTexture,
    wing: wingTexture,
    planet: planetTexture,
    planetRing: planetRingTexture,
    nebula: nebulaTexture,
    nebulaNear: nebulaNearTexture,
    rock: rockTexture,
    hull: hullTexture,
    hullHostile: hullHostileTexture,
    hullRough: hullRoughTexture,
    missile: missileTexture,
    cruiser: cruiserTexture,
    cruiserEmissive: cruiserEmissiveTexture,
    lightning: lightningTexture,
    asteroidGeometry: asteroidGeometry
  };
})();
