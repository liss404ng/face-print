/* Unit tests for the pure simulation core. Run: node tests/core.test.cjs */
const assert = require('node:assert/strict');
const C = require('../js/sim-core.js');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed += 1; console.log('  ok  ' + name); }
  catch (err) { failures.push(name + ': ' + err.message); console.error('FAIL  ' + name + '\n      ' + err.message); }
}
function near(actual, expected, tol, label) {
  assert.ok(Math.abs(actual - expected) <= tol, (label || 'value') + ' expected ' + expected + ' ± ' + tol + ', got ' + actual);
}

/* ---------- geometry & detection ---------- */
test('IoU: identical, partial, disjoint, degenerate rectangles', () => {
  const r = { x: 0, y: 0, w: 10, h: 10 };
  assert.equal(C.iou(r, r), 1);
  near(C.iou(r, { x: 5, y: 0, w: 10, h: 10 }), 50 / 150, 1e-12, 'partial IoU');
  near(C.iou(r, { x: 5, y: 0, w: 10, h: 10 }), C.iou({ x: 5, y: 0, w: 10, h: 10 }, r), 1e-12, 'symmetric IoU');
  assert.equal(C.iou(r, { x: 30, y: 30, w: 5, h: 5 }), 0);
  assert.equal(C.iou({ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 0, h: 0 }), 0);
});

test('detection: a tight face box passes with high confidence', () => {
  const gt = C.faceGroundTruth();
  const res = C.evaluateDetection(gt, gt);
  assert.equal(res.iou, 1);
  assert.equal(res.passed, true);
  assert.equal(res.confidence, 0.985);
  assert.equal(res.threshold, 0.5);
  assert.equal(res.reason, '');
});

test('detection: a tiny box fails and explains the crop problem', () => {
  const gt = C.faceGroundTruth();
  const tiny = { x: gt.x + gt.w * 0.3, y: gt.y + gt.h * 0.3, w: gt.w * 0.35, h: gt.h * 0.35 };
  const res = C.evaluateDetection(tiny, gt);
  assert.equal(res.passed, false);
  assert.equal(res.confidence, 0);
  assert.match(res.reason, /框太小/);
});

test('detection: an over-wide box fails and explains the extra background', () => {
  const gt = C.faceGroundTruth();
  const big = C.rectFromPoints(gt.x - gt.w * 0.8, gt.y - gt.h * 0.8, gt.x + gt.w * 1.8, gt.y + gt.h * 1.8);
  const res = C.evaluateDetection(big, gt);
  assert.equal(res.passed, false);
  assert.match(res.reason, /框太大/);
});

test('plate mapping is invertible and the ground-truth face sits inside the plate', () => {
  const p = C.sourcePointToWorld(252.5, 405);
  const back = C.worldPointToSource(p.x, p.y);
  near(back.x, 252.5, 1e-9, 'source x round-trip');
  near(back.y, 405, 1e-9, 'source y round-trip');
  const plate = C.plateRect();
  const gt = C.faceGroundTruth();
  assert.ok(gt.x > plate.x && gt.y > plate.y);
  assert.ok(gt.x + gt.w < plate.x + plate.w && gt.y + gt.h < plate.y + plate.h);
  near(gt.w / gt.h, C.SOURCE.face.w / C.SOURCE.face.h, 1e-4, 'plate preserves the face aspect ratio');
});

/* ---------- similarity alignment ---------- */
test('similarity fit recovers rotation, uniform scale and translation', () => {
  const scale = 1.6, deg = 30, rad = deg * Math.PI / 180, tx = 20, ty = -11;
  const truth = { a: scale * Math.cos(rad), b: scale * Math.sin(rad), tx, ty };
  const src = [
    { x: 0, y: 0 }, { x: 20, y: 4 }, { x: 8, y: 17 }, { x: -5, y: 9 }, { x: 26, y: -3 },
  ];
  const dst = src.map((p) => C.applySimilarity(truth, p));
  const T = C.fitSimilarity(src, dst);
  near(T.a, truth.a, 1e-10, 'a');
  near(T.b, truth.b, 1e-10, 'b');
  near(T.tx, tx, 1e-9, 'tx');
  near(T.ty, ty, 1e-9, 'ty');
  near(T.scale, scale, 1e-10, 'scale');
  near(T.rotationDeg, deg, 1e-9, 'rotation');
  near(T.rmse, 0, 1e-9, 'rmse');
  const dummy = { a: 1, b: 0, tx: 0, ty: 0 };
  const inv = src.map((p) => C.invertSimilarity(T, C.applySimilarity(T, p)));
  inv.forEach((p, i) => { near(p.x, src[i].x, 1e-9); near(p.y, src[i].y, 1e-9); });
  assert.equal(C.applySimilarity(dummy, { x: 3, y: 4 }).x, 3);
});

test('similarity fit rejects bad input', () => {
  assert.throws(() => C.fitSimilarity([{ x: 0, y: 0 }], [{ x: 1, y: 1 }]), />= 2/);
  assert.throws(() => C.fitSimilarity([{ x: 2, y: 2 }, { x: 2, y: 2 }], [{ x: 0, y: 0 }, { x: 1, y: 0 }]), /degenerate/);
});

test('the five anchors map to the 112×112 ArcFace-style template', () => {
  const pts = C.ANCHORS.map((a) => ({ x: a.x, y: a.y }));
  const T = C.alignmentTransform(pts);
  /* The five stylised anchors are not an exact similarity image of the template
     (the mouth corners sit slightly wider), so the least-squares fit compromises
     between all five points instead of matching the eye-distance scale exactly. */
  assert.ok(T.scale > 0.27 && T.scale < 0.295, 'canonical px per world px should stay near the eye-distance ratio, got ' + T.scale);
  const residual = C.alignmentResidual(T, pts);
  assert.ok(residual > 0 && residual < 1.2, 'calibration anchors should align within ~1 px, got ' + residual);
  near(T.rmse, residual, 1e-9, 'fit rmse matches residual helper');
});

test('anchor tolerance widens on small canvases so touch targets stay usable', () => {
  const a = C.ANCHORS[0];
  assert.equal(C.toleranceFor(a, 0.78, 0.78), a.tol);
  assert.ok(C.toleranceFor(a, 0.4, 0.78) > C.toleranceFor(a, 0.6, 0.78));
  assert.equal(C.toleranceFor(a, 2.0, 0.78), a.tol);
  const small = C.evaluateAnchor({ x: a.x + 25, y: a.y }, a, 0.4, 0.78);
  assert.equal(small.ok, true, '25 world px should be forgiving at 0.4× scale');
  const desktop = C.evaluateAnchor({ x: a.x + 25, y: a.y }, a, 0.9, 0.78);
  assert.equal(desktop.ok, false, '25 world px must stay outside tolerance on desktop');
  assert.equal(C.evaluateAnchor(null, a).ok, false);
});

/* ---------- embeddings ---------- */
test('cosine similarity handles parallel, orthogonal, opposite and zero vectors', () => {
  near(C.cosine([1, 0, 0], [1, 0, 0]), 1, 1e-12);
  near(C.cosine([1, 0, 0], [0, 1, 0]), 0, 1e-12);
  near(C.cosine([1, 0, 0], [-1, 0, 0]), -1, 1e-12);
  assert.equal(C.cosine([0, 0, 0], [1, 0, 0]), 0);
  const n = C.normalize([3, 4]);
  near(n[0], 0.6, 1e-12); near(n[1], 0.8, 1e-12); near(C.norm(n), 1, 1e-12);
});

test('random unit vectors are deterministic and effectively orthogonal across seeds', () => {
  const a = C.randomUnitVector('seed::a', 512);
  const b = C.randomUnitVector('seed::a', 512);
  const c = C.randomUnitVector('seed::b', 512);
  assert.equal(a.length, 512);
  near(C.norm(a), 1, 1e-12, 'unit norm');
  assert.deepEqual(a.slice(0, 8), b.slice(0, 8));
  assert.ok(Math.abs(C.cosine(a, c)) < 0.2, 'independent seeds should not align');
});

test('synthetic embeddings are unit-length and carry the designed teaching cosines', () => {
  const sim = C.buildEmbeddingSimulation();
  const p1 = sim.probes.shenlan.vector;
  const p2 = sim.probes.unknown.vector;
  assert.equal(sim.gallery.length, 3);
  [p1, p2].concat(sim.gallery.map((g) => g.vector)).forEach((v) => {
    assert.equal(v.length, 512);
    near(C.norm(v), 1, 1e-9);
  });
  const s1 = C.computeScores(p1, sim.gallery);
  const s2 = C.computeScores(p2, sim.gallery);
  [0.782, 0.286, 0.214].forEach((want, i) => near(s1[i], want, 0.002, 'query 01 score ' + i));
  [0.438, 0.317, 0.269].forEach((want, i) => near(s2[i], want, 0.002, 'query 02 score ' + i));
  near(s1[0], 0.782, 0.001, 'same-person probe should match G-017');
});

/* ---------- threshold decision ---------- */
test('threshold rule accepts a best score at or above 0.60 and rejects below it', () => {
  const g = C.EMBEDDING.gallery;
  const s1 = C.computeScores(C.EMBEDDING.probes.shenlan.vector, g);
  const s2 = C.computeScores(C.EMBEDDING.probes.unknown.vector, g);
  const d1 = C.decide(s1, 0.60, g);
  assert.equal(d1.accept, true); assert.equal(d1.index, 0); assert.equal(d1.bestIndex, 0);
  near(d1.best, 0.782, 0.002); near(d1.margin, d1.best - 0.60, 1e-12);
  const d2 = C.decide(s2, 0.60, g);
  assert.equal(d2.accept, false); assert.equal(d2.index, -1); assert.equal(d2.bestIndex, 0);
  assert.ok(d2.best < 0.60);
  assert.equal(C.decide([0.60, 0.2, 0.1], 0.60, g).accept, true, 'equality counts as pass');
  assert.equal(C.decide([0.5999, 0.2, 0.1], 0.60, g).accept, false);
});

test('raising or lowering the threshold changes the decision (not the ranking)', () => {
  const g = C.EMBEDDING.gallery;
  const s1 = C.computeScores(C.EMBEDDING.probes.shenlan.vector, g);
  const s2 = C.computeScores(C.EMBEDDING.probes.unknown.vector, g);
  const strict = C.decide(s1, 0.80, g);
  assert.equal(strict.accept, false, '0.782 should fail a stricter 0.80 threshold');
  assert.equal(strict.bestIndex, 0, 'ranking is unchanged');
  const lenient = C.decide(s2, 0.40, g);
  assert.equal(lenient.accept, true, '0.438 would pass an overly lenient 0.40 threshold');
  assert.equal(lenient.index, 0);
});

test('judging explains acceptance, rejection, and both kinds of mistakes', () => {
  const g = C.EMBEDDING.gallery;
  const s1 = C.computeScores(C.EMBEDDING.probes.shenlan.vector, g);
  const s2 = C.computeScores(C.EMBEDDING.probes.unknown.vector, g);
  const ok1 = C.judgeSelection(0, s1, 0.60, g);
  assert.equal(ok1.correct, true); assert.match(ok1.explanation, /接受为 沈岚/);
  const ok2 = C.judgeSelection(-1, s2, 0.60, g);
  assert.equal(ok2.correct, true); assert.match(ok2.explanation, /正确拒绝为无匹配/);
  const wrongId = C.judgeSelection(1, s1, 0.60, g);
  assert.equal(wrongId.correct, false); assert.match(wrongId.explanation, /而不是当前选项/);
  const falseReject = C.judgeSelection(-1, s1, 0.60, g);
  assert.equal(falseReject.correct, false); assert.match(falseReject.explanation, /误拒/);
  const falseAccept = C.judgeSelection(0, s2, 0.60, g);
  assert.equal(falseAccept.correct, false); assert.match(falseAccept.explanation, /误接受/);
  const lenientMistake = C.judgeSelection(0, s2, 0.40, g);
  assert.equal(lenientMistake.correct, true, 'accepting a below-0.60 score would be the intended answer at T=0.40');
});

console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
