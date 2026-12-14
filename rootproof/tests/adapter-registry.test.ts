// adapters/registry.json: what an interface lists and lets the user turn on or off. Checks that it is valid, that every entry
// runs a program that exists, that it holds every Python method and nothing more, and that the baseline's settings match.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { ALPHA_FDR, MIN_FLOWS } from '../src/core/baseline';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path: string): unknown => JSON.parse(readFileSync(join(root, path), 'utf8'));

interface Entry {
  id: string;
  kind: string;
  command: string[];
  prior_mode: string;
  settings: Record<string, unknown>;
  default_enabled: boolean;
  locked?: boolean;
  sends_off_computer: false | string;
}
const registry = read('adapters/registry.json') as { adapters: Entry[] };

describe('the adapter registry', () => {
  it('is valid against its schema', () => {
    const validate = new Ajv2020({ allErrors: true, strict: true }).compile(read('adapters/registry.schema.json') as object);
    expect(validate(registry), JSON.stringify(validate.errors)).toBe(true);
  });

  it('has unique ids, and every entry runs a program that exists', () => {
    const ids = registry.adapters.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of registry.adapters) {
      const program = a.command.find((part) => /\.(mjs|py)$/.test(part));
      expect(program, a.id).toBeDefined();
      expect(existsSync(join(root, program!)), `${a.id}: ${program}`).toBe(true);
      expect(a.command, a.id).toContain('{blind}');
      expect(a.command, a.id).toContain('{answers}');
    }
  });

  it('holds every method of run_adapter.py and nothing more', () => {
    const source = readFileSync(join(root, 'adapters/python/run_adapter.py'), 'utf8');
    const block = source.slice(source.indexOf('REGISTRY'));
    const inPython = [...block.matchAll(/^ {4}"([a-z0-9-]+)": \{"library"/gm)].map((m) => m[1]).sort();
    const listed = registry.adapters.filter((a) => a.kind === 'library').map((a) => a.id).sort();
    expect(inPython.length).toBeGreaterThan(0);
    expect(listed).toEqual(inPython);
  });

  it('keeps the baseline on, with the settings its answers write', () => {
    const baseline = registry.adapters.find((a) => a.kind === 'builtin');
    expect(baseline?.locked).toBe(true);
    expect(baseline?.default_enabled).toBe(true);
    expect(baseline?.settings).toEqual({ method: 'spearman_abs_max', min_flow_traces: MIN_FLOWS, alpha_fdr: ALPHA_FDR, prior_mode: 'otel_dag', tabular_version: '0.2' });
    expect(registry.adapters.filter((a) => a.locked)).toHaveLength(1);
  });

  it('turns nothing on that sends a case off the computer', () => {
    for (const a of registry.adapters.filter((x) => x.sends_off_computer !== false)) expect(a.default_enabled, a.id).toBe(false);
  });
});
