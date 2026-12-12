// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CliError } from '../src/cli/args.ts';
import { runCli, type CliIo } from '../src/cli/main.ts';
import { REMOVED_PROFILE_FIELD, parseScenarioYaml, serializeScenarioYaml } from '../src/core/scenario.ts';
import { createDefaultScenario } from '../src/core/templates.ts';

// v1.1.0 wrote the vendor profile's field into every scenario. Format 0.3 removed it: a saved scenario that says false still
// loads, with a warning, and one that asks for the profile is refused (RP-SCN-061).
const current = serializeScenarioYaml(createDefaultScenario('credit', 31));
const withField = (value: boolean) => `${current}${REMOVED_PROFILE_FIELD}: ${value}\n`;

describe('a scenario saved with the removed vendor profile field (RP-SCN-061)', () => {
  it('false is removed before validation, with a warning', () => {
    const { scenario, findings } = parseScenarioYaml(withField(false));
    expect(scenario).not.toBeNull();
    expect(scenario).not.toHaveProperty(REMOVED_PROFILE_FIELD);
    expect(scenario).toEqual(parseScenarioYaml(current).scenario);
    const rule = findings.filter((f) => f.ruleId === 'RP-SCN-061');
    expect(rule).toHaveLength(1);
    expect(rule[0]).toMatchObject({ severity: 'warning', location: { pointer: `/${REMOVED_PROFILE_FIELD}` } });
    expect(rule[0].message).toMatch(/removed in format 0\.3 and is ignored/);
    expect(findings.filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('true is an error: the profile was removed', () => {
    const { scenario, findings } = parseScenarioYaml(withField(true));
    expect(scenario).toBeNull();
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ ruleId: 'RP-SCN-061', severity: 'error' });
    expect(findings[0].message).toMatch(/profile that was removed in format 0\.3/);
  });

  it('a scenario without the field gives no finding of the rule', () => {
    expect(parseScenarioYaml(current).findings.filter((f) => f.ruleId === 'RP-SCN-061')).toEqual([]);
  });

  const files: Record<string, string> = { 'off.yaml': withField(false), 'on.yaml': withField(true) };
  const io: CliIo = {
    version: 'test',
    exists: (path) => path in files,
    listFolder: () => null,
    readFile: (path) => {
      if (!(path in files)) throw new CliError('not_found', `${path} does not exist.`);
      return files[path];
    },
    readBytes: () => {
      throw new CliError('not_found', 'no bytes');
    },
  };

  it('the command loads false with a warning on standard error', () => {
    const out = runCli(['scenario', '--scenario', 'off.yaml'], io);
    expect(out.exitCode).toBe(0);
    expect(out.stderr).toMatch(/warning: off\.yaml: RP-SCN-061 .*removed in format 0\.3/);
    expect(out.stdout).not.toContain(REMOVED_PROFILE_FIELD);
  });

  it('the command refuses true', () => {
    const out = runCli(['scenario', '--scenario', 'on.yaml'], io);
    expect(out.exitCode).toBe(2);
    expect(out.stderr).toMatch(/RP-SCN-061/);
  });
});
