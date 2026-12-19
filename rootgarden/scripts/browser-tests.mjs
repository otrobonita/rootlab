#!/usr/bin/env node
// The browser test: `npm run test:browser` (after `npm run build`). Serves dist/ with `vite preview` under the full
// security headers of security-headers.json, opens it in a real browser, loads a bundle in the Web Worker, checks that
// the answer key stays completely out of the DOM until turned on, follows span links forward and back, and loads an
// answer with hostile strings. Fails on any CSP violation, outside request, console error or broken step.
import { unzipSync } from 'fflate';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_PORT = 4474;
const APP = `http://127.0.0.1:${PREVIEW_PORT}`;
const problems = [];
const fail = (why) => problems.push(why);

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const utf8 = (s) => Buffer.from(s, 'utf8');

function buildFixture() {
  const bundleId = '47e04b13d4d0';
  const sharedTrace = '11111111111111111111111111111111';
  const sharedSpan = 'aaaa1111aaaa1111';
  const flowTrace = '22222222222222222222222222222222';
  const flowRoot = 'bbbb1111bbbb1111';
  const flowRead = 'bbbb2222bbbb2222';
  const flowDecoy = 'bbbb3333bbbb3333';

  const tracesLines = [
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'feed-sync' } }] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: sharedTrace,
                  spanId: sharedSpan,
                  name: 'sync_snapshot',
                  startTimeUnixNano: '1700000000000000000',
                  endTimeUnixNano: '1700000000020000000',
                  attributes: [{ key: 'gen_ai.tool.name', value: { stringValue: 'bureau_feed_sync' } }],
                },
              ],
            },
          ],
        },
      ],
    }),
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'credit-service' } }] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: flowTrace,
                  spanId: flowRoot,
                  name: 'evaluate',
                  startTimeUnixNano: '1700000001000000000',
                  endTimeUnixNano: '1700000001060000000',
                  attributes: [{ key: 'gen_ai.agent.name', value: { stringValue: 'policy_agent' } }],
                },
                {
                  traceId: flowTrace,
                  spanId: flowRead,
                  parentSpanId: flowRoot,
                  name: 'read_feed',
                  startTimeUnixNano: '1700000001010000000',
                  endTimeUnixNano: '1700000001030000000',
                  links: [{ traceId: sharedTrace, spanId: sharedSpan }],
                  attributes: [{ key: 'gen_ai.agent.name', value: { stringValue: 'kyc_agent' } }],
                },
                {
                  traceId: flowTrace,
                  spanId: flowDecoy,
                  parentSpanId: flowRoot,
                  name: 'audit_flush',
                  startTimeUnixNano: '1700000001035000000',
                  endTimeUnixNano: '1700000001050000000',
                  status: { code: 2 },
                  attributes: [{ key: 'gen_ai.tool.name', value: { stringValue: 'audit_writer' } }],
                },
              ],
            },
          ],
        },
      ],
    }),
  ].join('\n') + '\n';

  const gt = {
    schema_version: '0.2',
    scenario_name: 'browser_canary_scenario',
    template: 'credit',
    seed: 7,
    fault_type: 'stale_cache',
    path_length: 1,
    target_outcome: 'policy_agent.credit.decision=deny',
    root_cause: {
      traceId: sharedTrace,
      spanId: sharedSpan,
      service: 'feed-sync',
      origin: 'tool:bureau_feed_sync',
      signal: { attributes: { stale: true } },
      event_name: null,
      timestamp_unix_nano: '1700000000000000000',
      description: 'BROWSER_CANARY_CAUSE_ORIGIN',
    },
    chain: [
      {
        hop: 1,
        step: 'read_feed',
        agent: 'kyc_agent',
        service: 'credit-service',
        cross_trace: true,
        traceId: flowTrace,
        spanId: flowRead,
        mechanism: 'state',
        signal: { attributes: { stale: true } },
        explanation: 'BROWSER_CANARY_CHAIN_HOP',
      },
    ],
    symptoms: [
      {
        traceId: flowTrace,
        spanId: flowRoot,
        observable: 'BROWSER_CANARY_SYMPTOM',
      },
    ],
    decoys: [
      {
        decoy_id: 'audit_decoy',
        traceId: flowTrace,
        spanId: flowDecoy,
        why_not_causal: 'BROWSER_CANARY_DECOY_WHY',
      },
    ],
    affected_trace_ids: [flowTrace],
  };

  const tracesBuf = utf8(tracesLines);
  const gtBuf = utf8(JSON.stringify(gt));
  const scBuf = utf8('schema_version: "0.2"\ntemplate: credit\n');
  const manifest = {
    manifest_version: '0.3',
    bundle_id: bundleId,
    template: 'credit',
    annotation_mode: 'blind',
    files: {
      'traces.otlp.json': { sha256: sha256(tracesBuf), bytes: tracesBuf.length, format: 'json' },
      'ground-truth.json': { sha256: sha256(gtBuf), bytes: gtBuf.length, format: 'json' },
      'scenario.yaml': { sha256: sha256(scBuf), bytes: scBuf.length, format: 'yaml' },
    },
  };
  const zipBytes = Buffer.from(
    zipSync({
      'manifest.json': new Uint8Array(utf8(JSON.stringify(manifest))),
      'traces.otlp.json': new Uint8Array(tracesBuf),
      'ground-truth.json': new Uint8Array(gtBuf),
      'scenario.yaml': new Uint8Array(scBuf),
    }),
  );

  const answerBytes = utf8(
    JSON.stringify({
      answer_version: '0.1',
      bundle_id: bundleId,
      target_outcome: 'policy_agent.credit.decision=deny',
      tool: { name: 'dowhy', version: '0.14' },
      status: 'found',
      suspects: [
        {
          component: 'tool:bureau_feed_sync',
          span: { traceId: sharedTrace, spanId: sharedSpan },
          reason: 'Suspect reason with <script>window.__xss=1</script> and <img src=x onerror=alert(1)>',
        },
      ],
    }),
  );

  // Rootproof's golden case G7: small as a file, past the 256 MiB of the browser limits once it is inflated
  const bombBytes = Buffer.from(zipSync({ 'traces.otlp.json': new Uint8Array(300 * 1024 * 1024) }));

  return { bundleId, gtBytes: gtBuf, zipBytes, answerBytes, bombBytes, tracesBytes: tracesBuf, flowTrace, flowRead, sharedTrace };
}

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
      // try next browser
    }
  }
  throw new Error('No browser found: install Chrome or Edge, or run npx playwright install chromium');
}

const fixture = buildFixture();

/** Real folders on disk: a working folder with a bundle and an answer, and a held-out blind folder with a key beside its case. */
const disk = mkdtempSync(path.join(tmpdir(), 'rootgarden-browser-'));
const put = (name, data) => {
  mkdirSync(path.dirname(path.join(disk, name)), { recursive: true });
  writeFileSync(path.join(disk, name), data);
};
put(`work/set/rootplant-credit-browser_canary_fault-400-31-${fixture.bundleId}.zip`, fixture.zipBytes);
put('work/answers/any.json', fixture.answerBytes);
put('held/blind-index.json', JSON.stringify({ blind_version: '0.1', projection: 'otlp', annotated: false, held_out: true, cases: [{ bundle_id: fixture.bundleId, target_outcome: 'a.b=c', flow_traces: 1, has_logs: false, has_metrics: false }] }));
put(`held/cases/${fixture.bundleId}/traces.otlp.json`, fixture.tracesBytes);
put(`held/cases/${fixture.bundleId}/ground-truth.json`, fixture.gtBytes);
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') fail(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => fail(`page error: ${err.message}`));
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(APP)) fail(`request to another server: ${url}`);
  });
  await page.addInitScript(() => {
    // every message from the worker, so that a test can look for what must not be in one
    window.__messages = [];
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', (e) => window.__messages.push(JSON.stringify(e.data)));
      }
    };
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });

  const response = await page.goto(APP, { waitUntil: 'networkidle' });
  if (!response?.headers()['content-security-policy']) {
    fail('the page was served without a Content-Security-Policy');
  }

  // RG-007: About at the start, and not again in the session. Then the example, through its guide to the help.
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Start', exact: true }).click();
  await page.reload({ waitUntil: 'networkidle' });
  if ((await dialog.count()) !== 0) fail('About shows again in the same session');
  await page.getByRole('button', { name: 'Open the example' }).click();
  const guide = page.getByRole('region', { name: 'The example, step by step' });
  for (let at = 1; at <= 7; at++) {
    await guide.getByText(`Step ${at} of 7`).waitFor({ timeout: 15000 });
    const chosen = page.locator('.rg-trace-row[aria-pressed="true"]');
    await chosen.waitFor({ timeout: 5000 });
    // The virtual list draws its rows again after a step, and a row has no box while it does, so ask again until it settles.
    let shown = false;
    for (const until = Date.now() + 5000; !shown && Date.now() < until; ) {
      const [row, list] = [await chosen.boundingBox(), await page.locator('.rg-trace-viewport').boundingBox()];
      shown = !!row && !!list && row.y >= list.y && row.y + row.height <= list.y + list.height;
      if (!shown) await page.waitForTimeout(100);
    }
    if (!shown) fail(`step ${at} of the example: the order it is about does not show in the list`);
    if (at === 4 && !(await page.getByText('Showing 65 of 364 traces').isVisible())) fail('step 4 of the example does not show its filter');
    if (at === 6) {
      // the reader says which step it is, and is told so while the key stays hidden
      await page.getByRole('button', { name: 'I think this is the root cause' }).click();
      await page.getByText('You found it', { exact: true }).first().waitFor({ timeout: 5000 });
    }
    if (at < 7) await guide.getByRole('button', { name: 'Next' }).click();
  }
  await page.getByRole('tabpanel', { name: "Tool's answer" }).getByText('The tool blames the dose capacity agent').waitFor({ timeout: 5000 });
  if (await page.locator('.rg-banner').isVisible()) fail('a technical message stands over the example');
  if ((await page.getByRole('switch').getAttribute('aria-checked')) !== 'false') fail('the example shows the answer key by itself');
  await guide.getByRole('button', { name: 'Test your own tools' }).click();
  const heading = dialog.getByRole('heading', { name: 'The quick test' });
  const [box, windowBox] = [await heading.boundingBox(), await dialog.boundingBox()];
  if (!box || !windowBox || box.y < windowBox.y || box.y > windowBox.y + windowBox.height) fail('the end of the example does not lead to its place in Help');
  await page.keyboard.press('Escape');

  // every tab can be pressed also where three panes only just fit
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1230, height: 800 });
  for (const tab of ['Answer key', "Tool's answer", 'Signals', 'Files', 'Span']) await page.getByRole('tab', { name: tab, exact: true }).click({ timeout: 5000 });
  await page.setViewportSize(size);

  // the waterfall takes the room of the panes that are put away, and gives it back
  const waterfall = page.locator('[data-pane="waterfall"]');
  const before = (await waterfall.boundingBox()).width;
  for (const pane of ['traces', 'details']) await page.getByRole('button', { name: `Hide ${pane}` }).click();
  const alone = (await waterfall.boundingBox()).width;
  if (alone < before * 1.8) fail(`the waterfall is ${alone} wide without the side panes, and ${before} with them`);
  for (const pane of ['details', 'traces']) await page.getByRole('button', { name: `Show ${pane}` }).click();
  if (Math.abs((await waterfall.boundingBox()).width - before) > 1) fail('the side panes do not come back as they were');

  // a narrow screen shows one pane at a time, and the list stands where it was when it comes back
  const wide = page.viewportSize();
  const chosenRow = page.locator('.rg-trace-row[aria-pressed="true"]');
  await page.setViewportSize({ width: 390, height: 844 });
  for (const pane of ['Waterfall', 'Traces']) await page.getByRole('button', { name: pane, exact: true }).click();
  await chosenRow.waitFor({ timeout: 5000 });
  // every tab can be pressed there, and so can the buttons of About and Help
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  for (const tab of ['Answer key', "Tool's answer", 'Signals', 'Files', 'Span']) await page.getByRole('tab', { name: tab, exact: true }).click({ timeout: 5000 });
  for (const [name, out] of [['About', 'Start'], ['Help', 'Close']]) {
    await page.getByRole('button', { name, exact: true }).click();
    await dialog.getByRole('button', { name: out, exact: true }).click({ timeout: 5000 });
  }
  await page.getByRole('button', { name: 'Traces', exact: true }).click();
  await page.setViewportSize(wide);
  await chosenRow.waitFor({ timeout: 5000 });

  // the name leads to the start and back, and a file is opened as what it is wherever it is dropped
  await page.getByRole('heading', { name: 'Rootgarden' }).getByRole('button').click();
  await page.getByRole('button', { name: 'Back to what you had open' }).click();
  await chosenRow.waitFor({ timeout: 5000 });
  const drop = (fileName, text) =>
    page.evaluate(([n, t]) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([t], n));
      for (const type of ['dragover', 'drop']) {
        document.querySelector('.rg-workspace').dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
        if (type === 'dragover' && document.querySelector('.rg-drop-here').offsetParent === null) throw new Error('nothing says what can be dropped');
      }
    }, [fileName, text]);
  await drop('any-name.json', JSON.stringify({ answer_version: '0.1' }));
  await page.getByRole('alert').filter({ hasText: 'Answer refused' }).waitFor({ timeout: 5000 });
  const own = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), name: 'GET /', startTimeUnixNano: '1790000000000000000', endTimeUnixNano: '1790000000040000000' };
  await drop('any-name.json', JSON.stringify({ resourceSpans: [{ resource: {}, scopeSpans: [{ spans: [own] }] }] }, null, 2));
  await page.getByText('Opened any-name.json: 1 trace.').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Open something else' }).click();
  await page.getByRole('menuitem', { name: 'The example' }).click();
  await guide.getByText('Step 1 of 7').waitFor({ timeout: 15000 });

  // a bundle unzipped into a real folder on the disk opens as the ZIP does
  for (const [name, data] of Object.entries(unzipSync(readFileSync(new URL('../public/example/medicine-orders.zip', import.meta.url))))) put(`unzipped/${name}`, data);
  await page.locator('input[webkitdirectory]').setInputFiles(path.join(disk, 'unzipped'));
  await page.getByRole('status').filter({ hasText: 'Verified bundle 7b4625ef592e' }).waitFor({ timeout: 15000 });

  // RG-006: a file of the bundle, with the text of its schema
  await page.getByRole('tab', { name: 'Files' }).click();
  await page.getByRole('button', { name: 'More… manifest.json' }).click();
  await page.getByRole('button', { name: 'Help: bundle_id' }).click();
  if (!(await page.getByText('The number plate of the bundle').isVisible())) fail('RG-006: a field has no text of its schema');
  await page.getByRole('button', { name: 'Raw text' }).click();
  await page.getByText('"manifest_version": "0.3"').waitFor({ timeout: 5000 });

  // Load bundle through the real Web Worker
  const fileInputs = page.locator('input[type="file"]');
  await fileInputs.nth(0).setInputFiles({
    name: 'sample-bundle.zip',
    mimeType: 'application/zip',
    buffer: fixture.zipBytes,
  });

  await page.getByRole('status').filter({ hasText: 'Verified bundle 47e04b13d4d0' }).waitFor({ timeout: 15000 });

  // RG-ACC-001: zero ground-truth text in DOM while key is hidden
  const htmlWhileHidden = await page.content();
  for (const canary of [
    'BROWSER_CANARY_CAUSE_ORIGIN',
    'BROWSER_CANARY_CHAIN_HOP',
    'BROWSER_CANARY_SYMPTOM',
    'BROWSER_CANARY_DECOY_WHY',
    'browser_canary_scenario',
  ]) {
    if (htmlWhileHidden.includes(canary)) fail(`ground-truth string leaked while key hidden: ${canary}`);
  }

  // RG-011: select flow trace, select read_feed span, follow link to shared-state run and back
  await page.locator(`[data-trace-id="${fixture.flowTrace}"]`).click();
  await page.locator(`[data-span-id="${fixture.flowRead}"]`).click();
  await page.getByRole('button', { name: /Follow link to span/ }).click();
  await page.locator('[data-section="waterfall"]').filter({ hasText: fixture.sharedTrace }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: /Follow back to reader/ }).click();
  await page.locator('[data-section="waterfall"]').filter({ hasText: fixture.flowTrace }).waitFor({ timeout: 5000 });

  // RG-012: filter by an attribute in the worker, and clear; the address stays as it is (RG-020)
  await page.getByText('Attribute and time filters').click();
  await page.getByLabel('Attribute', { exact: true }).selectOption('gen_ai.tool.name');
  await page.getByLabel('Value', { exact: true }).fill('bureau_feed_sync');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.rg-trace-count').filter({ hasText: 'Showing 1 of 2 traces' }).waitFor({ timeout: 5000 });
  if (await page.locator(`[data-trace-id="${fixture.flowTrace}"]`).count()) fail('RG-012: a filter left a trace that it should hide');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.locator(`[data-trace-id="${fixture.flowTrace}"]`).waitFor({ timeout: 5000 });
  if (!/^https?:\/\/[^/]+\/?$/.test(page.url())) fail(`RG-020: the address changed to ${page.url()}`);

  // RG-014: reveal answer key
  await page.getByRole('switch').click();
  await page.locator('[data-section="answer-key"]').filter({ hasText: 'BROWSER_CANARY_DECOY_WHY' }).waitFor({ timeout: 5000 });

  // RG-015 & RG-ACC-004: load tool answer with hostile HTML strings
  await fileInputs.nth(2).setInputFiles({
    name: 'sample.answer.json',
    mimeType: 'application/json',
    buffer: fixture.answerBytes,
  });
  await page.locator('[data-section="tool-answer"]').filter({ hasText: 'dowhy 0.14' }).waitFor({ timeout: 5000 });
  if (await page.evaluate(() => Boolean(window.__xss))) fail('script tag inside reason ran code');

  // Mobile layout check: no horizontal page overflow, and no non-scrollable control leaves the screen
  await page.setViewportSize({ width: 390, height: 844 });
  const offscreen = await page.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      out.push(`page overflows mobile width (${document.documentElement.scrollWidth} > ${window.innerWidth})`);
    }
    const items = [...document.querySelectorAll('.rp-chassis button, .rp-chassis input')]
      .filter((el) => !el.classList.contains('rg-visually-hidden') && !el.closest('.rg-table-wrap'))
      .map((el) => ({
        text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24),
        r: el.getBoundingClientRect(),
      }))
      .filter(({ r }) => r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1))
      .map(({ text }) => `${text} leaves the mobile screen`);
    return [...out, ...items];
  });
  for (const issue of offscreen) fail(issue);

  // RG-ACC-007: a loose file of traces opens from a stream in the worker, says that it is unsealed and offers no key
  await page.setViewportSize({ width: 1400, height: 900 });
  await fileInputs.nth(1).setInputFiles({ name: 'traces.otlp.json', mimeType: 'application/json', buffer: fixture.tracesBytes });
  await page.locator('[data-unsealed]').filter({ hasText: 'Unsealed' }).waitFor({ timeout: 5000 });
  await page.locator(`[data-trace-id="${fixture.flowTrace}"]`).waitFor({ timeout: 5000 });
  if (!(await page.locator('[data-unsealed]').isVisible())) fail('RG-ACC-007: a loose file is not marked unsealed');
  if (await page.getByRole('switch').isVisible()) fail('RG-ACC-007: a loose file offers an answer key');
  if ((await page.content()).includes('BROWSER_CANARY')) fail('RG-014: the key of the bundle before stays in the page');

  // RG-013: a loose file of logs, read by the worker after it has opened, with a hostile line that stays text
  const hostileLog = '<script>window.__xss=1</script> [x](https://evil.example)';
  const logs = JSON.stringify({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ timeUnixNano: '1700000000000000000', severityNumber: 17, body: { stringValue: hostileLog } }] }] }] });
  await fileInputs.nth(1).setInputFiles({ name: 'logs.otlp.json', mimeType: 'application/json', buffer: Buffer.from(`${logs}\n${fixture.tracesBytes}`) });
  await page.getByRole('tab', { name: 'Signals' }).click();
  await page.getByRole('button', { name: '1 record under no span' }).waitFor({ timeout: 5000 });
  if (!(await page.locator('[data-section="signals"]').innerText()).includes('<script>')) {
    await page.getByRole('button', { name: '1 record under no span' }).click();
    await page.locator('[data-section="signals"]').filter({ hasText: hostileLog }).waitFor({ timeout: 5000 });
  }
  if (await page.evaluate(() => Boolean(window.__xss) || document.querySelectorAll('[data-section="signals"] a').length > 0)) fail('RG-ACC-015: the text of a log became more than text');

  // RG-ACC-003: the archive of G7 is refused with the reason, and the page answers while the worker inflates it
  await page.evaluate(() => {
    window.__gap = 0;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      window.__gap = Math.max(window.__gap, now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await fileInputs.nth(0).setInputFiles({ name: 'g7.zip', mimeType: 'application/zip', buffer: fixture.bombBytes });
  await page.getByRole('alert').filter({ hasText: 'inflates to more than 268435456 bytes' }).waitFor({ timeout: 60000 });
  const gap = await page.evaluate(() => window.__gap);
  if (gap > 500) fail(`RG-ACC-003: the page stood still for ${Math.round(gap)} ms while the archive was refused`);
  if (!(await page.locator(`[data-trace-id="${fixture.flowTrace}"]`).isVisible())) fail('RG-ACC-003: a refused file took the open one away');

  // RG-016: a real folder opens through the worker, a case opens with its answer and its key hidden, and no file name shows
  const folder = page.locator('input[webkitdirectory]');
  await folder.setInputFiles(path.join(disk, 'work'));
  await page.getByRole('status').filter({ hasText: 'Opened work: 1 test case' }).waitFor({ timeout: 10000 });
  await page.locator(`[data-case="${fixture.bundleId}"]`).click();
  await page.locator('[data-section="tool-answer"]').filter({ hasText: 'dowhy 0.14' }).waitFor({ timeout: 5000 });
  if (/BROWSER_CANARY|browser_canary/.test(await page.content())) fail('RG-014: a folder shows the fault in a file name, or the key of a case');
  await page.getByRole('switch').click();
  await page.locator('[data-section="answer-key"]').filter({ hasText: 'BROWSER_CANARY_CAUSE_ORIGIN' }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'All test cases' }).click();
  await page.locator(`[data-case="${fixture.bundleId}"]`).waitFor({ timeout: 5000 });

  // RG-ACC-016: a held-out folder: its key is in no page, no message from the worker, no storage and not in the address
  await page.evaluate(() => (window.__messages = []));
  await folder.setInputFiles(path.join(disk, 'held'));
  await page.locator('[data-held-out]').waitFor({ timeout: 10000 });
  await page.screenshot();
  if (/BROWSER_CANARY/.test(await page.content())) fail('RG-ACC-016: the key of the case before stays when a held-out folder opens');
  await page.locator(`[data-case="${fixture.bundleId}"]`).click();
  await page.locator(`[data-trace-id="${fixture.flowTrace}"]`).waitFor({ timeout: 5000 });
  if (!(await page.locator('[data-held-out]').isVisible())) fail('RG-017: a case of a held-out folder does not say held-out');
  if (await page.getByRole('switch').isVisible()) fail('RG-017: a held-out case offers an answer key');
  const everything = await page.evaluate(() => JSON.stringify([document.documentElement.outerHTML, window.__messages, location.href, { ...localStorage }, { ...sessionStorage }]));
  if (!everything.includes(fixture.flowTrace)) fail('RG-ACC-016: the test did not see the messages of the worker');
  if (/BROWSER_CANARY/.test(everything)) fail('RG-ACC-016: a text of the answer key left the worker of a held-out folder');
  if ((await page.evaluate(() => indexedDB.databases())).length > 0) fail('RG-ACC-016: a held-out folder left something in the browser');

  for (const v of await page.evaluate(() => window.__csp)) fail(`Content-Security-Policy violation: ${v}`);
} catch (err) {
  fail(`a step failed: ${err.message.split('\n').slice(0, 4).join(' | ')} ${(err.stack ?? '').split('\n').filter((l) => l.includes('browser-tests')).join(' ')}`);
} finally {
  await browser.close();
  preview.kill();
  rmSync(disk, { recursive: true, force: true });
}

for (const p of problems) console.log(`FAIL  ${p}`);
console.log(
  problems.length ? `\n${problems.length} problems in the browser` : 'OK: Rootgarden works under its security headers',
);
process.exit(problems.length ? 1 : 0);
