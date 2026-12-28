/* Full level-1 playthrough in headless Chrome. Run: node tools/e2e.cjs */
const path = require('path');
const fs = require('fs');
const { puppeteer, chromePath: CHROME } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VW = Number(process.argv[2]) || 1440;
const VH = Number(process.argv[3]) || 900;
const TAG = process.argv[4] ? process.argv[4] + '-' : '';

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1'],
    defaultViewport: { width: VW, height: VH, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  const shot = async (name) => page.screenshot({ path: path.join(SHOTS, TAG + name + '.png'), fullPage: false });
  const must = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };
  const snap = () => page.evaluate(() => {
    const s = window.__FP__.state;
    return {
      screen: s.screen, phase: s.phase,
      capture: { passed: s.capture.passed, attempts: s.capture.attempts, result: s.capture.result },
      align: { active: s.align.active, done: s.align.done, attempts: s.align.attempts, bad: s.align.bad },
      encode: { status: s.encode.status },
      match: s.match ? { round: s.match.round, phase: s.match.phase, selected: s.match.selected, attempts: s.match.attempts, hover: s.match.hover } : null,
      introHidden: document.getElementById('intro-overlay').hidden,
      resultsHidden: document.getElementById('results-overlay').hidden,
      modalHidden: document.getElementById('archive-modal').hidden,
      primary: document.getElementById('btn-primary').textContent.trim(),
      hint: document.getElementById('hint').textContent.trim(),
    };
  });
  const w2c = (wx, wy) => page.evaluate((x, y) => window.__FP__.worldToClient(x, y), wx, wy);

  const gameUrl = process.env.FP_URL || ('file:///' + ROOT.replace(/\\/g, '/') + '/index.html');
  await page.goto(gameUrl, { waitUntil: 'load' });
  await page.waitForFunction('window.__FP__ && window.__FP__.ready === true', { timeout: 15000 });
  await sleep(350);

  // --- intro -> archive modal -> close ---
  await page.click('#btn-intro-source');
  await sleep(300);
  let s = await snap();
  must(s.modalHidden === false, 'archive modal should open from intro');
  const imgOk = await page.evaluate(() => { const i = document.querySelector('#archive-modal img'); return !!i && i.complete && i.naturalWidth > 300; });
  must(imgOk, 'archive image should load');
  await shot('e2e-archive-modal');
  await page.keyboard.press('Escape');
  await sleep(250);
  s = await snap();
  must(s.modalHidden === true, 'Escape should close archive modal');

  // --- start ---
  await page.click('#btn-start');
  await sleep(650);
  s = await snap();
  must(s.screen === 'playing' && s.introHidden === true && s.phase === 'capture', 'start should enter capture, got ' + JSON.stringify({ screen: s.screen, introHidden: s.introHidden, phase: s.phase }));
  await shot('e2e-01-capture');

  // --- stage 1: detection box via real pointer drag ---
  const gt = await page.evaluate(() => window.__FP__.Core.faceGroundTruth());
  const a = await w2c(gt.x - 18, gt.y - 24);
  const b = await w2c(gt.x + gt.w + 18, gt.y + gt.h + 26);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 16 });
  await page.mouse.up();
  await sleep(500);
  s = await snap();
  must(s.capture.passed === true && s.capture.attempts === 1, 'box drag should pass on first try, got ' + JSON.stringify(s.capture));
  must(s.phase === 'capture' && s.primary.includes('定标'), 'after passing capture the primary should offer align, got ' + s.primary + ' / ' + s.phase);
  await shot('e2e-02-detected');

  // --- continue -> align ---
  await page.click('#btn-primary');
  await waitPage(page, 's.phase === "align"');
  await sleep(400);
  await shot('e2e-03-align-empty');

  // --- stage 2: click the five true anchor positions in the order the game asks ---
  const anchors = await page.evaluate(() => window.__FP__.Core.ANCHORS.map((a) => ({ key: a.key, x: a.x, y: a.y, label: a.label })));
  for (const anchor of anchors) {
    const p = await w2c(anchor.x, anchor.y);
    await page.mouse.click(p.x, p.y);
    await sleep(180);
  }
  await sleep(500);
  s = await snap();
  must(s.align.done === true && s.phase === 'align', 'five anchors should align, got ' + JSON.stringify(s.align) + ' phase ' + s.phase + ' hint ' + s.hint);
  await shot('e2e-04-aligned');

  // --- encode ---
  await page.click('#btn-primary');
  await waitPage(page, 's.phase === "encode"');
  await sleep(450);
  await shot('e2e-05-encode-ready');
  await page.click('#btn-primary');
  await waitPage(page, 's.encode.status === "running"');
  await sleep(1150);
  await shot('e2e-05-encoding');
  await waitPage(page, 's.encode.status === "done"', 6000);
  await sleep(350);
  s = await snap();
  must(s.phase === 'encode' && s.encode.status === 'done', 'encode should be ready to hand off');
  await page.click('#btn-primary');
  await waitPage(page, 's.phase === "match"', 6000);
  await sleep(700);
  s = await snap();
  must(s.match && s.match.round === 0 && s.match.phase === 'choosing', 'should open match round 0');
  must(s.primary.includes('判定') || s.primary.includes('选择'), 'primary should wait for a decision, got ' + s.primary);
  await shot('e2e-06-match-q1');

  // --- matching round 1: choose card 0 (expected) ---
  let cr = await page.evaluate(() => window.__FP__.cardRect(0));
  let cp = await w2c(cr.x + cr.w / 2, cr.y + cr.h / 2);
  await page.mouse.click(cp.x, cp.y);
  await sleep(900);
  s = await snap();
  must(s.match.phase === 'choosing' && s.match.selected === 0, 'clicking gallery card should select index 0, got ' + JSON.stringify(s.match));
  await shot('e2e-07-match-q1-selected');
  await page.click('#btn-primary');
  await waitPage(page, 's.match.phase === "judged"');
  await sleep(1250);
  await shot('e2e-08-decision-q1');
  s = await snap();
  const judgeOk1 = await page.evaluate(() => window.__FP__.state.match.lastJudge && window.__FP__.state.match.lastJudge.correct);
  must(judgeOk1 === true, 'first decision should be judged correct');

  // --- next query ---
  await page.click('#btn-primary');
  await waitPage(page, 's.match.round === 1 && s.match.phase === "choosing"');
  await sleep(750);
  await shot('e2e-09-match-q2');
  cr = await page.evaluate(() => window.__FP__.cardRect(3));
  cp = await w2c(cr.x + cr.w / 2, cr.y + cr.h / 2);
  await page.mouse.click(cp.x, cp.y);
  await sleep(900);
  s = await snap();
  must(s.match.selected === -1, 'clicking reject card should select -1, got ' + JSON.stringify(s.match));
  await shot('e2e-10-match-q2-selected');
  await page.click('#btn-primary');
  await waitPage(page, 's.match.phase === "judged"');
  await sleep(1250);
  await shot('e2e-11-decision-q2');
  s = await snap();
  const judgeOk2 = await page.evaluate(() => window.__FP__.state.match.lastJudge && window.__FP__.state.match.lastJudge.correct);
  must(judgeOk2 === true, 'second decision should be judged correct');
  await page.click('#btn-primary');
  await sleep(700);
  s = await snap();
  must(s.resultsHidden === false && s.screen === 'results', 'results overlay should show, got ' + JSON.stringify({ screen: s.screen, resultsHidden: s.resultsHidden }));
  const resultText = await page.evaluate(() => document.getElementById('results-overlay').innerText.replace(/\s+/g, ' ').trim());
  await shot('e2e-12-results');

  // --- replay resets ---
  await page.click('#btn-replay');
  await sleep(600);
  s = await snap();
  must(s.screen === 'playing' && s.phase === 'capture' && s.capture.attempts === 0 && s.resultsHidden === true && s.introHidden === true, 'replay should reset to capture cleanly, got ' + JSON.stringify({ screen: s.screen, phase: s.phase, cap: s.capture, resultsHidden: s.resultsHidden }));
  await shot('e2e-13-replay');

  console.log(JSON.stringify({ ok: true, errors, resultText: resultText.slice(0, 700) }, null, 2));
  await browser.close();
  if (errors.length) process.exit(2);
})().catch((err) => { console.error(String(err && err.stack || err)); process.exit(1); });

async function waitPage(page, expr, timeout = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const ok = await page.evaluate((e) => { try { const s = window.__FP__.state; return !!eval(e); } catch (err) { return false; } }, expr);
    if (ok) return;
    await sleep(80);
  }
  throw new Error('waitPage timeout: ' + expr);
}
