#!/usr/bin/env node
// The browser test: `npm run test:browser` (after `npm run build`). It serves dist/ with `vite preview`, which sends the
// security headers of security-headers.json, opens it in a real browser and uses the app the way a person would:
// generate a dataset, open the Traces tab of the Inspector, send the dataset to a stand-in analysis service on this
// computer, and switch to Advanced. It fails on:
//   - any Content-Security-Policy violation
//   - any request to a server other than the app and the stand-in service
//   - any error in the console, or a page error
//   - a step that does not do what it should
// It uses the playwright dev dependency, with the Chrome or Edge already installed on the computer when there is one.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_PORT = 4473;
const APP = `http://127.0.0.1:${PREVIEW_PORT}`;
const problems = [];
const fail = (why) => problems.push(why);

// A stand-in for a trace gateway: answers an OTLP request like a Collector's receiver does, and remembers what it got
const received = [];
const stub = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.end();
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    received.push({ url: req.url, type: req.headers['content-type'], bytes: body.length, otlp: body.startsWith('{"resourceSpans":['), answer: body.includes('root_cause') });
    res.setHeader('Content-Type', 'application/json');
    res.end('{}');
  });
});
await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
const STUB = `http://127.0.0.1:${stub.address().port}`;

// Vite runs straight from node_modules, with Node.js itself, so no shell parses the arguments
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const preview = spawn(process.execPath, [viteBin, 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
});
preview.stderr.on('data', (d) => process.stderr.write(d));
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('vite preview did not start')), 20000);
  preview.stdout.on('data', (d) => {
    if (String(d).includes(String(PREVIEW_PORT))) {
      clearTimeout(timer);
      resolve();
    }
  });
});

async function launch() {
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // try the next browser
    }
  }
  throw new Error('No browser found: install Chrome or Edge, or run npx playwright install chromium');
}

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') fail(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => fail(`page error: ${err.message}`));
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(APP) && !url.startsWith(STUB)) fail(`request to another server: ${url}`);
  });
  await page.addInitScript((stubUrl) => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    window.open = (url) => {
      window.__opened = url;
      return null;
    };
    localStorage.setItem('rootplant.about.hidden', 'true');
    localStorage.setItem('rootplant.analysis.v1', JSON.stringify({ target: 'gateway', endpoints: { gateway: stubUrl, ordinance: stubUrl } }));
  }, STUB);

  const response = await page.goto(APP, { waitUntil: 'networkidle' });
  if (!response?.headers()['content-security-policy']) fail('the page was served without a Content-Security-Policy');

  // Simple view, then generate a dataset
  await page.getByRole('button', { name: 'Generate dataset' }).click();
  const tracesTab = page.locator('#rp-inspector-tab-traces');
  await tracesTab.filter({ hasText: /Traces \(\d\)/ }).waitFor({ timeout: 30000 });

  // The Inspector draws a trace
  await tracesTab.click();
  await page.locator('.rp-inspector .rp-graph-screen canvas').waitFor({ timeout: 15000 });
  await page.locator('.rp-inspector-pick').nth(2).click();
  await page.locator('.rp-inspector .rp-graph-screen canvas').waitFor({ timeout: 15000 });

  // Send to the stand-in service on this computer
  await page.locator('.rp-split-main').click();
  await page.getByRole('status').filter({ hasText: 'Sent ' }).waitFor({ timeout: 15000 });
  // the traces arrive as OTLP/JSON at the receiver's address, and the answer key is not among them
  if (received.length < 1 || !received.every((r) => r.url === '/v1/traces' && r.type === 'application/json' && r.otlp && !r.answer && r.bytes > 0)) {
    fail(`the stand-in service got ${JSON.stringify(received)}`);
  }
  // a gateway has no page to open: the result is read in Ordinance
  if (await page.evaluate(() => window.__opened)) fail('Send opened a page after sending to a gateway');

  // Opens in Advanced with every control; toggling to simple and back keeps the drawing
  await page.locator('[data-section="noise"]').waitFor();
  await page.locator('[role="switch"][data-focus-key="Advanced"]').click();
  await page.locator('[data-section="noise"]').waitFor({ state: 'detached' });
  if ((await page.locator('.rp-inspector .rp-graph-screen canvas').count()) !== 1) fail('the graph was lost in simple view');
  await page.locator('[role="switch"][data-focus-key="Advanced"]').click();
  await page.locator('[data-section="noise"]').waitFor();
  if ((await page.locator('.rp-inspector .rp-graph-screen canvas').count()) !== 1) fail('the graph was lost back in Advanced');

  // On a phone, in both views, no control covers another and none leaves the screen (RP-UX-043, RP-UX-072)
  await page.setViewportSize({ width: 390, height: 844 });
  // the width decides the List View, and the panel is rebuilt for it
  await page.locator('.rp-chassis.is-list-view').waitFor();
  await page.locator('[data-section="noise"]').waitFor();
  for (const view of ['Advanced', 'simple']) {
    if (view === 'simple') {
      await page.locator('[role="switch"][data-focus-key="Advanced"]').click();
      await page.locator('[data-section="noise"]').waitFor({ state: 'detached' });
    }
    const clashes = await page.evaluate(() => {
      const shown = [...document.querySelectorAll('.rp-chassis button, .rp-chassis select, .rp-chassis input, .rp-chassis .rp-control-label, .rp-chassis .rp-section-title')]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ el, r }) => r.width > 0 && r.height > 0 && !el.closest('dialog, .rp-popover'));
      const name = (el) => el.textContent.trim().slice(0, 24);
      const out = shown.filter(({ r }) => r.left < -1 || r.right > window.innerWidth + 1).map(({ el }) => `${name(el)} leaves the screen`);
      for (let i = 0; i < shown.length; i++) {
        for (let j = i + 1; j < shown.length; j++) {
          const a = shown[i], b = shown[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (x > 2 && y > 2) out.push(`${name(a.el)} covers ${name(b.el)}`);
        }
      }
      return out;
    });
    for (const c of clashes) fail(`on a phone in ${view} view: ${c}`);
  }

  for (const v of await page.evaluate(() => window.__csp)) fail(`Content-Security-Policy violation: ${v}`);
} catch (err) {
  fail(`a step failed: ${err.message.split('\n')[0]}`);
} finally {
  await browser.close();
  preview.kill();
  stub.close();
}

for (const p of problems) console.log(`FAIL  ${p}`);
console.log(problems.length ? `\n${problems.length} problems in the browser` : 'OK: the built app works under its security headers');
process.exit(problems.length ? 1 : 0);
