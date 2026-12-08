import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import { buildTraceGardenRows } from '../src/ui/trace-garden.ts';

describe('Trace Garden (RP-UX-029)', () => {
  const scenario = createDefaultScenario('credit', 4217);
  const bundle = generateBundle(scenario, 4217);
  const rootCause = bundle.groundTruth.root_cause!;

  it('shows one planted trace with the root cause marked exactly once', () => {
    const rows = buildTraceGardenRows(
      bundle.files['traces.otlp.json'],
      rootCause.traceId,
      rootCause.spanId,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.isRootCause)).toHaveLength(1);
    expect(rows.every((r) => r.leftPct >= 0 && r.leftPct <= 100)).toBe(true);
    expect(rows.every((r) => r.widthPct > 0 && r.depth >= 0)).toBe(true);
  });

  it('is read only: building rows does not change the bundle files', () => {
    const before = JSON.stringify(bundle.files);
    buildTraceGardenRows(bundle.files['traces.otlp.json'], rootCause.traceId, rootCause.spanId);
    expect(JSON.stringify(bundle.files)).toBe(before);
  });

  it('returns no rows for a trace that is not in the bundle', () => {
    expect(buildTraceGardenRows(bundle.files['traces.otlp.json'], 'f'.repeat(32))).toEqual([]);
  });
});
