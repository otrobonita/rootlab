// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { CliError } from '../src/cli/args.ts';
import validateIndexSchema from '../src/cli/generated/bundle-index-schema.validate.js';
import { runCli, type CliIo } from '../src/cli/main.ts';
import { NEGATIVE_ARMS, type BundleIndex } from '../src/cli/suite.ts';
import { extractBundleZip } from '../src/core/bundle.ts';
import { sha256Hex } from '../src/core/hash.ts';
import { INSTALLED_TEMPLATES } from '../src/core/templates.ts';
import type { TemplateId } from '../src/core/types.ts';

/** A pretend disk: a command's files land here as the launcher would write them. */
function world(version = 'test') {
  const disk: Record<string, Uint8Array> = {};
  const progress: string[] = [];
  const order: string[] = [];
  const inside = (path: string) => Object.keys(disk).filter((p) => p.startsWith(`${path}/`));
  const io: CliIo = {
    version,
    exists: (path) => path in disk || inside(path).length > 0,
    listFolder: (path) => (inside(path).length ? [...new Set(inside(path).map((p) => p.slice(path.length + 1).split('/')[0]))] : null),
    readFile: (path) => {
      if (!(path in disk)) throw new CliError('not_found', `${path} does not exist.`);
      return strFromU8(disk[path]);
    },
    readBytes: (path) => {
      if (!(path in disk)) throw new CliError('not_found', `${path} does not exist.`);
      return disk[path];
    },
    write: (file) => {
      order.push(file.path);
      disk[file.path] = typeof file.content === 'string' ? strToU8(file.content) : file.content;
    },
    remove: (path) => {
      order.push(`removed ${path}`);
      delete disk[path];
    },
    progress: (line) => progress.push(line),
  };
  const run = (...argv: string[]) => runCli(argv, io);
  const json = (...argv: string[]) => {
    const out = run(...argv, '--json');
    return { out, doc: JSON.parse(out.stdout) };
  };
  const index = (folder: string): BundleIndex => JSON.parse(strFromU8(disk[`${folder}/index.json`]));
  return { disk, progress, order, run, json, index, io };
}

const templates = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const matrix = ['--templates', 'credit,logistics', '--faults', 'stale_cache,tool_timeout', '--seeds', '31,32', '--sizes', '100', '--signals', 'traces'];

describe('rootplant suite', () => {
  const w = world();
  const made = w.json('suite', ...matrix, '--negatives', 'inert,shuffled', '--out', 'set');

  it('makes every combination and both negative controls, and an index that holds to its schema (RP-CLI-030, RP-CLI-034)', () => {
    expect(made.out).toMatchObject({ exitCode: 0, files: [] });
    const index = w.index('set');
    expect(validateIndexSchema(index), JSON.stringify(validateIndexSchema.errors)).toBe(true);
    expect(made.doc.index).toEqual(index);
    expect(index).toMatchObject({ index_version: '1.0', tool: 'rootplant', version: 'test', skipped: [] });
    // 2 templates x 2 faults x 2 seeds x 1 size, and 2 templates x 2 arms x 2 seeds x 1 size
    expect(index.bundles).toHaveLength(16);
    expect(index.bundles.filter((b) => b.negative).length).toBe(8);
    expect(index.bundles.map((b) => b.file)).toEqual([...index.bundles.map((b) => b.file)].sort());
    expect(index.bundles.map((b) => b.file)).toContainEqual(expect.stringMatching(/^rootplant-logistics-tool_timeout-100-32-[0-9a-f]{12}\.zip$/));
    expect(index.bundles.map((b) => b.file)).toContainEqual(expect.stringMatching(/^rootplant-credit-negative-shuffled-100-31-[0-9a-f]{12}\.zip$/));
    expect(index.args).toEqual([...matrix, '--negatives', 'inert,shuffled']);
  });

  it('writes each bundle as it is made and the index last, with a line of progress each (RP-CLI-037)', () => {
    expect(w.order).toHaveLength(17);
    expect(w.order[w.order.length - 1]).toBe('set/index.json');
    expect(w.progress).toHaveLength(16);
    expect(w.progress[0]).toMatch(/^1\/16 rootplant-.+\.zip$/);
  });

  it('describes each bundle by its own manifest and answer key (RP-CLI-031)', () => {
    for (const entry of w.index('set').bundles) {
      const zip = w.disk[`set/${entry.file}`];
      const files = extractBundleZip(zip);
      const manifest = JSON.parse(files['manifest.json']);
      const truth = JSON.parse(files['ground-truth.json']);
      expect(entry).toMatchObject({
        sha256: sha256Hex(zip),
        bytes: zip.length,
        template: manifest.template,
        seed: manifest.seed,
        traces: 100,
        flow_traces: manifest.counts.flow_traces,
        spans: manifest.counts.total_spans,
        affected_traces: truth.affected_trace_ids.length,
        target_outcome: truth.target_outcome,
      });
      expect(manifest.rootplant_version).toBe('test');
      expect(Object.keys(files)).not.toContain('logs.otlp.json');
    }
  });

  it('makes negative controls that the answer key calls inert, in every template (RP-CLI-032)', () => {
    const all = world();
    all.run('suite', '--templates', templates.join(','), '--faults', 'none', '--seeds', '5', '--sizes', '100', '--negatives', NEGATIVE_ARMS.join(','), '--out', 'neg');
    const index = all.index('neg');
    expect(index.skipped).toEqual([]);
    expect(index.bundles).toHaveLength(templates.length * NEGATIVE_ARMS.length);
    for (const entry of index.bundles) {
      expect(entry).toMatchObject({ fault: null, inert: true, affected_traces: 0 });
      const truth = JSON.parse(extractBundleZip(all.disk[`neg/${entry.file}`])['ground-truth.json']);
      expect(truth).toMatchObject({ root_cause: null, inert: true });
    }
    for (const entry of w.index('set').bundles.filter((b) => !b.negative)) expect(entry.inert).toBe(false);
  }, 60000);

  it('gives the same folder for the same command, byte for byte (RP-CLI-038)', () => {
    const again = world();
    again.run('suite', ...matrix, '--negatives', 'inert,shuffled', '--out', 'elsewhere', '--quiet');
    expect(Object.keys(again.disk).map((p) => p.replace('elsewhere/', 'set/')).sort()).toEqual(Object.keys(w.disk).sort());
    for (const path of Object.keys(w.disk)) expect(sha256Hex(again.disk[path.replace('set/', 'elsewhere/')]), path).toBe(sha256Hex(w.disk[path]));
  }, 60000);

  it('plans without making anything (RP-CLI-036)', () => {
    const p = world();
    const { out, doc } = p.json('suite', ...matrix, '--plan');
    expect(out.exitCode).toBe(0);
    expect(Object.keys(p.disk)).toEqual([]);
    expect(doc.plan.bundles.map((b: { file: string }) => b.file)).toEqual(w.index('set').bundles.filter((b) => !b.negative).map((b) => b.file));
    expect(p.run('suite', ...matrix, '--plan').stdout).toContain('8 bundles would be made, 0 skipped. Nothing was written.');
  });

  it('gives names that tell nothing when asked, in an order a seed decides (RP-CLI-033)', () => {
    const o = world();
    o.run('suite', ...matrix, '--names', 'opaque', '--names-seed', '9', '--out', 'blind');
    const index = o.index('blind');
    expect(index.bundles.map((b) => b.file)).toEqual(index.bundles.map((_, i) => expect.stringMatching(new RegExp(`^rootplant-b000${i + 1}-\\d+-[0-9a-f]{12}\\.zip$`))));
    for (const b of index.bundles) expect(b.file).not.toMatch(/stale|timeout|credit|logistics/);
    // the order is not the order of the faults, and another seed gives another order
    const faults = (i: BundleIndex) => i.bundles.map((b) => `${b.template}/${b.fault}/${b.seed}`);
    const other = world();
    other.run('suite', ...matrix, '--names', 'opaque', '--names-seed', '10', '--out', 'blind');
    expect(faults(index)).not.toEqual(faults(other.index('blind')));
    expect([...faults(index)].sort()).toEqual([...faults(other.index('blind'))].sort());
  }, 60000);

  it('skips what cannot be made, says why, and fails only with --strict (RP-CLI-035)', () => {
    const s = world();
    // more traces than a scenario may have: the limit is the scenario schema's, not the command's
    const argv = ['suite', '--templates', 'credit', '--faults', 'stale_cache', '--seeds', '1', '--sizes', '100,6000', '--out'];
    const loose = s.json(...argv, 'loose');
    expect(loose.out.exitCode).toBe(0);
    expect(s.index('loose').bundles).toHaveLength(1);
    expect(s.index('loose').skipped).toEqual([expect.objectContaining({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 6000, reason: expect.stringMatching(/RP-SCN-\d+/) })]);
    const strict = s.json(...argv, 'strict', '--strict');
    expect(strict.out.exitCode).toBe(1);
    expect(strict.doc).toMatchObject({ ok: false, error: { code: 'skipped' } });
    expect(s.index('strict').bundles).toHaveLength(1);
  });

  it('stops before any work on a mistake in the command line, and writes nothing', () => {
    const e = world();
    for (const [code, argv] of [
      ['usage', ['suite', '--faults', 'all', '--seeds', '1', '--sizes', '100', '--out', 'x']],
      ['usage', ['suite', '--templates', 'credit', '--faults', 'all', '--seeds', '1', '--sizes', '100']],
      ['usage', ['suite', '--templates', 'credit', '--faults', 'all', '--seeds', '1,1', '--sizes', '100', '--out', 'x']],
      ['usage', ['suite', '--templates', 'credit', '--faults', 'none', '--seeds', '1', '--sizes', '100', '--out', 'x']],
      ['usage', ['suite', '--templates', 'credit', '--faults', 'all', '--seeds', '1', '--sizes', '100', '--out', 'x', '--seed', '4']],
      ['usage', ['suite', '--templates', 'credit', '--faults', 'all', '--seeds', '1', '--sizes', '100', '--out', 'x', '--negative-seeds', '4']],
      ['unknown_value', ['suite', '--templates', 'credit,nope', '--faults', 'all', '--seeds', '1', '--sizes', '100', '--out', 'x']],
      ['unknown_value', ['suite', '--templates', 'credit', '--faults', 'stale_cache,nope', '--seeds', '1', '--sizes', '100', '--out', 'x']],
      ['unknown_value', ['suite', '--templates', 'credit', '--faults', 'all', '--seeds', '1', '--sizes', '100', '--negatives', 'nope', '--out', 'x']],
      ['unknown_value', ['suite', '--templates', 'credit', '--faults', 'all', '--seeds', '1', '--sizes', '100', '--names', 'secret', '--out', 'x']],
      ['flag_without_effect', ['suite', '--templates', 'credit', '--faults', 'stale_cache', '--seeds', '1', '--sizes', '100', '--path-length', 'max', '--out', 'x']],
    ] as Array<[string, string[]]>) {
      const { out, doc } = e.json(...argv);
      expect(doc.error?.code, argv.join(' ')).toBe(code);
      expect(out.exitCode).toBe(2);
    }
    expect(Object.keys(e.disk)).toEqual([]);
  });

  it('writes into no folder that holds something, unless --force is given (CLI-041)', () => {
    const { out, doc } = w.json('suite', ...matrix, '--out', 'set');
    expect(out.exitCode).toBe(2);
    expect(doc.error.code).toBe('exists');
    expect(w.run('suite', ...matrix, '--out', 'set', '--force').exitCode).toBe(0);
  }, 60000);

  it('removes the index of the run before with --force, before the first bundle, so a stopped run leaves none (RP-CLI-037)', () => {
    const e = world();
    const small = ['--templates', 'credit', '--faults', 'stale_cache', '--seeds', '31,32', '--sizes', '100'];
    expect(e.run('suite', ...small, '--out', 'set').exitCode).toBe(0);
    expect(e.io.exists('set/index.json')).toBe(true);
    // the second run is stopped while it writes its second bundle
    const write = e.io.write!;
    const from = e.order.length;
    let bundles = 0;
    e.io.write = (file) => {
      if (file.path.endsWith('.zip') && ++bundles === 2) throw new Error('stopped');
      write(file);
    };
    const stopped = e.run('suite', ...small, '--out', 'set', '--force');
    expect(stopped.exitCode).toBe(1);
    expect(e.order.slice(from)).toEqual(['removed set/index.json', expect.stringMatching(/^set\/rootplant-credit-stale_cache-100-31-[0-9a-f]{12}\.zip$/)]);
    expect(e.io.exists('set/index.json')).toBe(false);
    expect(e.run('validate', 'set').exitCode).not.toBe(0);
    // a mistake in the command line is found before anything is removed
    e.io.write = write;
    expect(e.run('suite', ...small, '--out', 'set', '--force').exitCode).toBe(0);
    expect(e.run('suite', ...small, '--out', 'set', '--force', '--faults', 'nope').exitCode).toBe(2);
    expect(e.run('suite', ...small, '--out', 'set', '--force', '--plan').exitCode).toBe(0);
    expect(e.io.exists('set/index.json')).toBe(true);
  }, 60000);
});

describe('rootplant validate <folder>', () => {
  const w = world();
  w.run('suite', '--templates', 'credit', '--faults', 'stale_cache,hot_swap', '--seeds', '3', '--sizes', '100', '--out', 'f');
  const names = w.index('f').bundles.map((b) => b.file);

  it('passes a folder that suite made', () => {
    const { out, doc } = w.json('validate', 'f');
    expect(out.exitCode).toBe(0);
    expect(doc).toMatchObject({ ok: true, index: { agrees: true, problems: [], bundles: 2, version: 'test' } });
    expect(doc.bundles.map((b: { file: string }) => b.file)).toEqual(names);
    expect(w.run('validate', 'f').stdout).toContain('index.json  agrees with the 2 bundles in the folder');
  });

  it('fails a folder whose bundles are not the ones the index names', () => {
    const changed = world();
    Object.assign(changed.disk, w.disk);
    changed.disk[`f/${names[0]}`] = w.disk[`f/${names[1]}`];
    changed.disk['f/rootplant-extra-1.zip'] = w.disk[`f/${names[1]}`];
    delete changed.disk[`f/${names[1]}`];
    const { out, doc } = changed.json('validate', 'f');
    expect(out.exitCode).toBe(1);
    expect(doc.error.code).toBe('invalid_bundle');
    expect(doc.index.agrees).toBe(false);
    expect(doc.index.problems.map((p: { file: string; problem: string }) => `${p.file}: ${p.problem}`).sort()).toEqual(
      [`${names[0]}: The bundle is not the bytes the index says.`, `${names[1]}: The index names this bundle and it is not in the folder.`, 'rootplant-extra-1.zip: The bundle is in the folder and not in the index.'].sort(),
    );
  });

  it('fails a folder without an index, with an index of a version it does not know, or with one that breaks the schema (CLI-053)', () => {
    const problem = (text: string | null) => {
      const x = world();
      Object.assign(x.disk, w.disk);
      if (text === null) delete x.disk['f/index.json'];
      else x.disk['f/index.json'] = strToU8(text);
      const { out, doc } = x.json('validate', 'f');
      expect(out.exitCode).toBe(1);
      return doc.index.problems[0].problem as string;
    };
    const index = w.index('f');
    expect(problem(null)).toContain('no index.json');
    expect(problem('{')).toContain('not JSON');
    expect(problem(JSON.stringify({ ...index, index_version: '2.0' }))).toContain('index_version 2.0');
    expect(problem(JSON.stringify({ ...index, bundles: [{ file: names[0] }] }))).toContain('required');
    // a key it does not know is ignored
    const x = world();
    Object.assign(x.disk, w.disk);
    x.disk['f/index.json'] = strToU8(JSON.stringify({ ...index, index_version: '1.7', later: true }));
    expect(x.run('validate', 'f').exitCode).toBe(0);
  });
});

describe('bin/rootplant.mjs suite', () => {
  it('writes a folder that validates, and nothing but the bundles and the index', () => {
    const folder = mkdtempSync(join(tmpdir(), 'rootplant-suite-'));
    try {
      const out = join(folder, 'set');
      const made = spawnSync(process.execPath, ['bin/rootplant.mjs', 'suite', '--templates', 'healthcare', '--faults', 'stale_cache', '--seeds', '8', '--sizes', '100', '--negatives', 'inert', '--out', out], { encoding: 'utf8' });
      expect(made.status).toBe(0);
      expect(made.stderr).toMatch(/^1\/2 rootplant-healthcare-negative-inert-100-8-[0-9a-f]{12}\.zip \d+\.\d s$/m);
      expect(readdirSync(out).sort()).toEqual(['index.json', expect.stringMatching(/^rootplant-healthcare-negative-inert-100-8-[0-9a-f]{12}\.zip$/), expect.stringMatching(/^rootplant-healthcare-stale_cache-100-8-[0-9a-f]{12}\.zip$/)]);
      const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
      expect(index.version).not.toBe('unversioned');
      expect(spawnSync(process.execPath, ['bin/rootplant.mjs', 'validate', out], { encoding: 'utf8' }).status).toBe(0);
      expect(spawnSync(process.execPath, ['bin/rootplant.mjs', 'suite', '--templates', 'healthcare', '--faults', 'none', '--seeds', '8', '--sizes', '100', '--negatives', 'inert', '--out', out], { encoding: 'utf8' }).status).toBe(2);
      // with --force the old index is removed from the disk and a new one written
      expect(spawnSync(process.execPath, ['bin/rootplant.mjs', 'suite', '--templates', 'healthcare', '--faults', 'none', '--seeds', '8', '--sizes', '100', '--negatives', 'inert', '--out', out, '--force'], { encoding: 'utf8' }).status).toBe(0);
      expect(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')).bundles).toHaveLength(1);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 120000);
});
