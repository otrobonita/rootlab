// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { CliError } from '../src/cli/args.ts';
import { generatedAt } from '../src/cli/bundles.ts';
import { runCli, type CliIo } from '../src/cli/main.ts';
import { extractBundleZip } from '../src/core/bundle.ts';
import { sha256Hex } from '../src/core/hash.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type { TemplateId } from '../src/core/types.ts';
import { executeWorkerRequest } from '../src/worker/rootplant.worker.ts';

const disk: Record<string, Uint8Array> = {};
const ioAt = (version: string): CliIo => ({
  version,
  exists: (path) => path in disk || Object.keys(disk).some((p) => p.startsWith(`${path}/`)),
  listFolder: (path) => {
    const inside = Object.keys(disk).filter((p) => p.startsWith(`${path}/`));
    return inside.length ? [...new Set(inside.map((p) => p.slice(path.length + 1).split('/')[0]))] : null;
  },
  readFile: () => {
    throw new CliError('not_found', 'no file');
  },
  readBytes: (path) => {
    if (!(path in disk)) throw new CliError('not_found', `${path} does not exist.`);
    return disk[path];
  },
});
const io = ioAt('test');
/** Runs a command and writes its files to the pretend disk, as the launcher writes them to the real one. */
const run = (...argv: string[]) => {
  const out = runCli(argv, io);
  for (const file of out.files) disk[file.path] = typeof file.content === 'string' ? strToU8(file.content) : file.content;
  return out;
};
const json = (...argv: string[]) => {
  const out = run(...argv, '--json');
  return { out, doc: JSON.parse(out.stdout) };
};
const small = ['--traces', '120'];
const templates = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const zipOf = (out: ReturnType<typeof run>) => out.files.find((f) => f.path.endsWith('.zip'))!.content as Uint8Array;

describe('rootplant generate', () => {
  it('writes the files the page makes for the same scenario, but for the time in the manifest (RP-CLI-002)', () => {
    for (const template of templates) {
      const scenario = { ...createDefaultScenario(template), size: { ...createDefaultScenario(template).size, traces: 120 } };
      const page = executeWorkerRequest({ id: 'p', type: 'plant', scenario, seed: scenario.seed, generatorVersion: 'test' });
      if (!page.ok || page.type !== 'plant') throw new Error('the page did not make a bundle');
      const ours = extractBundleZip(zipOf(run('generate', '--template', template, ...small, '--out', `parity-${template}`)));
      const theirs = page.payload.bundle.files;
      expect(Object.keys(ours).sort()).toEqual(Object.keys(theirs).sort());
      for (const name of Object.keys(theirs).filter((n) => n !== 'manifest.json')) expect(ours[name] === theirs[name], `${template} ${name}`).toBe(true);
      const manifest = JSON.parse(ours['manifest.json']);
      expect(manifest).toEqual({ ...JSON.parse(theirs['manifest.json']), generated_at: manifest.generated_at });
    }
  }, 120000);

  it('gives the same zip for the same flags, with the end of the window as its time (RP-CLI-021)', () => {
    const argv = ['generate', '--template', 'logistics', '--fault', 'stale_cache', '--seed', '31', ...small, '--signals', 'traces'];
    const a = run(...argv, '--out', 'a');
    const b = run(...argv, '--out', 'b');
    expect(a.exitCode).toBe(0);
    expect(sha256Hex(zipOf(a))).toBe(sha256Hex(zipOf(b)));
    const manifest = JSON.parse(extractBundleZip(zipOf(a))['manifest.json']);
    const scenario = { ...createDefaultScenario('logistics') };
    expect(manifest.generated_at).toBe(generatedAt(scenario));
    expect(Date.parse(manifest.generated_at)).toBe(Date.parse(scenario.time_anchor) + 12 * 3600 * 1000);
    expect(a.stdout).toBe(b.stdout.replaceAll('b/', 'a/'));
  }, 60000);

  it('says which Rootplant made the bundle, and warns when that is not a commit (RP-CLI-006, RP-CLI-008)', () => {
    const at = (version: string) => runCli(['generate', ...small, '--out', `v-${version}`], ioAt(version));
    const clean = at('abc1234');
    const manifest = JSON.parse(extractBundleZip(zipOf(clean))['manifest.json']);
    expect(manifest).toMatchObject({ rootplant_version: 'abc1234', generator_version: 'abc1234' });
    expect(clean.stderr).toBe('');
    expect(at('abc1234-dirty').stderr).toContain('uncommitted changes');
    expect(at('unversioned').stderr).toContain('cannot be traced to a commit');
    expect(runCli(['generate', ...small, '--out', 'q', '--quiet'], ioAt('unversioned')).stderr).toBe('');
  }, 60000);

  it('reports the counts of the manifest and the answer key, and the scenario in full (RP-CLI-026)', () => {
    const { out, doc } = json('generate', '--template', 'credit', '--fault', 'tool_timeout', '--seed', '77', ...small, '--out', 'r');
    expect(out.exitCode).toBe(0);
    const files = extractBundleZip(zipOf(out));
    const manifest = JSON.parse(files['manifest.json']);
    const truth = JSON.parse(files['ground-truth.json']);
    expect(doc.bundle).toMatchObject({
      file: `rootplant-credit-tool_timeout-77-${manifest.bundle_id}.zip`,
      sha256: sha256Hex(zipOf(out)),
      bytes: zipOf(out).length,
      template: 'credit',
      fault: 'tool_timeout',
      origin: 'tool:income_verify',
      seed: 77,
      flow_traces: manifest.counts.flow_traces,
      sync_traces: manifest.counts.sync_traces,
      spans: manifest.counts.total_spans,
      affected_traces: truth.affected_trace_ids.length,
      target_outcome: truth.target_outcome,
      written: true,
      validation: { errors: 0 },
    });
    expect(doc.bundle.flow_traces).toBe(120);
    expect(doc.bundle.scenario).toMatchObject({ seed: 77, fault: { type: 'tool_timeout' }, size: { traces: 120 } });
    expect(manifest.bundle_id).toMatch(/^[0-9a-f]{12}$/);
    expect(out.files.map((f) => f.path)).toEqual([`r/${doc.bundle.file}`]);
  }, 60000);

  it('names the bundle after the fault when the fault is not the one of the start, and lets --name decide (RP-CLI-015)', () => {
    const name = (...argv: string[]) => JSON.parse(runCli(['scenario', ...argv, '--json'], io).stdout).scenario.name;
    expect(name('--template', 'credit')).toBe(createDefaultScenario('credit').name);
    expect(name('--template', 'credit', '--fault', 'poisoned_data')).toBe(createDefaultScenario('credit').name);
    expect(name('--template', 'credit', '--fault', 'hot_swap')).toBe('credit-hot_swap');
    expect(name('--template', 'credit', '--fault', 'hot_swap', '--name', 'mine')).toBe('mine');
  });

  it('ends the file name with the bundle id, which every resource carries, and which changes with the scenario (RP-OUT-001, RP-OUT-010)', () => {
    const made = (...argv: string[]) => {
      const out = run('generate', ...small, '--seed', '12', '--signals', 'traces,logs,metrics', ...argv);
      const files = extractBundleZip(zipOf(out));
      return { out, files, id: JSON.parse(files['manifest.json']).bundle_id as string };
    };
    const a = made('--out', 'id-a');
    expect(a.out.files[0].path).toBe(`id-a/rootplant-${createDefaultScenario('credit').name}-12-${a.id}.zip`);
    for (const name of ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json']) {
      const ids = new Set<string>();
      for (const line of a.files[name].trim().split('\n')) {
        for (const match of line.matchAll(/"key":"rootplant\.bundle\.id","value":\{"stringValue":"([0-9a-f]+)"\}/g)) ids.add(match[1]);
      }
      expect([...ids], name).toEqual([a.id]);
      const resources = (a.files[name].match(/"resource":/g) ?? []).length;
      expect((a.files[name].match(/rootplant\.bundle\.id/g) ?? []).length, name).toBe(resources);
    }
    expect(made('--out', 'id-b').id).toBe(a.id);
    expect(made('--window', 'PT11H', '--out', 'id-c').id).not.toBe(a.id);
  }, 60000);

  it('sets the start of the window, from a time or from the clock, and keeps it in the scenario (RP-CLI-016)', () => {
    const anchor = (argv: string[], at?: Date) =>
      JSON.parse(runCli(['scenario', ...argv, '--json'], at ? { ...io, now: () => at } : io).stdout);
    expect(anchor(['--time-anchor', '2026-12-02T09:00:00Z']).scenario.time_anchor).toBe('2026-12-02T09:00:00Z');
    // `now` ends the window, whoever set its length, so nothing in the bundle lies in the future
    const clock = new Date('2026-12-02T09:41:07.523Z');
    expect(anchor(['--time-anchor', 'now'], clock).scenario).toMatchObject({ time_anchor: '2026-12-01T21:41:07Z', size: { window: 'PT12H' } });
    expect(anchor(['--time-anchor', 'now', '--window', 'PT24H'], clock).scenario.time_anchor).toBe('2026-12-01T09:41:07Z');
    expect(anchor(['--time-anchor', 'now', '--set', 'size/window="PT24H"'], clock).scenario.time_anchor).toBe('2026-12-01T09:41:07Z');
    expect(anchor(['--time-anchor', 'now', '--set', 'time_anchor="2026-11-01T06:00:00Z"'], clock).scenario.time_anchor).toBe('2026-11-01T06:00:00Z');
    expect(anchor(['--time-anchor', 'now', '--window', 'soon'], clock).error.code).toBe(anchor(['--window', 'soon']).error.code);
    for (const bad of ['yesterday', '2026-12-02', '2026-12-02T09:00:00+01:00', '2026-13-40T09:00:00Z']) {
      expect(anchor(['--time-anchor', bad]).error.code, bad).toBe('usage');
    }
    expect(anchor(['--time-anchor', 'now']).error.code).toBe('internal');
  });

  it('writes nothing after the clock with --time-anchor now (RP-CLI-016)', () => {
    const clock = new Date('2026-12-02T09:41:07.523Z');
    const out = runCli(['generate', ...small, '--time-anchor', 'now', '--signals', 'traces,logs,metrics', '--out', 'now'], { ...io, now: () => clock });
    const files = extractBundleZip(zipOf(out));
    for (const name of ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json']) {
      const times = [...files[name].matchAll(/"(?:start|end|observed)?[tT]imeUnixNano":"(\d+)"/g)].map((m) => Number(BigInt(m[1]) / 1_000_000n));
      expect(times.length, name).toBeGreaterThan(0);
      expect(times.reduce((a, b) => Math.max(a, b)), name).toBeLessThanOrEqual(clock.getTime());
    }
  }, 60000);

  it('adds the twin and the trace formats when asked, and unpacks beside the zip (RP-CLI-023, RP-CLI-024)', () => {
    const out = run('generate', ...small, '--twin', '--formats', 'zipkin,chrome', '--unpack', '--out', 'u');
    const inZip = Object.keys(extractBundleZip(zipOf(out))).sort();
    expect(inZip).toEqual(expect.arrayContaining(['twin/traces.otlp.json', 'exports/traces.zipkin.json', 'exports/traces.chrome.json', 'exports/twin/traces.zipkin.json']));
    expect(inZip).not.toContain('exports/traces.jaeger.json');
    const folder = out.files.filter((f) => !f.path.endsWith('.zip')).map((f) => f.path.replace(/^u\/rootplant-[^/]+\//, '')).sort();
    expect(folder).toEqual(inZip);
    expect(run('validate', out.files[0].path).exitCode).toBe(0);
  }, 60000);

  it('writes over nothing without --force, and says so before any work (CLI-041)', () => {
    const argv = ['generate', ...small, '--seed', '5', '--out', 'x'];
    expect(run(...argv).exitCode).toBe(0);
    const again = json(...argv);
    expect(again.out).toMatchObject({ exitCode: 2, files: [] });
    expect(again.doc.error.code).toBe('exists');
    expect(run(...argv, '--unpack').exitCode).toBe(2);
    expect(run(...argv, '--force').files).toHaveLength(1);
  }, 60000);

  it('is bad input without --out, with an unknown format or with a scenario that does not hold', () => {
    for (const [code, argv] of [
      ['usage', ['generate']],
      ['usage', ['generate', 'extra', '--out', 'y']],
      ['unknown_value', ['generate', '--formats', 'pdf', '--out', 'y']],
      ['invalid_scenario', ['generate', '--window', 'soon', '--out', 'y']],
      ['flag_without_effect', ['generate', '--path-length', 'max', '--out', 'y']],
    ] as Array<[string, string[]]>) {
      const { out, doc } = json(...argv);
      expect(doc.error.code, argv.join(' ')).toBe(code);
      expect(out).toMatchObject({ exitCode: 2, files: [] });
    }
  });
});

describe('rootplant validate', () => {
  it('passes a bundle the command made, at both levels', () => {
    const made = run('generate', ...small, '--seed', '9', '--out', 'v');
    const { out, doc } = json('validate', made.files[0].path);
    expect(out.exitCode).toBe(0);
    expect(doc).toMatchObject({ ok: true, level: 2, bundles: [{ file: made.files[0].path.slice('v/'.length), valid: true, level_1: 'pass', errors: 0 }] });
    expect(doc.bundles[0].sha256).toBe(sha256Hex(zipOf(made)));
    expect(json('validate', made.files[0].path, '--level', '1').doc.bundles[0]).not.toHaveProperty('level_2');
  }, 60000);

  it('fails a bundle that was changed, with exit 1, and still prints what it found (CLI-033)', () => {
    const nine = Object.keys(disk).find((p) => /^v\/rootplant-credit-wrongful-denial-bureau-feed-9-[0-9a-f]{12}\.zip$/.test(p))!;
    const files = extractBundleZip(disk[nine]);
    delete files['ground-truth.json'];
    disk['v/changed.zip'] = zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
    disk['v/junk.zip'] = strToU8('not a zip');
    const { out, doc } = json('validate', nine, 'v/changed.zip', 'v/junk.zip');
    expect(out.exitCode).toBe(1);
    expect(doc).toMatchObject({ ok: false, error: { code: 'invalid_bundle' } });
    expect(doc.bundles.map((b: { valid: boolean }) => b.valid)).toEqual([true, false, false]);
    expect(doc.bundles[1].findings[0]).toMatchObject({ severity: 'error', rule: expect.stringMatching(/^L[12]-\d+$/) });
    const plain = run('validate', 'v/changed.zip');
    expect(plain.stdout).toContain('NOT VALID');
    expect(plain.stderr).toBe('rootplant: changed.zip does not pass validation.\n');
  });

  it('is bad input without a file, with a file that is not there or with an unknown level', () => {
    expect(json('validate').doc.error.code).toBe('usage');
    expect(json('validate', 'v/none.zip').doc.error.code).toBe('not_found');
    expect(json('validate', 'v/junk.zip', '--level', '3').doc.error.code).toBe('unknown_value');
  });
});

describe('rootplant validate says nothing of the answer key (RP-CLI-041)', () => {
  type Files = Record<string, string>;
  const generate = (out: string, ...flags: string[]): Files => extractBundleZip(zipOf(run('generate', ...small, '--seed', '31', '--out', out, ...flags)));
  let made: Files | null = null;
  const noisy = () => (made ??= generate('k', '--template', 'credit', '--fault', 'stale_cache', '--realism', 'dropped_links=0.3'));
  /** A bundle of these files whose manifest agrees with them, so that only what the files say is left to find. */
  const seal = (name: string, files: Files): string => {
    const manifest = JSON.parse(files['manifest.json']);
    for (const [file, text] of Object.entries(files)) {
      if (file !== 'manifest.json') manifest.files[file] = { ...manifest.files[file], bytes: strToU8(text).length, sha256: sha256Hex(strToU8(text)) };
    }
    const all = { ...files, 'manifest.json': JSON.stringify(manifest) };
    disk[`key/${name}/b.zip`] = zipSync(Object.fromEntries(Object.entries(all).map(([file, text]) => [file, strToU8(text)])));
    return `key/${name}/b.zip`;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const withKey = (name: string, files: Files, edit: (key: any) => void): string => {
    const key = JSON.parse(files['ground-truth.json']);
    edit(key);
    return seal(name, { ...files, 'ground-truth.json': JSON.stringify(key) });
  };
  /** Everything the command gives, but for the hash and size of the archive, which the key is a part of. */
  const said = (path: string, ...flags: string[]) => {
    const { out, doc } = json('validate', path, ...flags);
    const plain = run('validate', path, ...flags);
    for (const b of doc.bundles) {
      delete b.sha256;
      delete b.bytes;
    }
    return { exit: out.exitCode, doc, stdout: plain.stdout, stderr: plain.stderr };
  };
  const everything = (path: string) => JSON.stringify(said(path));

  it('gives the same output whatever a sound key says: its warnings, and how many they are, tell that there is a cause', () => {
    const files = noisy();
    const whole = withKey('whole', files, () => {});
    const shown = said(whole, '--show-key');
    const aboutKey = shown.doc.bundles[0].findings.filter((f: { file: string }) => f.file === 'ground-truth.json');
    expect(aboutKey.length).toBeGreaterThan(5);
    const lost = new Set(aboutKey.map((f: { pointer: string }) => Number(f.pointer.split('/')[2])));
    const quiet = withKey('quiet', files, (key) => (key.symptoms = key.symptoms.filter((_: unknown, i: number) => !lost.has(i))));
    expect(said(quiet, '--show-key').doc.bundles[0].findings.length).toBeLessThan(shown.doc.bundles[0].findings.length);
    expect(said(whole)).toEqual(said(quiet));
    expect(said(whole).exit).toBe(0);
    expect(said(whole).doc.answer_key).toBe('hidden');
    expect(said(whole).stdout).toContain('--show-key');
  }, 60000);

  it('says that a key is broken, and not how: every way to break it gives the same output', () => {
    const files = noisy();
    const broken = {
      'no such cause': (key: any) => (key.root_cause.spanId = 'feedfacefeedface'), // eslint-disable-line @typescript-eslint/no-explicit-any
      'another cause': (key: any) => (key.root_cause.spanId = key.chain.at(-1).spanId), // eslint-disable-line @typescript-eslint/no-explicit-any
      'a gap in the path': (key: any) => (key.chain[0].hop = 7), // eslint-disable-line @typescript-eslint/no-explicit-any
      'a longer path': (key: any) => (key.path_length = key.chain.length + 1), // eslint-disable-line @typescript-eslint/no-explicit-any
      'another value': (key: any) => (key.chain.at(-1).signal = { attributes: { 'credit.decision': 'maybe' } }), // eslint-disable-line @typescript-eslint/no-explicit-any
      'a symptom too many': (key: any) => (key.affected_trace_ids = key.affected_trace_ids.slice(1)), // eslint-disable-line @typescript-eslint/no-explicit-any
      'no such decoy': (key: any) => (key.decoys[0].spanId = 'feedfacefeedface'), // eslint-disable-line @typescript-eslint/no-explicit-any
    };
    const outputs = Object.entries(broken).map(([name, edit]) => {
      const path = withKey(name, files, edit);
      expect(said(path, '--show-key').exit, name).toBe(1);
      return [name, said(path)] as const;
    });
    for (const [name, output] of outputs) expect(output, name).toEqual(outputs[0][1]);
    const [, one] = outputs[0];
    expect(one.exit).toBe(1);
    expect(one.doc.bundles[0]).toMatchObject({ valid: false, level_2: 'fail', errors: 1 });
    expect(one.stdout).toContain('--show-key');
    expect(JSON.stringify(one)).not.toContain('feedface');
  }, 60000);

  it('quotes neither a key that is not JSON, nor the scenario, nor what the key says of the traces', () => {
    const files = noisy();
    const cause = JSON.parse(files['ground-truth.json']).root_cause.spanId as string;
    const noJson = seal('no json', { ...files, 'ground-truth.json': files['ground-truth.json'].replace(`"${cause}"`, `"${cause}`) });
    const noSchema = withKey('no schema', files, (key) => delete key.chain);
    const fault = seal('fault', { ...files, 'scenario.yaml': files['scenario.yaml'].replace(/stale_cache/g, 'stale_cachet') });
    for (const path of [noJson, noSchema, fault]) {
      const output = said(path);
      expect(output.exit, path).toBe(1);
      expect(JSON.stringify(output), path).not.toMatch(new RegExp(`${cause}|stale_cache|chain|root_cause`));
      expect(everything(path)).toContain('--show-key');
      expect(said(path, '--show-key').doc.bundles[0].findings).not.toEqual(output.doc.bundles[0].findings);
    }

    // a span that only the affected traces have is found in the traces, but it is the key that says which those are
    const clean = generate('k2', '--template', 'credit', '--fault', 'stale_cache');
    const affected = new Set(JSON.parse(clean['ground-truth.json']).affected_trace_ids as string[]);
    const marked = clean['traces.otlp.json'].split('\n').map((line) => ([...affected].some((id) => line.includes(`"traceId":"${id}"`)) ? line.replace('kyc_agent invoke_agent', 'bureau_agent invoke_agent') : line)).join('\n');
    const shape = seal('shape', { ...clean, 'traces.otlp.json': marked });
    expect(JSON.stringify(said(shape))).not.toMatch(/affected/);
  }, 60000);

  it('does not point at the cause of an annotated bundle, and shows everything with --show-key', () => {
    const files = generate('k3', '--template', 'credit', '--fault', 'stale_cache', '--annotation', 'annotated');
    const edited = files['traces.otlp.json'].replace('"rootplant.causal.hop_index","value":{"intValue":"0"}', '"rootplant.causal.hop_index","value":{"intValue":"5"}');
    expect(edited).not.toBe(files['traces.otlp.json']);
    const path = seal('annotated', { ...files, 'traces.otlp.json': edited });
    expect(JSON.stringify(said(path, '--show-key'))).toContain('Root-cause span');
    expect(JSON.stringify(said(path))).not.toMatch(/root.cause|hop_index|resourceSpans/i);
    expect(said(path).exit).toBe(1);
  }, 60000);

  it('still says in full what is wrong with the telemetry', () => {
    const files = noisy();
    const path = seal('telemetry', { ...files, 'traces.otlp.json': files['traces.otlp.json'].replace(/"traceId":"[0-9a-f]{32}"/, '"traceId":"xyz"') });
    const { doc } = said(path);
    expect(doc.bundles[0].findings.some((f: { file: string; rule: string }) => f.file === 'traces.otlp.json' && f.rule.startsWith('L1-'))).toBe(true);
    expect(doc.bundles[0].findings.some((f: { message: string }) => f.message.includes('zero sync Span.Links'))).toBe(true);
  }, 60000);
});

describe('bin/rootplant.mjs generate', () => {
  it('writes a bundle that carries the version of the checkout, the same bytes each time (RP-CLI-008, CLI-043)', () => {
    const folder = mkdtempSync(join(tmpdir(), 'rootplant-cli-'));
    try {
      const script = "import('./scripts/version.mjs').then((m) => console.log(m.gitVersion()))";
      const version = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).trim();
      const make = (out: string) => spawnSync(process.execPath, ['bin/rootplant.mjs', 'generate', ...small, '--out', join(folder, out), '--unpack', '--json'], { encoding: 'utf8' });
      const first = make('one');
      expect(first.status).toBe(0);
      const doc = JSON.parse(first.stdout);
      expect(doc.version).toBe(version);
      const name = doc.bundle.file as string;
      expect(readdirSync(join(folder, 'one')).sort()).toEqual([name.replace(/\.zip$/, ''), name]);
      const zip = readFileSync(join(folder, 'one', name));
      expect(sha256Hex(new Uint8Array(zip))).toBe(doc.bundle.sha256);
      const manifest = JSON.parse(readFileSync(join(folder, 'one', name.replace(/\.zip$/, ''), 'manifest.json'), 'utf8'));
      expect(manifest).toMatchObject({ rootplant_version: version, generator_version: version });
      expect(manifest.rootplant_version).not.toBe('unversioned');
      expect(first.stderr).toMatch(/wrote \d+ files in /);
      make('two');
      expect(readFileSync(join(folder, 'two', name)).equals(zip)).toBe(true);
      const again = make('one');
      expect(again.status).toBe(2);
      expect(JSON.parse(again.stdout).error.code).toBe('exists');
      expect(spawnSync(process.execPath, ['bin/rootplant.mjs', 'validate', join(folder, 'one', name)], { encoding: 'utf8' }).status).toBe(0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 120000);
});
