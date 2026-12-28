/* Negative paths, retries, undo, focus trap and replay. Run: node tools/edge.cjs */
const path = require('path');
const { puppeteer, chromePath: CHROME } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1'],
    defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  const must = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };
  const state = () => page.evaluate(() => {
    const s = window.__FP__.state;
    return {
      screen: s.screen, phase: s.phase,
      capture: { passed: s.capture.passed, attempts: s.capture.attempts, iou: s.capture.result ? s.capture.result.iou : null, reason: s.capture.result ? s.capture.result.reason : '' },
      align: { active: s.align.active, done: s.align.done, attempts: s.align.attempts, bad: s.align.bad, rmse: s.align.rmse },
      encode: s.encode.status,
      match: s.match ? { round: s.match.round, phase: s.match.phase, selected: s.match.selected, attempts: s.match.attempts.slice(), correct: s.match.lastJudge ? s.match.lastJudge.correct : null, explanation: s.match.lastJudge ? s.match.lastJudge.explanation : '' } : null,
      primary: document.getElementById('btn-primary').textContent.trim(),
      primaryDisabled: document.getElementById('btn-primary').disabled,
      log: document.getElementById('log-text').textContent.trim(),
      modalHidden: document.getElementById('archive-modal').hidden,
      resultsHidden: document.getElementById('results-overlay').hidden,
    };
  });
  const center = async (wx, wy) => page.evaluate((x, y) => window.__FP__.worldToClient(x, y), wx, wy);
  const clickWorld = async (wx, wy) => {
    const p = await center(wx, wy);
    await page.mouse.click(p.x, p.y);
    await sleep(120);
  };

  await page.goto('file:///' + ROOT.replace(/\\/g, '/') + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction('window.__FP__ && window.__FP__.ready === true', { timeout: 15000 });
  await sleep(300);

  /* 1. archive dialog: focus starts inside, Tab is trapped, Escape restores focus */
  await page.click('#btn-intro-source');
  await sleep(250);
  let active = await page.evaluate(() => ({ cls: document.activeElement.className, tag: document.activeElement.tagName }));
  must(active.cls.includes('modal-close'), 'focus should move to the close button, got ' + JSON.stringify(active));
  await page.keyboard.press('Tab'); await sleep(80);
  active = await page.evaluate(() => ({ text: document.activeElement.textContent.trim(), cls: document.activeElement.className }));
  must(active.text.includes('回到校准台'), 'Tab should reach the dialog primary button, got ' + JSON.stringify(active));
  await page.keyboard.press('Tab'); await sleep(80);
  active = await page.evaluate(() => document.activeElement.className);
  must(active.includes('modal-close'), 'Tab on the last control should wrap to the close button, got ' + active);
  await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift'); await sleep(80);
  active = await page.evaluate(() => document.activeElement.textContent.trim());
  must(active.includes('回到校准台'), 'Shift+Tab on the first control should wrap to the last, got ' + active);
  await page.keyboard.press('Escape'); await sleep(200);
  let s = await state();
  must(s.modalHidden === true, 'Escape should close the archive dialog');
  const restored = await page.evaluate(() => document.activeElement.id);
  must(restored === 'btn-intro-source', 'focus should return to the opener, got ' + restored);
  console.log('  ok  archive dialog traps focus and restores it');

  /* 2. capture rejects a box that is far too small, then accepts the retry */
  await page.click('#btn-start'); await sleep(450);
  const gt = await page.evaluate(() => window.__FP__.Core.faceGroundTruth());
  const smallA = await center(gt.x + gt.w * 0.35, gt.y + gt.h * 0.35);
  const smallB = await center(gt.x + gt.w * 0.65, gt.y + gt.h * 0.65);
  await page.mouse.move(smallA.x, smallA.y); await page.mouse.down();
  await page.mouse.move(smallB.x, smallB.y, { steps: 8 }); await page.mouse.up();
  await sleep(350);
  s = await state();
  must(s.capture.passed === false && s.capture.attempts === 1, 'tiny box must fail on first attempt, got ' + JSON.stringify(s.capture));
  must(s.capture.iou < 0.5 && /框太小/.test(s.capture.reason), 'failure should explain the too-small box, got ' + JSON.stringify(s.capture));
  must(/检测未通过/.test(s.log), 'log should report the failed detection');
  must(s.primaryDisabled === true, 'primary must stay disabled after a failed box');
  const a = await center(gt.x - 18, gt.y - 24), b = await center(gt.x + gt.w + 18, gt.y + gt.h + 26);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 12 }); await page.mouse.up();
  await sleep(350);
  s = await state();
  must(s.capture.passed === true && s.capture.attempts === 2, 'second, good box should pass, got ' + JSON.stringify(s.capture));
  must(/定标/.test(s.primary) && s.primaryDisabled === false, 'primary should now offer align');
  console.log('  ok  capture gives a reason for a failed box and accepts the retry');

  /* 3. alignment: wrong click is rejected, Backspace undo works, then complete */
  await page.click('#btn-primary'); await sleep(300);
  must((await state()).phase === 'align', 'should enter align');
  await clickWorld(500, 400);
  s = await state();
  must(s.align.active === 0 && s.align.attempts === 1 && s.align.bad, 'misplaced first anchor should be rejected, got ' + JSON.stringify(s.align));
  must(/偏/.test(s.log), 'misplaced click log should say which direction to move');
  const anchors = await page.evaluate(() => window.__FP__.Core.ANCHORS.map((x) => ({ x: x.x, y: x.y })));
  await clickWorld(anchors[0].x + 6, anchors[0].y - 4);
  s = await state(); must(s.align.active === 1 && s.align.done === false, 'first valid anchor should advance active index');
  await page.keyboard.press('Backspace'); await sleep(150);
  s = await state(); must(s.align.active === 0 && s.align.done === false, 'Backspace should undo the last anchor, got ' + JSON.stringify(s.align));
  for (const p of anchors) await clickWorld(p.x, p.y);
  s = await state();
  must(s.align.active === 5 && s.align.done === true && s.align.rmse < 2.2, 'five valid anchors should finish alignment, got ' + JSON.stringify(s.align));
  console.log('  ok  alignment rejects a misplaced click, supports undo, and completes');

  /* 4. encode requires an explicit scan, then finishes */
  await page.click('#btn-primary'); await sleep(300);
  s = await state(); must(s.phase === 'encode' && s.encode === 'idle', 'primary after align should prepare encode, got ' + JSON.stringify({ phase: s.phase, encode: s.encode }));
  await page.click('#btn-primary');
  await page.waitForFunction('window.__FP__.state.encode.status === "done"', { timeout: 7000 });
  await sleep(150);
  s = await state(); must(s.primary.includes('比对') || s.primary.includes('进入'), 'encode done should offer match, got ' + s.primary);
  await page.click('#btn-primary'); await sleep(350);
  s = await state(); must(s.phase === 'match' && s.match.round === 0, 'should enter match round 1');
  console.log('  ok  encode runs only on request and advances to matching');

  /* 5. query 1: wrong id, false reject, then correct accept */
  await clickWorld(608, 330); // gallery 1 (wrong identity)
  await page.click('#btn-primary'); await sleep(250);
  s = await state();
  must(s.match.phase === 'judged' && s.match.correct === false && /而不是当前选项/.test(s.match.explanation), 'wrong identity should be rejected with feedback, got ' + JSON.stringify(s.match));
  must(/重新判定/.test(s.primary), 'wrong decision should offer retry');
  await page.click('#btn-primary'); await sleep(200);
  await clickWorld(884, 330); // reject card (false reject for query 1)
  await page.click('#btn-primary'); await sleep(250);
  s = await state();
  must(s.match.phase === 'judged' && s.match.correct === false && /误拒/.test(s.match.explanation), 'rejecting a match above threshold should explain false rejection, got ' + JSON.stringify(s.match));
  await page.click('#btn-primary'); await sleep(200);
  await clickWorld(470, 330); // correct gallery 0
  await page.click('#btn-primary'); await sleep(250);
  s = await state();
  must(s.match.phase === 'judged' && s.match.correct === true && s.match.attempts[0] === 3, 'query 1 should finally be accepted on attempt 3');
  await page.click('#btn-primary'); await sleep(300);
  s = await state(); must(s.match.round === 1 && s.match.phase === 'choosing', 'should advance to query 2');
  console.log('  ok  query 1 handles wrong identity and false-reject feedback');

  /* 6. query 2: false accept, then correct reject -> report with lowered rank */
  await clickWorld(470, 330); // accept gallery 0 even though best < threshold
  await page.click('#btn-primary'); await sleep(250);
  s = await state();
  must(s.match.phase === 'judged' && s.match.correct === false && /误接受/.test(s.match.explanation), 'accepting a below-threshold score should explain false acceptance, got ' + JSON.stringify(s.match));
  await page.click('#btn-primary'); await sleep(200);
  await clickWorld(884, 330); // reject
  await page.click('#btn-primary'); await sleep(250);
  s = await state();
  must(s.match.correct === true, 'unknown visitor should be correctly rejected');
  await page.click('#btn-primary'); await sleep(450);
  s = await state();
  must(s.screen === 'results' && s.resultsHidden === false, 'finishing query 2 should open the report');
  const report = await page.evaluate(() => ({
    rank: document.getElementById('result-rank').textContent.trim(),
    firstTry: document.getElementById('result-match').textContent.trim(),
    toast: document.getElementById('toast').className,
  }));
  must(report.firstTry === '0 / 2', 'report should record 0/2 first-try decisions, got ' + report.firstTry);
  must(report.rank === 'B', 'retries plus a redrawn box should land at rank B, got ' + report.rank);
  must(!report.toast.includes('is-show'), 'no floating toast should cover the report headline');
  console.log('  ok  query 2 teaches false acceptance; retries lower the rank as designed');

  /* 7. replay resets all progress */
  await page.click('#btn-replay'); await sleep(350);
  s = await state();
  must(s.screen === 'playing' && s.phase === 'capture' && s.resultsHidden === true && s.capture.attempts === 0 && s.align.active === 0, 'replay should reset progress, got ' + JSON.stringify(s));
  console.log('  ok  replay resets progress');

  must(errors.length === 0, 'browser errors: ' + JSON.stringify(errors));
  console.log(JSON.stringify({ ok: true, errors: errors.length }));
  await browser.close();
})().catch((err) => { console.error(err.stack || String(err)); process.exit(1); });
