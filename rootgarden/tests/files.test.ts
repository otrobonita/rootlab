import axe from 'axe-core';
import { unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { BundleSession } from '../src/core/bundle-session.ts';
import type { FieldEntry } from '../src/core/types.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { makeSampleBundle, textBytes } from './fixtures.ts';

const bytes = (path: string): Uint8Array => new Uint8Array(readFileSync(path));
const EXAMPLE = bytes('public/example/medicine-orders.zip');
const FILES = Object.fromEntries(Object.entries(unzipSync(EXAMPLE)).map(([name, data]) => [name, new TextDecoder().decode(data)]));
const SCHEMA_OF = { 'manifest.json': 'manifest', 'ground-truth.json': 'ground-truth', 'scenario.yaml': 'scenario' } as const;

interface Node {
  [key: string]: unknown;
  description?: string;
  properties?: Record<string, Node>;
}
const schema = (name: string): Node => JSON.parse(readFileSync(`../schema/${name}.schema.json`, 'utf8')) as Node;

/** Every named field of a schema, wherever it stands, with its description. */
function described(node: unknown, out: Array<[string, string | undefined]> = []): Array<[string, string | undefined]> {
  if (Array.isArray(node)) node.forEach((n) => described(n, out));
  else if (typeof node === 'object' && node !== null) {
    for (const [key, value] of Object.entries(node as Node)) {
      // `if` and `then` test fields that are described where they stand
      if (key === 'if' || key === 'then') continue;
      if (key === 'properties') {
        for (const [name, field] of Object.entries(value as Record<string, Node>)) {
          out.push([name, field.description]);
          described(field, out);
        }
      } else described(value, out);
    }
  }
  return out;
}

function openExample(key: boolean): BundleSession {
  const session = new BundleSession();
  session.readBundle('example.zip', EXAMPLE);
  if (key) session.setKeyVisible(true);
  return session;
}

/** Every entry of a file, down to the last, but of a long list only the first items. */
function everyField(session: BundleSession, name: string, path: Array<string | number> = []): Array<FieldEntry & { path: string }> {
  const { entries } = session.fileFields(name, path, 0);
  return entries
    .filter((e) => typeof e.key === 'string' || e.key < 3)
    .flatMap((e) => [{ ...e, path: [...path, e.key].join('.') }, ...(e.kind === 'value' ? [] : everyField(session, name, [...path, e.key]))]);
}

function rawOf(session: BundleSession, name: string): string {
  let text = '';
  for (let at: number | null = 0; at !== null; ) {
    const part = session.fileRaw(name, at);
    text += part.text;
    at = part.next;
  }
  return text;
}

afterEach(() => document.body.replaceChildren());

describe('the files of a bundle (RG-006, RG-ACC-006)', () => {
  it('has a description of every field in the three schemas', () => {
    for (const name of Object.values(SCHEMA_OF)) {
      const fields = described(schema(name));
      expect(fields.length).toBeGreaterThan(20);
      expect(fields.filter(([, text]) => !text).map(([field]) => field), name).toEqual([]);
    }
  });

  it('gives every field the text of its schema, and no other', () => {
    const session = openExample(true);
    for (const [file, name] of Object.entries(SCHEMA_OF)) {
      const texts = described(schema(name));
      const fields = everyField(session, file).filter((e) => typeof e.key === 'string');
      expect(fields.length).toBeGreaterThan(20);
      for (const { path, key, help } of fields) {
        expect(help, `${file} ${path}`).toBeTruthy();
        // a name the schema knows has one of the texts that the schema gives that name; other names stand in a free map
        const known = texts.filter(([field]) => field === key).map(([, text]) => text);
        if (known.length > 0) expect(known, `${file} ${path}`).toContain(help);
      }
    }
    const of = (path: Array<string | number>, key: string) => session.fileFields('ground-truth.json', path, 0).entries.find((e) => e.key === key)!;
    const defs = schema('ground-truth').$defs as Record<string, Node>;
    expect(of([], 'root_cause')).toMatchObject({ kind: 'object', help: schema('ground-truth').properties!.root_cause!.description });
    expect(of(['root_cause'], 'origin')).toMatchObject({ text: 'agent:dose_verification_agent', help: defs.RootCause!.properties!.origin!.description });
    expect(of(['decoys', 0], 'why_not_causal').help).toBe(defs.DecoySpan!.properties!.why_not_causal!.description);
  });

  it('gives the text of every file as it is, in parts, and the lines of the telemetry', () => {
    const session = openExample(true);
    for (const [name, text] of Object.entries(FILES)) expect(rawOf(session, name) === text, name).toBe(true);
    const lines = FILES['traces.otlp.json']!.trimEnd().split('\n');
    expect(session.fileFields('traces.otlp.json', [], 50)).toMatchObject({ total: lines.length, entries: expect.arrayContaining([expect.objectContaining({ key: 50, label: 'line 51' })]) });
    expect(session.fileFields('traces.otlp.json', [7], 0).entries.map((e) => e.key)).toEqual(Object.keys(JSON.parse(lines[7]!) as object));
    expect(() => session.fileFields('traces.otlp.json', [lines.length], 0)).toThrow(/no such line/);
    expect(() => session.fileFields('ground-truth.json', ['constructor'], 0)).toThrow(/no such field/);
  });

  it('never cuts a character in two', () => {
    const text = `note: ${'å€😀'.repeat(9000)}\n`;
    const session = new BundleSession();
    session.readBundle('b.zip', makeSampleBundle({ extraFiles: { 'actions.yaml': textBytes(text) } }).bytes);
    expect(rawOf(session, 'actions.yaml') === text).toBe(true);
  });

  it('RG-014: keeps what tells the answer in the worker until the key shows, and again when it is hidden', () => {
    const session = openExample(false);
    const closed = () => {
      for (const name of ['ground-truth.json', 'scenario.yaml']) {
        expect(() => session.fileFields(name, [], 0)).toThrow(/tells the answer/);
        expect(() => session.fileRaw(name, 0)).toThrow(/tells the answer/);
      }
      expect(rawOf(session, 'manifest.json') + JSON.stringify(everyField(session, 'manifest.json'))).not.toMatch(/tool_timeout/);
    };
    expect(FILES['manifest.json']).toMatch(/tool_timeout/);
    closed();
    // what is made ready ahead stays in the worker too
    session.getReady();
    closed();
    session.setKeyVisible(true);
    expect(rawOf(session, 'manifest.json')).toBe(FILES['manifest.json']);
    session.setKeyVisible(false);
    closed();
  });

  it('RG-014: keeps the twin and its copies closed with the key, and the copies of the traces open', () => {
    const closed = ['twin/traces.otlp.json', 'twin/logs.otlp.json', 'exports/twin/traces.jaeger.json'];
    const open = 'exports/traces.jaeger.json';
    const session = new BundleSession();
    session.readBundle('b.zip', makeSampleBundle({ extraFiles: Object.fromEntries([...closed, open].map((name) => [name, textBytes('{"of":"the twin"}\n')])) }).bytes);
    session.getReady();
    for (const name of closed) {
      expect(() => session.fileFields(name, [], 0), name).toThrow(/tells the answer/);
      expect(() => session.fileRaw(name, 0), name).toThrow(/tells the answer/);
    }
    expect(rawOf(session, open)).toContain('the twin');
    session.setKeyVisible(true);
    for (const name of closed) expect(rawOf(session, name), name).toContain('the twin');
  });

  it('shows a file field by field on the page, and closes it with the key', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const hostile = '<img src=x onerror=alert(1)>';
    await app.loadBundleBytes('b.zip', makeSampleBundle({ extraFiles: { 'actions.yaml': textBytes(`actions:\n  - name: "${hostile}"\n`) } }).bytes);
    const settle = () => new Promise((r) => setTimeout(r, 10));
    const button = (label: string) => [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label);
    const panel = () => host.querySelector<HTMLElement>('[data-section="overview"]')!;
    button('Files')!.click();
    expect(button('More… ground-truth.json')).toBeUndefined();
    expect(panel().textContent).toContain('Press Show answer key to read it.');

    button('More… manifest.json')!.click();
    await settle();
    button('Help: bundle_id')!.click();
    expect(panel().querySelector('.rp-help-popover')!.textContent).toContain(schema('manifest').properties!.bundle_id!.description);
    expect(panel().textContent).toContain('(hidden with the answer key)');
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    button('Raw text')!.click();
    await settle();
    expect(panel().querySelector('pre')!.textContent).toContain('"bundle_id"');
    button('← All files')!.click();
    expect(document.activeElement).toBe(button('More… manifest.json'));

    button('More… actions.yaml')!.click();
    await settle();
    for (const at of [0, 1]) {
      panel().querySelectorAll<HTMLButtonElement>('.rg-field-toggle')[at]!.click();
      await settle();
    }
    expect(panel().textContent).toContain(hostile);
    expect(panel().querySelector('img')).toBeNull();

    await app.setKeyVisible(true);
    button('Files')!.click();
    button('More… ground-truth.json')!.click();
    await settle();
    // the ground truth reads as what happened, and its fields are beside that
    expect(panel().textContent).toContain('What really happened');
    expect(panel().querySelector('.rg-field-name')).toBeNull();
    button('All fields')!.click();
    await settle();
    expect(panel().textContent).toContain('fault_type');
    await app.setKeyVisible(false);
    expect(panel().textContent).not.toContain('fault_type');
    expect(host.outerHTML).not.toContain('stale_cache');
    app.dispose();
  });
});
