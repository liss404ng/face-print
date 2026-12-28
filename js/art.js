/* FACE//PRINT — procedural screen-print portrait art and shared canvas helpers. */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;
  var A = {};

  A.COLORS = {
    bg: '#070c08',
    panel: '#0d140e',
    panel2: '#111a12',
    line: '#2a3a2e',
    line2: '#405342',
    cream: '#daddbd',
    creamDim: '#bcc2a2',
    soft: '#acb79c',
    muted: '#879581',
    faint: '#526152',
    orange: '#e58b60',
    orange2: '#f2a47e',
    teal: '#61e0c3',
    teal2: '#9af1dd',
    dark: '#0b110d',
    ink: '#0c120e',
    danger: '#ff766a',
  };

  A.FONT = {
    display: '"Bahnschrift Condensed","Arial Narrow","Impact","Microsoft YaHei",sans-serif',
    sans: '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif',
    mono: '"Cascadia Mono","Consolas","SFMono-Regular","Courier New",monospace',
  };
  A.font = {
    display: function (size, weight) { return (weight || 800) + ' ' + size + 'px ' + A.FONT.display; },
    sans: function (size, weight) { return (weight || 600) + ' ' + size + 'px ' + A.FONT.sans; },
    mono: function (size, weight) { return (weight || 500) + ' ' + size + 'px ' + A.FONT.mono; },
  };

  /* The default preset's landmarks match FaceSimCore.ANCHORS exactly. */
  var PRESETS = {
    shenlan: {
      key: 'shenlan', name: '沈岚', cx: 500, top: 126, chin: 552, halfW: 149,
      eyeY: 306, eyeDX: 61, eyeW: 31, eyeH: 12.5, irisR: 10.5,
      noseY: 384, mouthY: 450, mouthDX: 54, browThick: 7.6, browLift: 16, browW: 39, browTilt: 0,
      jaw: 1.0, lipFull: 1.0, hair: 'bob', mole: true,
    },
    hechuan: {
      key: 'hechuan', name: '贺川', cx: 500, top: 118, chin: 566, halfW: 155,
      eyeY: 300, eyeDX: 63, eyeW: 30, eyeH: 10.5, irisR: 8.8,
      noseY: 380, mouthY: 458, mouthDX: 58, browThick: 10.2, browLift: 14, browW: 42, browTilt: -2.5,
      jaw: 0.9, lipFull: 0.78, hair: 'short', mole: false,
    },
    linwu: {
      key: 'linwu', name: '林雾', cx: 500, top: 131, chin: 548, halfW: 156,
      eyeY: 310, eyeDX: 62, eyeW: 32, eyeH: 13.5, irisR: 11.2,
      noseY: 386, mouthY: 451, mouthDX: 49, browThick: 5.6, browLift: 18, browW: 38, browTilt: 1.5,
      jaw: 1.07, lipFull: 1.3, hair: 'fringe', mole: false,
    },
    visitor: {
      key: 'visitor', name: '未知访客', cx: 500, top: 122, chin: 556, halfW: 150,
      eyeY: 301, eyeDX: 58, eyeW: 29, eyeH: 11.5, irisR: 9.4,
      noseY: 382, mouthY: 450, mouthDX: 52, browThick: 8.2, browLift: 13, browW: 40, browTilt: -1.2,
      jaw: 0.97, lipFull: 0.92, hair: 'side', mole: false,
    },
  };
  A.PRESETS = PRESETS;

  A.presetLandmarks = function (p) {
    return [
      { x: p.cx - p.eyeDX, y: p.eyeY },
      { x: p.cx + p.eyeDX, y: p.eyeY },
      { x: p.cx, y: p.noseY },
      { x: p.cx - p.mouthDX, y: p.mouthY },
      { x: p.cx + p.mouthDX, y: p.mouthY },
    ];
  };

  A.idealTransform = function (p, Core) {
    var dst = Core.CANONICAL_112.map(function (q) { return { x: q[0], y: q[1] }; });
    return Core.fitSimilarity(A.presetLandmarks(p), dst);
  };

  /* ---------- generic canvas helpers ---------- */

  A.notchedRect = function (ctx, x, y, w, h, c) {
    c = c == null ? 6 : c;
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + c);
    ctx.closePath();
  };

  A.cornerBox = function (ctx, rect, color, corner, lineWidth) {
    corner = corner || 15;
    lineWidth = lineWidth || 2;
    var x = rect.x, y = rect.y, w = rect.w, h = rect.h;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.globalAlpha = 1;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'square';
    var c = Math.min(corner, w / 3, h / 3);
    ctx.beginPath();
    ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
    ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
    ctx.moveTo(x + w, y + h - c); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - c, y + h);
    ctx.moveTo(x + c, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - c);
    ctx.stroke();
    ctx.restore();
  };

  A.dashedRect = function (ctx, rect, color, lineWidth, dash) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth || 1.5;
    ctx.setLineDash(dash || [7, 5]);
    ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
  };

  A.cross = function (ctx, x, y, size, color, lineWidth) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth || 2;
    ctx.beginPath();
    ctx.moveTo(x - size, y); ctx.lineTo(x + size, y);
    ctx.moveTo(x, y - size); ctx.lineTo(x, y + size);
    ctx.stroke();
    ctx.restore();
  };

  A.polyline = function (ctx, pts, color, lineWidth, dash) {
    if (pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth || 1.5;
    ctx.lineJoin = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.restore();
  };

  /* ---------- portrait geometry ---------- */

  var PAPER = '#daddbd';
  var PAPER_HI = '#e7e9cf';
  var PAPER_LO = '#c3c8a7';
  var INK = '#0c120e';

  function hash2(x, y, seed) {
    var h = (x * 374761393 + y * 668265263 + (seed || 0) * 2147483647) | 0;
    h = (h ^ (h >>> 13)) * 1274126177 | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  A.hash2 = hash2;

  function traceFace(p, pCfg, dx) {
    dx = dx || 0;
    var cx = pCfg.cx + dx, top = pCfg.top, chin = pCfg.chin, h = chin - top, hw = pCfg.halfW, jaw = pCfg.jaw;
    p.moveTo(cx, top);
    p.bezierCurveTo(cx + hw * 0.62, top, cx + hw * 1.02, top + h * 0.16, cx + hw * 1.02, top + h * 0.42);
    p.bezierCurveTo(cx + hw * 1.0, top + h * 0.64, cx + hw * 0.82, top + h * 0.83, cx + hw * 0.46 * jaw, chin - h * 0.07);
    p.bezierCurveTo(cx + hw * 0.28 * jaw, chin, cx + hw * 0.12, chin, cx, chin);
    p.bezierCurveTo(cx - hw * 0.12, chin, cx - hw * 0.28 * jaw, chin, cx - hw * 0.46 * jaw, chin - h * 0.07);
    p.bezierCurveTo(cx - hw * 0.82, top + h * 0.83, cx - hw * 1.0, top + h * 0.64, cx - hw * 1.02, top + h * 0.42);
    p.bezierCurveTo(cx - hw * 1.02, top + h * 0.16, cx - hw * 0.62, top, cx, top);
    p.closePath();
  }

  function dottedFill(ctx, path, bbox, step, color, coverage, radius, seed) {
    ctx.save();
    ctx.clip(path);
    ctx.fillStyle = color;
    var row = 0;
    for (var gy = bbox.y; gy <= bbox.y + bbox.h; gy += step, row++) {
      var shift = (row % 2) * step * 0.5;
      for (var gx = bbox.x + shift; gx <= bbox.x + bbox.w; gx += step) {
        var k = hash2(Math.round(gx * 3), Math.round(gy * 3), seed || 1);
        var cov = typeof coverage === 'function' ? coverage(gx, gy) : coverage;
        if (k < cov) {
          var r = radius * (0.62 + 0.55 * hash2(Math.round(gx), Math.round(gy), (seed || 1) + 7));
          ctx.beginPath();
          ctx.arc(gx, gy, r, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  /* ---------- hair (back layers) ---------- */

  function drawBobHighlights(ctx, p, bothSides) {
    var cx = p.cx, top = p.top, hw = p.halfW;
    ctx.save();
    ctx.strokeStyle = 'rgba(218,221,189,.84)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    var sides = bothSides ? [1, -1] : [1];
    for (var s = 0; s < sides.length; s++) {
      var dir = sides[s];
      for (var i = 0; i < 3; i++) {
        var x = cx + dir * (hw + 20 + i * 12);
        var y0 = top + 164 + i * 13;
        ctx.lineWidth = 2.6 - i * 0.45;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.bezierCurveTo(x + dir * 12, y0 + 24, x - dir * 8, y0 + 52, x + dir * 6, y0 + 78);
        ctx.bezierCurveTo(x + dir * 16, y0 + 98, x - dir * 2, y0 + 122, x + dir * 2, y0 + 144);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawBackHair(ctx, p) {
    var cx = p.cx, top = p.top, chin = p.chin, hw = p.halfW, eyeY = p.eyeY;
    ctx.save();
    ctx.fillStyle = INK;
    if (p.hair === 'bob') {
      ctx.beginPath();
      ctx.moveTo(cx - hw - 8, top + 118);
      ctx.bezierCurveTo(cx - hw - 24, top - 32, cx + hw + 2, top - 52, cx + hw + 36, top + 46);
      ctx.bezierCurveTo(cx + hw + 52, top + 120, cx + hw + 68, top + 192, cx + hw + 58, top + 278);
      ctx.bezierCurveTo(cx + hw + 54, top + 344, cx + hw + 56, top + 392, cx + hw + 28, top + 414);
      ctx.bezierCurveTo(cx + hw + 6, top + 430, cx + hw - 6, top + 396, cx + hw, top + 354);
      ctx.lineTo(cx + hw + 10, top + 302);
      ctx.lineTo(cx + hw - 10, top + 94);
      ctx.bezierCurveTo(cx + hw * 0.4, top - 12, cx - hw * 0.46, top - 8, cx - hw + 4, top + 106);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - hw + 8, top + 98);
      ctx.bezierCurveTo(cx - hw - 26, top + 156, cx - hw - 22, top + 236, cx - hw - 4, top + 304);
      ctx.lineTo(cx - hw + 12, top + 252);
      ctx.closePath();
      ctx.fill();
    } else if (p.hair === 'short' || p.hair === 'side') {
      ctx.beginPath();
      ctx.moveTo(cx - hw - 12, eyeY - 14);
      ctx.bezierCurveTo(cx - hw - 24, top + 30, cx - hw + 4, top - 36, cx + hw * 0.08, top - 42);
      ctx.bezierCurveTo(cx + hw * 0.78, top - 44, cx + hw + 28, top + 8, cx + hw + 12, eyeY - 14);
      ctx.lineTo(cx + hw - 4, eyeY - 36);
      ctx.lineTo(cx + hw - 8, top + 112);
      ctx.lineTo(cx - hw + 8, top + 112);
      ctx.lineTo(cx - hw + 2, eyeY - 40);
      ctx.closePath();
      ctx.fill();
    } else {
      /* fringe: bob on both sides */
      ctx.beginPath();
      ctx.moveTo(cx - hw - 10, top + 122);
      ctx.bezierCurveTo(cx - hw - 24, top - 34, cx + hw - 18, top - 42, cx + hw + 12, top + 122);
      ctx.bezierCurveTo(cx + hw + 18, top + 200, cx + hw + 26, top + 300, cx + hw + 42, top + 368);
      ctx.bezierCurveTo(cx + hw + 50, top + 424, cx + hw + 18, top + 458, cx + hw + 2, top + 414);
      ctx.lineTo(cx + hw - 6, top + 338);
      ctx.lineTo(cx + hw - 10, top + 94);
      ctx.bezierCurveTo(cx + hw * 0.4, top - 12, cx - hw * 0.4, top - 12, cx - hw + 10, top + 94);
      ctx.lineTo(cx - hw + 6, top + 338);
      ctx.lineTo(cx - hw - 2, top + 414);
      ctx.bezierCurveTo(cx - hw - 18, top + 458, cx - hw - 50, top + 424, cx - hw - 42, top + 368);
      ctx.bezierCurveTo(cx - hw - 26, top + 300, cx - hw - 18, top + 200, cx - hw - 10, top + 122);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    if (p.hair === 'bob') drawBobHighlights(ctx, p, false);
    if (p.hair === 'fringe') drawBobHighlights(ctx, p, true);
  }

  /* ---------- bust & neck ---------- */

  function drawBust(ctx, p) {
    var cx = p.cx, chin = p.chin, top = p.top, h = chin - top;
    /* neck */
    var neck = new Path2D();
    neck.moveTo(cx - 58, chin - 34);
    neck.bezierCurveTo(cx - 55, chin + 12, cx - 62, chin + 54, cx - 82, chin + 92);
    neck.lineTo(cx + 82, chin + 92);
    neck.bezierCurveTo(cx + 62, chin + 54, cx + 55, chin + 12, cx + 58, chin - 34);
    neck.closePath();
    ctx.fillStyle = PAPER_LO;
    ctx.fill(neck);
    dottedFill(ctx, neck, { x: cx - 76, y: chin - 30, w: 152, h: 130 }, 5.8, 'rgba(13,20,14,.72)', function (gx, gy) {
      var underChin = Math.max(0, 1 - (gy - (chin - 20)) / 56);
      return 0.2 + underChin * 0.68 + ((gx - cx) / 76) * 0.12;
    }, 1.35, 31);

    /* shoulders, two halves leave a V neckline open */
    function shoulder(sign) {
      var path = new Path2D();
      path.moveTo(cx + sign * 360, 760);
      path.bezierCurveTo(cx + sign * 318, 676, cx + sign * 204, 632, cx + sign * 70, chin + 42);
      path.lineTo(cx + sign * 42, chin + 68);
      path.bezierCurveTo(cx + sign * 26, chin + 100, cx + sign * 16, chin + 124, cx + sign * 12, 760);
      path.closePath();
      return path;
    }
    ctx.fillStyle = PAPER;
    var L = shoulder(-1), R = shoulder(1);
    ctx.fill(L); ctx.fill(R);
    dottedFill(ctx, L, { x: cx - 360, y: chin + 30, w: 360, h: 200 }, 7.0, 'rgba(13,20,14,.74)', function (gx, gy) {
      var edge = (cx - gx) / 330;
      var low = (gy - chin - 40) / 180;
      return 0.16 + edge * 0.26 + low * 0.26;
    }, 1.8, 41);
    dottedFill(ctx, R, { x: cx, y: chin + 30, w: 360, h: 200 }, 7.0, 'rgba(13,20,14,.74)', function (gx, gy) {
      var edge = (gx - cx) / 330;
      var low = (gy - chin - 40) / 180;
      return 0.22 + edge * 0.3 + low * 0.26;
    }, 1.8, 47);
    /* collar seam strokes */
    ctx.save();
    ctx.strokeStyle = 'rgba(13,20,14,.72)';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 68, chin + 42); ctx.bezierCurveTo(cx - 148, chin + 66, cx - 234, chin + 92, cx - 312, chin + 154);
    ctx.moveTo(cx + 68, chin + 42); ctx.bezierCurveTo(cx + 148, chin + 66, cx + 234, chin + 92, cx + 312, chin + 154);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(218,221,189,.32)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 106, chin + 74); ctx.bezierCurveTo(cx - 182, chin + 97, cx - 248, chin + 128, cx - 308, chin + 180);
    ctx.moveTo(cx + 106, chin + 74); ctx.bezierCurveTo(cx + 182, chin + 97, cx + 248, chin + 128, cx + 308, chin + 180);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- eyes, brows, nose, mouth ---------- */

  function traceEye(ctx, ex, ey, ew, eh) {
    ctx.beginPath();
    ctx.moveTo(ex - ew, ey + 1);
    ctx.bezierCurveTo(ex - ew * 0.56, ey - eh * 1.42, ex + ew * 0.5, ey - eh * 1.42, ex + ew, ey + 1);
    ctx.bezierCurveTo(ex + ew * 0.52, ey + eh * 0.92, ex - ew * 0.5, ey + eh * 0.92, ex - ew, ey + 1);
    ctx.closePath();
  }

  function traceUpperLid(ctx, ex, ey, ew, eh) {
    ctx.beginPath();
    ctx.moveTo(ex - ew * 1.05, ey + 2);
    ctx.bezierCurveTo(ex - ew * 0.58, ey - eh * 1.5, ex + ew * 0.5, ey - eh * 1.5, ex + ew * 1.05, ey + 2);
  }

  function drawEyes(ctx, p) {
    var centers = [p.cx - p.eyeDX, p.cx + p.eyeDX];
    for (var i = 0; i < 2; i++) {
      var ex = centers[i], ey = p.eyeY, ew = p.eyeW, eh = p.eyeH;
      ctx.save();
      traceEye(ctx, ex, ey, ew, eh);
      ctx.fillStyle = PAPER_HI;
      ctx.fill();
      ctx.save();
      ctx.clip();
      /* iris */
      ctx.fillStyle = '#1d2b20';
      ctx.beginPath(); ctx.arc(ex, ey, p.irisR, 0, TAU); ctx.fill();
      ctx.fillStyle = '#0a100b';
      ctx.beginPath(); ctx.arc(ex, ey, p.irisR * 0.72, 0, TAU); ctx.fill();
      ctx.fillStyle = '#050806';
      ctx.beginPath(); ctx.arc(ex, ey, p.irisR * 0.4, 0, TAU); ctx.fill();
      /* print-style highlight */
      ctx.fillStyle = 'rgba(231,233,207,.95)';
      ctx.beginPath(); ctx.arc(ex - p.irisR * 0.34, ey - p.irisR * 0.38, Math.max(1.6, p.irisR * 0.21), 0, TAU); ctx.fill();
      /* faint lower iris reflection */
      ctx.fillStyle = 'rgba(97,224,195,.22)';
      ctx.beginPath(); ctx.arc(ex + p.irisR * 0.28, ey + p.irisR * 0.36, p.irisR * 0.2, 0, TAU); ctx.fill();
      ctx.restore();

      /* upper lid, heavier toward the outer corner */
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.8;
      traceUpperLid(ctx, ex, ey, ew, eh);
      ctx.stroke();
      ctx.lineWidth = 2.0;
      if (i === 0) {
        ctx.beginPath();
        ctx.moveTo(ex - ew * 1.02, ey + 2); ctx.quadraticCurveTo(ex - ew * 1.23, ey + 1, ex - ew * 1.36, ey - 5);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(ex + ew * 1.02, ey + 2); ctx.quadraticCurveTo(ex + ew * 1.23, ey + 1, ex + ew * 1.36, ey - 5);
        ctx.stroke();
      }
      /* lower lid: thin, partial */
      ctx.strokeStyle = 'rgba(12,18,14,.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ex - ew * 0.62, ey + eh * 0.62);
      ctx.quadraticCurveTo(ex, ey + eh * 1.12, ex + ew * 0.66, ey + eh * 0.58);
      ctx.stroke();
      /* inner corner accent */
      ctx.fillStyle = 'rgba(12,18,14,.6)';
      ctx.beginPath(); ctx.arc(ex + (i === 0 ? ew * 0.9 : -ew * 0.9), ey + 2, 1.5, 0, TAU); ctx.fill();
      ctx.restore();

      /* brow */
      var dir = i === 0 ? -1 : 1;
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      ctx.lineWidth = p.browThick;
      ctx.beginPath();
      ctx.moveTo(ex + dir * p.browW * 0.98, ey - p.browLift + 5 + p.browTilt);
      ctx.quadraticCurveTo(ex + dir * p.browW * 0.22, ey - p.browLift - p.browThick * 1.15, ex - dir * p.browW * 0.92, ey - p.browLift + 1 - p.browTilt);
      ctx.stroke();
      ctx.lineWidth = Math.max(2, p.browThick * 0.38);
      ctx.beginPath();
      ctx.moveTo(ex + dir * p.browW * 1.04, ey - p.browLift + 6 + p.browTilt);
      ctx.lineTo(ex + dir * p.browW * 1.18, ey - p.browLift + 9 + p.browTilt);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawNose(ctx, p) {
    var cx = p.cx, ey = p.eyeY, ny = p.noseY;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    /* bridge shadow */
    ctx.strokeStyle = 'rgba(18,27,19,.42)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx - 7, ey + 42);
    ctx.bezierCurveTo(cx - 9, ey + 54, cx - 15, ny - 24, cx - 19, ny - 9);
    ctx.stroke();
    /* nostrils and tip */
    ctx.strokeStyle = 'rgba(12,18,14,.86)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - 22, ny - 9);
    ctx.quadraticCurveTo(cx - 18, ny + 1, cx - 8, ny - 2);
    ctx.moveTo(cx + 22, ny - 9);
    ctx.quadraticCurveTo(cx + 18, ny + 1, cx + 8, ny - 2);
    ctx.stroke();
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 6, ny - 3);
    ctx.quadraticCurveTo(cx, ny + 4, cx + 6, ny - 3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(12,18,14,.7)';
    ctx.beginPath(); ctx.ellipse(cx - 16, ny - 1, 3.1, 1.8, 0.25, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + 16, ny - 1, 3.1, 1.8, -0.25, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawMouth(ctx, p) {
    var cx = p.cx, my = p.mouthY, dx = p.mouthDX, f = p.lipFull;
    var L = cx - dx, R = cx + dx;
    ctx.save();
    /* upper lip */
    var upper = new Path2D();
    upper.moveTo(L, my);
    upper.bezierCurveTo(L + dx * 0.26, my - 8 * f, cx - 15, my - 9.5 * f, cx, my - 2.4);
    upper.bezierCurveTo(cx + 15, my - 9.5 * f, R - dx * 0.26, my - 8 * f, R, my);
    upper.bezierCurveTo(R - dx * 0.26, my - 1.2, cx + 13, my + 0.4, cx, my + 1.5);
    upper.bezierCurveTo(cx - 13, my + 0.4, L + dx * 0.26, my - 1.2, L, my);
    upper.closePath();
    ctx.fillStyle = 'rgba(155,96,76,.95)';
    ctx.fill(upper);
    /* lower lip */
    var lower = new Path2D();
    lower.moveTo(L + 2.5, my + 1.2);
    lower.bezierCurveTo(L + dx * 0.3, my + 4, cx - 17, my + 7.4 * f, cx, my + 9.6 * f);
    lower.bezierCurveTo(cx + 17, my + 7.4 * f, R - dx * 0.3, my + 4, R - 2.5, my + 1.2);
    lower.bezierCurveTo(R - dx * 0.3, my + 2.5, L + dx * 0.3, my + 2.5, L + 2.5, my + 1.2);
    lower.closePath();
    ctx.fillStyle = 'rgba(182,116,94,.9)';
    ctx.fill(lower);
    /* lip line */
    ctx.strokeStyle = 'rgba(47,27,22,.78)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(L, my);
    ctx.bezierCurveTo(L + dx * 0.3, my + 0.8, cx - 11, my + 1.6, cx, my + 1.8);
    ctx.bezierCurveTo(cx + 11, my + 1.6, R - dx * 0.3, my + 0.8, R, my);
    ctx.stroke();
    /* corner accents */
    ctx.fillStyle = 'rgba(12,18,14,.78)';
    ctx.beginPath(); ctx.arc(L, my, 1.7, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(R, my, 1.7, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /* ---------- hair (front layers) ---------- */

  function creamCapPath(p, variant) {
    var cx = p.cx, top = p.top, hw = p.halfW;
    var path = new Path2D();
    if (variant === 'side') {
      path.moveTo(cx - hw * 0.97, top + 58);
      path.bezierCurveTo(cx - hw * 0.86, top + 2, cx - hw * 0.2, top - 28, cx + hw * 0.52, top - 18);
      path.bezierCurveTo(cx + hw * 0.88, top - 12, cx + hw * 1.03, top + 26, cx + hw * 1.03, top + 62);
      path.bezierCurveTo(cx + hw * 0.62, top + 38, cx + hw * 0.25, top + 42, cx - hw * 0.05, top + 64);
      path.bezierCurveTo(cx - hw * 0.28, top + 58, cx - hw * 0.56, top + 60, cx - hw * 0.97, top + 58);
    } else {
      path.moveTo(cx - hw * 0.99, top + 70);
      path.bezierCurveTo(cx - hw * 0.9, top + 12, cx - hw * 0.42, top - 18, cx + hw * 0.08, top - 16);
      path.bezierCurveTo(cx + hw * 0.56, top - 14, cx + hw * 0.9, top + 14, cx + hw * 1.03, top + 64);
      path.bezierCurveTo(cx + hw * 0.72, top + 46, cx + hw * 0.42, top + 42, cx + hw * 0.08, top + 52);
      path.bezierCurveTo(cx - hw * 0.28, top + 42, cx - hw * 0.66, top + 48, cx - hw * 0.99, top + 70);
    }
    path.closePath();
    return path;
  }

  function drawCreamCap(ctx, p, variant) {
    var cx = p.cx, top = p.top, hw = p.halfW;
    var path = creamCapPath(p, variant);
    ctx.save();
    ctx.fillStyle = PAPER;
    ctx.fill(path);
    /* a lighter paper highlight strip */
    ctx.clip(path);
    ctx.fillStyle = 'rgba(238,240,218,.85)';
    ctx.beginPath();
    ctx.ellipse(cx - hw * 0.28, top + 2, hw * 0.42, 10, -0.18, 0, TAU);
    ctx.fill();
    ctx.restore();

    /* dark comb / swoosh lines */
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(12,18,14,.84)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.7, top + 38);
    ctx.bezierCurveTo(cx - hw * 0.38, top + 6, cx - hw * 0.02, top + 17, cx + hw * 0.28, top + 19);
    ctx.bezierCurveTo(cx + hw * 0.48, top + 21, cx + hw * 0.66, top + 27, cx + hw * 0.82, top + 42);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.44, top + 34);
    ctx.bezierCurveTo(cx - hw * 0.18, top + 12, cx + hw * 0.12, top + 18, cx + hw * 0.36, top + 26);
    ctx.bezierCurveTo(cx + hw * 0.5, top + 30, cx + hw * 0.6, top + 34, cx + hw * 0.7, top + 40);
    ctx.stroke();
    if (variant === 'side') {
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.78, top + 46);
      ctx.bezierCurveTo(cx - hw * 0.4, top + 12, cx + hw * 0.02, top - 2, cx + hw * 0.42, top + 8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSideburns(ctx, p) {
    var cx = p.cx, top = p.top, hw = p.halfW, ey = p.eyeY;
    ctx.save();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.98, top + 60);
    ctx.lineTo(cx - hw * 0.9, ey - 34);
    ctx.lineTo(cx - hw * 0.82, top + 88);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + hw * 0.98, top + 60);
    ctx.lineTo(cx + hw * 0.9, ey - 34);
    ctx.lineTo(cx + hw * 0.82, top + 88);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawFrontHair(ctx, p) {
    var cx = p.cx, top = p.top, hw = p.halfW;
    if (p.hair === 'short') {
      drawSideburns(ctx, p);
      var cap = new Path2D();
      cap.moveTo(cx - hw * 0.97, top + 62);
      cap.bezierCurveTo(cx - hw * 0.86, top + 6, cx - hw * 0.36, top - 26, cx + hw * 0.14, top - 24);
      cap.bezierCurveTo(cx + hw * 0.64, top - 22, cx + hw * 0.94, top + 4, cx + hw * 0.98, top + 48);
      cap.bezierCurveTo(cx + hw * 0.72, top + 28, cx + hw * 0.42, top + 22, cx + hw * 0.18, top + 34);
      cap.bezierCurveTo(cx + hw * 0.0, top + 40, cx - hw * 0.34, top + 24, cx - hw * 0.58, top + 44);
      cap.bezierCurveTo(cx - hw * 0.74, top + 36, cx - hw * 0.86, top + 46, cx - hw * 0.97, top + 62);
      cap.closePath();
      ctx.save();
      ctx.fillStyle = INK;
      ctx.fill(cap);
      /* sculpted sheen: two short cream strokes, like a print highlight */
      ctx.strokeStyle = 'rgba(218,221,189,.84)';
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.62, top + 24);
      ctx.bezierCurveTo(cx - hw * 0.38, top - 2, cx - hw * 0.04, top - 10, cx + hw * 0.24, top - 4);
      ctx.stroke();
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.2, top + 10);
      ctx.bezierCurveTo(cx + hw * 0.12, top - 8, cx + hw * 0.4, top - 2, cx + hw * 0.62, top + 14);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (p.hair === 'side') {
      drawSideburns(ctx, p);
      drawCreamCap(ctx, p, 'side');
      /* dark sweep at the right temple */
      ctx.save();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(cx + hw * 0.7, top + 42);
      ctx.bezierCurveTo(cx + hw * 0.88, top + 52, cx + hw * 0.98, top + 78, cx + hw * 0.97, top + 108);
      ctx.bezierCurveTo(cx + hw * 0.9, top + 86, cx + hw * 0.8, top + 68, cx + hw * 0.62, top + 58);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      return;
    }

    /* bob (shenlan) and fringe (linwu) share the cream wave cap */
    drawCreamCap(ctx, p, 'wave');
    /* wave lock escaping at the right temple */
    ctx.save();
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.moveTo(cx + hw * 0.3, top + 44);
    ctx.bezierCurveTo(cx + hw * 0.72, top + 40, cx + hw * 0.96, top + 64, cx + hw * 1.02, top + 104);
    ctx.bezierCurveTo(cx + hw * 0.88, top + 78, cx + hw * 0.72, top + 66, cx + hw * 0.44, top + 64);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (p.hair === 'fringe') {
      /* dark wavy bangs over the forehead */
      var bangs = new Path2D();
      bangs.moveTo(cx - hw * 0.9, top + 34);
      bangs.bezierCurveTo(cx - hw * 0.54, top - 6, cx - hw * 0.08, top - 8, cx + hw * 0.32, top - 2);
      bangs.bezierCurveTo(cx + hw * 0.62, top + 2, cx + hw * 0.84, top + 22, cx + hw * 0.9, top + 46);
      bangs.bezierCurveTo(cx + hw * 0.74, top + 48, cx + hw * 0.62, top + 54, cx + hw * 0.5, top + 48);
      bangs.bezierCurveTo(cx + hw * 0.4, top + 66, cx + hw * 0.22, top + 68, cx + hw * 0.08, top + 50);
      bangs.bezierCurveTo(cx - hw * 0.08, top + 70, cx - hw * 0.28, top + 68, cx - hw * 0.4, top + 48);
      bangs.bezierCurveTo(cx - hw * 0.56, top + 62, cx - hw * 0.72, top + 56, cx - hw * 0.9, top + 34);
      bangs.closePath();
      ctx.save();
      ctx.fillStyle = INK;
      ctx.fill(bangs);
      ctx.strokeStyle = 'rgba(218,221,189,.78)';
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.36, top + 18);
      ctx.bezierCurveTo(cx - hw * 0.12, top + 6, cx + hw * 0.16, top + 7, cx + hw * 0.4, top + 18);
      ctx.stroke();
      ctx.restore();
    }
  }

  /* ---------- the portrait ---------- */

  A.drawPortrait = function (ctx, p) {
    var cx = p.cx, top = p.top, chin = p.chin, hw = p.halfW, h = chin - top;
    drawBackHair(ctx, p);
    drawBust(ctx, p);

    var fp = new Path2D();
    traceFace(fp, p, 0);
    ctx.save();
    ctx.fillStyle = PAPER;
    ctx.fill(fp);
    /* warm highlight along the left upper cheek, kept as a flat shape */
    ctx.clip(fp);
    ctx.fillStyle = 'rgba(238,240,218,.38)';
    ctx.beginPath();
    ctx.ellipse(cx - hw * 0.3, top + h * 0.6, hw * 0.26, h * 0.22, -0.20, 0, TAU);
    ctx.fill();
    ctx.restore();

    /* halftone shading on the other cheek and along the jaw */
    dottedFill(ctx, fp, { x: cx - 4, y: top + 24, w: hw + 16, h: h - 20 }, 6.4, 'rgba(13,20,14,.78)', function (gx, gy) {
      var nx = (gx - cx) / hw;
      var ny = (gy - top) / h;
      var side = Math.max(0, (nx - 0.30) / 0.72);
      var jawEdge = Math.max(0, (Math.abs(nx) - 0.58) / 0.42) * Math.max(0, (ny - 0.48) / 0.5);
      var band = Math.max(0, 1 - Math.abs(ny - 0.66) / 0.3) * 0.16;
      return 0.04 + side * 0.62 + jawEdge * 0.45 + band * Math.max(0, nx);
    }, 1.5, 59);

    /* hair shadow / warm temple shading */
    ctx.save();
    ctx.clip(fp);
    ctx.fillStyle = 'rgba(60,52,34,.11)';
    ctx.beginPath();
    ctx.ellipse(cx + hw * 0.68, top + h * 0.45, 28, 92, 0.12, 0, TAU);
    ctx.fill();
    ctx.restore();

    drawEyes(ctx, p);
    drawNose(ctx, p);
    drawMouth(ctx, p);

    if (p.mole) {
      ctx.fillStyle = 'rgba(12,18,14,.78)';
      ctx.beginPath(); ctx.arc(cx - p.eyeDX - 26, p.mouthY - 56, 2.2, 0, TAU); ctx.fill();
    }
    /* small chin crease */
    ctx.strokeStyle = 'rgba(12,18,14,.22)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 13, chin - 33);
    ctx.quadraticCurveTo(cx, chin - 28, cx + 13, chin - 33);
    ctx.stroke();

    drawFrontHair(ctx, p);
  };

  /* ---------- cached sprites ---------- */

  A.buildPortraitCache = function (preset, pxScale) {
    var ps = pxScale || 2;
    var cv = document.createElement('canvas');
    cv.width = Math.round(1000 * ps);
    cv.height = Math.round(720 * ps);
    var c = cv.getContext('2d');
    c.scale(ps, ps);
    A.drawPortrait(c, preset);
    return { canvas: cv, pxScale: ps };
  };

  A.buildAlignedTile = function (cache, T, size, bg) {
    size = size || 224;
    bg = bg || '#101711';
    var cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    var c = cv.getContext('2d');
    var s = size / 112;
    c.fillStyle = bg;
    c.fillRect(0, 0, size, size);
    c.save();
    c.beginPath();
    c.rect(0, 0, size, size);
    c.clip();
    /* halftone paper dust in the aligned backdrop */
    c.fillStyle = 'rgba(218,221,189,.10)';
    for (var gy = 2; gy < 112; gy += 4) {
      for (var gx = 2; gx < 112; gx += 4) {
        if (hash2(gx, gy, 13) > 0.42) {
          c.beginPath();
          c.arc(gx * s, gy * s, 1.05 * s, 0, TAU);
          c.fill();
        }
      }
    }
    c.transform(s, 0, 0, s, 0, 0);
    c.transform(T.a, T.b, -T.b, T.a, T.tx, T.ty);
    c.scale(1 / cache.pxScale, 1 / cache.pxScale);
    c.drawImage(cache.canvas, 0, 0);
    c.restore();
    return cv;
  };

  A.buildBackgroundCache = function (W, H) {
    var ps = 2;
    var cv = document.createElement('canvas');
    cv.width = W * ps; cv.height = H * ps;
    var c = cv.getContext('2d');
    c.scale(ps, ps);
    /* base */
    var grad = c.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#080e0a');
    grad.addColorStop(0.55, '#070c08');
    grad.addColorStop(1, '#060a07');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);
    /* halftone dust field */
    for (var gy = 16; gy < H; gy += 9) {
      for (var gx = 14; gx < W; gx += 9) {
        var k = A.hash2(gx, gy, 5);
        if (k > 0.35) {
          c.fillStyle = 'rgba(218,221,189,' + (0.025 + k * 0.05).toFixed(3) + ')';
          c.beginPath();
          c.arc(gx + (k - 0.5) * 3, gy + (A.hash2(gx, gy, 9) - 0.5) * 3, 0.55 + k * 0.75, 0, TAU);
          c.fill();
        }
      }
    }
    /* blueprint grid */
    c.strokeStyle = 'rgba(93,120,96,.085)';
    c.lineWidth = 0.8;
    c.beginPath();
    for (var x = 50; x < W; x += 50) { c.moveTo(x, 0); c.lineTo(x, H); }
    for (var y = 50; y < H; y += 50) { c.moveTo(0, y); c.lineTo(W, y); }
    c.stroke();
    /* double frame and registration crosses */
    c.strokeStyle = 'rgba(95,121,98,.34)';
    c.lineWidth = 1;
    c.strokeRect(16.5, 16.5, W - 33, H - 33);
    c.strokeStyle = 'rgba(95,121,98,.18)';
    c.strokeRect(24.5, 24.5, W - 49, H - 49);
    function plus(px, py, color, s) {
      c.strokeStyle = color; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(px - s, py); c.lineTo(px + s, py); c.moveTo(px, py - s); c.lineTo(px, py + s); c.stroke();
    }
    plus(31, 31, 'rgba(97,224,195,.72)', 7);
    plus(W - 31, 31, 'rgba(229,139,96,.66)', 7);
    plus(31, H - 31, 'rgba(97,224,195,.45)', 6);
    plus(W - 31, H - 31, 'rgba(229,139,96,.45)', 6);
    /* corner brackets */
    c.strokeStyle = 'rgba(218,221,189,.35)';
    c.lineWidth = 1.2;
    [[16, 16, 1, 1], [W - 16, 16, -1, 1], [16, H - 16, 1, -1], [W - 16, H - 16, -1, -1]].forEach(function (b) {
      c.beginPath();
      c.moveTo(b[0] + b[2] * 24, b[1]); c.lineTo(b[0], b[1]); c.lineTo(b[0], b[1] + b[3] * 24);
      c.stroke();
    });
    return cv;
  };

  /* expose a couple of internals for tests / screenshots */
  A.traceFace = traceFace;

  root.FaceArt = A;
  if (typeof module !== 'undefined' && module.exports) module.exports = A;
})(typeof globalThis !== 'undefined' ? globalThis : this);
