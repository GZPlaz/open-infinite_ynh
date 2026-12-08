/**
 * End-to-end smoke test of the production build in headless Chromium.
 *
 *   npm run build && npm run e2e
 *   E2E_QUICK=1 npm run e2e      # skips adding every topic (the slow part)
 *
 * Uses playwright-core with an existing Chromium or Chrome (CHROMIUM_PATH, a
 * system browser, or `npx playwright-core install chromium`). Screenshots and
 * exported files go to e2e/output/.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const quick = process.env.E2E_QUICK === '1';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'output');
mkdirSync(out, { recursive: true });

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`);
  if (!ok) failures.push(msg);
};

// ---------------------------------------------------------------- helpers for the test builder

function crc32(buf) {
  let crc = 0xffffffff;
  for (const b of buf) {
    let c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A small RGB PNG (a green disc on light grey) to upload as a logo. */
function makePng(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      const disc = (x - h / 2) ** 2 + (y - h / 2) ** 2 < (h / 2.4) ** 2;
      raw.set(disc ? [11, 110, 79] : [240, 244, 248], o);
    }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** In the page: the OpenInfinite mark of every page under `scope` (style and place, in page px). */
function installMarkProbe() {
  window.__markInfo = (scope) =>
    Array.from(document.querySelectorAll(`${scope} .ws-page`)).map((pg) => {
      const m = pg.querySelector('.ws-footer-brand');
      if (!m) return null;
      const cs = getComputedStyle(m);
      const pr = pg.getBoundingClientRect();
      const r = m.getBoundingClientRect();
      const k = pr.width / pg.offsetWidth || 1;
      const spans = Array.from(m.parentElement.children).map((e) => e.getBoundingClientRect());
      return {
        text: m.textContent,
        font: cs.fontFamily,
        size: cs.fontSize,
        weight: cs.fontWeight,
        style: cs.fontStyle,
        color: cs.color,
        letterSpacing: cs.letterSpacing,
        wordSpacing: cs.wordSpacing,
        lineHeight: cs.lineHeight,
        visibility: cs.visibility,
        opacity: cs.opacity,
        display: cs.display,
        transform: cs.textTransform,
        last: m === m.parentElement.lastElementChild,
        // nothing else in the footer reaches into the mark
        clear: spans.slice(0, -1).every((s) => s.right <= r.left + 0.5),
        right: (pr.right - r.right) / k,
        bottom: (pr.bottom - r.bottom) / k,
        width: r.width / k,
        height: r.height / k,
      };
    });
}

/** Every page has the mark, and it matches the unbranded baseline (positions within 1.5 px). */
function sameMark(marks, base) {
  if (!marks.length || !base) return `no pages (${marks.length})`;
  for (const [i, m] of marks.entries()) {
    if (!m) return `page ${i + 1} has no mark`;
    for (const k of Object.keys(base)) {
      const ok = typeof base[k] === 'number' ? Math.abs(base[k] - m[k]) <= 1.5 : base[k] === m[k];
      if (!ok) return `page ${i + 1}: ${k} is ${JSON.stringify(m[k])}, expected ${JSON.stringify(base[k])}`;
    }
  }
  return '';
}

const server = await preview({ root: join(here, '..'), preview: { port: 4321, strictPort: false }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
// An explicit CHROMIUM_PATH, a common system browser, or Playwright's own download.
const executablePath =
  process.env.CHROMIUM_PATH ||
  ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath });

try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  // with every topic on one worksheet (200+ topics, 2000+ problems, 260 pages) re-rendering takes a while
  page.setDefaultTimeout(180_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

  console.log(`Opening ${url}`);
  await page.addInitScript(installMarkProbe);
  await page.goto(url);
  await page.waitForSelector('.preview .ws-page');
  await page.evaluate(() => document.fonts.ready);
  // the unbranded footer mark, as it looked before page styles existed
  const baseMark = (await page.evaluate(() => window.__markInfo('.preview')))[0];
  check(baseMark?.text === 'Made with OpenInfinite' && baseMark.color === 'rgb(136, 136, 136)' && baseMark.size === '10px', `baseline footer mark: ${JSON.stringify(baseMark)}`);

  const problems = () => page.locator('.preview .ws-problem').count();
  check((await problems()) === 14, `starter worksheet shows 14 problems (got ${await problems()})`);
  check((await page.locator('.preview .katex-error').count()) === 0, 'no KaTeX errors');
  await page.screenshot({ path: join(out, '01-student.png'), fullPage: false });

  // answer key
  await page.getByRole('radio', { name: 'Answer key' }).click();
  await page.waitForSelector('.preview .ws-key-badge');
  check((await page.locator('.preview .ws-answer').count()) === 14, 'answer key shows 14 answers');
  check((await page.locator('.preview .ws-steps').count()) > 0, 'worked solutions are shown');
  await page.screenshot({ path: join(out, '02-teacher.png') });
  await page.getByRole('radio', { name: 'Student' }).click();

  // add every topic (slow: skipped with E2E_QUICK=1)
  if (!quick) {
  await page.getByRole('button', { name: '+ Add topics' }).click();
  const dialog = page.locator('dialog[open]');
  for (const tab of await dialog.getByRole('tab').all()) {
    await tab.click();
    await dialog.locator('.picker-subject-all input[type=checkbox]').check();
  }
  await dialog.getByRole('button', { name: /^Add \d+ topics$/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.preview .ws-problem').length > 100);
  const total = await problems();
  check(total > 150, `all topics added (${total} problems)`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  check((await page.locator('.preview .katex-error').count()) === 0, 'no KaTeX errors across all topics');
  check((await page.locator('.preview svg.diagram').count()) > 10, 'geometry figures rendered');

  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.preview .ws-page-content')).filter((el) => el.scrollHeight > el.clientHeight + 1).length,
  );
  check(overflow === 0, `no page content is clipped (${overflow} overflowing pages)`);
  const previewPages = await page.locator('.preview .ws-page').count();
  check(previewPages > 3, `worksheet paginates into ${previewPages} pages`);
  await page.locator('.preview .ws-page').nth(2).screenshot({ path: join(out, '03-page3.png') });

  // teacher view of every page for visual review
  await page.getByRole('radio', { name: 'Answer key' }).click();
  await page.waitForTimeout(300);
  const keyPages = await page.locator('.preview .ws-page').count();
  for (let i = 0; i < Math.min(keyPages, 40); i++) await page.locator('.preview .ws-page').nth(i).screenshot({ path: join(out, `key-${String(i + 1).padStart(2, '0')}.png`) });
  const keyOverflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.preview .ws-page-content')).filter((el) => el.scrollHeight > el.clientHeight + 1).length,
  );
  check(keyOverflow === 0, `answer key pages are not clipped (${keyOverflow})`);
  await page.getByRole('radio', { name: 'Student' }).click();
  await page.waitForTimeout(200);
  }

  // per-problem tools
  const first = page.locator('.preview .ws-problem').first();
  const q0 = await first.locator('.ws-question').innerText();
  await first.hover();
  await first.getByRole('button', { name: 'Regenerate problem 1' }).click();
  const q1 = await page.locator('.preview .ws-problem').first().locator('.ws-question').innerText();
  check(q0 !== q1, 'regenerate single problem changes it');

  const second = await page.locator('.preview .ws-problem').nth(1).locator('.ws-question').innerText();
  await page.locator('.preview .ws-problem').first().hover();
  await page.locator('.preview .ws-problem').first().getByRole('button', { name: 'Move problem 1 later' }).click();
  check((await page.locator('.preview .ws-problem').first().locator('.ws-question').innerText()) === second, 'move problem down reorders');

  await page.locator('.preview .ws-problem').first().hover();
  await page.locator('.preview .ws-problem').first().getByRole('button', { name: 'Edit problem 1' }).click();
  const editor = page.locator('dialog[open]');
  await editor.locator('textarea').first().fill('Solve $3x = 12$ (edited)');
  await editor.getByRole('button', { name: 'Save' }).click();
  check((await page.locator('.preview .ws-problem').first().locator('.ws-question').innerText()).includes('(edited)'), 'manual edit is applied');

  // undo restores
  await page.getByRole('button', { name: 'Undo' }).click();
  check(!(await page.locator('.preview .ws-problem').first().locator('.ws-question').innerText()).includes('(edited)'), 'undo reverts the edit');

  // drag and drop: drop problem 3 onto the left half of problem 1
  const third = await page.locator('.preview .ws-problem').nth(2).locator('.ws-question').innerText();
  await page.locator('.preview .ws-problem').nth(2).hover();
  await page
    .locator('.preview .ws-problem')
    .nth(2)
    .locator('.ws-drag')
    .dragTo(page.locator('.preview .ws-problem').nth(0), { targetPosition: { x: 12, y: 12 } });
  check((await page.locator('.preview .ws-problem').first().locator('.ws-question').innerText()) === third, 'drag and drop reorders problems');

  // multiple choice
  await page.locator('.section-card').first().getByRole('radio', { name: 'Multiple choice' }).click();
  check((await page.locator('.preview .ws-choices').count()) >= 8, 'multiple choice renders choices');

  // regenerate all
  const before = await page.locator('.preview .ws-question').first().innerText();
  await page.getByRole('button', { name: /Regenerate all/ }).click();
  check(before !== (await page.locator('.preview .ws-question').first().innerText()), 'regenerate all makes new problems');

  // browser print (print CSS)
  await page.emulateMedia({ media: 'print' });
  const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  writeFileSync(join(out, 'print.pdf'), printed);
  const printedPages = (printed.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const shownPages = await page.locator('.preview .ws-page').count();
  check(printedPages === shownPages, `print produces exactly the previewed pages (${printedPages} vs ${shownPages})`);
  await page.emulateMedia({ media: 'screen' });

  // the exports below run on a normal-sized worksheet: a PDF of 260 pages takes minutes to render
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.preview .ws-page');
  await page.evaluate(() => document.fonts.ready);
  const size = await problems();
  const sizePages = await page.locator('.preview .ws-page').count();
  check(size === 14, `starter worksheet is back after clearing local storage (${size} problems)`);

  // client-side PDF export
  await page.getByRole('button', { name: 'Export & print' }).click();
  await page.locator('dialog[open]').getByText('Worksheet', { exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.locator('dialog[open]').getByRole('button', { name: 'Download PDF' }).click()]);
  const pdfPath = join(out, 'export.pdf');
  await download.saveAs(pdfPath);
  const pdf = readFileSync(pdfPath);
  const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  check(pdf.length > 20_000 && pdfPages === sizePages, `jsPDF export: ${pdfPages} pages, ${Math.round(pdf.length / 1024)} KB`);

  // LaTeX + JSON exports
  for (const [label, file] of [
    ['LaTeX (.tex)', 'export.tex'],
    ['Worksheet file (.json)', 'export.json'],
  ]) {
    await page.getByRole('button', { name: 'Export & print' }).click();
    await page.locator('dialog[open]').getByText(label).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open]').getByRole('button', { name: /^Download/ }).click()]);
    await dl.saveAs(join(out, file));
    check(readFileSync(join(out, file), 'utf8').length > 1000, `${label} export downloaded`);
  }

  // JSON round trip through the library dialog
  await page.getByRole('button', { name: 'My worksheets' }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('dialog[open]').getByRole('button', { name: /Open a worksheet file/ }).click()]);
  await chooser.setFiles(join(out, 'export.json'));
  await page.waitForTimeout(300);
  check((await problems()) === size, `re-imported JSON has the same ${size} problems`);

  // autosave survives reload
  await page.reload();
  await page.waitForSelector('.preview .ws-page');
  check((await problems()) === size, 'worksheet persists across reloads');

  // phone layout: no horizontal scrolling
  await page.setViewportSize({ width: 375, height: 800 });
  await page.waitForTimeout(200);
  const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check(!hscroll, 'no horizontal scroll at 375px');
  await page.screenshot({ path: join(out, '04-mobile-build.png') });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, '05-mobile-preview.png') });

  await builderFlow(page);

  check(errors.length === 0, `no console/page errors${errors.length ? `:\n    ${errors.join('\n    ')}` : ''}`);

  // ---------------------------------------------------------------- test builder
  async function builderFlow(page) {
    console.log('Test Builder');
    await page.setViewportSize({ width: 1400, height: 1000 });
    await page.getByRole('link', { name: 'Test Builder' }).click();
    await page.waitForSelector('.preview .ws-test');
    check(new URL(page.url()).hash === '#/builder', `deep link hash is ${new URL(page.url()).hash}`);
    check((await page.getByRole('link', { name: 'Test Builder' }).getAttribute('aria-current')) === 'page', 'Test Builder is the current area');

    // start from a blank test
    await page.getByRole('button', { name: 'My tests' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'New blank test' }).click();
    check((await page.locator('.preview .ws-q').count()) === 0, 'new blank test is empty');

    const addQ = async (si, label) => {
      const sec = page.locator('.t-section').nth(si);
      await sec.getByRole('button', { name: `+ ${label}`, exact: true }).click();
      return sec.locator('.q-card').last();
    };
    const text = (card) => card.locator('textarea').first();

    // Math: one question of each type
    let c = await addQ(0, 'Multiple choice');
    await text(c).fill('What is $\\frac{1}{2} + \\frac{1}{4}$?');
    for (const [i, v] of ['$\\frac{3}{4}$', '$\\frac{2}{6}$', '$\\frac{1}{8}$', '$1$'].entries()) await c.getByLabel(`Choice ${'ABCD'[i]}`, { exact: true }).fill(v);
    c = await addQ(0, 'True/False');
    await text(c).fill('A triangle has three sides.');
    c = await addQ(0, 'Short answer');
    await text(c).fill('Simplify $\\frac{2}{4}$.');
    await c.locator('textarea.q-answer').fill('$\\frac{1}{2}$');
    c = await addQ(0, 'Fill in blank');
    await text(c).fill('Half of $10$ is [[$5$]], and $x + [[3]] = 5$ when $x = 2$.');
    c = await addQ(0, 'Matching');
    await text(c).fill('Match each expression with its value.');
    for (const [i, [l, r]] of [['$\\sqrt{9}$', '$3$'], ['$2^3$', '$8$'], ['$\\frac{10}{2}$', '$5$'], ['$4!$', '$24$']].entries()) {
      await c.getByLabel(`Prompt ${i + 1}`, { exact: true }).fill(l);
      await c.getByLabel(`Match for prompt ${i + 1}`, { exact: true }).fill(r);
    }
    c = await addQ(0, 'Essay');
    await text(c).fill('Explain how to add two fractions with different denominators.');
    c = await addQ(0, 'Text / passage');
    await text(c).fill('Show all work.');
    // the symbol palette types into the focused field
    await text(c).click();
    await page.keyboard.press('End');
    await page.locator('.palette').getByRole('button', { name: 'Fraction' }).click();
    check((await text(c).inputValue()) === 'Show all work.$\\frac{}{}$', `palette inserts a fraction (${await text(c).inputValue()})`);
    await text(c).fill('Show all work.');

    // Science: a second section, mhchem formulas
    await page.getByRole('button', { name: '+ Add section' }).click();
    await page.locator('.t-section').nth(1).getByPlaceholder('Heading, e.g. Part A — Vocabulary').fill('Part B — Chemistry');
    await page.getByLabel('Subject').selectOption('science');
    c = await addQ(1, 'Text / passage');
    await c.getByRole('radio', { name: 'Passage / source' }).click();
    await c.getByLabel('Title (optional)').fill('Combustion of hydrogen');
    await c.getByLabel('Line numbers', { exact: false }).check();
    await text(c).fill(
      ['Hydrogen gas burns in oxygen to form water.', 'The balanced equation is $\\ce{2H2 + O2 -> 2H2O}$.', 'The reaction releases a lot of energy,', 'which is why hydrogen is studied as a fuel.', 'Water vapour is the only product.', 'Energy is measured in $\\pu{kJ/mol}$.', 'A spark starts the reaction.'].join('\n'),
    );
    c = await addQ(1, 'Multiple choice');
    await text(c).fill('Which formula represents water?');
    for (const [i, v] of ['$\\ce{H2O}$', '$\\ce{CO2}$', '$\\ce{H2O2}$', '$\\ce{O2}$'].entries()) await c.getByLabel(`Choice ${'ABCD'[i]}`, { exact: true }).fill(v);
    c = await addQ(1, 'True/False');
    await text(c).fill('$\\ce{NaCl}$ is table salt.');
    c = await addQ(1, 'Short answer');
    await text(c).fill('Write the balanced equation for the combustion of hydrogen.');
    await c.locator('textarea.q-answer').fill('$\\ce{2H2 + O2 -> 2H2O}$');
    c = await addQ(1, 'Fill in blank');
    await text(c).fill('Balance: [[2]] $\\ce{H2}$ + [[1]] $\\ce{O2}$ $\\ce{->}$ [[2]] $\\ce{H2O}$');
    c = await addQ(1, 'Matching');
    await text(c).fill('Match each formula with its name.');
    for (const [i, [l, r]] of [['$\\ce{NaCl}$', 'sodium chloride'], ['$\\ce{CO2}$', 'carbon dioxide'], ['$\\ce{CH4}$', 'methane'], ['', 'ammonia']].entries()) {
      await c.getByLabel(`Prompt ${i + 1}`, { exact: true }).fill(l);
      await c.getByLabel(`Match for prompt ${i + 1}`, { exact: true }).fill(r);
    }
    c = await addQ(1, 'Essay');
    await text(c).fill('Describe one advantage and one disadvantage of hydrogen as a fuel.');
    await page.waitForTimeout(300);

    const numberedQs = await page.locator('.preview .ws-q .ws-num').count();
    check(numberedQs === 12, `12 numbered questions in two subjects (got ${numberedQs})`);
    check((await page.locator('.preview .ws-q-info').count()) >= 1 && (await page.locator('.preview .ws-passage').count()) >= 1, 'instructions and passage blocks render');
    check((await page.locator('.preview .ws-lnum', { hasText: '5' }).count()) === 1, 'passage line numbers');
    check((await page.locator('.preview .katex-error').count()) === 0, 'no KaTeX errors in the test (\\ce, \\frac)');
    check((await page.locator('.preview .ws-fill').count()) === 4, 'fill-in blanks render as lines');
    check((await page.locator('.preview .ws-match-left li').count()) === 7, 'matching prompts render');
    const undoBefore = await page.locator('.preview .ws-q').count();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Redo' }).click();
    check((await page.locator('.preview .ws-q').count()) === undoBefore, 'undo/redo in the test builder');

    // reorder from the preview: move question 2 above question 1
    const firstQ = await page.locator('.preview .ws-q .ws-question').first().innerText();
    await page.locator('.preview .ws-q').nth(1).hover();
    await page.locator('.preview .ws-q').nth(1).getByRole('button', { name: 'Move problem 2 earlier' }).click();
    check((await page.locator('.preview .ws-q .ws-question').nth(1).innerText()) === firstQ, 'questions reorder with ↑/↓');
    await page.getByRole('button', { name: 'Undo' }).click();

    // page style
    await page.getByRole('button', { name: /Page style/ }).click();
    await page.getByLabel('School or organisation').fill('Lincoln High School');
    await page.getByRole('button', { name: 'Accent #0b6e4f' }).click();
    await page.getByTestId('logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: makePng(160, 64) });
    await page.waitForSelector('.preview .ws-logo');
    await page.getByLabel('Footer text (left)').fill('© Lincoln High — Unit 3 Test');
    await page.getByLabel('Font').selectOption('dyslexic');
    await page.waitForTimeout(400);
    await page.evaluate(() => document.fonts.ready);
    check((await page.locator('.preview .ws-org').first().innerText()) === 'Lincoln High School', 'school name on the page');
    const rule = await page.locator('.preview .ws-title-row').first().evaluate((el) => getComputedStyle(el).borderBottomColor);
    check(rule === 'rgb(11, 110, 79)', `accent colour on the title rule (${rule})`);
    const fontOk = await page.evaluate(() => document.fonts.check('16px OpenDyslexic'));
    check(fontOk, 'bundled dyslexia-friendly font loads without the network');
    check((await page.locator('.preview .ws-footer-left').first().innerText()) === '© Lincoln High — Unit 3 Test', 'custom footer text');
    const previewPages = await page.locator('.preview .ws-page').count();
    const studentMark = sameMark(await page.evaluate(() => window.__markInfo('.preview')), baseMark);
    check(!studentMark, `OpenInfinite mark unchanged in the branded preview ${studentMark}`);
    const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.preview .ws-page-content')).filter((el) => el.scrollHeight > el.clientHeight + 1).length);
    check(overflow === 0, `no test page is clipped (${overflow})`);
    for (let i = 0; i < previewPages; i++) await page.locator('.preview .ws-page').nth(i).screenshot({ path: join(out, `test-student-${i + 1}.png`) });

    // answer key
    await page.getByRole('radio', { name: 'Answer key' }).click();
    await page.waitForSelector('.preview .ws-key-badge');
    await page.waitForTimeout(300);
    check((await page.locator('.preview .ws-choice-correct').count()) === 2, 'key marks the correct choices');
    check((await page.locator('.preview .ws-tf-correct').count()) === 2, 'key circles True/False');
    check((await page.locator('.preview .ws-lines-key .katex').count()) >= 2, 'key shows the math and chemistry answers');
    check((await page.locator('.preview .ws-match-blank').allInnerTexts()).every((t) => /^[A-D]$/.test(t.trim())), 'key fills the matching letters');
    check((await page.locator('.preview .ws-fill').allInnerTexts()).every((t) => t.trim().length > 0), 'key fills the blanks');
    const keyColor = await page.locator('.preview .ws-key-badge').first().evaluate((el) => getComputedStyle(el).color);
    check(keyColor === 'rgb(11, 110, 79)', `answer key in the accent colour (${keyColor})`);
    const keyMark = sameMark(await page.evaluate(() => window.__markInfo('.preview')), baseMark);
    check(!keyMark, `OpenInfinite mark unchanged in the answer key ${keyMark}`);
    const keyPages = await page.locator('.preview .ws-page').count();
    for (let i = 0; i < keyPages; i++) await page.locator('.preview .ws-page').nth(i).screenshot({ path: join(out, `test-key-${i + 1}.png`) });
    await page.getByRole('radio', { name: 'Student' }).click();
    await page.waitForTimeout(200);

    // browser print (print CSS on the preview) and the Print button's own render stage
    await page.emulateMedia({ media: 'print' });
    const printMark = sameMark(await page.evaluate(() => window.__markInfo('.preview')), baseMark);
    check(!printMark, `OpenInfinite mark unchanged when printing ${printMark}`);
    const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    writeFileSync(join(out, 'test-print.pdf'), printed);
    const printedPages = (printed.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    check(printedPages === previewPages, `printing the test gives the previewed pages (${printedPages} vs ${previewPages})`);
    // The Print button lays out a dedicated print stage (test + key) and calls window.print():
    // read the mark there, with the stage shown as the printer would show it.
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => {
      window.print = () => {
        const stage = document.querySelector('.print-stage');
        stage.style.display = 'block';
        window.__printed = window.__markInfo('.print-stage');
        stage.style.display = '';
      };
    });
    await page.getByRole('button', { name: 'Export & print' }).click();
    await page.locator('dialog[open]').getByText('Print', { exact: true }).click();
    await page.locator('dialog[open]').getByText('Both', { exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Print…' }).click();
    await page.waitForFunction(() => window.__printed !== undefined);
    const stageMarks = await page.evaluate(() => window.__printed);
    const stageMark = sameMark(stageMarks, baseMark);
    check(!stageMark && stageMarks.length === previewPages + keyPages, `OpenInfinite mark on all ${stageMarks.length} printed pages ${stageMark}`);
    await page.waitForSelector('.print-stage', { state: 'detached', timeout: 10_000 });

    // client-side PDF (test + key); the mark is read from the pages that are rasterised
    await page.getByRole('button', { name: 'Export & print' }).click();
    await page.locator('dialog[open]').getByText('PDF', { exact: true }).click();
    await page.locator('dialog[open]').getByText('Both', { exact: true }).click();
    const pdfMarks = page.evaluate(
      () =>
        new Promise((resolve) => {
          const t = setInterval(() => {
            if (document.querySelector('.pdf-stage .ws-page .ws-footer-brand')) {
              clearInterval(t);
              // pages of both views are laid out by the time the progress message changes
              const wait = setInterval(() => {
                if (/Rendering page/.test(document.querySelector('.busy-box')?.textContent ?? '')) {
                  clearInterval(wait);
                  resolve(window.__markInfo('.pdf-stage'));
                }
              }, 10);
            }
          }, 10);
        }),
    );
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.locator('dialog[open]').getByRole('button', { name: 'Download PDF' }).click()]);
    const marks = await pdfMarks;
    const pdfMark = sameMark(marks, baseMark);
    check(!pdfMark && marks.length === previewPages + keyPages, `OpenInfinite mark on all ${marks.length} PDF pages ${pdfMark}`);
    await download.saveAs(join(out, 'test.pdf'));
    const pdf = readFileSync(join(out, 'test.pdf'));
    const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    check(pdfPages === previewPages + keyPages, `test PDF has ${pdfPages} pages (test + key)`);

    // LaTeX and JSON
    for (const [label, file] of [
      ['LaTeX (.tex)', 'test.tex'],
      ['Test file (.json)', 'test.json'],
    ]) {
      await page.getByRole('button', { name: 'Export & print' }).click();
      await page.locator('dialog[open]').getByText(label).click();
      const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open]').getByRole('button', { name: /^Download/ }).click()]);
      await dl.saveAs(join(out, file));
    }
    const tex = readFileSync(join(out, 'test.tex'), 'utf8');
    check(tex.includes('\\usepackage[version=4]{mhchem}') && tex.includes('Lincoln High School') && tex.includes('\\answerlines'), 'LaTeX export of the test (mhchem, branding, answer lines)');
    const json = JSON.parse(readFileSync(join(out, 'test.json'), 'utf8'));
    check(json.kind === 'test' && json.branding.org === 'Lincoln High School' && json.branding.logo?.src.startsWith('data:image/png'), 'JSON export keeps the kind and the page style');

    // library: save, switch area, reload, reopen (switches back to the builder)
    await page.getByRole('button', { name: 'My tests' }).click();
    await page.locator('dialog[open]').getByLabel('Save the current test as').fill('E2E Chemistry Test');
    await page.locator('dialog[open]').getByRole('button', { name: 'Save', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
    await page.getByRole('link', { name: 'Worksheet Generator' }).click();
    await page.waitForSelector('.preview .ws-page');
    check(new URL(page.url()).hash === '#/generator' && (await page.locator('.preview .ws-test').count()) === 0, 'back in the worksheet generator');
    await page.reload();
    await page.waitForSelector('.preview .ws-page');
    await page.getByRole('button', { name: 'My worksheets' }).click();
    const entry = page.locator('dialog[open] .library-list li', { hasText: 'E2E Chemistry Test' });
    check((await entry.locator('.kind-badge').innerText()).toLowerCase() === 'test', 'the library marks saved tests');
    await entry.getByRole('button', { name: 'Open' }).click();
    await page.waitForSelector('.preview .ws-test');
    check(new URL(page.url()).hash === '#/builder', 'opening a saved test switches to the Test Builder');
    check((await page.locator('.preview .ws-q .ws-num').count()) === 12, 'the reopened test has its 12 questions');
    check((await page.locator('.preview .ws-logo').count()) > 0, 'the reopened test keeps its logo');
    await page.reload();
    await page.waitForSelector('.preview .ws-test');
    check((await page.locator('.preview .ws-q .ws-num').count()) === 12, 'the test builder remembers its area and test across reloads');
    const reloadMark = sameMark(await page.evaluate(() => window.__markInfo('.preview')), baseMark);
    check(!reloadMark, `OpenInfinite mark unchanged after reopening ${reloadMark}`);

    // phone layout
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(200);
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check(!hscroll, 'no horizontal scroll at 375px in the Test Builder');
    await page.locator('.q-card').first().locator('.q-toggle').click();
    await page.waitForTimeout(100);
    const hscroll2 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check(!hscroll2, 'no horizontal scroll at 375px with a question open');
    await page.screenshot({ path: join(out, '06-mobile-builder.png') });
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(out, '07-mobile-builder-preview.png') });
    await page.setViewportSize({ width: 1400, height: 1000 });
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll end-to-end checks passed.');
