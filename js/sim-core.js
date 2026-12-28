/* FACE//PRINT — pure simulation core. No DOM, no canvas, no network. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.FaceSimCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var WORLD = { w: 1000, h: 720 };

  /* The archive plate is drawn at this world rect. Pointer coordinates are
     converted back into source pixels with the same numbers. */
  var SOURCE = {
    width: 505,
    height: 810,
    plate: { x: 410, y: 48, w: 400, h: 641.6 },
    /* Face region in original plate pixels: brow-line to chin, cheek to cheek. */
    face: { x: 152, y: 102, w: 216, h: 278 },
  };

  var DETECTION = { minIoU: 0.50, minBoxPx: 24 };

  /* InsightFace / ArcFace style 5-point template for a 112×112 crop. */
  var CANONICAL_112 = [
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041],
  ];

  /* Targets used by the calibration view. They match drawPortrait(). */
  var EYE_DISTANCE_WORLD = 122;
  var EYE_DISTANCE_CANON = CANONICAL_112[1][0] - CANONICAL_112[0][0];
  var CANON_PER_WORLD = EYE_DISTANCE_CANON / EYE_DISTANCE_WORLD;

  var ANCHORS = [
    { key: 'leftEye', id: '01', label: '左眼瞳孔', hint: '画面左侧那只眼的瞳孔中心', x: 439, y: 306, tol: 19 },
    { key: 'rightEye', id: '02', label: '右眼瞳孔', hint: '画面右侧那只眼的瞳孔中心', x: 561, y: 306, tol: 19 },
    { key: 'noseTip', id: '03', label: '鼻尖', hint: '鼻子最下端的中心点', x: 500, y: 384, tol: 21 },
    { key: 'mouthLeft', id: '04', label: '左嘴角', hint: '嘴唇左端的闭合点', x: 446, y: 450, tol: 18 },
    { key: 'mouthRight', id: '05', label: '右嘴角', hint: '嘴唇右端的闭合点', x: 554, y: 450, tol: 18 },
  ];

  /* ---------- small utilities ---------- */

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function round(v, d) { var p = Math.pow(10, d || 0); return Math.round(v * p) / p; }

  function rectFromPoints(x1, y1, x2, y2) {
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1),
    };
  }

  function centerOf(rect) { return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }; }
  function areaOf(rect) { return Math.max(0, rect.w) * Math.max(0, rect.h); }

  function intersectionArea(a, b) {
    var x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    var x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  }

  function iou(a, b) {
    var inter = intersectionArea(a, b);
    var union = areaOf(a) + areaOf(b) - inter;
    return union > 1e-9 ? inter / union : 0;
  }

  /* ---------- source image mapping ---------- */

  function plateRect() {
    return { x: SOURCE.plate.x, y: SOURCE.plate.y, w: SOURCE.plate.w, h: SOURCE.plate.h };
  }

  function sourcePointToWorld(sx, sy) {
    return {
      x: SOURCE.plate.x + (sx / SOURCE.width) * SOURCE.plate.w,
      y: SOURCE.plate.y + (sy / SOURCE.height) * SOURCE.plate.h,
    };
  }

  function worldPointToSource(wx, wy) {
    return {
      x: ((wx - SOURCE.plate.x) / SOURCE.plate.w) * SOURCE.width,
      y: ((wy - SOURCE.plate.y) / SOURCE.plate.h) * SOURCE.height,
    };
  }

  function faceGroundTruth() {
    var x1 = SOURCE.plate.x + (SOURCE.face.x / SOURCE.width) * SOURCE.plate.w;
    var y1 = SOURCE.plate.y + (SOURCE.face.y / SOURCE.height) * SOURCE.plate.h;
    var x2 = SOURCE.plate.x + ((SOURCE.face.x + SOURCE.face.w) / SOURCE.width) * SOURCE.plate.w;
    var y2 = SOURCE.plate.y + ((SOURCE.face.y + SOURCE.face.h) / SOURCE.height) * SOURCE.plate.h;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  /* ---------- capture / detection ---------- */

  function evaluateDetection(box, gt) {
    gt = gt || faceGroundTruth();
    var overlap = iou(box, gt);
    var passed = overlap >= DETECTION.minIoU;
    var confidence = passed ? clamp(0.91 + (overlap - DETECTION.minIoU) * 0.2, 0.91, 0.985) : 0;
    var reason = '';
    if (!passed) {
      var ratio = areaOf(box) / Math.max(1, areaOf(gt));
      var bc = centerOf(box), gc = centerOf(gt);
      var offset = Math.hypot(bc.x - gc.x, bc.y - gc.y) / Math.max(gt.w, gt.h);
      if (ratio < 0.55) reason = '框太小：额头或下颌被切掉了，关键点会丢。';
      else if (ratio > 2.05) reason = '框太大：头发、脖子和背景也进来了。';
      else if (offset > 0.22) reason = '位置偏了：让整张脸落在框内。';
      else reason = '还差一点：贴着眉弓上方到下颌，再收一收。';
    }
    return {
      iou: overlap,
      passed: passed,
      confidence: confidence,
      reason: reason,
      threshold: DETECTION.minIoU,
    };
  }

  /* ---------- 2D similarity transform ---------- */
  /* x' = a*x - b*y + tx ; y' = b*x + a*y + ty  (rotation + uniform scale + translation) */

  function fitSimilarity(src, dst) {
    if (!src || !dst || src.length !== dst.length || src.length < 2) {
      throw new Error('fitSimilarity needs two point arrays of equal length (>= 2)');
    }
    var n = src.length;
    var sx = 0, sy = 0, dx = 0, dy = 0, i;
    for (i = 0; i < n; i++) {
      sx += src[i].x; sy += src[i].y; dx += dst[i].x; dy += dst[i].y;
    }
    sx /= n; sy /= n; dx /= n; dy /= n;
    var A = 0, B = 0, denom = 0;
    for (i = 0; i < n; i++) {
      var px = src[i].x - sx, py = src[i].y - sy;
      var qx = dst[i].x - dx, qy = dst[i].y - dy;
      A += px * qx + py * qy;
      B += px * qy - py * qx;
      denom += px * px + py * py;
    }
    if (denom < 1e-12) throw new Error('fitSimilarity: source points are degenerate');
    var a = A / denom;
    var b = B / denom;
    var tx = dx - (a * sx - b * sy);
    var ty = dy - (b * sx + a * sy);
    var T = { a: a, b: b, tx: tx, ty: ty };
    var err = 0;
    for (i = 0; i < n; i++) {
      var p = applySimilarity(T, src[i]);
      err += (p.x - dst[i].x) * (p.x - dst[i].x) + (p.y - dst[i].y) * (p.y - dst[i].y);
    }
    T.rmse = Math.sqrt(err / n);
    T.scale = Math.sqrt(a * a + b * b);
    T.rotationDeg = Math.atan2(b, a) * 180 / Math.PI;
    return T;
  }

  function applySimilarity(T, p) {
    return { x: T.a * p.x - T.b * p.y + T.tx, y: T.b * p.x + T.a * p.y + T.ty };
  }

  function invertSimilarity(T, p) {
    var x = p.x - T.tx, y = p.y - T.ty;
    var det = T.a * T.a + T.b * T.b;
    return { x: (T.a * x + T.b * y) / det, y: (-T.b * x + T.a * y) / det };
  }

  /* ---------- calibration anchors ---------- */

  function toleranceFor(anchor, fitScale, nominalScale) {
    nominalScale = nominalScale || 0.78;
    /* Keep the click target physically usable on small screens: scale the
       world-space tolerance inversely when the canvas is rendered smaller. */
    fitScale = fitScale || nominalScale;
    return anchor.tol * Math.max(1, nominalScale / Math.max(0.2, fitScale));
  }

  function evaluateAnchor(click, anchor, fitScale, nominalScale) {
    if (!click) return { ok: false, dist: Infinity, tol: 0, errorCanon: Infinity };
    var tol = toleranceFor(anchor, fitScale, nominalScale);
    var dist = Math.hypot(click.x - anchor.x, click.y - anchor.y);
    return {
      ok: dist <= tol,
      dist: dist,
      tol: tol,
      errorCanon: dist * CANON_PER_WORLD,
    };
  }

  function alignmentTransform(points) {
    var dst = CANONICAL_112.map(function (p) { return { x: p[0], y: p[1] }; });
    return fitSimilarity(points, dst);
  }

  function alignmentResidual(T, points) {
    var dst = CANONICAL_112.map(function (p) { return { x: p[0], y: p[1] }; });
    var total = 0;
    for (var i = 0; i < points.length; i++) {
      var p = applySimilarity(T, points[i]);
      total += (p.x - dst[i].x) * (p.x - dst[i].x) + (p.y - dst[i].y) * (p.y - dst[i].y);
    }
    return Math.sqrt(total / points.length);
  }

  /* ---------- vectors / matching ---------- */

  function dot(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }
  function norm(a) { return Math.sqrt(dot(a, a)); }
  function normalize(a) {
    var n = norm(a);
    if (n < 1e-12) return a.slice();
    return a.map(function (v) { return v / n; });
  }
  function cosine(a, b) {
    var na = norm(a), nb = norm(b);
    if (na < 1e-12 || nb < 1e-12) return 0;
    return dot(a, b) / (na * nb);
  }
  function projectOrthogonal(v, basis) {
    var out = v.slice();
    for (var k = 0; k < basis.length; k++) {
      var u = basis[k];
      var d = dot(out, u);
      for (var i = 0; i < out.length; i++) out[i] -= d * u[i];
    }
    return out;
  }
  function addScaled(target, basis, scale) {
    for (var i = 0; i < target.length; i++) target[i] += basis[i] * scale;
  }

  function mulberry32(seed) {
    var t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      var r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function randomUnitVector(seedText, dim) {
    dim = dim || 512;
    var rng = mulberry32(typeof seedText === 'number' ? seedText : hashString(seedText));
    var raw = new Array(dim);
    for (var i = 0; i < dim; i++) {
      /* Sum of uniforms ≈ bell-shaped, centred at zero. */
      raw[i] = rng() + rng() + rng() + rng() - 2;
    }
    return normalize(raw);
  }

  /* Deterministic teaching vectors whose true cosine similarities are the
     numbers shown in the game. They are synthetic, not a trained model. */
  function buildEmbeddingSimulation() {
    var dim = 512;
    var P = randomUnitVector('probe::shenlan', dim);
    var rawA = randomUnitVector('gallery::hechuan', dim);
    var rawB = randomUnitVector('gallery::linwu', dim);
    var rawC = randomUnitVector('unknown::visitor-u04', dim);

    var e1 = normalize(projectOrthogonal(rawA, [P]));
    var e2 = normalize(projectOrthogonal(rawB, [P]));
    var e3 = normalize(projectOrthogonal(rawC, [P]));
    /* Make e1,e2,e3 mutually orthogonal for a clean 4D construction. */
    e2 = normalize(projectOrthogonal(e2, [P, e1]));
    e3 = normalize(projectOrthogonal(e3, [P, e1, e2]));
    var e4 = normalize(projectOrthogonal(randomUnitVector('unknown::extra', dim), [P, e1, e2, e3]));

    function mix(seedVec, s, orth) {
      var v = new Array(dim);
      var r = Math.sqrt(Math.max(0, 1 - s * s));
      for (var i = 0; i < dim; i++) v[i] = seedVec[i] * s + orth[i] * r;
      return v;
    }
    var G1 = mix(P, 0.782, e1);
    var G2 = mix(P, 0.286, e2);
    var G3 = mix(P, 0.214, e3);

    /* Q has chosen cosines with G1..G3 (0.438 / 0.317 / 0.269). */
    var Q = new Array(dim);
    for (var i = 0; i < dim; i++) Q[i] = 0;
    var a0 = 0.450;
    addScaled(Q, P, a0);
    var a1 = (0.438 - 0.782 * a0) / Math.sqrt(1 - 0.782 * 0.782);
    var a2 = (0.317 - 0.286 * a0) / Math.sqrt(1 - 0.286 * 0.286);
    var a3 = (0.269 - 0.214 * a0) / Math.sqrt(1 - 0.214 * 0.214);
    addScaled(Q, e1, a1); addScaled(Q, e2, a2); addScaled(Q, e3, a3);
    var partial = norm(Q);
    addScaled(Q, e4, Math.sqrt(Math.max(0, 1 - partial * partial)));
    Q = normalize(Q);

    var gallery = [
      { id: 'G-017', name: '沈岚', alias: 'SHEN LAN', preset: 'shenlan', vector: G1 },
      { id: 'G-042', name: '贺川', alias: 'HE CHUAN', preset: 'hechuan', vector: G2 },
      { id: 'G-108', name: '林雾', alias: 'LIN WU', preset: 'linwu', vector: G3 },
    ];
    return {
      dim: dim,
      probes: {
        shenlan: { vector: P, label: '沈岚', sub: '档案 G-017 · 查询向量' },
        unknown: { vector: Q, label: '未知访客', sub: '未登记 · U-04 · 查询向量' },
      },
      gallery: gallery,
    };
  }

  var EMBEDDING = buildEmbeddingSimulation();

  function matchScores(probeVector, galleryVectors) {
    return galleryVectors.map(function (g) { return cosine(probeVector, g); });
  }

  /* ---------- decision ---------- */

  var MATCH_CASES = [
    {
      id: 'query-01',
      probe: 'shenlan',
      name: '沈岚',
      tag: '档案回查 / 同人查询',
      hint: '查询 01：把分数和阈值都看清，再做决定。',
      correct: 0,
    },
    {
      id: 'query-02',
      probe: 'unknown',
      name: '未知访客',
      tag: '未登记访客 / U-04',
      hint: '查询 02：最高分没过阈值。系统能不能说“不知道”？',
      correct: -1,
    },
  ];
  var MATCH_THRESHOLD = 0.60;

  function decide(scores, threshold, gallery) {
    threshold = threshold == null ? MATCH_THRESHOLD : threshold;
    var bestIndex = 0, best = -Infinity;
    for (var i = 0; i < scores.length; i++) {
      if (scores[i] > best) { best = scores[i]; bestIndex = i; }
    }
    var accepted = best >= threshold;
    var nonBest = scores.filter(function (_, i) { return i !== bestIndex; });
    var runnerUp = nonBest.length ? Math.max.apply(null, nonBest) : 0;
    return {
      index: accepted ? bestIndex : -1,
      bestIndex: bestIndex,
      best: best,
      threshold: threshold,
      accept: accepted,
      margin: best - threshold,
      runnerUp: runnerUp,
    };
  }

  function judgeSelection(selected, scores, threshold, gallery) {
    var d = decide(scores, threshold, gallery);
    var correct = selected === d.index;
    var explanation = '';
    if (correct) {
      explanation = d.accept
        ? '最高分 ' + d.best.toFixed(3) + ' ≥ 阈值 ' + d.threshold.toFixed(2) + '，接受为 ' + gallery[d.bestIndex].name + '。'
        : '最高分 ' + d.best.toFixed(3) + ' < 阈值 ' + d.threshold.toFixed(2) + '，正确拒绝为无匹配。';
    } else if (d.accept) {
      if (selected === -1) explanation = '最高分 ' + d.best.toFixed(3) + ' 已经达到阈值，却选择了拒绝：这是一次误拒。';
      else explanation = '分数最高的是 ' + gallery[d.bestIndex].name + '（' + d.best.toFixed(3) + '），而不是当前选项：选人会选错身份。';
    } else {
      explanation = '最高分只有 ' + d.best.toFixed(3) + '，低于阈值 ' + d.threshold.toFixed(2) + '；硬选最像的人会造成误接受。应拒绝为无匹配。';
    }
    return { correct: correct, accept: d.accept, index: d.index, bestIndex: d.bestIndex, best: d.best, margin: d.margin, explanation: explanation };
  }

  function computeScores(probeVector, gallery) {
    return matchScores(probeVector, gallery.map(function (g) { return g.vector; }));
  }

  /* Plain deterministic white noise for the plate style. */
  function hash2(x, y, seed) {
    var h = (x * 374761393 + y * 668265263 + (seed || 0) * 2147483647) | 0;
    h = (h ^ (h >>> 13)) * 1274126177 | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  return {
    WORLD: WORLD,
    SOURCE: SOURCE,
    DETECTION: DETECTION,
    CANONICAL_112: CANONICAL_112,
    ANCHORS: ANCHORS,
    EYE_DISTANCE_WORLD: EYE_DISTANCE_WORLD,
    EYE_DISTANCE_CANON: EYE_DISTANCE_CANON,
    CANON_PER_WORLD: CANON_PER_WORLD,
    EMBEDDING: EMBEDDING,
    MATCH_CASES: MATCH_CASES,
    MATCH_THRESHOLD: MATCH_THRESHOLD,
    clamp: clamp,
    lerp: lerp,
    round: round,
    rectFromPoints: rectFromPoints,
    centerOf: centerOf,
    areaOf: areaOf,
    iou: iou,
    plateRect: plateRect,
    sourcePointToWorld: sourcePointToWorld,
    worldPointToSource: worldPointToSource,
    faceGroundTruth: faceGroundTruth,
    evaluateDetection: evaluateDetection,
    fitSimilarity: fitSimilarity,
    applySimilarity: applySimilarity,
    invertSimilarity: invertSimilarity,
    toleranceFor: toleranceFor,
    evaluateAnchor: evaluateAnchor,
    alignmentTransform: alignmentTransform,
    alignmentResidual: alignmentResidual,
    dot: dot,
    norm: norm,
    normalize: normalize,
    cosine: cosine,
    mulberry32: mulberry32,
    hashString: hashString,
    randomUnitVector: randomUnitVector,
    buildEmbeddingSimulation: buildEmbeddingSimulation,
    computeScores: computeScores,
    decide: decide,
    judgeSelection: judgeSelection,
    hash2: hash2,
  };
});
