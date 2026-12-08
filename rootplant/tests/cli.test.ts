// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { CliError } from '../src/cli/args.ts';
import { LIST_KINDS, listRows } from '../src/cli/list.ts';
import { VERB_NAMES, runCli, type CliIo } from '../src/cli/main.ts';
import { parseScenarioYaml, serializeScenarioYaml, validateScenario } from '../src/core/scenario.ts';
import { BUILTIN_PATCHES, INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type { FaultType, Scenario, TemplateId } from '../src/core/types.ts';

const files: Record<string, string> = {
  'broken.yaml': 'name: [',
  'wrong.yaml': serializeScenarioYaml({ ...createDefaultScenario('credit'), size: { agents: 8, traces: -5, window: 'PT12H' } }),
  'there.yaml': 'x',
  'in.yaml': serializeScenarioYaml(BUILTIN_PATCHES[1].scenario),
};
const bytes: Record<string, Uint8Array> = {};
const io: CliIo = {
  version: 'test',
  exists: (path) => path in files,
  listFolder: () => null,
  readFile: (path) => {
    if (!(path in files)) throw new CliError('not_found', `${path} does not exist.`);
    return files[path];
  },
  readBytes: (path) => {
    if (!(path in bytes)) throw new CliError('not_found', `${path} does not exist.`);
    return bytes[path];
  },
};
const run = (...argv: string[]) => runCli(argv, io);
const json = (...argv: string[]) => {
  const out = run(...argv, '--json');
  return { out, doc: JSON.parse(out.stdout) };
};
const scenarioOf = (...argv: string[]): Scenario => json('scenario', ...argv).doc.scenario;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const templates = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];

describe('rootplant list', () => {
  it('lists every fault type of every installed template, and nothing else (RP-CLI-020)', () => {
    const rows = json('list', 'faults').doc.rows as Array<{ template: string; fault: string }>;
    const listed = rows.map((r) => `${r.template}/${r.fault}`).sort();
    const declared = templates.flatMap((id) => Object.keys(INSTALLED_TEMPLATES[id]!.faults).map((f) => `${id}/${f}`)).sort();
    expect(listed).toEqual(declared);
  });

  it('gives each fault the origin and the outcome its template declares', () => {
    for (const row of listRows('faults') as Array<{ template: TemplateId; fault: FaultType; origin: string; target_outcome: string; hops: number }>) {
      const template = INSTALLED_TEMPLATES[row.template]!;
      expect(row.origin).toBe(template.faults[row.fault].root.origin);
      expect(row.target_outcome).toBe(template.symptom.target_outcome);
      expect(row.hops).toBe(template.faults[row.fault].chain.length);
    }
  });

  it('narrows by template, and refuses to where a template means nothing', () => {
    expect(new Set(listRows('faults', 'logistics').map((r) => r.template))).toEqual(new Set(['logistics']));
    expect(run('list', 'signals', '--template', 'credit').exitCode).toBe(2);
  });

  it('lists every preset and every decoy', () => {
    expect((json('list', 'presets').doc.rows as unknown[]).length).toBe(BUILTIN_PATCHES.length);
    const decoys = templates.reduce((n, id) => n + INSTALLED_TEMPLATES[id]!.decoys.length, 0);
    expect(listRows('decoys').length).toBe(decoys);
  });

  it('prints a plain table with no line over 100 characters for every kind (RP-CLI-022)', () => {
    for (const kind of Object.keys(LIST_KINDS)) {
      const out = run('list', kind);
      expect(out.exitCode).toBe(0);
      const lines = out.stdout.trimEnd().split('\n');
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(100);
    }
  });
});

describe('rootplant scenario', () => {
  it('gives the default scenario of a template when no other flag is given (RP-CLI-010)', () => {
    for (const id of templates) expect(scenarioOf('--template', id)).toEqual(plain(createDefaultScenario(id)));
    expect(scenarioOf()).toEqual(plain(createDefaultScenario('credit')));
  });

  it('gives a built-in scenario unchanged', () => {
    for (const preset of BUILTIN_PATCHES) expect(scenarioOf('--preset', preset.id)).toEqual(plain(preset.scenario));
  });

  it('makes a valid scenario for every fault type of every template, with the origin of the fault', () => {
    for (const row of listRows('faults') as Array<{ template: string; fault: string; origin: string }>) {
      const scenario = scenarioOf('--template', row.template, '--fault', row.fault);
      expect(scenario.fault).toMatchObject({ type: row.fault, origin: row.origin });
      expect(validateScenario(scenario).filter((f) => f.severity === 'error')).toEqual([]);
    }
  });

  it('sets one field per flag', () => {
    const s = scenarioOf(
      ...['--template', 'logistics', '--fault', 'stale_cache', '--seed', '31', '--traces', '800', '--window', 'PT8H', '--at', 'PT3H'],
      ...['--signals', 'traces', '--annotation', 'annotated', '--decoys', 'eta_model_canary', '--benign-errors', '0.1'],
      ...['--realism', 'retries=0.2,dropped_links=0.1', '--ordinance-profile', 'off', '--name', 'my-set'],
    );
    expect(s).toMatchObject({
      seed: 31,
      name: 'my-set',
      size: { traces: 800, window: 'PT8H' },
      fault: { type: 'stale_cache', at: 'PT3H' },
      signals: ['traces'],
      annotation_mode: 'annotated',
      noise: { benign_errors: 0.1, decoys: 1, decoy_ids: ['eta_model_canary'] },
      realism: { retries: 0.2, dropped_links: 0.1 },
      ordinance_profile: false,
    });
    expect(scenarioOf('--decoys', 'none').noise).toEqual({ benign_errors: 0.03, decoys: 0 });
  });

  it('sets any other field with --set, with or without the first slash', () => {
    expect(scenarioOf('--set', '/max_depth=4').max_depth).toBe(4);
    expect(scenarioOf('--set', 'generation=legacy', '--set', 'max_depth=4')).toMatchObject({ generation: 'legacy', max_depth: 4 });
  });

  it('refuses a flag that sets nothing, and takes it in a legacy generation (RP-CLI-013)', () => {
    const { out, doc } = json('scenario', '--blast-radius', '0.4');
    expect(out.exitCode).toBe(2);
    expect(doc.error.code).toBe('flag_without_effect');
    expect(scenarioOf('--blast-radius', '0.4', '--path-length', 'max', '--set', 'generation=legacy').fault.blast_radius).toBe(0.4);
  });

  it('reads a scenario file and writes one that reads back the same', () => {
    const out = run('scenario', '--scenario', 'in.yaml', '--out', 'out/x.yaml');
    expect(out).toMatchObject({ exitCode: 0, stdout: 'out/x.yaml\n' });
    expect(out.files).toHaveLength(1);
    expect(out.files[0].path).toBe('out/x.yaml');
    expect(parseScenarioYaml(out.files[0].content as string).scenario).toEqual(plain(BUILTIN_PATCHES[1].scenario));
  });

  it('prints the same text for the same flags', () => {
    expect(run('scenario', '--fault', 'hot_swap').stdout).toBe(run('scenario', '--fault', 'hot_swap').stdout);
  });
});

describe('rootplant: bad input is exit 2, with a stable code, and writes nothing', () => {
  const cases: Array<[string, string[]]> = [
    ['usage', []],
    ['usage', ['frobnicate']],
    // a name that every object has is no command
    ['usage', ['constructor']],
    ['usage', ['toString', '--help']],
    ['usage', ['__proto__']],
    ['usage', ['list']],
    ['usage', ['list', 'faults', '--bogus']],
    ['usage', ['scenario', '--seed']],
    ['usage', ['scenario', '--seed', '1', '--seed', '2']],
    ['usage', ['scenario', '--seed', '1.5']],
    ['usage', ['scenario', '--template', 'credit', '--preset', 'credit-stale-sanctions-cache']],
    ['usage', ['scenario', 'extra']],
    ['unknown_value', ['list', 'nothing']],
    ['unknown_value', ['list', 'faults', '--template', 'energy']],
    ['unknown_value', ['scenario', '--template', 'nope']],
    ['unknown_value', ['scenario', '--fault', 'nope']],
    ['unknown_value', ['scenario', '--preset', 'nope']],
    ['unknown_value', ['scenario', '--decoys', 'nope']],
    ['unknown_value', ['scenario', '--signals', 'traces,smells']],
    ['unknown_value', ['schema', 'nope']],
    ['invalid_scenario', ['scenario', '--window', 'soon']],
    ['invalid_scenario', ['scenario', '--scenario', 'broken.yaml']],
    ['invalid_scenario', ['scenario', '--scenario', 'wrong.yaml']],
    ['invalid_scenario', ['scenario', '--name', 'Not A Slug']],
    ['not_found', ['scenario', '--scenario', 'missing.yaml']],
    ['exists', ['scenario', '--out', 'there.yaml']],
  ];
  for (const [code, argv] of cases) {
    it(`${code}: rootplant ${argv.join(' ')}`, () => {
      const { out, doc } = json(...argv);
      expect(doc).toMatchObject({ tool: 'rootplant', version: 'test', ok: false, error: { code } });
      expect(out.exitCode).toBe(2);
      expect(out.files).toEqual([]);
      expect(out.stderr).toMatch(/^rootplant: .+\n$/);
      // without --json, standard output stays empty: the message is on standard error only (CLI-020)
      expect(run(...argv).stdout).toBe('');
    });
  }

  it('names the rule and the place of an invalid scenario (RP-CLI-011)', () => {
    const { doc } = json('scenario', '--scenario', 'wrong.yaml');
    expect(doc.error.rule).toMatch(/^RP-SCN-\d+$/);
    expect(doc.error.pointer).toContain('/size');
    expect(doc.error.findings.length).toBeGreaterThan(0);
  });

  it('lets --force write over a file', () => {
    expect(run('scenario', '--out', 'there.yaml', '--force').files).toHaveLength(1);
  });

  it('lists the known values, or the command that lists them when they are many (RP-CLI-012)', () => {
    expect(run('scenario', '--template', 'nope').stderr).toContain('credit, logistics, healthcare');
    expect(run('scenario', '--fault', 'nope').stderr).toContain('rootplant list faults --template credit');
  });
});

describe('rootplant: help, version, schema', () => {
  it('prints the version alone, and help for the tool and for every verb (CLI-014, CLI-015)', () => {
    expect(run('--version')).toMatchObject({ exitCode: 0, stdout: 'test\n' });
    const top = run('--help');
    expect(top.exitCode).toBe(0);
    for (const verb of VERB_NAMES) {
      expect(top.stdout).toContain(`  ${verb}`);
      const help = run(verb, '-h');
      expect(help.exitCode).toBe(0);
      expect(help.stdout).toContain(`Usage: rootplant ${verb}`);
      expect(help.stdout).toContain('Example:');
    }
  });

  it('prints each published schema', () => {
    for (const name of ['scenario', 'ground-truth', 'template', 'taxonomy']) {
      expect(JSON.parse(run('schema', name).stdout).$id).toContain(`/${name}.schema.json`);
    }
  });

  it('prints one JSON document with --json, in the same bytes each time (CLI-021, CLI-023)', () => {
    const a = run('list', 'faults', '--json').stdout;
    expect(a).toBe(run('list', 'faults', '--json').stdout);
    expect(JSON.parse(a)).toMatchObject({ tool: 'rootplant', version: 'test', command: 'list', ok: true, kind: 'faults' });
    expect(a.endsWith('}\n')).toBe(true);
  });
});

describe('bin/rootplant.mjs', () => {
  const bin = (...argv: string[]) => spawnSync(process.execPath, ['bin/rootplant.mjs', ...argv], { encoding: 'utf8' });

  it('prints the version from Git', () => {
    const script = "import('./scripts/version.mjs').then((m) => console.log(m.gitVersion()))";
    const version = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    expect(bin('--version')).toMatchObject({ status: 0, stdout: version, stderr: '' });
  }, 30000);

  it('runs a command, and exits 2 with one line on standard error for bad input', () => {
    const ok = bin('list', 'templates', '--json');
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout).rows.map((r: { id: string }) => r.id)).toEqual(templates);
    const bad = bin('scenario', '--scenario', 'tests/no-such-file.yaml');
    expect(bad).toMatchObject({ status: 2, stdout: '', stderr: 'rootplant: tests/no-such-file.yaml does not exist.\n' });
  }, 30000);
});
