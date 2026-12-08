#!/usr/bin/env node
/**
 * Rootplant visual capture harness (UI-MAINTENANCE.md §6.2, RP-UX-062).
 *
 * Compares Rootplant only with itself: capture a labelled set of screenshots, then diff two sets.
 *
 *   npm run visual -- capture <label>                   Screenshots into specs/ui-polish/captures/<label>/
 *   npm run visual -- diff <before> <after> [--expect-zero]
 *                                                       "before | after | diff" sheets into
 *                                                       specs/ui-polish/captures/diff-<before>-vs-<after>/
 *
 * Not part of `npm test`: it needs a real Chromium (`npx playwright install chromium`).
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import pngjs from 'pngjs';

const { PNG } = pngjs;
const AOS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAPTURE_ROOT = path.join(AOS_DIR, 'specs', 'ui-polish', 'captures');

/** Full-page views: hardware panel (>= 1200 px) and List View (< 1200 px, RP-UX-043). */
const VIEWS = [
  { name: 'panel-1440x900@2x', width: 1440, height: 900, dpr: 2, readySelector: '.rp-chassis' },
  { name: 'panel-1440x900@1x', width: 1440, height: 900, dpr: 1, readySelector: '.rp-chassis' },
  { name: 'panel-1280x800@2x', width: 1280, height: 800, dpr: 2, readySelector: '.rp-chassis' },
  { name: 'list-390x844@3x', width: 390, height: 844, dpr: 3, readySelector: 'body' },
];

/** Component crops (first match), taken in the panel at 1440x900. Missing selectors are reported and skipped. */
const COMPONENTS = [
  ['c1-topbar', '.rp-topbar'],
  ['c4-knob', '.rp-knob-control'],
  ['c5-detented', '.rp-detented-control'],
  ['c6-fader', '.rp-dual-fader'],
  ['c7-radio-group', '.rp-radio-group'],
  ['c8-toggle', '.rp-toggle-btn'],
  ['c9-safety', '.rp-safety-box'],
  ['c10-primary', '.rp-btn-primary'],
  ['c10-eject', '.rp-btn-eject'],
  ['c11-button', '.rp-btn'],
  ['c12-status-led', '.rp-status-led'],
  ['c13-info', '.rp-info-btn'],
  ['c14-scope', '.rp-scope-screen'],
  ['c15-sealed', '.rp-sealed-plate'],
];
const COMPONENT_DPRS = [1, 2];

function usage(message) {
  if (message) console.error(`error: ${message}\n`);
  console.error('usage: npm run visual -- capture <label>');
  console.error('       npm run visual -- diff <before> <after> [--expect-zero]');
  process.exit(2);
}

function checkLabel(label) {
  if (!label || !/^[a-z0-9][a-z0-9._-]*$/i.test(label)) usage(`invalid label "${label ?? ''}"`);
  return label;
}

async function openPage(browser, baseUrl, { width, height, dpr }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    reducedMotion: 'reduce',
    colorScheme: 'light',
    serviceWorkers: 'block',
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('rootplant.about.hidden', 'true');
    } catch {
      /* storage blocked: the About modal would show, and the capture makes that visible */
    }
  });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  return { context, page };
}

async function settle(page, readySelector) {
  await page.waitForSelector(readySelector, { state: 'visible' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForLoadState('networkidle');
  // Let the worker-driven scope preview paint; reduced motion removes transitions.
  await page.waitForTimeout(400);
  await page.mouse.move(0, 0);
}

async function capture(label) {
  const { chromium } = await import('playwright');
  const { createServer } = await import('vite');
  const outDir = path.join(CAPTURE_ROOT, label);
  await mkdir(outDir, { recursive: true });

  const server = await createServer({
    root: AOS_DIR,
    configFile: path.join(AOS_DIR, 'vite.config.ts'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 4430, strictPort: false, hmr: false },
  });
  await server.listen();
  const baseUrl = server.resolvedUrls?.local?.[0];
  if (!baseUrl) throw new Error('vite dev server did not report a local URL');

  const browser = await chromium.launch();
  const written = [];
  try {
    for (const view of VIEWS) {
      const { context, page } = await openPage(browser, baseUrl, view);
      await settle(page, view.readySelector);
      const file = path.join(outDir, `${view.name}.png`);
      await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' });
      written.push(path.basename(file));
      await context.close();
    }

    for (const dpr of COMPONENT_DPRS) {
      const { context, page } = await openPage(browser, baseUrl, { width: 1440, height: 900, dpr });
      await settle(page, '.rp-chassis');
      for (const [name, selector] of COMPONENTS) {
        const loc = page.locator(selector).first();
        if ((await loc.count()) === 0 || !(await loc.isVisible())) {
          console.warn(`skip ${name}: no visible match for ${selector}`);
          continue;
        }
        const file = path.join(outDir, `${name}@${dpr}x.png`);
        await loc.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
        written.push(path.basename(file));
      }
      // Every knob dial on its own (UI-MAINTENANCE.md §4.1): the panel's knobs sit at different values.
      const dials = page.locator('.rp-knob-dial');
      const count = await dials.count();
      for (let i = 0; i < count; i++) {
        const file = path.join(outDir, `c4-dial-${String(i + 1).padStart(2, '0')}@${dpr}x.png`);
        await dials.nth(i).screenshot({ path: file, animations: 'disabled', caret: 'hide' });
        written.push(path.basename(file));
      }
      await context.close();
    }

    // 8x macro of the first knob dial, for pointer edges, flute spacing and the specular (UI-MAINTENANCE.md §4.1).
    {
      const { context, page } = await openPage(browser, baseUrl, { width: 1440, height: 900, dpr: 8 });
      await settle(page, '.rp-chassis');
      const file = path.join(outDir, 'c4-dial-macro@8x.png');
      await page.locator('.rp-knob-dial').first().screenshot({ path: file, animations: 'disabled', caret: 'hide' });
      written.push(path.basename(file));
      await context.close();
    }

    // Knob states on the first dial at 2x (RP-UX-066). The crop has a margin so the focus outline shows.
    {
      const { context, page } = await openPage(browser, baseUrl, { width: 1440, height: 900, dpr: 2 });
      await settle(page, '.rp-chassis');
      const dial = page.locator('.rp-knob-dial').first();
      // A clipped screenshot only covers the viewport, and the first knob sits below the fold.
      // Tabbing scrolls the page, so re-center and re-measure before every shot.
      const measure = async () => {
        await dial.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const box = await dial.boundingBox();
        if (!box) throw new Error('first knob dial has no bounding box');
        return box;
      };
      const margin = 8;
      const shoot = async (state) => {
        const box = await measure();
        const clip = { x: box.x - margin, y: box.y - margin, width: box.width + 2 * margin, height: box.height + 2 * margin };
        const file = path.join(outDir, `c4-dial-state-${state}@2x.png`);
        await page.screenshot({ path: file, clip, animations: 'disabled', caret: 'hide' });
        written.push(path.basename(file));
      };
      const box = await measure();
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await shoot('rest');
      await page.mouse.move(center.x, center.y);
      await shoot('hover');
      await page.mouse.down();
      await shoot('grabbed');
      await page.mouse.up();
      await page.mouse.move(0, 0);
      // Keyboard focus, so :focus-visible applies. The grab above gave the dial mouse focus, which
      // shows no ring: Tab away and Shift+Tab back to focus it from the keyboard.
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      const focused = await dial.evaluate((el) => el === document.activeElement && el.matches(':focus-visible'));
      if (!focused) throw new Error('could not give the first knob dial keyboard focus');
      await shoot('focus');
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`captured ${written.length} images into ${path.relative(AOS_DIR, outDir)}`);
}

async function readPng(file) {
  return PNG.sync.read(await readFile(file));
}

/** Copy `img` onto a transparent canvas of width x height (top-left aligned). */
function padTo(img, width, height) {
  if (img.width === width && img.height === height) return img;
  const out = new PNG({ width, height });
  PNG.bitblt(img, out, 0, 0, img.width, img.height, 0, 0);
  return out;
}

function sheet(images, gap = 8) {
  const width = images.reduce((w, img) => w + img.width, 0) + gap * (images.length - 1);
  const height = Math.max(...images.map((img) => img.height));
  const out = new PNG({ width, height });
  out.data.fill(255);
  let x = 0;
  for (const img of images) {
    PNG.bitblt(img, out, 0, 0, img.width, img.height, x, 0);
    x += img.width + gap;
  }
  return out;
}

async function diff(before, after, expectZero) {
  const dirA = path.join(CAPTURE_ROOT, before);
  const dirB = path.join(CAPTURE_ROOT, after);
  for (const dir of [dirA, dirB]) {
    if (!existsSync(dir)) usage(`no capture set at ${path.relative(AOS_DIR, dir)}`);
  }
  const outDir = path.join(CAPTURE_ROOT, `diff-${before}-vs-${after}`);
  await mkdir(outDir, { recursive: true });

  const namesA = new Set((await readdir(dirA)).filter((f) => f.endsWith('.png')));
  const namesB = new Set((await readdir(dirB)).filter((f) => f.endsWith('.png')));
  const all = [...new Set([...namesA, ...namesB])].sort();

  let changed = 0;
  const rows = [];
  for (const name of all) {
    if (!namesA.has(name) || !namesB.has(name)) {
      changed++;
      rows.push([name, namesA.has(name) ? 'only in before' : 'only in after', '']);
      continue;
    }
    const a = await readPng(path.join(dirA, name));
    const b = await readPng(path.join(dirB, name));
    const width = Math.max(a.width, b.width);
    const height = Math.max(a.height, b.height);
    const pa = padTo(a, width, height);
    const pb = padTo(b, width, height);
    const d = new PNG({ width, height });
    const pixels = pixelmatch(pa.data, pb.data, d.data, width, height, { threshold: 0.1, includeAA: false });
    const sizeNote = a.width !== b.width || a.height !== b.height ? `size ${a.width}x${a.height} -> ${b.width}x${b.height}` : '';
    if (pixels > 0 || sizeNote) changed++;
    rows.push([name, String(pixels), sizeNote]);
    await writeFile(path.join(outDir, name), PNG.sync.write(sheet([pa, pb, d])));
  }

  const w = Math.max(...rows.map((r) => r[0].length));
  for (const [name, pixels, note] of rows) console.log(`${name.padEnd(w)}  ${pixels.padStart(8)}  ${note}`);
  console.log(`\n${changed} of ${all.length} images differ. Sheets: ${path.relative(AOS_DIR, outDir)}`);
  if (expectZero && changed > 0) process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'capture') {
  await capture(checkLabel(rest[0]));
} else if (command === 'diff') {
  const args = rest.filter((a) => !a.startsWith('--'));
  await diff(checkLabel(args[0]), checkLabel(args[1]), rest.includes('--expect-zero'));
} else {
  usage(command ? `unknown command "${command}"` : undefined);
}
