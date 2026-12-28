/* FACE//PRINT — Level 01 "锚点 / ANCHORS". Classic script; no modules, no network. */
(function () {
  'use strict';

  var C = window.FaceSimCore;
  var A = window.FaceArt;
  if (!C || !A) throw new Error('FaceSimCore / FaceArt must load before app.js');

  var W = C.WORLD.w, H = C.WORLD.h, TAU = Math.PI * 2;
  var COL = A.COLORS;
  var $ = function (id) { return document.getElementById(id); };
  var clamp = C.clamp;
  var PHASE_ORDER = ['capture', 'align', 'encode', 'match'];
  var PHASE_INDEX = { capture: 0, align: 1, encode: 2, match: 3 };
  var EXTRACT_MS = 2600;

  /* Shared world rectangles. Core.SOURCE.plate matches PLATE. */
  var PLATE = C.plateRect();
  var PV = { x: 408, y: 62, w: 412, h: 544 };        /* portrait viewport in world units */
  var PC = { x: 292, y: 60, w: 416, h: 549 };        /* portrait source crop in world units */
  var ALIGN_STRIP = { x: 408, y: 618, w: 412, h: 76 };

  var MATCH_CARDS = [
    { key: 'gallery', index: 0, rect: { x: 406, y: 188, w: 128, h: 286 } },
    { key: 'gallery', index: 1, rect: { x: 544, y: 188, w: 128, h: 286 } },
    { key: 'gallery', index: 2, rect: { x: 682, y: 188, w: 128, h: 286 } },
    { key: 'reject', index: -1, rect: { x: 820, y: 188, w: 128, h: 286 } },
  ];

  var CAMERAS = {
    capture: { x: 398, y: 36, w: 424, h: 666 },
    align: { x: 398, y: 54, w: 426, h: 652 },
    encode: { x: 398, y: 50, w: 438, h: 652 },
    match: { x: 396, y: 64, w: 570, h: 634 },
  };

  var PHASE_UI = {
    capture: {
      kicker: 'BRIEF / 任务简报', title: '先定位，再识别', tag: '目标 · 框出人脸',
      body: '底片上有 27 个预印编号——先忘掉它们。拖拽一个框，完整圈住画面中的人脸。',
      techTitle: '检测 ≠ 识别',
      techBody: '人脸检测只回答「脸在哪里」，输出边界框与置信度；它不知道你是谁。识别要在检测与对齐之后才发生。',
      techSource: '相关概念 · 人脸检测 / Face Detection',
      detailKicker: 'DETECTOR / 检测器', detailIndex: '01',
      label: '捕获', short: '框出人脸',
    },
    align: {
      kicker: 'BRIEF / 任务简报', title: '把脸摆正', tag: '目标 · 5 点相似变换',
      body: '在头像上依次落下 5 个锚点：两眼瞳孔、鼻尖、两嘴角。它们会把任意姿态的脸对齐到 112×112 模板。',
      techTitle: '5 点只负责对齐',
      techBody: '对齐用相似变换（旋转、等比缩放、平移）把关键点搬到模板上；它不改变五官比例，也不负责判断身份。ArcFace / InsightFace 一类流程常用 5 点模板。',
      techSource: '相关概念 · 人脸对齐 / 5-point Alignment',
      detailKicker: 'ALIGNER / 定标器', detailIndex: '02',
      label: '定标', short: '放置 5 个锚点',
    },
    encode: {
      kicker: 'BRIEF / 任务简报', title: '从像素到向量', tag: '目标 · 512 维特征',
      body: '对齐后的 112×112 切片将被压成 512 个浮点数。此后系统不再「看脸」，只比较向量。',
      techTitle: '人脸变成了什么？',
      techBody: '深度卷积网络把对齐头像映射成 embedding（特征向量）。训练时同一个人的向量被拉近、不同人的被推远；ArcFace 常用 512 维输出。',
      techSource: '相关概念 · 特征嵌入 / Face Embedding',
      detailKicker: 'ENCODER / 特征提取器', detailIndex: '03',
      label: '编码', short: '提取特征向量',
    },
    match: {
      kicker: 'BRIEF / 任务简报', title: '相信阈值', tag: '目标 · 两次阈值判定',
      body: '把查询向量与库里每个人逐一做余弦比对。看懂分数，也要看懂阈值，再决定选人还是拒绝。',
      techTitle: '阈值是一道选择题',
      techBody: '阈值不是 AI 的直觉，而是工程设定：最高分达到阈值才接受，否则诚实地说「无匹配」。0.60 是本关的教学阈值，真实系统会按模型、场景和风险调整。',
      techSource: '相关概念 · 阈值 / 误接受与误拒绝',
      detailKicker: 'MATCHER / 比对器', detailIndex: '04',
      label: '判定', short: '做两次阈值判定',
    },
  };

  /* ---------- DOM refs ---------- */
  var canvas = $('scene');
  var ctx = canvas.getContext('2d');
  var wrap = $('canvas-wrap');
  var stage = document.querySelector('.stage');
  var primaryBtn = $('btn-primary');
  var secondaryBtn = $('btn-secondary');
  var introOverlay = $('intro-overlay');
  var resultsOverlay = $('results-overlay');
  var archiveModal = $('archive-modal');
  var toastEl = $('toast');

  var dpr = 1, viewW = 0, viewH = 0;
  var fit = { scale: 0.78, ox: 0, oy: 0, camera: { x: 0, y: 0, w: W, h: H }, compact: false };
  var modalOpen = false, lastFocus = null, toastTimer = 0, lastFrameTs = 0, lastClockText = '';

  var archiveImg = new Image();
  var archiveReady = false;
  var bgCache = null;
  var shenlanCache = null, hechanChuanCache = null, linwuCache = null, visitorCache = null;
  var probeTile = null;
  var galleryTiles = [null, null, null];
  var unknownTile = null;

  /* Debug / E2E handle (not used by gameplay). */
  var debug = {
    ready: false,
    version: '1.0',
    Core: C,
    Art: A,
    get state() { return state; },
    get fit() { return fit; },
    PLATE: PLATE,
    PV: PV,
    PC: PC,
    MATCH_CARDS: MATCH_CARDS,
    worldToClient: function (wx, wy) {
      var rect = canvas.getBoundingClientRect();
      computeView();
      return { x: rect.left + fit.ox + wx * fit.scale, y: rect.top + fit.oy + wy * fit.scale };
    },
    clientToWorld: function (cx, cy) {
      var rect = canvas.getBoundingClientRect();
      computeView();
      return { x: (cx - rect.left - fit.ox) / fit.scale, y: (cy - rect.top - fit.oy) / fit.scale };
    },
    cardRect: function (i) { return MATCH_CARDS[i].rect; },
    wrap: function (text, maxW, font) {
      var probe = document.createElement('canvas').getContext('2d');
      probe.font = font;
      return wrapText(probe, text, maxW);
    },
  };
  window.__FP__ = debug;

  function createInitialState() {
    return {
      screen: 'intro',
      phase: 'capture',
      running: false,
      elapsedMs: 0,
      cursor: { x: 0, y: 0, inside: false },
      capture: {
        box: null, dragging: null, hoverInside: false,
        attempts: 0, passed: false, result: null, firstTry: false,
      },
      align: {
        points: [null, null, null, null, null],
        errors: [null, null, null, null, null],
        active: 0, attempts: 0, done: false, transform: null, rmse: null, bad: null,
      },
      encode: { status: 'idle', progress: 0, startAt: 0, tickSound: 0 },
      match: {
        round: 0, phase: 'choosing', selected: null,
        currentScores: null, revealAt: 0,
        attempts: [0, 0], firstTry: [null, null],
        lastJudge: null, completedRounds: 0, hover: -1,
      },
      results: null,
    };
  }
  var state = createInitialState();

  /* ---------- small utils ---------- */
  function pad2(v) { return String(v).padStart(2, '0'); }
  function fmtTime(ms) {
    var sec = Math.max(0, Math.floor(ms / 1000));
    return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60);
  }
  function easeOutCubic(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function p2v(p) {
    return { x: PV.x + ((p.x - PC.x) / PC.w) * PV.w, y: PV.y + ((p.y - PC.y) / PC.h) * PV.h };
  }
  function viewScaleForPortrait() { return PV.w / PC.w; }
  function pointInRect(p, r) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
  function clampToRect(p, r) {
    return { x: clamp(p.x, r.x, r.x + r.w), y: clamp(p.y, r.y, r.y + r.h) };
  }

  /* ---------- canvas view transform (single source for draw + pointer) ---------- */
  function computeView() {
    var compact = viewW < 640;
    var cam;
    if (compact && state.screen === 'playing' && CAMERAS[state.phase]) cam = CAMERAS[state.phase];
    else cam = { x: 0, y: 0, w: W, h: H };
    var s = Math.min(viewW / cam.w, viewH / cam.h);
    fit.compact = compact;
    fit.camera = cam;
    fit.scale = s;
    fit.ox = (viewW - cam.w * s) / 2 - cam.x * s;
    fit.oy = (viewH - cam.h * s) / 2 - cam.y * s;
  }

  function resizeCanvas() {
    var rect = wrap.getBoundingClientRect();
    viewW = Math.max(1, rect.width);
    viewH = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    computeView();
  }

  function eventWorld(e) {
    computeView();
    var rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - fit.ox) / fit.scale,
      y: (e.clientY - rect.top - fit.oy) / fit.scale,
    };
  }

  /* ---------- draw helpers ---------- */
  function label(c, text, x, y, font, color, align) {
    c.save();
    c.font = font;
    c.fillStyle = color;
    c.textAlign = align || 'left';
    c.textBaseline = 'middle';
    c.fillText(text, x, y);
    c.restore();
  }

  function wrapText(c, text, maxW) {
    var out = [];
    var paragraphs = String(text).split('\n');
    var tokenRe = /[A-Za-z0-9_.+\-=/×→≥<>=]+|\s+|[\s\S]/g;
    var closing = '，。、；：！？）」』”’%,.;:!?)';
    for (var pi = 0; pi < paragraphs.length; pi++) {
      var para = paragraphs[pi];
      if (!para) { out.push(''); continue; }
      var beforePara = out.length;
      var tokens = para.match(tokenRe) || [];
      var line = '';
      for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (tok === ' ' && line === '') continue;
        /* Closing punctuation never starts a new line: hang it on the previous line. */
        if (closing.indexOf(tok) >= 0 && line === '' && out.length > beforePara) {
          out[out.length - 1] += tok;
          continue;
        }
        var test = line + tok;
        if (c.measureText(test).width > maxW && line.trim() !== '') {
          if (closing.indexOf(tok) >= 0) {
            out.push(test.trim());
            line = '';
          } else {
            out.push(line.trim());
            line = /^\s+$/.test(tok) ? '' : tok;
          }
        } else {
          line = test;
        }
      }
      if (line.trim() !== '') out.push(line.trim());
    }
    return out;
  }

  function drawWrapped(c, text, x, y, maxW, lineH, font, color) {
    c.save();
    c.font = font;
    c.fillStyle = color;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    var lines = wrapText(c, text, maxW);
    for (var i = 0; i < lines.length; i++) c.fillText(lines[i], x, y + i * lineH);
    c.restore();
    return y + lines.length * lineH;
  }

  function drawWrappedRight(c, text, x, y, maxW, lineH, font, color) {
    c.save();
    c.font = font;
    c.fillStyle = color;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    var lines = wrapText(c, text, maxW);
    for (var i = 0; i < lines.length; i++) c.fillText(lines[i], x, y + i * lineH);
    c.restore();
    return y + lines.length * lineH;
  }

  function panel(c, x, y, w, h, fill, stroke) {
    A.notchedRect(c, x, y, w, h, 7);
    c.fillStyle = fill || 'rgba(10,17,11,.88)';
    c.fill();
    c.strokeStyle = stroke || COL.line;
    c.lineWidth = 1;
    c.stroke();
  }

  function tagChip(c, text, x, y, opts) {
    opts = opts || {};
    var font = opts.font || A.font.mono(10, 700);
    var padX = opts.padX == null ? 7 : opts.padX;
    var h = opts.h || 20;
    c.save();
    c.font = font;
    var w = opts.w || Math.ceil(c.measureText(text).width + padX * 2);
    var xx = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
    A.notchedRect(c, xx, y - h / 2, w, h, 4);
    c.fillStyle = opts.fill || 'rgba(8,13,9,.88)';
    c.fill();
    c.strokeStyle = opts.stroke || COL.line2;
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = opts.color || COL.cream;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(text, xx + (opts.align === 'center' ? (w - c.measureText(text).width) / 2 : padX), y + 0.5);
    c.restore();
    return { x: xx, y: y - h / 2, w: w, h: h };
  }

  /* ---------- sprites ---------- */
  function initSprites() {
    bgCache = A.buildBackgroundCache(W, H);
    var ps = 2;
    shenlanCache = A.buildPortraitCache(A.PRESETS.shenlan, ps);
    hechanChuanCache = A.buildPortraitCache(A.PRESETS.hechuan, ps);
    linwuCache = A.buildPortraitCache(A.PRESETS.linwu, ps);
    visitorCache = A.buildPortraitCache(A.PRESETS.visitor, ps);
    rebuildGalleryTiles();
    unknownTile = A.buildAlignedTile(visitorCache, A.idealTransform(A.PRESETS.visitor, C));
    probeTile = null;
  }

  function rebuildGalleryTiles() {
    var presets = [A.PRESETS.shenlan, A.PRESETS.hechuan, A.PRESETS.linwu];
    var caches = [shenlanCache, hechanChuanCache, linwuCache];
    for (var i = 0; i < 3; i++) {
      galleryTiles[i] = A.buildAlignedTile(caches[i], A.idealTransform(presets[i], C));
    }
  }

  function ensureProbeTile() {
    if (probeTile || !state.align.transform) return;
    probeTile = A.buildAlignedTile(shenlanCache, state.align.transform);
  }

  function loadArchive() {
    archiveImg.onload = function () {
      archiveReady = true;
      debug.ready = true;
    };
    archiveImg.onerror = function () {
      archiveReady = false;
      debug.ready = true;
      setLog('底片原件加载失败；画布将显示占位图。', 'warn');
    };
    archiveImg.src = window.FACE_ARCHIVE_SRC || 'assets/archive-source.png';
    if (archiveImg.complete && archiveImg.naturalWidth > 0) { archiveReady = true; debug.ready = true; }
  }

  /* ---------- log / toast / hints ---------- */
  function setLog(text, type) {
    var el = $('log-text');
    el.textContent = text;
    el.style.color = type === 'warn' || type === 'bad' ? '#ff9a8f' : type === 'good' ? '#9af1dd' : '';
    $('log-clock').textContent = 'T+' + fmtTime(state.elapsedMs);
  }

  function showToast(text, type) {
    toastEl.textContent = text;
    toastEl.className = 'toast' + (type ? ' is-' + type : '');
    // restart entry transition
    void toastEl.offsetWidth;
    toastEl.className = 'toast is-show' + (type ? ' is-' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = 'toast' + (type ? ' is-' + type : ''); }, 2400);
  }

  /* ---------- state transitions ---------- */
  function startGame() {
    state = createInitialState();
    probeTile = null;
    state.screen = 'playing';
    state.running = true;
    state.elapsedMs = 0;
    state.phase = 'capture';
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    computeView();
    setLog('底片 027 已接入。拖拽一个框，完整圈住人脸。', 'info');
    showToast('底片已接入 // PHASE 01 捕获', 'good');
    renderUI();
    try { canvas.focus({ preventScroll: true }); } catch (err) { canvas.focus(); }
  }

  function resetGame() {
    state = createInitialState();
    probeTile = null;
    modalOpen = false;
    archiveModal.hidden = true;
    document.body.classList.remove('modal-open');
    computeView();
    setLog('系统已重置。点击「接入底片 027」重新开始。', 'info');
    renderUI();
  }

  function enterPhase(phase) {
    state.phase = phase;
    computeView();
    renderUI();
  }

  function beginAlign() {
    enterPhase('align');
    addLog('边界已锁定。依次点击 5 个锚点：左眼瞳孔 → 右眼瞳孔 → 鼻尖 → 左嘴角 → 右嘴角。', 'info');
    showToast('阶段 02 // 5 点定标', 'good');
  }

  function undoAnchor() {
    if (state.phase !== 'align') return;
    var pts = state.align.points, k = -1;
    for (var i = pts.length - 1; i >= 0; i--) if (pts[i]) { k = i; break; }
    if (k < 0) return;
    pts[k] = null; state.align.errors[k] = null;
    state.align.active = k;
    state.align.done = false;
    state.align.transform = null;
    state.align.rmse = null;
    addLog('已撤回锚点 ' + C.ANCHORS[k].id + '「' + C.ANCHORS[k].label + '」，请重新落点。', 'info');
    renderUI();
  }

  function handleAlignClick(world) {
    var al = state.align;
    if (al.done || al.active >= C.ANCHORS.length) return;
    // Only clicks on the calibration viewport are considered.
    if (world.x < PC.x || world.x > PC.x + PC.w || world.y < PC.y || world.y > PC.y + PC.h) return;
    var anchor = C.ANCHORS[al.active];
    var ev = C.evaluateAnchor(world, anchor, fit.scale);
    al.attempts++;
    if (!ev.ok) {
      al.bad = { x: world.x, y: world.y, idx: al.active, at: nowTs() };
      var dx = world.x - anchor.x, dy = world.y - anchor.y;
      var hint = Math.abs(dx) > Math.abs(dy) * 1.2 ? (dx > 0 ? '向右偏了' : '向左偏了') : (dy > 0 ? '偏下' : '偏上');
      var msg = anchor.id + ' ' + anchor.label + '：落点' + hint + '了，再靠近一点。';
      addLog(msg, 'warn');
      showToast(msg, 'bad');
      renderUI();
      return;
    }
    al.points[al.active] = { x: world.x, y: world.y };
    al.errors[al.active] = ev.errorCanon;
    al.bad = null;
    addLog('锚点 ' + anchor.id + '「' + anchor.label + '」已锁定。残差 ' + ev.errorCanon.toFixed(1) + 'px。', 'good');
    showToast('锚点 ' + anchor.id + ' 已锁定 // 残差 ' + ev.errorCanon.toFixed(1) + 'px', 'good');
    var next = -1;
    for (var i = 0; i < al.points.length; i++) if (!al.points[i]) { next = i; break; }
    if (next === -1) {
      al.active = al.points.length;
      al.done = true;
      al.transform = C.alignmentTransform(al.points);
      al.rmse = C.alignmentResidual(al.transform, al.points);
      probeTile = null;
      addLog('5 点定标完成。相似变换残差 ' + al.rmse.toFixed(2) + 'px，112×112 对齐模板已备好。', 'good');
      showToast('全部锚点已锁定 // 可以生成对齐切片', 'good');
    } else {
      al.active = next;
    }
    renderUI();
  }

  function beginEncode() {
    ensureProbeTile();
    state.phase = 'encode';
    state.encode = { status: 'idle', progress: 0, startAt: 0 };
    computeView();
    addLog('对齐切片已生成：112×112。点击「提取 512 维特征」运行卷积编码。', 'info');
    showToast('阶段 03 // 特征编码', 'good');
    renderUI();
  }

  function startExtraction() {
    if (state.phase !== 'encode' || state.encode.status !== 'idle') return;
    state.encode.status = 'running';
    state.encode.progress = 0;
    state.encode.startAt = nowTs();
    addLog('编码器运行中：112×112×3 切片 → 512 维 embedding……', 'info');
    showToast('卷积编码器运行中', '');
    renderUI();
  }

  function finishExtraction() {
    if (state.encode.status !== 'running') return;
    state.encode.status = 'done';
    state.encode.progress = 1;
    addLog('特征提取完成：512 个浮点数，L2 模长 = 1.000。查询向量已就绪。', 'good');
    showToast('编码完成 // 512 维向量已就绪', 'good');
    renderUI();
  }

  function rescanExtraction() {
    if (state.phase !== 'encode' || state.encode.status !== 'done') return;
    state.encode.status = 'idle';
    state.encode.progress = 0;
    addLog('已清除本次 embedding，可重新扫描。', 'info');
    renderUI();
  }

  function startMatch() {
    state.phase = 'match';
    state.match.round = 0;
    state.match.phase = 'choosing';
    state.match.selected = null;
    state.match.lastJudge = null;
    state.match.completedRounds = 0;
    state.match.attempts = [0, 0];
    state.match.firstTry = [null, null];
    state.match.hover = -1;
    openMatchRound(0);
    addLog('进入比对。查询 01：沈岚（档案 G-017 回查）。读分数，对照 T=0.60 再判定。', 'info');
    showToast('阶段 04 // 比对与阈值判定', 'good');
    computeView();
    renderUI();
  }

  function openMatchRound(round) {
    var m = state.match;
    m.round = round;
    m.phase = 'choosing';
    m.selected = null;
    m.lastJudge = null;
    m.hover = -1;
    m.currentScores = C.computeScores(C.EMBEDDING.probes[C.MATCH_CASES[round].probe].vector, C.EMBEDDING.gallery);
    m.revealAt = nowTs();
  }

  function handleMatchSelection(idx) {
    var m = state.match;
    if (state.phase !== 'match' || m.phase !== 'choosing') return;
    if (m.selected === idx) return;
    m.selected = idx;
    var text = idx === -1 ? '无匹配（REJECT）' : (C.EMBEDDING.gallery[idx].id + ' ' + C.EMBEDDING.gallery[idx].name);
    addLog('已选择判定：' + text + '。按「确认判定」提交。', 'info');
    renderUI();
  }

  function submitMatchDecision() {
    var m = state.match;
    if (state.phase !== 'match' || m.phase !== 'choosing' || m.selected === null || !m.currentScores) return;
    var judge = C.judgeSelection(m.selected, m.currentScores, C.MATCH_THRESHOLD, C.EMBEDDING.gallery);
    if (m.attempts[m.round] === 0) m.firstTry[m.round] = judge.correct;
    m.attempts[m.round]++;
    m.lastJudge = judge;
    m.phase = 'judged';
    if (judge.correct) {
      addLog('判定通过：' + judge.explanation, 'good');
      showToast('判定通过 // ' + (m.round === 0 ? '进入查询 02' : '关卡报告'), 'good');
    } else {
      addLog('判定未通过：' + judge.explanation, 'warn');
      showToast('未通过 // 看清最高分与阈值，再试一次', 'bad');
    }
    renderUI();
  }

  function retryMatchDecision() {
    var m = state.match;
    if (state.phase !== 'match' || m.phase !== 'judged' || m.lastJudge.correct) return;
    m.phase = 'choosing';
    m.selected = null;
    m.lastJudge = null;
    addLog('重新判定：选择一项后提交。', 'info');
    renderUI();
  }

  function continueAfterJudge() {
    var m = state.match;
    if (state.phase !== 'match' || m.phase !== 'judged' || !m.lastJudge || !m.lastJudge.correct) return;
    if (m.round === 0) {
      m.completedRounds = 1;
      openMatchRound(1);
      addLog('查询 02 已载入：未登记访客（U-04）。先算最高分，再对照阈值 0.60。', 'info');
      showToast('查询 02 // 未登记访客 U-04', '');
      computeView();
      renderUI();
    } else {
      m.completedRounds = 2;
      finishLevel();
    }
  }

  function computeRank() {
    var res = { score: 100, notes: [] };
    var capExtra = Math.max(0, state.capture.attempts - 1);
    if (capExtra > 0) { res.score -= Math.min(12, capExtra * 4); res.notes.push('检测框重画 ' + capExtra + ' 次'); }
    var rmse = state.align.rmse || 0;
    if (rmse > 3.6) { res.score -= 8; res.notes.push('对齐残差偏大'); }
    else if (rmse > 2.2) { res.score -= 3; res.notes.push('对齐残差可更小'); }
    var ft = 0;
    for (var i = 0; i < 2; i++) {
      if (state.match.firstTry[i] === true) ft++;
      else { res.score -= 10; res.notes.push('查询 0' + (i + 1) + ' 首次判定未通过'); }
    }
    res.score = Math.max(50, res.score);
    res.firstTryCorrect = ft;
    res.rank = res.score >= 95 ? 'S' : res.score >= 84 ? 'A' : res.score >= 70 ? 'B' : 'C';
    return res;
  }

  function finishLevel() {
    state.running = false;
    if (state.phase !== 'match') state.phase = 'match';
    var rank = computeRank();
    state.results = {
      iou: state.capture.result ? state.capture.result.iou : 0,
      rmse: state.align.rmse || 0,
      firstTry: rank.firstTryCorrect,
      timeMs: state.elapsedMs,
      score: rank.score,
      rank: rank.rank,
      notes: rank.notes,
    };
    state.screen = 'results';
    state.encode.progress = 1;
    state.match.completedRounds = 2;
    addLog('第一关完成。全流程用时 ' + fmtTime(state.elapsedMs) + '，评级 ' + rank.rank + '，教学得分 ' + rank.score + '。', 'good');
    /* The report card carries the rank itself; a floating toast would sit on top of it on small screens. */
    clearTimeout(toastTimer);
    toastEl.className = 'toast';
    renderUI();
  }

  function replayLevel() {
    state = createInitialState();
    probeTile = null;
    state.screen = 'playing';
    state.running = true;
    state.elapsedMs = 0;
    state.phase = 'capture';
    computeView();
    setLog('重新开始校准。拖拽框住人脸。', 'info');
    showToast('重新接入底片 027', 'good');
    renderUI();
    try { canvas.focus({ preventScroll: true }); } catch (err) { canvas.focus(); }
  }

  /* ---------- pointer events ---------- */
  function nowTs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function onPointerDown(e) {
    if (modalOpen) return;
    if (state.screen !== 'playing') return;
    var world = eventWorld(e);
    state.cursor = { x: world.x, y: world.y, inside: true };

    if (state.phase === 'capture') {
      if (state.capture.passed || e.button > 0) return;
      if (!pointInRect(world, PLATE)) return;
      var p = clampToRect(world, PLATE);
      state.capture.dragging = {
        pointerId: e.pointerId,
        startClientX: e.clientX, startClientY: e.clientY,
        startX: p.x, startY: p.y, curX: p.x, curY: p.y, moved: false,
      };
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }

    if (state.phase === 'align') {
      if (e.button > 0) return;
      e.preventDefault();
      handleAlignClick(world);
      return;
    }

    if (state.phase === 'match') {
      if (e.button > 0) return;
      var m = state.match;
      if (m.phase === 'choosing') {
        var hit = hitTestMatch(world);
        if (hit !== null) {
          e.preventDefault();
          var sel = hit === 3 ? -1 : hit;
          handleMatchSelection(sel);
        }
      }
    }
  }

  function onPointerMove(e) {
    var world = eventWorld(e);
    state.cursor.x = world.x;
    state.cursor.y = world.y;
    state.cursor.inside = world.x >= 0 && world.x <= W && world.y >= 0 && world.y <= H;

    var drag = state.capture.dragging;
    if (drag && drag.pointerId === e.pointerId && state.screen === 'playing' && state.phase === 'capture') {
      if (!drag.moved && Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) > 5) drag.moved = true;
      var p = clampToRect(world, PLATE);
      drag.curX = p.x; drag.curY = p.y;
      if (drag.moved) e.preventDefault();
      return;
    }

    if (state.phase === 'match' && state.match.phase === 'choosing') {
      var hit = hitTestMatch(world);
      var selIndex = hit === null ? -1 : hit;
      if (state.match.hover !== selIndex) {
        state.match.hover = selIndex;
        // No full DOM re-render; the canvas picks this up on the next frame.
      }
    }
  }

  function onPointerUp(e) {
    var drag = state.capture.dragging;
    if (!drag || drag.pointerId !== e.pointerId) {
      if (state.phase === 'match' && state.match.phase === 'choosing' && e.type === 'pointerup') {
        var hit = hitTestMatch(eventWorld(e));
        if (hit !== null && state.match.selected === null) {
          var sel = hit === 3 ? -1 : hit;
          handleMatchSelection(sel);
        }
      }
      return;
    }
    state.capture.dragging = null;
    try { if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (e.type === 'pointercancel') return;
    if (state.phase !== 'capture' || state.screen !== 'playing') return;
    if (!drag.moved) return;

    var box = C.rectFromPoints(drag.startX, drag.startY, drag.curX, drag.curY);
    if (box.w < 12 || box.h < 12) {
      addLog('框选太小，已忽略。拖出一个能包住整张脸的框。', 'warn');
      renderUI();
      return;
    }
    state.capture.box = box;
    state.capture.attempts++;
    state.capture.hoverInside = true;
    var gt = C.faceGroundTruth();
    var res = C.evaluateDetection(box, gt);
    state.capture.result = {
      iou: res.iou, passed: res.passed, confidence: res.confidence, reason: res.reason,
      threshold: res.threshold, box: { x: gt.x, y: gt.y, w: gt.w, h: gt.h },
      playerBox: { x: box.x, y: box.y, w: box.w, h: box.h },
    };
    state.capture.passed = res.passed;
    if (res.passed) {
      state.capture.firstTry = state.capture.attempts === 1;
      addLog('检测通过：IoU ' + res.iou.toFixed(2) + ' ≥ 0.50，置信度 ' + res.confidence.toFixed(3) + '。边界已锁定。', 'good');
      showToast('锁定成功 // IoU ' + res.iou.toFixed(2), 'good');
    } else {
      addLog('检测未通过：IoU ' + res.iou.toFixed(2) + ' < 0.50。' + res.reason, 'warn');
      showToast('IoU ' + res.iou.toFixed(2) + ' // 再试一次', 'bad');
    }
    renderUI();
  }

  function hitTestMatch(world) {
    for (var i = 0; i < MATCH_CARDS.length; i++) if (pointInRect(world, MATCH_CARDS[i].rect)) return i;
    return null;
  }

  /* ---------- primary / secondary buttons ---------- */
  function onPrimary() {
    if (state.screen === 'intro') { startGame(); return; }
    if (state.screen !== 'playing') return;
    switch (state.phase) {
      case 'capture':
        if (state.capture.passed) beginAlign();
        break;
      case 'align':
        if (state.align.done) beginEncode();
        break;
      case 'encode':
        if (state.encode.status === 'idle') startExtraction();
        else if (state.encode.status === 'done') startMatch();
        break;
      case 'match':
        if (state.match.phase === 'choosing') submitMatchDecision();
        else if (state.match.phase === 'judged') {
          if (state.match.lastJudge && state.match.lastJudge.correct) continueAfterJudge();
          else retryMatchDecision();
        }
        break;
    }
  }

  function onSecondary() {
    if (state.screen !== 'playing') return;
    if (state.phase === 'capture') {
      if (state.capture.dragging) return;
      state.capture.box = null; state.capture.result = null; state.capture.passed = false;
      addLog('已清除框选，请重新拖拽画框。', 'info');
      renderUI();
    } else if (state.phase === 'align') {
      undoAnchor();
    } else if (state.phase === 'encode') {
      rescanExtraction();
    }
  }

  /* ---------- modal ---------- */
  function openModal() {
    if (modalOpen) return;
    modalOpen = true;
    lastFocus = document.activeElement;
    archiveModal.hidden = false;
    document.body.classList.add('modal-open');
    var closeBtn = archiveModal.querySelector('.modal-close');
    if (closeBtn) closeBtn.focus();
  }
  function closeModal() {
    if (!modalOpen) return;
    modalOpen = false;
    archiveModal.hidden = true;
    document.body.classList.remove('modal-open');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (err) { lastFocus.focus(); } }
  }

  /* =====================================================================
     CANVAS — shared world chrome
     ===================================================================== */

  function drawGhost(c) {
    c.save();
    c.translate(980, 378);
    c.rotate(Math.PI / 2);
    c.fillStyle = 'rgba(97,224,195,.20)';
    c.font = A.font.display(23, 800);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('FACE//PRINT', 0, 6);
    c.strokeStyle = 'rgba(97,224,195,.20)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(-104, -66); c.lineTo(-104, 66); c.stroke();
    c.restore();
  }

  function drawPhaseTag(c, phase) {
    c.save();
    c.fillStyle = 'rgba(8,13,9,.86)';
    A.notchedRect(c, 32, 24, 152, 22, 5);
    c.fill();
    c.strokeStyle = 'rgba(229,139,96,.5)';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = COL.orange;
    c.font = A.font.mono(10, 700);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillText('LEVEL 01 // ' + pad2(PHASE_INDEX[phase] + 1) + ' ' + PHASE_UI[phase].label, 42, 36);
    c.restore();
  }

  function drawPipelineStrip(c, phase, now) {
    var idx = PHASE_INDEX[phase];
    var x = 840, y0 = 102, w = 120, h = 64, step = 78;
    label(c, 'PIPELINE', x, 78, A.font.mono(10.5, 700), COL.orange);
    label(c, 'LIVE', x + w, 78, A.font.mono(9.5, 600), COL.teal, 'right');
    c.strokeStyle = COL.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, 88); c.lineTo(x + w, 88); c.stroke();

    for (var i = 0; i < PHASE_ORDER.length; i++) {
      var yy = y0 + i * step;
      var done = i < idx;
      var active = i === idx;
      var col = done ? COL.teal : active ? COL.orange : COL.line2;
      A.notchedRect(c, x, yy, w, h, 7);
      c.fillStyle = active ? 'rgba(229,139,96,.10)' : done ? 'rgba(97,224,195,.07)' : 'rgba(10,17,11,.86)';
      c.fill();
      c.strokeStyle = col;
      c.lineWidth = active ? 1.8 : 1;
      c.stroke();
      // number tag
      c.fillStyle = col;
      c.font = A.font.mono(9.5, 700);
      c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(pad2(i + 1) + ' ' + (done ? 'OK' : active ? 'NOW' : '--'), x + 10, yy + 15);
      label(c, ['捕获', '定标', '编码', '判定'][i], x + 10, yy + 34, A.font.sans(15, 700), active || done ? COL.cream : COL.muted);
      label(c, ['CAPTURE', 'ALIGN', 'EMBED', 'DECIDE'][i], x + 10, yy + 51, A.font.mono(8.5, 500), active ? COL.orange2 : COL.faint);
      // status dot
      if (active) {
        c.fillStyle = COL.orange;
        c.beginPath(); c.arc(x + w - 14, yy + 15, 2.6 + Math.sin(now / 220) * 0.8, 0, TAU); c.fill();
      } else if (done) {
        c.strokeStyle = COL.teal; c.lineWidth = 1.8; c.lineCap = 'round';
        c.beginPath(); c.moveTo(x + w - 20, yy + 15); c.lineTo(x + w - 16, yy + 19); c.lineTo(x + w - 9, yy + 10); c.stroke();
      }
      if (i < PHASE_ORDER.length - 1) {
        c.strokeStyle = 'rgba(64,83,66,.8)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x + w / 2, yy + h); c.lineTo(x + w / 2, yy + step); c.stroke();
      }
    }

    var notes = {
      capture: { title: 'DETECTOR NOTE', lines: ['只回答「脸在哪」', '不判断「你是谁」', '', '通过线 IoU ≥ 0.50', '', '置信度只在', '通过后显示', '', '橙色：正在尝试', '青绿：已通过', '奶油虚线：参考框'] },
      encode: { title: 'VECTOR NOTE', lines: ['512 个浮点数', 'L2 模长归一为 1', '', '方向编码身份差异', '', '同一人的向量：', '夹角小', '不同人的向量：', '夹角大', '', '此后不比像素，', '只比余弦值。'] },
    }[phase];

    var ny = 428, nh = 262;
    panel(c, x, ny, w, nh);
    label(c, notes.title, x + 10, ny + 18, A.font.mono(9.5, 700), COL.teal);
    c.strokeStyle = COL.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x + 10, ny + 30); c.lineTo(x + w - 10, ny + 30); c.stroke();
    var yy2 = ny + 47;
    for (var k = 0; k < notes.lines.length; k++) {
      if (!notes.lines[k]) { yy2 += 8; continue; }
      var used = drawWrapped(c, notes.lines[k], x + 10, yy2, w - 20, 15, A.font.sans(10.6, 500), k === 0 ? COL.cream2 || COL.cream : COL.muted);
      yy2 += Math.max(15, used - yy2) + 2;
    }
  }

  /* =====================================================================
     PHASE 01 — CAPTURE
     ===================================================================== */
  function drawCaptureBrief(c) {
    var X = 42, Wd = 336;
    label(c, 'PHASE 01 / 捕获', X, 78, A.font.mono(11.5, 700), COL.orange);
    label(c, '先把脸', X, 120, A.font.sans(45, 800), COL.cream);
    label(c, '圈出来。', X, 170, A.font.sans(45, 800), COL.cream);
    c.fillStyle = COL.orange; c.fillRect(X, 194, 44, 3);
    var next = drawWrapped(c, '检测只回答「脸在哪里」。\n先把人脸从底片里完整框出——这是识别流程的第一道闸。', X, 220, Wd, 24, A.font.sans(14.2, 500), COL.soft);

    var cap = state.capture, res = cap.result;
    var top = next + 8;
    panel(c, X, top, Wd, 122);
    label(c, 'IoU / 与参考框的交并比', X + 16, top + 20, A.font.mono(10.5, 600), COL.muted);
    label(c, res ? res.iou.toFixed(2) : '--', X + 16, top + 57, A.font.display(48, 800), res ? (res.passed ? COL.teal : COL.danger) : COL.faint);
    label(c, '通过线 0.50', X + Wd - 16, top + 21, A.font.mono(10, 600), COL.muted, 'right');
    var bx = X + 16, by = top + 85, bw = Wd - 32, bh = 8;
    c.fillStyle = '#070c08'; c.fillRect(bx, by, bw, bh);
    c.strokeStyle = COL.line; c.lineWidth = 1; c.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    if (res) {
      c.fillStyle = res.passed ? COL.teal : COL.orange;
      c.fillRect(bx, by, Math.max(2, bw * clamp(res.iou, 0, 1)), bh);
    }
    var tx = bx + bw * 0.5;
    c.strokeStyle = COL.cream; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(tx, by - 4); c.lineTo(tx, by + bh + 4); c.stroke();
    c.fillStyle = COL.cream;
    c.beginPath(); c.moveTo(tx - 4, by - 6); c.lineTo(tx + 4, by - 6); c.lineTo(tx, by); c.closePath(); c.fill();
    label(c, res ? (res.passed ? 'PASS · 边界已锁定' : 'FAIL · 未达通过线') : 'WAITING · 等待框选', X + 16, top + 107, A.font.mono(10.5, 700), res ? (res.passed ? COL.teal : COL.danger) : COL.faint);

    var eTop = top + 134;
    panel(c, X, eTop, Wd, 128);
    label(c, '为什么用 IoU？', X + 14, eTop + 20, A.font.sans(15, 700), COL.teal);
    drawWrapped(c, '交并比 = 交叠面积 ÷ 合并面积。\n框太小会切掉五官；框太大，\n会把头发、脖子和背景也带进来。', X + 14, eTop + 45, Wd - 28, 21, A.font.sans(12.8, 500), COL.soft);
    label(c, 'IoU = Intersection over Union', X + 14, eTop + 108, A.font.mono(9.5, 500), COL.faint);

    var tipY = eTop + 128 + 28;
    label(c, '操作 / HOW', X, tipY - 18, A.font.mono(9.5, 700), COL.orange);
    var tipColor = res && res.passed ? COL.teal : res && !res.passed ? COL.orange2 : COL.cream;
    var tip = res && res.passed
      ? '边界已锁定。点击「锁定边界 → 进入定标」，下一步校准 5 个锚点。'
      : res && !res.passed
        ? '橙色框是你的尝试，奶油虚线是参考边界。再试着贴近眉弓上方与下颌。'
        : '按住鼠标或手指，从左上拖到右下画框。不用精确：IoU 达到 0.50 即可通过。';
    drawWrapped(c, tip, X, tipY, Wd, 20, A.font.sans(12.4, 500), tipColor);
    label(c, 'SOURCE PLATE 027 · 仅作定位目标展示', X, 694, A.font.mono(9, 500), COL.faint);
  }

  function drawPlateOverlay(c, now) {
    var cap = state.capture;
    var gt = C.faceGroundTruth();
    var dragging = cap.dragging && cap.dragging.moved;
    var result = cap.result;

    if (cap.passed && result) {
      A.cornerBox(c, result.box, COL.teal, 20, 2.6);
      c.save();
      c.fillStyle = 'rgba(97,224,195,.07)';
      c.fillRect(result.box.x, result.box.y, result.box.w, result.box.h);
      c.restore();
      // faint outline of the player's own box
      if (result.playerBox) {
        A.dashedRect(c, result.playerBox, 'rgba(97,224,195,.42)', 1, [4, 4]);
      }
      tagChip(c, 'FACE LOCKED', result.box.x + result.box.w + 8, result.box.y + 12, { fill: COL.teal, stroke: COL.teal, color: '#08130e', font: A.font.mono(9.5, 700), h: 18 });
      label(c, 'IoU ' + result.iou.toFixed(2), result.box.x, result.box.y + result.box.h + 16, A.font.mono(11.5, 700), COL.teal);
      label(c, 'PASS ≥ 0.50', result.box.x + result.box.w, result.box.y + result.box.h + 16, A.font.mono(11, 600), COL.teal, 'right');
    } else if (dragging) {
      var d = cap.dragging;
      var box = C.rectFromPoints(d.startX, d.startY, d.curX, d.curY);
      if (box.w > 0.5 && box.h > 0.5) {
        c.fillStyle = 'rgba(229,139,96,.10)';
        c.fillRect(box.x, box.y, box.w, box.h);
        A.cornerBox(c, box, COL.orange, 14, 2.2);
        tagChip(c, 'YOUR BOX  ' + Math.round(box.w) + ' × ' + Math.round(box.h), box.x, Math.max(PLATE.y + 12, box.y - 14), { fill: 'rgba(8,13,9,.9)', stroke: COL.orange, color: COL.orange2, font: A.font.mono(10, 700), h: 19 });
      }
    } else if (result && !result.passed) {
      A.dashedRect(c, result.box, 'rgba(218,221,189,.9)', 1.6, [7, 5]);
      A.cornerBox(c, result.playerBox, COL.orange, 16, 2.2);
      c.fillStyle = 'rgba(229,139,96,.08)';
      c.fillRect(result.playerBox.x, result.playerBox.y, result.playerBox.w, result.playerBox.h);
      tagChip(c, '参考框', result.box.x, Math.max(PLATE.y + 14, result.box.y - 14), { fill: 'rgba(8,13,9,.88)', stroke: 'rgba(218,221,189,.9)', color: COL.cream, font: A.font.sans(10, 700), h: 19 });
      tagChip(c, '你的框 · IoU ' + result.iou.toFixed(2), result.playerBox.x, result.playerBox.y + result.playerBox.h + 16, { fill: COL.danger, stroke: COL.danger, color: '#120807', font: A.font.sans(10.5, 700), h: 20 });
    }

    // bottom status tab inside the plate
    var status = cap.passed ? 'BOUNDS LOCKED // 进入下一步' : dragging ? 'RELEASING…' : result ? 'DRAG AGAIN // 重新框选' : 'HOLD + DRAG // 框出人脸';
    tagChip(c, status, PLATE.x + PLATE.w / 2, PLATE.y + PLATE.h - 20, { align: 'center', fill: 'rgba(6,11,8,.88)', stroke: cap.passed ? COL.teal : COL.orange, color: cap.passed ? COL.teal : COL.orange2, font: A.font.mono(10, 700), h: 22 });
    label(c, '505 × 810 / PLATE 027', PLATE.x + PLATE.w - 8, PLATE.y + 14, A.font.mono(8.5, 600), 'rgba(218,221,189,.62)', 'right');
    label(c, '2ND GIG / FL.C', PLATE.x + 8, PLATE.y + 14, A.font.mono(8.5, 600), 'rgba(218,221,189,.62)');

    // cursor reticle while over plate and still working
    if (!cap.passed && state.cursor.inside && pointInRect(state.cursor, PLATE)) {
      c.save();
      c.strokeStyle = 'rgba(229,139,96,.75)';
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(state.cursor.x - 10, state.cursor.y); c.lineTo(state.cursor.x - 3, state.cursor.y);
      c.moveTo(state.cursor.x + 3, state.cursor.y); c.lineTo(state.cursor.x + 10, state.cursor.y);
      c.moveTo(state.cursor.x, state.cursor.y - 10); c.lineTo(state.cursor.x, state.cursor.y - 3);
      c.moveTo(state.cursor.x, state.cursor.y + 3); c.lineTo(state.cursor.x, state.cursor.y + 10);
      c.stroke();
      c.restore();
    }
  }

  function drawCaptureStage(c, now) {
    // plate frame
    A.cornerBox(c, { x: PLATE.x - 6, y: PLATE.y - 6, w: PLATE.w + 12, h: PLATE.h + 12 }, 'rgba(218,221,189,.58)', 20, 1.6);
    if (archiveReady) {
      c.save();
      c.imageSmoothingEnabled = true;
      c.drawImage(archiveImg, PLATE.x, PLATE.y, PLATE.w, PLATE.h);
      // subtle halftone/CRT tint over the original plate
      c.fillStyle = 'rgba(6,12,8,.07)';
      c.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
      // moving scan sweep
      var sy = PLATE.y + ((now * 0.05) % (PLATE.h + 140)) - 70;
      var g = c.createLinearGradient(0, sy - 46, 0, sy + 46);
      g.addColorStop(0, 'rgba(97,224,195,0)');
      g.addColorStop(0.5, 'rgba(97,224,195,.10)');
      g.addColorStop(1, 'rgba(97,224,195,0)');
      c.fillStyle = g;
      c.fillRect(PLATE.x, Math.max(PLATE.y, sy - 46), PLATE.w, 92);
      c.fillStyle = 'rgba(154,241,221,.22)';
      c.fillRect(PLATE.x, sy, PLATE.w, 1);
      c.restore();
    } else {
      c.fillStyle = '#0d140e';
      c.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
      label(c, 'LOADING PLATE 027…', PLATE.x + PLATE.w / 2, PLATE.y + PLATE.h / 2, A.font.mono(13, 600), COL.muted, 'center');
    }
    A.cornerBox(c, { x: PLATE.x, y: PLATE.y, w: PLATE.w, h: PLATE.h }, 'rgba(229,139,96,.72)', 22, 2);
    drawPlateOverlay(c, now);
    drawPipelineStrip(c, 'capture', now);
  }

  /* =====================================================================
     PHASE 02 — ALIGN
     ===================================================================== */
  function drawAlignBrief(c) {
    var X = 42, Wd = 336;
    label(c, 'PHASE 02 / 定标', X, 78, A.font.mono(11.5, 700), COL.orange);
    label(c, '把脸', X, 120, A.font.sans(45, 800), COL.cream);
    label(c, '摆正。', X, 170, A.font.sans(45, 800), COL.cream);
    c.fillStyle = COL.orange; c.fillRect(X, 194, 44, 3);
    var next = drawWrapped(c, '把 5 个解剖锚点落到同一张 112×112 模板上：用旋转、等比缩放和平移，把任意姿态的脸摆正。', X, 220, Wd, 24, A.font.sans(14.2, 500), COL.soft);

    var top = next + 8;
    panel(c, X, top, Wd, 148);
    label(c, '为什么是这 5 个点？', X + 14, top + 21, A.font.sans(15, 700), COL.teal);
    drawWrapped(c, '两眼、鼻尖、两嘴角在常见姿态下相对稳定。相似变换只摆正整张脸，不改五官比例；它本身不判断「你是谁」。', X + 14, top + 48, Wd - 28, 22, A.font.sans(12.8, 500), COL.soft);
    label(c, '参考 · ArcFace / InsightFace 5 点模板', X + 14, top + 132, A.font.mono(9.3, 500), COL.faint);

    var t2 = top + 160;
    panel(c, X, t2, Wd, 100);
    label(c, 'SIMILARITY / 相似变换', X + 14, t2 + 20, A.font.mono(9.8, 700), COL.orange);
    label(c, 'x′ = s · R(θ) · x + t', X + 14, t2 + 49, A.font.mono(16, 600), COL.cream);
    label(c, '4 个自由度：旋转 θ、等比缩放 s、平移 tx / ty', X + 14, t2 + 77, A.font.sans(11.8, 500), COL.muted);

    var p3 = t2 + 112;
    panel(c, X, p3, Wd, 64, 'rgba(10,17,11,.78)');
    label(c, '锚点进度', X + 14, p3 + 20, A.font.mono(10, 600), COL.muted);
    var placed = state.align.points.filter(Boolean).length;
    label(c, placed + ' / 5', X + 14, p3 + 43, A.font.display(23, 700), placed === 5 ? COL.teal : COL.orange);
    drawWrapped(c, '点错会提示偏移方向；\n可用「撤回上一点」或 Z 键回退。', X + 108, p3 + 24, Wd - 122, 17, A.font.sans(10.8, 500), COL.muted);
    if (state.align.done) {
      label(c, '5 个锚点已全部锁定。下一步生成 112×112 对齐切片。', X, p3 + 88, A.font.sans(12.2, 600), COL.teal);
    } else {
      label(c, '请按 01 → 05 的顺序点击头像。', X, p3 + 88, A.font.sans(12.2, 600), COL.orange2);
    }
    label(c, '对齐 ≠ 识别。它只是把脸摆到同一把尺子上。', X, 694, A.font.mono(9.3, 500), COL.faint);
  }

  function drawAnchorSide(c, now) {
    var x = 840, w = 120;
    var al = state.align;
    label(c, al.done ? 'ALIGN RESULT' : 'CURRENT ANCHOR', x, 78, A.font.mono(10, 700), COL.orange);
    c.strokeStyle = COL.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, 88); c.lineTo(x + w, 88); c.stroke();

    if (al.done) {
      label(c, 'LOCKED', x, 122, A.font.display(40, 800), COL.teal);
      label(c, '5 / 5 锚点', x + w, 122, A.font.mono(10, 600), COL.teal, 'right');
      panel(c, x, 146, w, 122, 'rgba(97,224,195,.07)', 'rgba(97,224,195,.55)');
      label(c, '对齐残差', x + 10, 164, A.font.sans(11, 600), COL.muted);
      label(c, (al.rmse || 0).toFixed(2), x + 10, 196, A.font.display(36, 800), COL.teal);
      label(c, 'px / 112 模板', x + 10, 222, A.font.mono(9.5, 500), COL.muted);
      drawWrapped(c, '模板 112×112 已生成。下一步把这张脸压成 512 维向量。', x + 10, 242, w - 20, 15, A.font.sans(11, 500), COL.soft);
      // tiny canonical template preview
      var tsize = 84, tx = x + (w - tsize) / 2, ty = 286;
      drawMiniTemplate(c, tx, ty, tsize, al.points, true, now);
    } else {
      var a = C.ANCHORS[al.active];
      label(c, a.id, x, 124, A.font.display(56, 800), COL.orange);
      label(c, a.label, x, 164, A.font.sans(21, 700), COL.cream);
      c.strokeStyle = COL.line; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, 180); c.lineTo(x + w, 180); c.stroke();
      drawWrapped(c, a.hint + '。', x, 200, w, 19, A.font.sans(12, 500), COL.soft);
      // status pips
      for (var i = 0; i < 5; i++) {
        var px = x + 5 + i * 23, py = 262;
        c.beginPath(); c.arc(px, py, 5, 0, TAU);
        if (al.points[i]) { c.fillStyle = COL.teal; c.fill(); }
        else if (i === al.active) { c.strokeStyle = COL.orange; c.lineWidth = 2; c.beginPath(); c.arc(px, py, 5 + Math.sin(now / 220) * 1.2, 0, TAU); c.stroke(); }
        else { c.strokeStyle = COL.line2; c.lineWidth = 1.2; c.stroke(); }
      }
      label(c, '落点后自动锁定下一个锚点。', x, 286, A.font.sans(11, 500), COL.muted);
      // reticle illustration
      var cx = x + w / 2, cy = 356;
      c.save();
      c.strokeStyle = 'rgba(229,139,96,.72)'; c.lineWidth = 1.4;
      c.setLineDash([5, 5]);
      c.beginPath(); c.arc(cx, cy, 30 + Math.sin(now / 260) * 2, 0, TAU); c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.moveTo(cx - 42, cy); c.lineTo(cx - 12, cy); c.moveTo(cx + 12, cy); c.lineTo(cx + 42, cy);
      c.moveTo(cx, cy - 42); c.lineTo(cx, cy - 12); c.moveTo(cx, cy + 12); c.lineTo(cx, cy + 42);
      c.stroke();
      c.fillStyle = COL.orange;
      c.beginPath(); c.arc(cx, cy, 3, 0, TAU); c.fill();
      c.restore();
      label(c, '点击虚线环内即可落点', x + w / 2, 416, A.font.sans(10.8, 500), COL.muted, 'center');
      drawWrapped(c, '容差约 15px（屏幕）。点击偏离时，日志会告诉你偏哪边。', x, 452, w, 17, A.font.sans(11, 500), COL.faint);

      // remaining checklist
      var by = 540;
      label(c, 'ANCHORS', x, by - 22, A.font.mono(9.5, 700), COL.muted);
      for (var k = 0; k < 5; k++) {
        var yy = by + k * 26;
        var locked = !!al.points[k];
        var active = k === al.active;
        label(c, C.ANCHORS[k].id, x, yy, A.font.mono(10, 700), locked ? COL.teal : active ? COL.orange : COL.faint);
        label(c, C.ANCHORS[k].label, x + 26, yy, A.font.sans(12, 500), locked ? COL.cream : active ? COL.cream : COL.muted);
        if (locked) {
          c.strokeStyle = COL.teal; c.lineWidth = 1.8; c.lineCap = 'round';
          c.beginPath(); c.moveTo(x + w - 20, yy); c.lineTo(x + w - 16, yy + 4); c.lineTo(x + w - 8, yy - 5); c.stroke();
        }
      }
    }
  }

  function drawMiniTemplate(c, x, y, size, points, done, now) {
    c.save();
    c.fillStyle = '#0c130d';
    c.fillRect(x, y, size, size);
    c.strokeStyle = done ? 'rgba(97,224,195,.7)' : 'rgba(229,139,96,.75)';
    c.lineWidth = 1.4;
    c.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    // canonical face oval
    c.strokeStyle = 'rgba(218,221,189,.28)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.ellipse(x + size * 0.5, y + size * 0.52, size * 0.25, size * 0.34, 0, 0, TAU);
    c.stroke();
    // canonical points (112 grid scaled)
    var s = size / 112;
    var dst = C.CANONICAL_112;
    // If points exist, transform them into the canonical frame to show residual.
    var T = points && points.length === 5 && points.every(Boolean) ? C.alignmentTransform(points) : null;
    for (var i = 0; i < dst.length; i++) {
      var px = x + dst[i][0] * s, py = y + dst[i][1] * s;
      c.strokeStyle = 'rgba(218,221,189,.7)'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(px - 3.5, py); c.lineTo(px + 3.5, py); c.moveTo(px, py - 3.5); c.lineTo(px, py + 3.5); c.stroke();
      if (done && T) {
        var mapped = C.applySimilarity(T, points[i]);
        c.fillStyle = COL.teal;
        c.beginPath(); c.arc(x + mapped.x * s, y + mapped.y * s, 2.4, 0, TAU); c.fill();
      }
    }
    // crop guide corners
    c.strokeStyle = 'rgba(229,139,96,.55)'; c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x + 10, y + 20); c.lineTo(x + 10, y + 10); c.lineTo(x + 20, y + 10);
    c.moveTo(x + size - 20, y + 10); c.lineTo(x + size - 10, y + 10); c.lineTo(x + size - 10, y + 20);
    c.moveTo(x + size - 10, y + size - 20); c.lineTo(x + size - 10, y + size - 10); c.lineTo(x + size - 20, y + size - 10);
    c.moveTo(x + 20, y + size - 10); c.lineTo(x + 10, y + size - 10); c.lineTo(x + 10, y + size - 20);
    c.stroke();
    c.restore();
  }

  function drawPortraitStage(c, now) {
    var al = state.align;
    // viewport background + clip
    c.save();
    A.notchedRect(c, PV.x, PV.y, PV.w, PV.h, 9);
    c.fillStyle = '#101711';
    c.fill();
    c.clip();
    // source portrait rendered into crop
    c.save();
    c.translate(PV.x, PV.y);
    c.scale(PV.w / PC.w, PV.h / PC.h);
    c.translate(-PC.x, -PC.y);
    c.drawImage(shenlanCache.canvas, 0, 0, W, H);
    c.restore();
    // cropped viewport shading corners
    var vg = c.createLinearGradient(PV.x, PV.y, PV.x, PV.y + PV.h);
    vg.addColorStop(0, 'rgba(5,10,7,.52)');
    vg.addColorStop(0.18, 'rgba(5,10,7,0)');
    vg.addColorStop(0.82, 'rgba(5,10,7,0)');
    vg.addColorStop(1, 'rgba(5,10,7,.55)');
    c.fillStyle = vg;
    c.fillRect(PV.x, PV.y, PV.w, PV.h);
    // measurement grid
    c.strokeStyle = 'rgba(218,221,189,.075)';
    c.lineWidth = 1;
    c.beginPath();
    for (var gx = PV.x + 52; gx < PV.x + PV.w; gx += 52) { c.moveTo(gx, PV.y); c.lineTo(gx, PV.y + PV.h); }
    for (var gy = PV.y + 52; gy < PV.y + PV.h; gy += 52) { c.moveTo(PV.x, gy); c.lineTo(PV.x + PV.w, gy); }
    c.stroke();
    // scan sweep
    var sy = PV.y + ((now * 0.055) % (PV.h + 80)) - 40;
    var sg = c.createLinearGradient(0, sy - 24, 0, sy + 24);
    sg.addColorStop(0, 'rgba(97,224,195,0)');
    sg.addColorStop(0.5, 'rgba(97,224,195,.09)');
    sg.addColorStop(1, 'rgba(97,224,195,0)');
    c.fillStyle = sg;
    c.fillRect(PV.x, sy - 24, PV.w, 48);
    c.fillStyle = 'rgba(154,241,221,.14)';
    c.fillRect(PV.x, sy, PV.w, 1);

    // headline labels
    label(c, 'CALIBRATION FEED / 沈岚', PV.x + 14, PV.y + 20, A.font.mono(9.8, 600), 'rgba(218,221,189,.72)');
    label(c, 'SRC 027 · 112×112 TARGET', PV.x + PV.w - 14, PV.y + 20, A.font.mono(9.3, 500), 'rgba(218,221,189,.55)', 'right');

    // pentagon links between placed anchors (reference-style pin diagram)
    var order = [0, 1, 4, 3, 2];
    var present = [];
    for (var k = 0; k < order.length; k++) {
      var pp = al.points[order[k]];
      if (pp) present.push(p2v(pp));
    }
    if (present.length >= 2) {
      c.save();
      c.strokeStyle = 'rgba(97,224,195,.58)';
      c.lineWidth = 1.3;
      c.setLineDash([5, 4]);
      c.beginPath();
      c.moveTo(present[0].x, present[0].y);
      for (var pI = 1; pI < present.length; pI++) c.lineTo(present[pI].x, present[pI].y);
      c.stroke();
      c.restore();
    }

    var scale = viewScaleForPortrait();
    // active target ring
    if (!al.done) {
      var a = C.ANCHORS[al.active];
      var tv = p2v(a);
      var tolWorld = C.toleranceFor(a, fit.scale);
      var r = tolWorld * scale;
      c.save();
      c.strokeStyle = COL.orange;
      c.lineWidth = 1.7;
      c.setLineDash([5, 5]);
      c.beginPath(); c.arc(tv.x, tv.y, r + Math.sin(now / 250) * 2, 0, TAU); c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 0.85;
      c.beginPath();
      c.moveTo(tv.x - r - 7, tv.y); c.lineTo(tv.x - r - 2, tv.y);
      c.moveTo(tv.x + r + 2, tv.y); c.lineTo(tv.x + r + 7, tv.y);
      c.moveTo(tv.x, tv.y - r - 7); c.lineTo(tv.x, tv.y - r - 2);
      c.moveTo(tv.x, tv.y + r + 2); c.lineTo(tv.x, tv.y + r + 7);
      c.stroke();
      c.fillStyle = COL.orange;
      c.beginPath(); c.arc(tv.x, tv.y, 2.2, 0, TAU); c.fill();
      c.restore();
      // active ghost chip
      var ghostOff = [[-70, -30], [34, -32], [32, 8], [-70, 18], [32, 18]][al.active];
      drawAnchorChip(c, tv.x + ghostOff[0], tv.y + ghostOff[1], a.id, 'active', null);
    }

    // locked markers + chips
    for (var i = 0; i < C.ANCHORS.length; i++) {
      if (!al.points[i]) continue;
      var pv = p2v(al.points[i]);
      var off = [[-70, -30], [34, -32], [32, 8], [-70, 18], [32, 18]][i];
      drawAnchorChip(c, pv.x + off[0], pv.y + off[1], C.ANCHORS[i].id, 'locked', pv, C.ANCHORS[i].label);
    }

    // recently missed click
    if (al.bad && now - al.bad.at < 700) {
      var age = (now - al.bad.at) / 700;
      var bv = p2v(al.bad);
      c.save();
      c.globalAlpha = 1 - age;
      c.strokeStyle = COL.danger; c.lineWidth = 2.2; c.lineCap = 'round';
      c.beginPath(); c.arc(bv.x, bv.y, 10 + age * 8, 0, TAU); c.stroke();
      c.beginPath(); c.moveTo(bv.x - 5, bv.y - 5); c.lineTo(bv.x + 5, bv.y + 5); c.moveTo(bv.x + 5, bv.y - 5); c.lineTo(bv.x - 5, bv.y + 5); c.stroke();
      c.restore();
    }

    // cursor reticle
    if (!al.done && state.cursor.inside && pointInRect(state.cursor, PC)) {
      var cv = p2v(state.cursor);
      c.save();
      c.strokeStyle = 'rgba(218,221,189,.85)'; c.lineWidth = 1.3;
      c.beginPath(); c.arc(cv.x, cv.y, 9, 0, TAU); c.stroke();
      c.beginPath();
      c.moveTo(cv.x - 15, cv.y); c.lineTo(cv.x - 5, cv.y); c.moveTo(cv.x + 5, cv.y); c.lineTo(cv.x + 15, cv.y);
      c.moveTo(cv.x, cv.y - 15); c.lineTo(cv.x, cv.y - 5); c.moveTo(cv.x, cv.y + 5); c.lineTo(cv.x, cv.y + 15);
      c.stroke();
      c.restore();
    }

    // aligned stamp when done
    if (al.done) {
      var sx = PV.x + PV.w - 108, sy2 = PV.y + PV.h - 38;
      c.save();
      c.translate(sx, sy2);
      c.rotate(-0.035);
      c.fillStyle = 'rgba(7,14,10,.88)';
      A.notchedRect(c, 0, -22, 96, 44, 6);
      c.fill();
      c.strokeStyle = COL.teal; c.lineWidth = 1.6; c.stroke();
      label(c, 'ALIGNED', 48, -4, A.font.mono(12, 700), COL.teal, 'center');
      label(c, '残差 ' + (al.rmse || 0).toFixed(2) + 'px', 48, 12, A.font.mono(9, 500), COL.cream, 'center');
      c.restore();
    }
    c.restore();

    // frame border
    A.cornerBox(c, PV, al.done ? COL.teal : 'rgba(229,139,96,.78)', 22, 2);

    drawAlignStrip(c, now);
    drawAnchorSide(c, now);
  }

  function drawAnchorChip(c, x, y, id, mode, markerView, name) {
    var cw = 38, ch = 20;
    var cx = clamp(x, PV.x + 8, PV.x + PV.w - cw - 8);
    var cy = clamp(y, PV.y + 30, PV.y + PV.h - ch - 8);
    var col = mode === 'locked' ? COL.teal : COL.orange;
    c.save();
    if (markerView) {
      // leader
      c.strokeStyle = mode === 'locked' ? 'rgba(97,224,195,.75)' : 'rgba(229,139,96,.7)';
      c.lineWidth = 1.2;
      var lx = cx < markerView.x ? cx + cw : cx;
      var ly = clamp(markerView.y, cy, cy + ch);
      c.beginPath(); c.moveTo(markerView.x, markerView.y); c.lineTo(lx, ly); c.stroke();
      // marker ring
      c.fillStyle = 'rgba(6,12,8,.72)';
      c.beginPath(); c.arc(markerView.x, markerView.y, 9.5, 0, TAU); c.fill();
      c.strokeStyle = col; c.lineWidth = 2;
      c.beginPath(); c.arc(markerView.x, markerView.y, 9.5, 0, TAU); c.stroke();
      c.fillStyle = col;
      c.beginPath(); c.arc(markerView.x, markerView.y, 2.8, 0, TAU); c.fill();
      c.beginPath(); c.moveTo(markerView.x - 14, markerView.y); c.lineTo(markerView.x - 11, markerView.y);
      c.moveTo(markerView.x + 11, markerView.y); c.lineTo(markerView.x + 14, markerView.y);
      c.moveTo(markerView.x, markerView.y - 14); c.lineTo(markerView.x, markerView.y - 11);
      c.moveTo(markerView.x, markerView.y + 11); c.lineTo(markerView.x, markerView.y + 14);
      c.lineWidth = 1.4; c.stroke();
    }
    A.notchedRect(c, cx, cy, cw, ch, 4);
    c.fillStyle = mode === 'locked' ? 'rgba(7,23,17,.93)' : 'rgba(20,14,9,.86)';
    c.fill();
    c.strokeStyle = col; c.lineWidth = 1.2;
    if (mode !== 'locked') c.setLineDash([3, 3]);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = col; c.font = A.font.mono(10.5, 700); c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(id, cx + 6, cy + ch / 2 + 0.5);
    if (mode === 'locked') {
      c.strokeStyle = COL.teal; c.lineWidth = 1.7; c.lineCap = 'round';
      c.beginPath(); c.moveTo(cx + 24, cy + 10); c.lineTo(cx + 27.5, cy + 13.5); c.lineTo(cx + 33, cy + 6.5); c.stroke();
    } else {
      c.fillStyle = COL.orange;
      c.beginPath(); c.arc(cx + 29, cy + 10, 2.4, 0, TAU); c.fill();
    }
    if (name && mode === 'locked') {
      // small name tag under the chip for legibility
      c.font = A.font.sans(10.5, 600);
      var tw = c.measureText(name).width;
      var nx = clamp(cx + 2, PV.x + 6, PV.x + PV.w - tw - 8);
      c.fillStyle = 'rgba(7,13,9,.82)';
      c.fillRect(nx - 3, cy + ch + 3, tw + 6, 15);
      c.fillStyle = COL.cream;
      c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(name, nx, cy + ch + 11);
    }
    c.restore();
  }

  function drawAlignStrip(c, now) {
    var S = ALIGN_STRIP, al = state.align;
    panel(c, S.x, S.y, S.w, S.h, 'rgba(10,17,11,.9)');
    var placed = al.points.filter(Boolean).length;
    label(c, 'ANCHORS / 5 点定标', S.x + 12, S.y + 15, A.font.mono(9.6, 700), COL.orange);
    label(c, al.done ? 'TEMPLATE 112×112 · 残差 ' + (al.rmse || 0).toFixed(2) + 'px' : placed + ' / 5 · 点击顺序 01 → 05', S.x + S.w - 12, S.y + 15, A.font.mono(9.2, 600), al.done ? COL.teal : COL.muted, 'right');
    var names = ['左眼', '右眼', '鼻尖', '左嘴角', '右嘴角'];
    var cw = 74, gap = 4, x0 = S.x + 8, y0 = S.y + 30, ch = 36;
    for (var i = 0; i < 5; i++) {
      var x = x0 + i * (cw + gap);
      var locked = !!al.points[i];
      var active = !al.done && i === al.active;
      A.notchedRect(c, x, y0, cw, ch, 4);
      c.fillStyle = locked ? 'rgba(97,224,195,.10)' : active ? 'rgba(229,139,96,.12)' : 'rgba(7,12,8,.7)';
      c.fill();
      c.strokeStyle = locked ? COL.teal : active ? COL.orange : COL.line;
      c.lineWidth = active || locked ? 1.4 : 1;
      c.stroke();
      label(c, C.ANCHORS[i].id, x + 7, y0 + 11, A.font.mono(9.5, 700), locked ? COL.teal : active ? COL.orange : COL.faint);
      label(c, names[i], x + 7, y0 + 25, A.font.sans(11.5, 600), locked || active ? COL.cream : COL.muted);
      if (locked) {
        c.strokeStyle = COL.teal; c.lineWidth = 1.7; c.lineCap = 'round';
        c.beginPath(); c.moveTo(x + cw - 21, y0 + 18); c.lineTo(x + cw - 16, y0 + 23); c.lineTo(x + cw - 8, y0 + 12); c.stroke();
      } else if (active) {
        c.fillStyle = COL.orange;
        c.beginPath(); c.arc(x + cw - 13, y0 + 18, 2.6 + Math.sin(now / 230) * 0.8, 0, TAU); c.fill();
      }
    }
  }

  function drawAlignStage(c, now) {
    drawPortraitStage(c, now);
  }

  /* =====================================================================
     PHASE 03 — ENCODE
     ===================================================================== */
  function drawEncodeBrief(c) {
    var X = 42, Wd = 336;
    label(c, 'PHASE 03 / 编码', X, 78, A.font.mono(11.5, 700), COL.orange);
    label(c, '把脸', X, 120, A.font.sans(45, 800), COL.cream);
    label(c, '压成向量。', X, 170, A.font.sans(45, 800), COL.cream);
    c.fillStyle = COL.orange; c.fillRect(X, 194, 44, 3);
    var next = drawWrapped(c, '对齐后的 112×112 切片会被压成 512 个浮点数。此后系统不再「看脸」，只比较向量。', X, 220, Wd, 24, A.font.sans(14.2, 500), COL.soft);
    var top = next + 8;
    panel(c, X, top, Wd, 142);
    label(c, 'EMBEDDING / 特征向量', X + 14, top + 21, A.font.mono(10, 700), COL.teal);
    label(c, '512', X + 14, top + 61, A.font.display(44, 800), COL.cream);
    label(c, '个浮点数', X + 106, top + 68, A.font.sans(15, 600), COL.muted);
    label(c, '· 方向编码身份差异', X + 14, top + 94, A.font.sans(12.2, 500), COL.soft);
    label(c, '· L2 模长归一化为 1.000', X + 14, top + 114, A.font.sans(12.2, 500), COL.soft);
    drawWrapped(c, '维数并非固定：常见 128 / 512，ArcFace 多用 512。', X + 14, top + 134, Wd - 28, 14, A.font.mono(9.2, 500), COL.faint);

    var top2 = top + 154;
    panel(c, X, top2, Wd, 200);
    label(c, '为什么向量能比？', X + 14, top2 + 21, A.font.sans(15, 700), COL.teal);
    drawWrapped(c, '训练时，同一个人的向量被拉近，不同的人被推远。于是「像不像」变成两个向量夹角的余弦值。', X + 14, top2 + 48, Wd - 28, 22, A.font.sans(12.8, 500), COL.soft);
    // tiny cluster illustration, kept clear of the copy above and the note below
    var gx = X + 46, gy = top2 + 126;
    c.strokeStyle = 'rgba(218,221,189,.18)'; c.lineWidth = 1;
    c.beginPath(); c.arc(gx, gy, 22, 0, TAU); c.stroke();
    c.fillStyle = COL.teal;
    c.beginPath(); c.arc(gx - 8, gy - 3, 3.6, 0, TAU); c.arc(gx + 2, gy - 6, 3.6, 0, TAU); c.arc(gx - 1, gy + 3, 3.6, 0, TAU); c.fill();
    c.fillStyle = COL.orange;
    c.beginPath(); c.arc(gx + 26, gy + 9, 3.6, 0, TAU); c.arc(gx + 34, gy - 1, 3.6, 0, TAU); c.fill();
    label(c, '同一身份：向量靠近', gx + 54, gy - 9, A.font.sans(11.6, 600), COL.teal);
    label(c, '不同身份：向量远离', gx + 54, gy + 13, A.font.sans(11.6, 600), COL.orange2);
    drawWrapped(c, '余弦值越接近 1，方向越一致。', X + 14, top2 + 166, Wd - 28, 15, A.font.sans(11.4, 500), COL.muted);
    label(c, '本作使用合成向量演示，不运行神经网络模型。', X, 694, A.font.mono(9.3, 500), COL.faint);
  }

  function drawEncodeStage(c, now) {
    var enc = state.encode;
    var running = enc.status === 'running';
    var lit = Math.floor(enc.progress * 24 + 1e-6);
    // main crop panel
    panel(c, 408, 62, 408, 432, 'rgba(10,17,11,.9)');
    label(c, 'ALIGNED CROP / 对齐切片', 424, 80, A.font.mono(10, 700), COL.orange);
    label(c, '112 × 112', 800, 80, A.font.mono(10, 600), COL.muted, 'right');
    var tx = 468, ty = 92, ts = 288;
    // backdrop hatch behind the tile
    c.save();
    c.strokeStyle = 'rgba(218,221,189,.08)'; c.lineWidth = 1;
    for (var i = -10; i < 30; i++) {
      c.beginPath(); c.moveTo(tx - 26 + i * 12, ty - 10); c.lineTo(tx - 26 + i * 12 - 20, ty + ts + 10); c.stroke();
    }
    c.restore();
    c.save();
    A.notchedRect(c, tx, ty, ts, ts, 6);
    c.clip();
    if (probeTile) c.drawImage(probeTile, tx, ty, ts, ts);
    else { c.fillStyle = '#1a221b'; c.fillRect(tx, ty, ts, ts); }
    // dim / processing veil
    if (enc.status === 'idle') {
      c.fillStyle = 'rgba(5,10,7,.48)';
      c.fillRect(tx, ty, ts, ts);
      label(c, '等待提取', tx + ts / 2, ty + ts / 2 - 8, A.font.sans(20, 700), COL.cream, 'center');
      label(c, '按下方「提取 512 维特征」', tx + ts / 2, ty + ts / 2 + 18, A.font.mono(10.5, 500), COL.muted, 'center');
    } else if (running) {
      c.fillStyle = 'rgba(5,10,7,.20)';
      c.fillRect(tx, ty, ts, ts);
      var scan = ty + ((now * 0.16) % ts);
      var g = c.createLinearGradient(0, scan - 34, 0, scan + 34);
      g.addColorStop(0, 'rgba(97,224,195,0)'); g.addColorStop(0.5, 'rgba(97,224,195,.32)'); g.addColorStop(1, 'rgba(97,224,195,0)');
      c.fillStyle = g; c.fillRect(tx, scan - 34, ts, 68);
      c.fillStyle = COL.teal; c.fillRect(tx, scan, ts, 1.6);
      // a travelling pixel grid during convolution
      var cols = 12, cell = ts / cols;
      for (var gy = 0; gy < cols; gy++) {
        for (var gx2 = 0; gx2 < cols; gx2++) {
          var k = A.hash2(gx2, gy, Math.floor(now / 110) + 3);
          if (k > 0.86) {
            c.fillStyle = 'rgba(97,224,195,.28)';
            c.fillRect(tx + gx2 * cell + 1, ty + gy * cell + 1, cell - 2, cell - 2);
          }
        }
      }
    } else {
      c.fillStyle = 'rgba(97,224,195,.07)'; c.fillRect(tx, ty, ts, ts);
    }
    c.restore();
    A.cornerBox(c, { x: tx - 4, y: ty - 4, w: ts + 8, h: ts + 8 }, enc.status === 'done' ? COL.teal : COL.orange, 16, enc.status === 'done' ? 2.2 : 1.6);
    if (enc.status === 'done') {
      tagChip(c, 'EMBED OK', tx + ts - 8, ty + 16, { align: 'right', fill: COL.teal, stroke: COL.teal, color: '#07120d', font: A.font.mono(9.5, 700), h: 19 });
    }
    // progress line + labels under the tile
    var py = 432;
    label(c, '112×112×3  →  512', 424, 414, A.font.mono(10, 600), COL.muted);
    label(c, enc.status === 'done' ? 'SCAN COMPLETE' : running ? 'CONVOLVING ' + Math.round(enc.progress * 100) + '%' : 'SCANNER STANDBY', 800, 414, A.font.mono(10, 600), enc.status === 'done' ? COL.teal : running ? COL.orange : COL.faint, 'right');
    var pbarW = 376;
    c.fillStyle = '#070c08'; c.fillRect(424, py, pbarW, 8);
    c.strokeStyle = COL.line; c.lineWidth = 1; c.strokeRect(424.5, py + 0.5, pbarW - 1, 7);
    c.fillStyle = enc.status === 'done' ? COL.teal : COL.orange;
    c.fillRect(424, py, Math.max(0, pbarW * clamp(enc.progress, 0, 1)), 8);
    // corners ticks
    for (var t = 0; t <= 4; t++) {
      c.fillStyle = 'rgba(218,221,189,.45)'; c.fillRect(424 + pbarW * t / 4, py + 11, 1, 4);
    }

    // vector readout panel
    panel(c, 408, 504, 408, 188, 'rgba(10,17,11,.9)');
    label(c, '512-D VECTOR / 维度预览', 424, 522, A.font.mono(10, 700), COL.orange);
    label(c, enc.status === 'done' ? '512 / 512' : pad2(Math.round(enc.progress * 512) >= 1000 ? 1000 : Math.round(enc.progress * 512)) + ' / 512', 800, 522, A.font.mono(10, 600), enc.status === 'done' ? COL.teal : COL.muted, 'right');
    var vec = C.EMBEDDING.probes.shenlan.vector;
    var maxAbs = 0, v;
    for (v = 0; v < 24; v++) maxAbs = Math.max(maxAbs, Math.abs(vec[v]));
    var barsX = 428, barsBase = 630, barsH = 74, slot = 15.2, n = 24;
    c.strokeStyle = 'rgba(218,221,189,.16)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(barsX - 4, barsBase + 0.5); c.lineTo(barsX + n * slot, barsBase + 0.5); c.stroke();
    for (var b = 0; b < n; b++) {
      var val = vec[b];
      var hBar = 5 + (Math.abs(val) / maxAbs) * barsH;
      var on = enc.status === 'done' || (running && b < lit);
      var bx2 = barsX + b * slot;
      c.fillStyle = on ? COL.teal : 'rgba(97,224,195,.17)';
      c.fillRect(bx2, barsBase - hBar, 9, hBar);
      if (on && b === 0) {
        label(c, 'v0', bx2, barsBase + 15, A.font.mono(8.5, 500), COL.faint);
      }
    }
    label(c, 'v0', barsX, barsBase + 15, A.font.mono(8.5, 500), COL.faint);
    label(c, 'v23', barsX + n * slot, barsBase + 15, A.font.mono(8.5, 500), COL.faint, 'right');
    label(c, '… ' + (vec.length - 24) + ' dims omitted', barsX + n * slot / 2, barsBase + 15, A.font.mono(8.5, 500), COL.faint, 'center');
    if (enc.status === 'done') {
      var sample = '[' + [vec[0], vec[1], vec2(vec)].map(function (z) { return (z >= 0 ? '+' : '') + z.toFixed(2); }).join(', ') + ' … ]   L2 = 1.000';
      label(c, sample, 424, 672, A.font.mono(10.4, 500), COL.teal);
    } else if (running) {
      label(c, 'forward pass · 512 floats · 正在计算…', 424, 672, A.font.mono(10.4, 500), COL.orange2);
    } else {
      label(c, '等待编码器运行。', 424, 672, A.font.mono(10.4, 500), COL.faint);
    }
    drawPipelineStrip(c, 'encode', now);
  }
  function vec2(v) { return v[2]; }

  /* =====================================================================
     PHASE 04 — MATCH
     ===================================================================== */
  function drawMatchBrief(c) {
    var X = 42, Wd = 336;
    label(c, 'PHASE 04 / 判定', X, 78, A.font.mono(11.5, 700), COL.orange);
    label(c, '相信阈值，', X, 120, A.font.sans(43, 800), COL.cream);
    label(c, '不是眼缘。', X, 169, A.font.sans(43, 800), COL.cream);
    c.fillStyle = COL.orange; c.fillRect(X, 193, 44, 3);
    var m = state.match;
    var bodyBottom = drawWrapped(c, '查询向量与库里每个人逐一做余弦比对。分数越接近 1，方向越一致。最高分还要越过阈值，才算命中。', X, 219, Wd, 24, A.font.sans(14.2, 500), COL.soft);

    var top = bodyBottom + 8;
    panel(c, X, top, Wd, 140);
    label(c, 'THRESHOLD / 阈值', X + 14, top + 20, A.font.mono(10, 700), COL.orange);
    label(c, 'T = 0.60', X + 14, top + 54, A.font.display(44, 800), COL.cream);
    var scores = m.currentScores;
    var topScore = scores ? Math.max.apply(null, scores) : null;
    label(c, topScore != null ? '最高分 ' + topScore.toFixed(3) : '等待查询', X + Wd - 14, top + 54, A.font.mono(11.5, 600), topScore != null ? (topScore >= C.MATCH_THRESHOLD ? COL.teal : COL.orange) : COL.faint, 'right');
    var gx = X + 16, gy = top + 88, gw = Wd - 32, gh = 9;
    c.fillStyle = '#070c08'; c.fillRect(gx, gy, gw, gh);
    c.strokeStyle = COL.line; c.lineWidth = 1; c.strokeRect(gx + 0.5, gy + 0.5, gw - 1, gh - 1);
    if (topScore != null) {
      c.fillStyle = topScore >= C.MATCH_THRESHOLD ? COL.teal : COL.orange;
      c.fillRect(gx, gy, gw * clamp(topScore, 0, 1), gh);
    }
    var tx2 = gx + gw * C.MATCH_THRESHOLD;
    c.strokeStyle = COL.cream; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(tx2, gy - 5); c.lineTo(tx2, gy + gh + 5); c.stroke();
    c.fillStyle = COL.cream;
    c.beginPath(); c.moveTo(tx2 - 4, gy - 8); c.lineTo(tx2 + 4, gy - 8); c.lineTo(tx2, gy - 2); c.closePath(); c.fill();
    label(c, '0.0', gx, gy + 21, A.font.mono(8.8, 500), COL.faint);
    label(c, 'T 0.60', tx2, gy + 21, A.font.mono(9, 600), COL.cream, 'center');
    label(c, '1.0', gx + gw, gy + 21, A.font.mono(8.8, 500), COL.faint, 'right');
    label(c, '≥ T 接受最高分者   /   < T 拒绝为无匹配', X + 14, top + 126, A.font.sans(11.4, 500), COL.muted);

    var top2 = top + 152;
    panel(c, X, top2, Wd, 112);
    label(c, 'COSINE / 余弦相似度', X + 14, top2 + 20, A.font.mono(10, 700), COL.teal);
    label(c, 'cos(θ) = A · B / (‖A‖ · ‖B‖)', X + 14, top2 + 48, A.font.mono(14.5, 600), COL.cream);
    drawWrapped(c, '只比较方向，不比较长度。分数不是「感觉」，而是两个向量的点积除以模长乘积。', X + 14, top2 + 74, Wd - 28, 17, A.font.sans(11.3, 500), COL.soft);
    label(c, 'A = 查询向量   B = 库中某人的向量', X + 14, top2 + 102, A.font.mono(9, 500), COL.faint);

    var top3 = top2 + 124;
    panel(c, X, top3, Wd, 82);
    label(c, '两次查询 / TWO QUERIES', X + 14, top3 + 20, A.font.mono(10, 700), COL.orange);
    drawWrapped(c, '一次是同人回查，一次可能是陌生访客。不要被「总得选一个人」的惯性带走。', X + 14, top3 + 44, Wd - 28, 18, A.font.sans(12, 500), COL.soft);
    label(c, 'T = 0.60 为本关教学阈值；真实阈值随场景标定。', X, 694, A.font.mono(9.3, 500), COL.faint);
  }

  function optionName(i) {
    return i === -1 ? '无匹配（拒绝）' : C.EMBEDDING.gallery[i].name + '（' + C.EMBEDDING.gallery[i].id + '）';
  }
  function optionShortName(i) {
    return i === -1 ? '无匹配 / 拒绝' : C.EMBEDDING.gallery[i].name;
  }

  function currentQuery() { return C.MATCH_CASES[state.match.round]; }

  function drawMatchStage(c, now) {
    var m = state.match;
    var scores = m.currentScores || [];
    var qc = currentQuery();
    var reveal = easeOutCubic((now - m.revealAt) / 620);
    if (m.revealAt <= 0 && m.phase !== 'choosing') reveal = 1;

    // query bar
    panel(c, 406, 84, 542, 88, 'rgba(10,17,11,.9)');
    var qTile = state.match.round === 0 ? probeTile : probeTile;
    if (qTile) {
      c.drawImage(qTile, 418, 94, 68, 68);
      c.strokeStyle = COL.orange; c.lineWidth = 1.4; c.strokeRect(418.5, 94.5, 67, 67);
    }
    label(c, 'QUERY ' + pad2(m.round + 1) + ' / 02  ·  PROBE', 498, 103, A.font.mono(9.8, 700), COL.orange);
    label(c, qc.name, 498, 126, A.font.sans(20, 700), COL.cream);
    label(c, qc.tag, 498, 147, A.font.mono(10.2, 500), COL.muted);
    label(c, '阈值 T', 934, 102, A.font.mono(9.5, 600), COL.muted, 'right');
    label(c, C.MATCH_THRESHOLD.toFixed(3), 934, 126, A.font.display(28, 800), COL.teal, 'right');
    label(c, '≥ T 接受 / < T 拒绝', 934, 149, A.font.mono(9.2, 500), COL.faint, 'right');

    // option cards
    for (var i = 0; i < MATCH_CARDS.length; i++) {
      var card = MATCH_CARDS[i];
      var r = card.rect;
      var opt = card.index; // 0..2 gallery, -1 reject
      var isSelected = m.selected === opt;
      var isHover = m.phase === 'choosing' && m.hover === i;
      var judged = m.phase === 'judged' && m.lastJudge;
      var correctOpt = judged ? m.lastJudge.index : null;
      var isCorrectOption = judged && opt === correctOpt;
      var wrongPick = judged && isSelected && !m.lastJudge.correct;
      var stroke = wrongPick ? COL.danger : isSelected ? (judged ? (m.lastJudge.correct ? COL.teal : COL.orange) : COL.orange) : isCorrectOption ? COL.teal : isHover ? COL.cream : COL.line2;
      var fillTop = isSelected ? 'rgba(229,139,96,.10)' : isCorrectOption ? 'rgba(97,224,195,.08)' : 'rgba(10,17,11,.92)';
      A.notchedRect(c, r.x, r.y, r.w, r.h, 8);
      c.fillStyle = fillTop; c.fill();
      c.strokeStyle = stroke; c.lineWidth = isSelected || (isHover && m.phase === 'choosing') ? 2 : 1.1;
      c.stroke();
      if (isHover && m.phase === 'choosing') A.cornerBox(c, r, COL.orange, 16, 1.6);

      var photoX = r.x + 10, photoY = r.y + 10, photoS = 108;
      if (opt === -1) {
        c.save();
        A.notchedRect(c, photoX, photoY, photoS, photoS, 5);
        c.fillStyle = '#0c140e'; c.fill();
        c.strokeStyle = COL.line; c.lineWidth = 1; c.setLineDash([5, 4]); c.stroke();
        c.setLineDash([]);
        c.strokeStyle = isSelected ? COL.orange : COL.muted; c.lineWidth = 3; c.lineCap = 'round';
        c.beginPath(); c.arc(photoX + photoS / 2, photoY + photoS / 2, 26, 0, TAU); c.stroke();
        c.beginPath(); c.moveTo(photoX + photoS / 2 - 18, photoY + photoS / 2 - 18); c.lineTo(photoX + photoS / 2 + 18, photoY + photoS / 2 + 18); c.stroke();
        label(c, 'NO MATCH', photoX + photoS / 2, photoY + photoS - 17, A.font.mono(9.5, 700), isSelected ? COL.orange : COL.muted, 'center');
        c.restore();
        label(c, 'REJECT', r.x + 12, r.y + 135, A.font.mono(10, 700), isSelected ? COL.orange : COL.muted);
        label(c, '无匹配', r.x + 12, r.y + 160, A.font.sans(21, 700), COL.cream);
        label(c, '—', r.x + 12, r.y + 200, A.font.display(30, 800), COL.faint);
        label(c, '拒绝本次查询', r.x + 12, r.y + 228, A.font.sans(10.5, 500), COL.muted);
      } else {
        var g = C.EMBEDDING.gallery[opt];
        var tile = opt === 0 && probeTile ? probeTile : galleryTiles[opt];
        if (tile) c.drawImage(tile, photoX, photoY, photoS, photoS);
        c.save();
        c.strokeStyle = isSelected ? COL.orange : 'rgba(218,221,189,.28)';
        c.lineWidth = 1.2;
        c.strokeRect(photoX + 0.5, photoY + 0.5, photoS - 1, photoS - 1);
        // bottom gradient under photo for print feel
        var fg = c.createLinearGradient(0, photoY + photoS - 30, 0, photoY + photoS);
        fg.addColorStop(0, 'rgba(6,11,8,0)'); fg.addColorStop(1, 'rgba(6,11,8,.55)');
        c.fillStyle = fg; c.fillRect(photoX, photoY + photoS - 30, photoS, 30);
        c.restore();
        label(c, g.id + ' / GALLERY', r.x + 12, r.y + 135, A.font.mono(10, 700), isSelected ? COL.orange : COL.muted);
        label(c, g.name, r.x + 12, r.y + 160, A.font.sans(21, 700), COL.cream);
        var sc = scores[opt] || 0;
        var shown = (m.phase === 'judged' ? sc : sc * reveal).toFixed(3);
        var above = sc >= C.MATCH_THRESHOLD;
        label(c, shown, r.x + 12, r.y + 199, A.font.display(35, 800), isSelected ? COL.orange : (reveal > 0.95 ? (above ? COL.teal : COL.cream) : COL.cream));
        label(c, '余弦相似度 cos', r.x + 12, r.y + 226, A.font.sans(10.5, 500), COL.muted);
      }

      // footer state
      var footer = '点选';
      var footerColor = COL.faint;
      if (isSelected && m.phase === 'choosing') { footer = '● 已选 · 待提交'; footerColor = COL.orange; }
      else if (judged) {
        if (isSelected && m.lastJudge.correct) { footer = '✓ 你的判定 · 正确'; footerColor = COL.teal; }
        else if (wrongPick) { footer = '✗ 你的判定 · 未通过'; footerColor = COL.danger; }
        else if (isCorrectOption) { footer = '✓ 正确选项'; footerColor = COL.teal; }
        else { footer = '未被选择'; footerColor = COL.faint; }
      } else if (isHover) { footer = '点击选择'; footerColor = COL.cream; }
      label(c, footer, r.x + 12, r.y + r.h - 17, A.font.mono(9.6, 700), footerColor);
      // small corner state marks
      if (isSelected || isCorrectOption) {
        var markCol = wrongPick ? COL.danger : (isCorrectOption || (isSelected && judged && m.lastJudge.correct)) ? COL.teal : COL.orange;
        A.cornerBox(c, { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, markCol, 16, 2);
      }
    }

    // verdict panel
    var vy = 486, vh = 82;
    panel(c, 406, vy, 542, vh, 'rgba(10,17,11,.92)');
    var verdictStroke = COL.line2, verdictTitle = 'VERDICT / 判定区', verdictBody = '', verdictColor = COL.soft;
    if (m.phase === 'judged' && m.lastJudge) {
      if (m.lastJudge.correct) {
        verdictStroke = COL.teal; verdictTitle = 'CONFIRMED / 判定通过'; verdictBody = m.lastJudge.explanation; verdictColor = COL.cream;
      } else {
        verdictStroke = COL.danger; verdictTitle = 'MISMATCH / 未通过'; verdictBody = m.lastJudge.explanation; verdictColor = COL.orange2;
      }
    } else if (m.selected !== null) {
      verdictStroke = COL.orange; verdictTitle = 'VERDICT / 已选择，等待提交'; verdictBody = '已选：' + optionName(m.selected) + '。按「确认判定」提交，由分数与阈值复核。'; verdictColor = COL.cream;
    } else {
      verdictTitle = 'VERDICT / 判定区'; verdictBody = '先在四张卡片中选择一项，再点「确认判定」。分数不是选人的唯一依据——最高分也要过阈值。';
    }
    c.fillStyle = verdictStroke; c.fillRect(406, vy, 3, vh);
    label(c, verdictTitle, 422, vy + 18, A.font.mono(9.8, 700), verdictStroke === COL.line2 ? COL.muted : verdictStroke);
    drawWrapped(c, verdictBody, 422, vy + 43, 508, 18, A.font.sans(12.4, 500), verdictColor);

    // decision rule footer
    var fy = 580, fh = 110;
    panel(c, 406, fy, 542, fh, 'rgba(10,17,11,.86)');
    label(c, 'DECISION RULE / 判定规则', 422, fy + 19, A.font.mono(9.8, 700), COL.orange);
    label(c, 'QUERY ' + pad2(m.round + 1) + ' / 02', 932, fy + 19, A.font.mono(9.8, 700), COL.teal, 'right');
    label(c, 'best ≥ 0.60', 422, fy + 45, A.font.mono(12.5, 600), COL.teal);
    label(c, '→ 接受为最高分者', 548, fy + 45, A.font.sans(12.5, 600), COL.cream);
    label(c, 'best < 0.60', 422, fy + 68, A.font.mono(12.5, 600), COL.orange);
    label(c, '→ 拒绝，返回「无匹配」', 548, fy + 68, A.font.sans(12.5, 600), COL.cream);
    label(c, '分数 = 查询向量与库向量的余弦相似度 · 本关分数由合成向量实时计算', 422, fy + 93, A.font.mono(9.2, 500), COL.faint);
  }

  /* =====================================================================
     FRAME LOOP
     ===================================================================== */
  function addLog(text, type) {
    setLog(text, type);
  }

  function draw(now) {
    computeView();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#050906';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, viewW, viewH);
    ctx.clip();
    ctx.translate(fit.ox, fit.oy);
    ctx.scale(fit.scale, fit.scale);

    // world base
    ctx.drawImage(bgCache, 0, 0, W, H);

    if (state.phase === 'capture' || state.screen === 'intro') {
      drawCaptureBrief(ctx);
      drawCaptureStage(ctx, now);
    } else if (state.phase === 'align') {
      drawAlignBrief(ctx);
      drawAlignStage(ctx, now);
    } else if (state.phase === 'encode') {
      drawEncodeBrief(ctx);
      drawEncodeStage(ctx, now);
    } else if (state.phase === 'match') {
      drawMatchBrief(ctx);
      drawMatchStage(ctx, now);
    }

    drawGhost(ctx);
    if (state.screen === 'playing') drawPhaseTag(ctx, state.phase);
    ctx.restore();
  }

  function frame(ts) {
    var dt = lastFrameTs ? Math.min(80, Math.max(0, ts - lastFrameTs)) : 0;
    lastFrameTs = ts;
    if (state.screen === 'playing' && state.running && !modalOpen) state.elapsedMs += dt;

    if (state.phase === 'encode' && state.encode.status === 'running') {
      var p = clamp((ts - state.encode.startAt) / EXTRACT_MS, 0, 1);
      state.encode.progress = p;
      var live = $('encode-live');
      if (live) live.textContent = pad2(Math.min(512, Math.round(p * 512)));
      var fill = $('encode-fill');
      if (fill) fill.style.width = (p * 100).toFixed(1) + '%';
      if (p >= 1) finishExtraction();
    }

    var tt = fmtTime(state.elapsedMs);
    if (tt !== lastClockText) {
      lastClockText = tt;
      $('timer').textContent = tt;
      $('log-clock').textContent = 'T+' + tt;
      if (state.screen === 'results' && state.results) $('result-time').textContent = tt;
    }

    draw(ts);
    requestAnimationFrame(frame);
  }

  /* =====================================================================
     DOM RENDER
     ===================================================================== */
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function setMetric(id, value, sub, cls) {
    var el = $(id), subEl = $(id + '-sub');
    if (el) {
      el.textContent = value;
      el.className = cls || '';
    }
    if (subEl) subEl.textContent = sub;
  }

  function renderFlowAndChecklist() {
    var idx = state.screen === 'intro' ? 0 : PHASE_INDEX[state.phase];
    var flowItems = document.querySelectorAll('#flow .flow-step');
    for (var i = 0; i < flowItems.length; i++) {
      var el = flowItems[i];
      var done = state.screen === 'results' || (state.screen === 'playing' && i < idx);
      var active = state.screen === 'intro' ? i === 0 : (state.screen === 'playing' && i === idx);
      el.classList.toggle('is-done', done);
      el.classList.toggle('is-active', active && !done);
      el.setAttribute('aria-current', active ? 'step' : 'false');
    }
    var completed = {
      capture: state.capture.passed,
      align: state.align.done,
      encode: state.encode.status === 'done',
      match: state.match.completedRounds >= 2 || state.screen === 'results',
    };
    var checks = document.querySelectorAll('#checklist li');
    var count = 0;
    for (var k = 0; k < checks.length; k++) {
      var ph = checks[k].getAttribute('data-phase');
      var isDone = !!completed[ph];
      var isCurrent = state.screen === 'playing' && ph === state.phase;
      checks[k].classList.toggle('is-done', isDone);
      checks[k].classList.toggle('is-current', isCurrent && !isDone);
      if (isDone) count++;
    }
    setText('check-progress', count + ' / 4');
  }

  function renderStaticContent() {
    var ui = PHASE_UI[state.phase];
    var title = ui.title, body = ui.body, tag = ui.tag, techTitle = ui.techTitle, techBody = ui.techBody, techSource = ui.techSource;
    var m = state.match;
    if (state.phase === 'match') {
      var roundTag = '查询 0' + (m.round + 1) + ' / 02' + (m.round === 1 ? ' · 未登记访客' : ' · 同人回查');
      tag = '目标 · ' + roundTag;
      title = m.round === 0 ? '先看分数，再过阈值' : '最高分没过线，怎么办？';
      body = m.round === 0
        ? '查询 01 来自已登记档案的沈岚。核对每一张卡片的余弦分数，并把最高分与阈值 T = 0.60 比较后再选择。'
        : '查询 02 是未登记访客 U-04。即使库里有人得分最高，也要先看它是否达到阈值，再决定接受还是拒绝。';
      if (m.phase === 'judged' && m.lastJudge && m.lastJudge.correct) {
        techTitle = m.round === 0 ? '同人回查：0.782 过线' : '陌生访客：0.438 未过线';
        techBody = m.round === 0
          ? '沈岚的查询向量与 G-017 的余弦相似度为 0.782，远高于阈值 0.60；另外两位都低于 0.30。选分数最高的人不是凭眼缘。'
          : '最高分 0.438 低于阈值 0.60。系统此时应拒绝为「无匹配」，而不是硬选最像的沈岚——这就是阈值在防误接受。';
        techSource = '相关概念 · 余弦相似度与阈值判定';
      } else if (m.phase === 'judged' && m.lastJudge && !m.lastJudge.correct) {
        techTitle = '分数与阈值要一起读';
        techBody = '余弦分数只说明「谁相对更接近」，是否接受还要看最高分能否越过阈值 0.60。判错后可以重新提交，首次判定的结果会计入关卡报告。';
        techSource = '相关概念 · 阈值判定 / Thresholding';
      } else {
        techTitle = '阈值不是装饰';
        techBody = '0.60 是本关的教学阈值。真实系统会根据模型、场景和风险调整；无论取多少，决策规则都是最高分与阈值比较。';
        techSource = '相关概念 · 相似度阈值 / Threshold';
      }
    }
    setText('mission-kicker', ui.kicker);
    setText('mission-title', title);
    setText('mission-body', body);
    setText('mission-tag', tag);
    setText('tech-title', techTitle);
    setText('tech-body', techBody);
    setText('tech-source', techSource);
    setText('detail-kicker', ui.detailKicker);
    setText('detail-index', ui.detailIndex);
  }

  function maxScore() {
    var scores = state.match.currentScores;
    return scores ? Math.max.apply(null, scores) : null;
  }

  function renderTelemetry() {
    var cap = state.capture, al = state.align, enc = state.encode, m = state.match;
    // IoU
    if (cap.result) {
      setMetric('m-iou', cap.result.iou.toFixed(2), cap.passed ? '通过 · 置信 ' + cap.result.confidence.toFixed(3) : '未通过 · 可重画', cap.passed ? 'is-good' : 'has-value');
    } else {
      setMetric('m-iou', '--', '等待框选', '');
    }
    // alignment
    if (al.done) setMetric('m-align', al.rmse.toFixed(2), '112×112 · 残差', 'is-good');
    else {
      var placed = al.points.filter(Boolean).length;
      setMetric('m-align', '--', placed ? '已落 ' + placed + ' / 5 个锚点' : '待定标', placed ? 'has-value' : '');
    }
    // embedding dimension
    if (enc.status === 'done') setMetric('m-dim', '512', 'L2 = 1.000 · 已归一化', 'is-good');
    else if (enc.status === 'running') setMetric('m-dim', String(Math.min(512, Math.round(enc.progress * 512))), '正在提取特征…', 'has-value');
    else setMetric('m-dim', '--', '待编码', '');
    // top similarity
    if (state.phase === 'match' && m.currentScores) {
      var best = maxScore();
      var bestIdx = m.currentScores.indexOf(best);
      var over = best >= C.MATCH_THRESHOLD;
      setMetric('m-score', best.toFixed(3), '最高 ' + C.EMBEDDING.gallery[bestIdx].name + (over ? ' · ≥ T' : ' · < T'), over ? 'is-good' : 'has-value');
    } else {
      setMetric('m-score', '--', '待比对', '');
    }
  }

  function anchorRowsHtml() {
    var al = state.align;
    var html = '<div class="anchor-list">';
    for (var i = 0; i < C.ANCHORS.length; i++) {
      var a = C.ANCHORS[i];
      var cls = al.points[i] ? 'is-locked' : (!al.done && i === al.active ? 'is-active' : '');
      var stateText = al.points[i] ? '残差 ' + al.errors[i].toFixed(1) + 'px' : (!al.done && i === al.active ? '← 下一个落点' : '待放置');
      html += '<div class="anchor-row ' + cls + '"><span class="anchor-id">' + a.id + '</span><span class="anchor-name">' + a.label + '</span><span class="anchor-state">' + stateText + '</span></div>';
    }
    return html + '</div>';
  }

  function renderDetail() {
    var body = $('detail-body');
    var titleEl = $('detail-title');
    var phase = state.phase;

    if (phase === 'capture') {
      var cap = state.capture, res = cap.result;
      if (!res) {
        titleEl.textContent = '等待框选';
        body.innerHTML = '<p class="detail-lead">在左侧底片上按住并拖拽，圈出整张人脸。参考边界不会提前显示。</p>' +
          '<div class="kv"><span>通过条件</span><b>IoU ≥ 0.50</b></div>' +
          '<div class="kv"><span>参考框</span><b>眉弓上方 → 下颌</b></div>' +
          '<div class="kv"><span>当前尝试</span><b>' + cap.attempts + ' 次</b></div>' +
          '<p class="detail-note"><b>提示：</b>框太小会切掉五官，框太大则把头发、脖子和背景带进来。</p>';
      } else {
        titleEl.textContent = res.passed ? '边界已锁定' : '尚未达线';
        body.innerHTML = '<div class="detail-big"><span>IoU vs. 参考框</span><strong class="' + (res.passed ? 'is-good' : '') + '">' + res.iou.toFixed(2) + '</strong></div>' +
          '<div class="kv"><span>判定</span><b class="' + (res.passed ? 'is-teal' : 'is-orange') + '">' + (res.passed ? '通过 · 已锁定' : '未通过 · 需重画') + '</b></div>' +
          '<div class="kv"><span>检测置信度</span><b>' + (res.passed ? res.confidence.toFixed(3) : '—') + '</b></div>' +
          '<div class="kv"><span>通过线</span><b>IoU ≥ ' + res.threshold.toFixed(2) + '</b></div>' +
          '<div class="kv"><span>尝试次数</span><b>' + cap.attempts + ' 次</b></div>' +
          (res.passed ? '<p class="detail-note"><b>下一步：</b>边界框只说明脸在哪里。接下来用 5 个锚点把脸摆正。</p>' : '<p class="detail-note"><b>原因：</b>' + res.reason + '</p>');
      }
      return;
    }

    if (phase === 'align') {
      var al = state.align;
      var placed = al.points.filter(Boolean).length;
      var activeAnchor = al.active < C.ANCHORS.length ? C.ANCHORS[al.active] : null;
      titleEl.textContent = al.done ? '5 点已锁定' : '正在定标 · ' + activeAnchor.label;
      body.innerHTML = '<p class="detail-lead">' + (al.done ? '相似变换已拟合，112×112 对齐模板就绪。' : '按顺序点击头像上的解剖锚点；橙色虚线环就是当前落点范围。') + '</p>' +
        '<div class="progress-track"><div class="progress-fill ' + (al.done ? 'is-full' : '') + '" style="width:' + (placed / 5 * 100) + '%"></div></div>' +
        anchorRowsHtml() +
        '<p class="detail-note">' + (al.done ? '<b>模板残差：</b> ' + al.rmse.toFixed(2) + ' px（112 模板坐标）。残差越小，5 点越贴近标准模板。' : '<b>当前锚点：</b>' + activeAnchor.hint + '。落点偏差过大时会提示偏哪一边。') + '</p>';
      return;
    }

    if (phase === 'encode') {
      var enc = state.encode;
      var pct = Math.round(enc.progress * 100);
      var lit = Math.floor(enc.progress * 24 + 1e-6);
      titleEl.textContent = enc.status === 'done' ? '512 维特征向量' : enc.status === 'running' ? '卷积特征提取中…' : '待提取 · 512 维';
      var vec = C.EMBEDDING.probes.shenlan.vector;
      var maxAbs = 0;
      for (var i = 0; i < 24; i++) maxAbs = Math.max(maxAbs, Math.abs(vec[i]));
      var bars = '';
      for (var b = 0; b < 24; b++) {
        var alpha = (0.12 + 0.62 * (Math.abs(vec[b]) / maxAbs)).toFixed(2);
        var on = enc.status === 'done' || (enc.status === 'running' && b < lit);
        bars += '<i class="' + (on ? 'is-on' : '') + '" style="--a:' + alpha + '"></i>';
      }
      body.innerHTML = '<p class="detail-lead">' + (enc.status === 'idle' ? '对齐切片已经准备好。运行编码器，把 112×112 像素压成 512 个浮点数。' : enc.status === 'running' ? '卷积网络正在把对齐切片映射到 embedding 空间……' : '512 个浮点数，L2 模长归一化为 1。方向编码身份，长度不再携带信息。') + '</p>' +
        '<div class="detail-big"><span>特征维度</span><strong id="encode-count"><span id="encode-live">' + pad2(enc.status === 'done' ? 512 : Math.round(enc.progress * 512)) + '</span> / 512</strong></div>' +
        '<div class="progress-track"><div class="progress-fill ' + (enc.status === 'done' ? 'is-full' : '') + '" id="encode-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="vector-strip ' + (enc.status === 'running' ? 'is-running' : '') + '">' + bars + '</div>' +
        '<div class="kv"><span>输入</span><b>112 × 112 × 3 对齐切片</b></div>' +
        '<div class="kv"><span>输出</span><b>512 维 · L2 = ' + (enc.status === 'done' ? '1.000' : '待归一化') + '</b></div>' +
        '<p class="detail-note"><b>说明：</b>真实 ArcFace 常用 512 维卷积 embedding；本页用同样维度的合成向量做可复现演示，不运行神经网络。上图 24 根竖条只是前 24 维的形状预览。</p>';
      return;
    }

    // match
    var m = state.match;
    var scores = m.currentScores || [];
    var best = maxScore() || 0;
    var bestIdx = scores.indexOf(best);
    var over = best >= C.MATCH_THRESHOLD;
    var roundLabel = '查询 ' + pad2(m.round + 1);
    titleEl.textContent = m.phase === 'judged' && m.lastJudge ? (m.lastJudge.correct ? roundLabel + ' · 判定通过' : roundLabel + ' · 重新考虑') : roundLabel + ' · 等待判定';
    var list = '';
    for (var g = 0; g < C.EMBEDDING.gallery.length; g++) {
      var pick = m.selected === g;
      list += '<div class="score-row ' + (g === bestIdx ? 'is-top ' : '') + (pick ? 'is-picked' : '') + '"><span>' + C.EMBEDDING.gallery[g].id + ' · ' + C.EMBEDDING.gallery[g].name + '</span><b>' + scores[g].toFixed(3) + '</b></div>';
    }
    list += '<div class="score-row ' + (m.selected === -1 ? 'is-picked' : '') + '"><span>拒绝 · 无匹配</span><b>—</b></div>';
    var verdict = '';
    if (m.phase === 'judged' && m.lastJudge) {
      verdict = '<div class="verdict-box ' + (m.lastJudge.correct ? 'is-good' : 'is-bad') + '"><b>' + (m.lastJudge.correct ? '✓ 判定通过' : '✗ 未通过') + '</b>' + m.lastJudge.explanation + '</div>';
    }
    var note = m.selected === null
      ? '先看清最高分，再与阈值 T = 0.60 比较。'
      : (m.selected !== -1 && best >= C.MATCH_THRESHOLD && m.selected !== bestIdx
        ? '最高分达到阈值时，接受最高分对应的人。'
        : (m.selected === -1 && over
          ? '最高分已经过线，此时拒绝会造成误拒。'
          : (m.selected !== -1 && !over
            ? '最高分低于阈值，选最像的人会造成误接受。'
            : '继续核对其他候选分数，再提交判定。')));
    body.innerHTML = '<p class="detail-lead">' + (m.phase === 'choosing' ? '查询向量与 3 条库向量逐一点积并归一化，得到余弦相似度。' : (m.lastJudge && m.lastJudge.correct ? (m.lastJudge.accept ? '最高分越过阈值，接受为最高分者。' : '最高分未越过阈值，正确拒绝为无匹配。') : '结果未通过。首次判定会影响报告评级，但可以重新提交。')) + '</p>' +
      '<div class="detail-big"><span>最高分 / best</span><strong class="' + (over ? 'is-good' : '') + '">' + best.toFixed(3) + '</strong></div>' +
      '<div class="gauge"><div class="gauge-fill ' + (over ? '' : 'is-below') + '" style="width:' + clamp(best, 0, 1) * 100 + '%"></div><div class="gauge-threshold" title="阈值 T = 0.60"></div></div>' +
      '<div class="gauge-labels"><span>0.0</span><span>阈值 T = 0.60</span><span>1.0</span></div>' +
      '<div class="score-list">' + list + '</div>' +
      verdict +
      '<p class="detail-note"><b>提示：</b>' + note + ' 全部分数由 512 维合成向量实时计算，不是预设图片答案。</p>';
  }

  function getHint() {
    if (state.screen === 'intro') return '点击「接入底片 027」开始校准。';
    if (state.screen === 'results') return '第一关已完成。可再校准一次，或查看底片原件。';
    var cap = state.capture, al = state.align, enc = state.encode, m = state.match;
    if (state.phase === 'capture') {
      if (cap.dragging) return cap.dragging.moved ? '拖到合适大小后松开：包住整张脸，从眉弓上方到下颌。' : '按住并拖动，画出一个包住人脸的框。';
      if (cap.passed) return '边界已锁定（IoU ' + cap.result.iou.toFixed(2) + '）。点击「锁定边界 → 进入定标」。';
      if (cap.result && !cap.passed) return 'IoU ' + cap.result.iou.toFixed(2) + ' 未达 0.50。' + cap.result.reason + ' 可清除重画。';
      return '在档案底片上按住并拖动，框出整张脸。参考边界不会提前显示。';
    }
    if (state.phase === 'align') {
      if (al.done) return '5 个锚点已锁定，模板残差 ' + (al.rmse || 0).toFixed(2) + 'px。点击「生成对齐切片 →」。';
      var a = C.ANCHORS[al.active];
      return '锚点 ' + a.id + ' / 05：' + a.label + '——' + a.hint + '。点击橙色虚线环内即可落点。';
    }
    if (state.phase === 'encode') {
      if (enc.status === 'running') return '卷积编码器运行中：112×112 切片正在映射为 512 维 embedding……';
      if (enc.status === 'done') return '512 维向量已生成，L2 = 1.000。点击「进入比对 →」开始阈值判定。';
      return '对齐切片就绪。点击「提取 512 维特征」，把这张脸压成一个向量。';
    }
    if (state.phase === 'match') {
      if (m.phase === 'judged' && m.lastJudge) {
        if (!m.lastJudge.correct) return '判定未通过。对照最高分与阈值 T = 0.60 重新选择，再点「重新判定」。';
        return m.round === 0 ? '判定通过。点击「继续 · 查询 02 →」看下一位访客。' : '两次查询都正确。点击「生成关卡报告 →」结算本关。';
      }
      if (m.selected === null) return '先读四张卡片的分数，或选择「无匹配」。只有最高分达到阈值 0.60 才接受为最高分者。';
      return '已选：' + optionName(m.selected) + '。点击「确认判定 →」提交。';
    }
    return '';
  }

  function setPrimary(text, enabled, arrow) {
    primaryBtn.disabled = !enabled;
    primaryBtn.innerHTML = arrow ? text + ' <span aria-hidden="true">' + arrow + '</span>' : text;
  }

  function renderActions() {
    var sec = secondaryBtn;
    if (state.screen === 'intro') {
      setPrimary('开始校准', true, '→');
      sec.hidden = true;
      return;
    }
    if (state.screen === 'results') {
      sec.hidden = true;
      setPrimary('再校准一次', true, '↺');
      return;
    }
    var phase = state.phase;
    if (phase === 'capture') {
      var cap = state.capture;
      if (cap.passed) setPrimary('锁定边界 → 进入定标', true, '→');
      else if (cap.dragging) setPrimary(cap.dragging.moved ? '松开鼠标完成框选' : '按住并拖动…', false, '');
      else if (cap.result && !cap.passed) setPrimary('先重新框出人脸', false, '');
      else setPrimary('先框出人脸', false, '');
      sec.hidden = false;
      sec.textContent = '清除重画';
      sec.disabled = !cap.box || !!cap.dragging;
    } else if (phase === 'align') {
      var al = state.align;
      if (al.done) setPrimary('生成对齐切片', true, '→');
      else setPrimary('放置全部 5 个锚点', false, '');
      var any = al.points.some(Boolean);
      sec.hidden = !any;
      sec.textContent = '撤回上一点';
      sec.disabled = !any;
    } else if (phase === 'encode') {
      var enc = state.encode;
      if (enc.status === 'idle') { setPrimary('提取 512 维特征', true, '→'); sec.hidden = true; }
      else if (enc.status === 'running') { setPrimary('正在提取特征…', false, ''); sec.hidden = true; }
      else { setPrimary('进入比对', true, '→'); sec.hidden = false; sec.textContent = '重新扫描'; sec.disabled = false; }
    } else if (phase === 'match') {
      var m = state.match;
      sec.hidden = true;
      if (m.phase === 'choosing') {
        if (m.selected === null) setPrimary('请选择一项判定', false, '');
        else setPrimary('确认判定', true, '→');
      } else if (m.phase === 'judged' && m.lastJudge) {
        if (m.lastJudge.correct) {
          setPrimary(m.round === 0 ? '继续 · 查询 02' : '生成关卡报告', true, '→');
        } else {
          setPrimary('重新判定', true, '↺');
        }
      }
    }
  }

  function renderResults() {
    var r = state.results;
    if (!r) return;
    setText('result-rank', r.rank);
    setText('result-iou', r.iou.toFixed(2));
    $('result-align').innerHTML = r.rmse.toFixed(2) + '<em>px</em>';
    setText('result-match', r.firstTry + ' / 2');
    setText('result-time', fmtTime(r.timeMs));
  }

  function renderUI() {
    var intro = state.screen === 'intro';
    var results = state.screen === 'results';
    introOverlay.hidden = !intro;
    resultsOverlay.hidden = !results;
    stage.classList.toggle('is-complete', results);
    document.body.classList.toggle('is-results', results);

    renderFlowAndChecklist();
    renderStaticContent();
    renderTelemetry();
    renderDetail();
    renderActions();
    setText('hint', getHint());
    if (results) renderResults();

    var code;
    if (state.phase === 'match') code = 'FP-04 // Q0' + (state.match.round + 1);
    else if (state.screen === 'results') code = 'FP-04 // COMPLETE';
    else code = 'FP-0' + (PHASE_INDEX[state.phase] + 1) + ' // 027';
    setText('stage-code', code);

    // canvas cursor
    if (state.screen === 'playing') {
      if (state.phase === 'match' && state.match.phase === 'choosing') canvas.style.cursor = 'pointer';
      else if (state.phase === 'capture' && !state.capture.passed) canvas.style.cursor = 'crosshair';
      else if (state.phase === 'align' && !state.align.done) canvas.style.cursor = 'crosshair';
      else canvas.style.cursor = 'default';
    } else {
      canvas.style.cursor = 'default';
    }
    computeView();
  }

  /* =====================================================================
     KEYBOARD & EVENTS
     ===================================================================== */
  function onKeyDown(e) {
    if (modalOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
      else if (e.key === 'Tab') {
        /* Keep keyboard focus inside the dialog while it is open. */
        var focusables = Array.prototype.slice.call(
          archiveModal.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
        ).filter(function (el) { return !el.disabled && el.offsetParent !== null; });
        if (!focusables.length) { e.preventDefault(); return; }
        var first = focusables[0], last = focusables[focusables.length - 1];
        var cur = document.activeElement;
        if (e.shiftKey && (cur === first || !archiveModal.contains(cur))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (cur === last || !archiveModal.contains(cur))) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (e.key === 'Enter') {
      if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (state.screen === 'intro') { e.preventDefault(); startGame(); return; }
      if (state.screen === 'playing' && !primaryBtn.disabled) { e.preventDefault(); onPrimary(); }
      return;
    }
    if (state.screen !== 'playing') return;
    if (state.phase === 'align' && (e.key === 'Backspace' || e.key === 'z' || e.key === 'Z')) {
      e.preventDefault(); undoAnchor(); return;
    }
    if (state.phase === 'match' && state.match.phase === 'choosing') {
      var m = state.match;
      var order = [0, 1, 2, -1];
      var cur = m.selected === null ? -1 : order.indexOf(m.selected);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleMatchSelection(order[(cur + 1 + order.length) % order.length]);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        handleMatchSelection(order[(cur - 1 + order.length) % order.length]);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleMatchSelection(-1);
      }
    }
  }

  function bindEvents() {
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown);

    primaryBtn.addEventListener('click', onPrimary);
    secondaryBtn.addEventListener('click', onSecondary);
    $('btn-start').addEventListener('click', startGame);
    $('btn-reset').addEventListener('click', resetGame);
    $('btn-replay').addEventListener('click', replayLevel);
    $('btn-archive').addEventListener('click', openModal);
    $('btn-intro-source').addEventListener('click', openModal);
    $('btn-source-card').addEventListener('click', openModal);
    $('btn-result-source').addEventListener('click', openModal);
    var closers = archiveModal.querySelectorAll('[data-close-modal]');
    for (var i = 0; i < closers.length; i++) closers[i].addEventListener('click', closeModal);

    window.addEventListener('resize', function () { cancelDrag(); resizeCanvas(); });
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { cancelDrag(); resizeCanvas(); });
      ro.observe(wrap);
    }
    window.addEventListener('blur', cancelDrag);
    // Prevent the page from scrolling while dragging the box on touch devices.
    canvas.addEventListener('touchstart', function (e) {
      if (state.screen === 'playing' && (state.phase === 'capture' || state.phase === 'align' || state.phase === 'match')) e.preventDefault();
    }, { passive: false });
  }

  function cancelDrag() {
    if (state.capture && state.capture.dragging) state.capture.dragging = null;
  }

  /* ---------- boot ---------- */
  function init() {
    resizeCanvas();
    initSprites();
    loadArchive();
    bindEvents();
    renderUI();
    lastFrameTs = 0;
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
