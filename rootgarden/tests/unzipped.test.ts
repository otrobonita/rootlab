import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { SetFile } from '../src/core/types.ts';
import { isUnzippedBundle } from '../src/core/unzipped.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { makeSampleBundle, textBytes } from './fixtures.ts';

const FILES = Object.entries(unzipSync(new Uint8Array(readFileSync('public/example/medicine-orders.zip'))));
const folder = (files: Array<[string, Uint8Array]>, under = 'medicine/'): SetFile[] => files.map(([name, file]) => ({ path: `${under}${name}`, file }));

async function open(files: SetFile[]) {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const app = mountRootgarden(host, { backend: new SessionBackend() });
  await app.loadFolder('medicine', files);
  await new Promise((r) => setTimeout(r, 30));
  return { host, app, said: () => host.querySelector('.rg-banner')!.textContent! };
}

describe('an unzipped bundle (RG-002)', () => {
  it('is known by its manifest at the top, and a folder of bundles is not', () => {
    expect(isUnzippedBundle(folder(FILES))).toBe(true);
    expect(isUnzippedBundle(folder(FILES, ''))).toBe(true);
    expect(isUnzippedBundle(folder([['bundle.zip', new Uint8Array()], ['index.json', new Uint8Array()]]))).toBe(false);
    expect(isUnzippedBundle(folder([['inner/manifest.json', new Uint8Array()], ['other.json', new Uint8Array()]]))).toBe(false);
  });

  it('opens as the ZIP does, sealed and with its key hidden, whatever the system left beside it', async () => {
    const { host, app, said } = await open(folder([...FILES, ['.DS_Store', textBytes('x')], ['Thumbs.db', textBytes('x')]]));
    await vi.waitFor(() => expect(said()).toContain('Verified bundle 7b4625ef592e (8 files matched manifest.json'));
    expect(host.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
    await app.setKeyVisible(true);
    expect(host.querySelector('.rg-cause')!.textContent).toContain('never received');
    app.dispose();
  });

  it('opens with a counterfactual twin in its folder', async () => {
    const { bytes } = makeSampleBundle({ extraFiles: { 'twin/traces.otlp.json': textBytes('{}\n') } });
    const { app, said } = await open(folder(Object.entries(unzipSync(bytes)), 'rootplant-twin/'));
    await vi.waitFor(() => expect(said()).toContain('Verified bundle'));
    app.dispose();
  });

  it('is refused when a file was changed, added or lost, as a ZIP is', async () => {
    for (const [files, why] of [
      [FILES.map(([name, data]) => [name, name === 'traces.otlp.json' ? data.subarray(1) : data] as [string, Uint8Array]), /traces\.otlp\.json/],
      [[...FILES, ['notes.txt', textBytes('x')] as [string, Uint8Array]], /notes\.txt/],
      [FILES.filter(([name]) => name !== 'logs.otlp.json'), /logs\.otlp\.json/],
      [[...FILES, ['twin/traces.otlp.json', textBytes('{}')] as [string, Uint8Array]], /twin\/traces\.otlp\.json is in the archive but not in manifest\.json/],
      [[...FILES, ['notes/a.txt', textBytes('x')] as [string, Uint8Array]], /no folders but twin/],
    ] as Array<[Array<[string, Uint8Array]>, RegExp]>) {
      const { host, app, said } = await open(folder(files));
      expect(said()).toMatch(/^Bundle refused/);
      expect(said()).toMatch(why);
      expect(host.querySelector('.rg-trace-row')).toBeNull();
      app.dispose();
    }
  });

  it('tells what to do with several telemetry files', async () => {
    const telemetry = textBytes('{"resourceSpans":[]}\n');
    const { app, said } = await open(folder([['a.json', telemetry], ['b.jsonl', telemetry]]));
    expect(said()).toContain('Open one OpenTelemetry file at a time');
    app.dispose();
  });
});
