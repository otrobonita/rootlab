import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioYaml } from '../src/core/scenario.ts';
import { validateBundleFiles } from '../src/core/validator.ts';

function extractGoldenBlocks(markdown: string): Record<string, string> {
  const blocks: Array<{ lang: string; code: string }> = [];
  const re = /```(yaml|json)\r?\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown)) !== null) {
    blocks.push({ lang: m[1], code: m[2].replace(/\r?\n$/, '') });
  }
  // Golden doc order: [0] scenario.yaml, [1] manifest.json, [2] ground-truth.json, [3] traces.otlp.json
  return {
    'scenario.yaml': blocks[0].code,
    'manifest.json': blocks[1].code,
    'ground-truth.json': blocks[2].code,
    'traces.otlp.json': blocks[3].code,
  };
}

describe('Golden Example Bundle Oracle (RP-SCH-002, L1-001..010, L2-001..012)', () => {
  const mdPath = resolve(process.cwd(), 'specs/golden-example-bundle.md');
  const md = readFileSync(mdPath, 'utf8');
  const goldenFiles = extractGoldenBlocks(md);

  it('validates golden scenario.yaml against scenario.schema.json and semantic rules (RP-SCH-002)', () => {
    const { scenario, findings } = parseScenarioYaml(goldenFiles['scenario.yaml']);
    expect(findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(scenario?.name).toBe('credit-wrongful-denial-bureau-feed');
    expect(scenario?.seed).toBe(4217);
  });

  it('passes full Level 1 & Level 2 validation on the golden bundle with zero errors', () => {
    const report = validateBundleFiles(goldenFiles);
    const errors = report.findings.filter((f) => f.severity === 'error');
    expect(errors).toEqual([]);
    expect(report.valid).toBe(true);
    expect(report.l1Status).toBe('pass');
    // Golden fixture has 5 flow traces (< 60), so L2-006 emits the expected statistical floor warning
    expect(report.l2Status).toBe('warn');
    expect(report.findings.some((f) => f.ruleId === 'L2-006' && f.severity === 'warning')).toBe(true);
  });
});
