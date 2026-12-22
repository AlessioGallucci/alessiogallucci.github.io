/* Browser tests for /tools/timer/.
 *
 *   NODE_PATH=$(npm root -g) node tests/timer.test.js
 *   LIVE_URL=https://alessiogallucci.github.io NODE_PATH=$(npm root -g) node tests/timer.test.js   # same tests against the deployed site
 *
 * Needs Playwright + Chromium. No other dependencies.
 *
 * How it mirrors production:
 *  - the page is served the way Jekyll's `compress` layout serves it (newlines collapsed), which is what broke
 *    an earlier inline-script version;
 *  - AudioContext is faked and, like a real browser, stays "suspended" (silent) until a real user gesture;
 *  - time is controlled with Playwright's clock, so interval tests are exact and fast.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', 'tools', 'timer');

/* ── tiny static server: /tools/timer/ → index.html (front matter stripped, compressed), plus timer.js ── */
function pageHtml() {
  const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').split('---').slice(2).join('---');
  const compressed = src.replace(/\s*\n\s*/g, ' '); // emulate _layouts/compress.html
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{font:16px/1.5 sans-serif;margin:0;padding:8px}.btn{display:inline-block;padding:.5em 1em;border:0;border-radius:4px;background:#7a8288;color:#fff}</style>' +
    '</head><body><main>' + compressed + '</main></body></html>';
}
function serve() {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      if (u === '/tools/timer/') { res.setHeader('content-type', 'text/html'); return res.end(pageHtml()); }
      if (u === '/tools/timer/timer.js') { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(path.join(ROOT, 'timer.js'))); }
      res.statusCode = 404; res.end('not found');
    }).listen(0, () => resolve(s));
  });
}

/* ── fake audio: silent until the page has had a real user gesture; counts oscillators that actually start ── */
const FAKE_AUDIO = () => {
  window.__snd = { started: 0, blocked: 0, created: 0 };
  window.__gesture = false; /* real browsers: sound needs a gesture in the CURRENT page; Shift/Ctrl/Alt/Meta/Esc don't count */
  ['pointerdown', 'keydown', 'touchstart'].forEach((n) => window.addEventListener(n, (e) => {
    if (e.isTrusted && !['Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes(e.key)) window.__gesture = true;
  }, true));
  class FakeAC {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; window.__snd.created++; }
    resume() {
      if (window.__gesture) {
        this.state = 'running'; if (this.onstatechange) this.onstatechange();
      }
      return Promise.resolve();
    }
    createOscillator() {
      const self = this;
      return { frequency: { value: 0 }, type: '', connect() {}, stop() {},
        start() { if (self.state === 'running') window.__snd.started++; else window.__snd.blocked++; } };
    }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  }
  window.AudioContext = FakeAC; window.webkitAudioContext = FakeAC;
};
const OSC = { bowl: 4, bell: 5, chime: 2, gong: 5, wood: 2, beep: 1 }; // oscillators per ring

/* ── harness ── */
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg || 'assert'}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assert failed'); }

let browser, server, base;
async function fresh(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 900, height: 1200 }, hasTouch: !!opts.touch });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_BLOCKED|net::ERR_/.test(m.text())) page.errs.push(m.text()); }); /* third-party loads (analytics, CDN) may be blocked where tests run */
  await page.addInitScript(FAKE_AUDIO);
  if (!opts.defaults) { /* most tests start from a blank slate; opts.defaults = true gives a true first visit */
    await page.addInitScript(() => {
      if (localStorage.getItem('ac.timer.v1') === null) localStorage.setItem('ac.timer.v1', '[]');
      if (localStorage.getItem('ac.timer.beep.v1') === null) localStorage.setItem('ac.timer.beep.v1', JSON.stringify({ on: false, secs: 60, sound: 'bowl', on2: false, off2: 7, sound2: 'wood' }));
    });
  }
  await page.clock.install({ time: 0 });
  await page.goto(base + '/tools/timer/');
  await page.clock.pauseAt(600000); /* from here time moves ONLY via runFor(): no wall-clock flakiness */
  page.ctx = ctx;
  return page;
}
const add = async (page, name) => { await page.fill('#name', name); await page.press('#name', 'Enter'); };
const running = (page) => page.locator('li.p.run').count();
const rings = async (page, sound = 'bowl') => (await page.evaluate(() => window.__snd.started)) / OSC[sound];
const txt = (page, sel) => page.locator(sel).first().textContent();
const secsOf = async (page) => { const t = await txt(page, '.t'); const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };

/* ── tests ── */
test('regression: timer.js has no // line comments (a minifier that joins lines would swallow code after them)', async () => {
  const js = fs.readFileSync(path.join(ROOT, 'timer.js'), 'utf8').split('\n').slice(1).join('\n');
  ok(!/^\s*\/\//m.test(js) && !/[;{}),]\s*\/\/\s/.test(js), 'found a // comment');
  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(!/<script>[\s\S]*\/\/[\s\S]*<\/script>/.test(page), 'no inline script with // comments in index.html');
});

test('page loads: no errors, timer.js is used, empty state shown', async () => {
  const p = await fresh();
  ok(await p.locator('script[src^="timer.js"]').count() === 1, 'timer.js script tag');
  ok(await p.locator('#empty').isVisible(), 'empty message');
  eq(await p.locator('#chart polyline').count(), 3, 'chart has 3 lines even when empty');
  eq(p.errs.length, 0, 'errors: ' + p.errs.join('|'));
});

test('add project with Enter in the name box does not start it', async () => {
  const p = await fresh(); await add(p, 'Alpha');
  eq(await p.locator('li.p').count(), 1); eq(await running(p), 0);
  eq(await p.inputValue('#name'), '', 'box cleared');
});

test('empty names are rejected', async () => {
  const p = await fresh(); await p.fill('#name', '   '); await p.press('#name', 'Enter');
  eq(await p.locator('li.p').count(), 0);
});

test('Enter toggles pause/resume from an empty name box, and time only counts while running', async () => {
  const p = await fresh(); await add(p, 'A'); await p.click('#name');
  await p.keyboard.press('Enter'); eq(await running(p), 1, 'started');
  await p.clock.runFor(5000); await p.keyboard.press('Enter'); eq(await running(p), 0, 'paused');
  const at = await secsOf(p); eq(at, 5, 'tracked 5s');
  await p.clock.runFor(10000); eq(await secsOf(p), 5, 'no time while paused');
  await p.keyboard.press('Enter'); eq(await running(p), 1, 'resumed');
  await p.clock.runFor(3300); eq(await secsOf(p), 8, 'continues from 5s');
});

test('Enter works from the page body, a button, the seconds box and the checkbox', async () => {
  const p = await fresh(); await add(p, 'A'); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('Enter'); eq(await running(p), 1, 'body');
  await p.locator('[data-k=beep]').focus(); await p.keyboard.press('Enter'); eq(await running(p), 0, 'button');
  await p.locator('#secs').focus(); await p.keyboard.press('Enter'); eq(await running(p), 1, 'seconds box');
  await p.locator('#beepOn').focus(); await p.keyboard.press('Enter'); eq(await running(p), 0, 'checkbox');
});

test('Enter with text in the name box adds a project instead of toggling', async () => {
  const p = await fresh(); await add(p, 'A'); await p.click('#name'); await p.keyboard.press('Enter');
  await add(p, 'B'); eq(await p.locator('li.p').count(), 2); eq(await running(p), 1, 'A still running, B added not started');
});

test('Enter with one project and none ever started starts it; with several and none chosen does nothing', async () => {
  let p = await fresh(); await add(p, 'A'); await p.keyboard.press('Enter'); eq(await running(p), 1);
  p = await fresh(); await add(p, 'A'); await add(p, 'B'); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('Enter'); eq(await running(p), 0, 'ambiguous → nothing');
});

test('ArrowUp / ArrowDown count success and failure on the running project', async () => {
  const p = await fresh(); await add(p, 'A'); await p.keyboard.press('Enter');
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown']) await p.keyboard.press(k);
  eq(await txt(p, '[data-ok]'), '3'); eq(await txt(p, '[data-ko]'), '1');
});

test('arrows are ignored when nothing runs, and in the seconds box they change the number', async () => {
  const p = await fresh(); await add(p, 'A'); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('ArrowUp'); eq(await txt(p, '[data-ok]'), '0', 'nothing running');
  await p.keyboard.press('Enter');
  await p.locator('#secs').focus(); await p.keyboard.press('ArrowUp');
  eq(await txt(p, '[data-ok]'), '0', 'seconds box keeps its arrows'); eq(await p.inputValue('#secs'), '61');
});

test('arrows work from an empty name box but not while typing', async () => {
  const p = await fresh(); await add(p, 'A'); await p.keyboard.press('Enter'); await p.click('#name');
  await p.keyboard.press('ArrowUp'); eq(await txt(p, '[data-ok]'), '1', 'empty box');
  await p.fill('#name', 'typing'); await p.keyboard.press('ArrowUp'); eq(await txt(p, '[data-ok]'), '1', 'typing → unchanged');
});

test('buttons work too (mouse / touch): Start, ▲, ▼, Pause', async () => {
  const p = await fresh({ touch: true, viewport: { width: 390, height: 800 } }); await add(p, 'A');
  await p.tap('[data-act=toggle]'); eq(await running(p), 1);
  await p.tap('[data-act=ok]'); await p.tap('[data-act=ok]'); await p.tap('[data-act=ko]');
  eq(await txt(p, '[data-ok]'), '2'); eq(await txt(p, '[data-ko]'), '1');
  await p.tap('[data-act=toggle]'); eq(await running(p), 0);
});

test('only one project runs at a time', async () => {
  const p = await fresh(); await add(p, 'A'); await add(p, 'B');
  await p.locator('li.p').nth(0).locator('[data-act=toggle]').click();
  await p.locator('li.p').nth(1).locator('[data-act=toggle]').click();
  eq(await running(p), 1); ok((await p.locator('li.p.run .n').textContent()) === 'B');
});

test('bell rings every N seconds and repeats', async () => {
  const p = await fresh(); await add(p, 'A'); await p.fill('#secs', '5'); await p.check('#beepOn');
  await p.keyboard.press('Enter'); eq(await rings(p), 1 /* the click that enabled it plays a preview */, 'preview on enable');
  await p.clock.runFor(4800); eq(await rings(p), 1, 'not yet');
  await p.clock.runFor(400); eq(await rings(p), 2, 'first ring at 5s');
  await p.clock.runFor(10000); eq(await rings(p), 4, 'repeats');
});

test('no ring when "Ring every" is off or the timer is paused', async () => {
  const p = await fresh(); await add(p, 'A'); await p.fill('#secs', '2'); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('Enter'); await p.clock.runFor(10000); eq(await rings(p), 0, 'unchecked');
  await p.check('#beepOn'); const base0 = await rings(p); await p.keyboard.press('Enter'); /* pause */
  eq(await running(p), 0); await p.clock.runFor(10000); eq(await rings(p), base0, 'paused: no ring');
});

test('↑ and ↓ restart the countdown', async () => {
  const p = await fresh(); await add(p, 'A'); await p.fill('#secs', '10'); await p.check('#beepOn'); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('Enter'); const r0 = await rings(p);
  await p.clock.runFor(6000); await p.keyboard.press('ArrowUp');
  await p.clock.runFor(6000); eq(await rings(p), r0, 'would have rung at 10s, but ↑ at 6s restarted it');
  await p.keyboard.press('ArrowDown'); await p.clock.runFor(9000); eq(await rings(p), r0, '↓ restarts too');
  await p.clock.runFor(1800); eq(await rings(p), r0 + 1, 'rings 10s after the last press');
  ok(/next in/.test(await txt(p, '.next')), 'countdown shown');
});

test('countdown label counts down', async () => {
  const p = await fresh(); await add(p, 'A'); await p.fill('#secs', '10'); await p.check('#beepOn'); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('Enter'); await p.clock.runFor(3000);
  const n = Number((await txt(p, '.next')).match(/(\d+)s/)[1]); ok(n >= 6 && n <= 8, 'about 7s left, got ' + n);
});

for (const s of Object.keys(OSC)) {
  test(`sound "${s}": selecting it previews it and the interval ring uses it (and it survives a reload)`, async () => {
    const p = await fresh(); await add(p, 'A'); await p.click(`[data-k=${s}]`);
    eq(await p.getAttribute(`[data-k=${s}]`, 'aria-checked'), 'true'); eq(await rings(p, s), 1, 'preview');
    await p.fill('#secs', '3'); await p.check('#beepOn'); const r = await rings(p, s);
    await p.keyboard.press('Enter'); await p.clock.runFor(3400); eq(await rings(p, s), r + 1, 'ring at 3s');
    await p.reload(); eq(await p.getAttribute(`[data-k=${s}]`, 'aria-checked'), 'true', 'choice persisted');
  });
}

test('presets set the interval and highlight', async () => {
  const p = await fresh(); await p.click('[data-s="30"]');
  eq(await p.inputValue('#secs'), '30'); eq(await p.getAttribute('[data-s="30"]', 'aria-pressed'), 'true');
  eq(await p.getAttribute('[data-s="60"]', 'aria-pressed'), 'false');
});

test('AUDIO UNLOCK: after a reload the first key press or click enables sound, then the bell rings', async () => {
  let p = await fresh(); await add(p, 'A'); await p.fill('#secs', '4'); await p.check('#beepOn'); await p.keyboard.press('Enter');
  await p.reload(); /* timer is still running, but this is a fresh page: audio is blocked */
  eq(await running(p), 1, 'still running after reload');
  ok(/off/i.test(await txt(p, '#audioState')), 'tells the user sound is off: ' + (await txt(p, '#audioState')));
  await p.clock.runFor(4300); eq(await p.evaluate(() => window.__snd.started), 0, 'silent: nothing unlocked it yet');
  ok((await p.evaluate(() => window.__snd.blocked)) > 0, 'ring was attempted but blocked');
  await p.locator('body').click({ position: { x: 5, y: 5 } });
  ok(/ready/i.test(await txt(p, '#audioState')), 'status flips to ready: ' + (await txt(p, '#audioState')));
  await p.clock.runFor(4500); ok((await p.evaluate(() => window.__snd.started)) >= 4, 'rings after one gesture');
});

test('any key press also unlocks audio', async () => {
  const p = await fresh(); ok(/off/i.test(await txt(p, '#audioState')), 'starts off');
  await p.keyboard.press('Shift'); ok(/off/i.test(await txt(p, '#audioState')), 'modifier keys do not count (browser rule)');
  await p.keyboard.press('x'); ok(/ready/i.test(await txt(p, '#audioState')), 'a normal key unlocks');
});

test('state persists across reloads: names, counters, tracked time, interval, bell on', async () => {
  let p = await fresh(); await add(p, 'Keep me'); await p.fill('#secs', '45'); await p.check('#beepOn');
  await p.keyboard.press('Enter'); await p.clock.runFor(7000);
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
  const saved = await p.evaluate(() => JSON.stringify(localStorage));
  const p2 = await browser.newPage(); await p2.addInitScript(FAKE_AUDIO); await p2.addInitScript((s) => { const o = JSON.parse(s); Object.keys(o).forEach((k) => localStorage.setItem(k, o[k])); }, saved);
  await p2.clock.install({ time: 0 }); await p2.goto(base + '/tools/timer/');
  eq(await txt(p2, '.n'), 'Keep me'); eq(await txt(p2, '[data-ok]'), '1'); eq(await txt(p2, '[data-ko]'), '2');
  eq(await secsOf(p2), 7); eq(await p2.inputValue('#secs'), '45'); ok(await p2.isChecked('#beepOn'));
});

test('Reset zeroes time and counters; Delete removes the project', async () => {
  const p = await fresh(); await add(p, 'A'); await p.keyboard.press('Enter'); await p.clock.runFor(4000);
  await p.keyboard.press('ArrowUp'); await p.locator('[data-act=reset]').click();
  eq(await txt(p, '[data-ok]'), '0'); ok((await secsOf(p)) <= 1, 'time reset');
  await p.locator('[data-act=delete]').click(); eq(await p.locator('li.p').count(), 0); ok(await p.locator('#empty').isVisible());
});

test('live rates: tiles and chart follow successes/failures', async () => {
  const p = await fresh(); await add(p, 'A'); await p.keyboard.press('Enter'); await p.clock.runFor(20000);
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowDown');
  await p.clock.runFor(300);
  eq(await txt(p, '#sPct'), '75%', 'success share'); eq(await txt(p, '#sAvg'), '5.0 s', 'avg time per iteration = 20s/4');
  ok(/^(8|9)\.\d$|^8\d?$/.test((await txt(p, '#sOk')).trim()) || Math.abs(parseFloat(await txt(p, '#sOk')) - 9) < 0.3, 'successes/min ≈ 9: ' + (await txt(p, '#sOk')));
  ok(Math.abs(parseFloat(await txt(p, '#sKo')) - 3) < 0.2, 'failures/min ≈ 3: ' + (await txt(p, '#sKo')));
  ok(Math.abs(parseFloat(await txt(p, '#sAll')) - 12) < 0.4, 'resets/min ≈ 12: ' + (await txt(p, '#sAll')));
  const pts = await p.locator('#chart polyline').evaluateAll((l) => l.map((e) => e.getAttribute('points').split(' ').length));
  ok(pts.length === 3 && pts.every((n) => n > 100), 'three populated lines');
  const peak = await p.locator('#chart polyline').nth(0).evaluate((e) => Math.min(...e.getAttribute('points').split(' ').map((q) => +q.split(',')[1])));
  ok(peak < 100, 'all-resets line rises above the baseline');
});

test('rates are empty ("–") before anything is counted', async () => {
  const p = await fresh(); await add(p, 'A'); eq((await txt(p, '#sPct')).trim(), '–'); eq((await txt(p, '#sAvg')).trim(), '–');
});

test('mobile: no horizontal overflow and every control is usable size', async () => {
  const p = await fresh({ viewport: { width: 360, height: 800 } }); await add(p, 'A very long project name that should wrap nicely instead of overflowing the card');
  const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(over <= 1, 'horizontal overflow ' + over + 'px');
  const small = await p.locator('#pt button').evaluateAll((bs) => bs.filter((b) => b.offsetParent && b.getBoundingClientRect().height < 32).map((b) => b.textContent.trim() + ':' + Math.round(b.getBoundingClientRect().height)));
  eq(small.join(','), '', 'buttons shorter than 32px');
});

test('layout: bell settings are in the LEFT column on desktop and stack under the list on phones', async () => {
  let p = await fresh({ viewport: { width: 1200, height: 900 } }); await add(p, 'A');
  const box = (pg, sel) => pg.locator(sel).first().boundingBox();
  let side = await box(p, '#sounds'), list = await box(p, '#list'), form = await box(p, '#add');
  ok(side.x + side.width <= list.x + 1, 'bell panel is left of the project list');
  const panel = await box(p, '.pt-side'); ok(Math.abs(panel.y - form.y) < 8, 'both columns start at the same top');
  ok(await p.locator('.pt-side #beepOn, .pt-side #secs, .pt-side #presets, .pt-side #sounds, .pt-side #audioState').count() === 5, 'all bell controls are in the side panel');
  p = await fresh({ viewport: { width: 380, height: 900 } }); await add(p, 'A');
  side = await box(p, '#sounds'); list = await box(p, '#list');
  ok(side.y > list.y, 'on phones the bell panel comes after the list'); ok(side.x < 60, 'and spans the width');
});

/* ── second sound inside each interval ── */
const second = async (p, { iv = 10, off = 7, snd2 = 'wood', main = 'bowl' } = {}) => {
  await p.click(`[data-k=${main}]`); await p.selectOption('#sound2', snd2);
  await p.fill('#secs', String(iv)); await p.fill('#secs2', String(off)); await p.check('#beep2On');
  await p.locator('body').click({ position: { x: 5, y: 5 } });
  return () => p.evaluate(() => window.__snd.started); // oscillator counter
};

test('second sound: rings at 7s inside a 10s interval, every interval, with its own sound', async () => {
  const p = await fresh(); await add(p, 'A'); await p.check('#beepOn'); const osc = await second(p);
  await p.keyboard.press('Enter'); const o0 = await osc();
  await p.clock.runFor(6800); eq(await osc(), o0, 'nothing before 7s');
  await p.clock.runFor(400); eq(await osc(), o0 + OSC.wood, 'wood block at 7s');
  await p.clock.runFor(3000); eq(await osc(), o0 + OSC.wood + OSC.bowl, 'main bowl at 10s');
  await p.clock.runFor(7200); eq(await osc(), o0 + 2 * OSC.wood + OSC.bowl, 'wood again at 17s (7s into the next interval)');
  await p.clock.runFor(3000); eq(await osc(), o0 + 2 * OSC.wood + 2 * OSC.bowl, 'bowl at 20s');
});

test('second sound works without the main bell, and not when its checkbox is off', async () => {
  let p = await fresh(); await add(p, 'A'); let osc = await second(p); await p.keyboard.press('Enter'); let o0 = await osc();
  await p.clock.runFor(10500); eq(await osc(), o0 + OSC.wood, 'only the second sound (main bell off)');
  p = await fresh(); await add(p, 'A'); await p.check('#beepOn'); osc = await second(p); await p.uncheck('#beep2On');
  await p.keyboard.press('Enter'); o0 = await osc(); await p.clock.runFor(10500); eq(await osc(), o0 + OSC.bowl, 'only the main bell');
});

test('↑ / ↓ restart the cycle, so the second sound moves with it', async () => {
  const p = await fresh(); await add(p, 'A'); const osc = await second(p, { iv: 10, off: 7 });
  await p.keyboard.press('Enter'); const o0 = await osc();
  await p.clock.runFor(5000); await p.keyboard.press('ArrowUp'); /* cycle restarts: 7s mark is now at t=12s */
  await p.clock.runFor(6000); eq(await osc(), o0, 'would have fired at 7s, but ↑ at 5s restarted the cycle');
  await p.clock.runFor(1400); eq(await osc(), o0 + OSC.wood, 'fires 7s after the press');
});

test('second sound must be smaller than the interval: otherwise it is ignored and the user is told why', async () => {
  const p = await fresh(); await add(p, 'A'); const osc = await second(p, { iv: 10, off: 12 });
  ok(/smaller/i.test(await txt(p, '#hint2')), 'hint shown'); await p.keyboard.press('Enter'); const o0 = await osc();
  await p.clock.runFor(15000); eq(await osc(), o0, 'silent: invalid offset');
  await p.fill('#secs2', '3'); eq((await txt(p, '#hint2')).trim(), '', 'hint cleared once valid');
});

test('second-sound settings persist; countdown label names the next event', async () => {
  let p = await fresh(); await add(p, 'A'); await p.check('#beepOn'); await second(p, { iv: 10, off: 7, snd2: 'chime' });
  await p.keyboard.press('Enter'); await p.clock.runFor(2000);
  ok(/🔉 next in 5s/.test(await txt(p, '.next')), 'label points at the second sound: ' + (await txt(p, '.next')));
  await p.clock.runFor(6000); ok(/🔔 next in [12]s/.test(await txt(p, '.next')), 'then at the main bell: ' + (await txt(p, '.next')));
  const saved = await p.evaluate(() => JSON.stringify(localStorage));
  const p2 = await browser.newPage(); await p2.addInitScript(FAKE_AUDIO); await p2.addInitScript((x) => { const o = JSON.parse(x); Object.keys(o).forEach((k) => localStorage.setItem(k, o[k])); }, saved);
  await p2.goto(base + '/tools/timer/');
  ok(await p2.isChecked('#beep2On')); eq(await p2.inputValue('#secs2'), '7'); eq(await p2.inputValue('#sound2'), 'chime');
});

/* ── first-visit defaults ── */
test('first visit: a project is ready and selected, both bells are on, interval is 10 s', async () => {
  const p = await fresh({ defaults: true });
  eq(await p.locator('li.p').count(), 1, 'one default project'); eq(await txt(p, '.n'), 'Project 1');
  ok(await p.isChecked('#beepOn'), 'main bell on'); ok(await p.isChecked('#beep2On'), 'second sound on');
  eq(await p.inputValue('#secs'), '10'); eq(await p.inputValue('#secs2'), '7');
  eq(await p.getAttribute('[data-s="10"]', 'aria-pressed'), 'true', '10 s preset highlighted');
  eq(await running(p), 0, 'not running until you press Enter');
  ok(/Project 1/.test(await txt(p, '#statsTitle')), 'selected: rates panel follows it');
});

test('first visit: Enter starts the default project straight away, and both bells ring on a 10 s cycle', async () => {
  const p = await fresh({ defaults: true }); await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('Enter'); eq(await running(p), 1);
  const osc = () => p.evaluate(() => window.__snd.started); const o0 = await osc();
  await p.clock.runFor(7400); eq(await osc(), o0 + OSC.wood, 'second sound (wood) at 7 s');
  await p.clock.runFor(3000); eq(await osc(), o0 + OSC.wood + OSC.bowl, 'main bell (bowl) at 10 s');
  await p.keyboard.press('ArrowUp'); eq(await txt(p, '[data-ok]'), '1');
});

test('defaults are first-visit only: deleting the default project sticks after a reload; changed settings stick too', async () => {
  const p = await fresh({ defaults: true }); await p.locator('[data-act=delete]').click(); eq(await p.locator('li.p').count(), 0);
  await p.uncheck('#beepOn'); await p.fill('#secs', '25');
  await p.reload(); eq(await p.locator('li.p').count(), 0, 'not re-created'); ok(!(await p.isChecked('#beepOn')), 'bell stays off'); eq(await p.inputValue('#secs'), '25');
});

/* ── run ── */
(async () => {
  if (process.env.LIVE_URL) { base = process.env.LIVE_URL.replace(/\/$/, ''); }
  else { server = await serve(); base = 'http://localhost:' + server.address().port; }
  browser = await chromium.launch();
  let pass = 0, fail = 0;
  for (const t of tests) {
    try { await t.fn(); pass++; console.log('  ✓', t.name); }
    catch (e) { fail++; console.log('  ✗', t.name, '\n      ', e.message); }
  }
  await browser.close(); if (server) server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
