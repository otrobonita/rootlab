import { describe, expect, it } from 'vitest';
import { createBundleZip, extractBundleZip } from '../src/core/bundle.ts';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import type { ExportTraceServiceRequest, FaultType } from '../src/core/types.ts';
import { validateBundle, validateBundleFiles, validateZipBytes } from '../src/core/validator.ts';

describe('Generator & Validator Acceptance Suite (AC #1..5, #12..15, RP-NFR-001)', () => {
  it('AC #1 & #2: generates credit bundle deterministically with identical manifest hashes across runs', () => {
    const scenario = {
      ...createDefaultScenario('credit', 4217),
      size: { agents: 8, traces: 80, window: 'PT6H' },
      signals: ['traces', 'logs', 'metrics'] as ('traces' | 'logs' | 'metrics')[],
    };

    const b1 = generateBundle(scenario, 4217, '0.4.0', { generatedAt: '2026-11-01T10:00:00Z' });
    const b2 = generateBundle(scenario, 4217, '0.4.0', { generatedAt: '2026-11-01T11:30:00Z' });

    expect(b1.manifest.files).toEqual(b2.manifest.files);
    expect(b1.files['traces.otlp.json']).toBe(b2.files['traces.otlp.json']);
    expect(b1.files['logs.otlp.json']).toBe(b2.files['logs.otlp.json']);
    expect(b1.files['metrics.otlp.json']).toBe(b2.files['metrics.otlp.json']);
    expect(b1.files['ground-truth.json']).toBe(b2.files['ground-truth.json']);

    const zipBytes = createBundleZip(b1);
    const zipReport = validateZipBytes(zipBytes);
    expect(zipReport.valid).toBe(true);
    expect(zipReport.l1Status).toBe('pass');
    expect(zipReport.l2Status).toBe('pass');

    const extracted = extractBundleZip(zipBytes);
    expect(Object.keys(extracted).sort()).toEqual(
      ['actions.yaml', 'edge.yaml', 'ground-truth.json', 'logs.otlp.json', 'manifest.json', 'metrics.otlp.json',
       'scenario.yaml', 'traces.otlp.json'],
    );
  });

  it('passes L1 & L2 across all 24 fault types in every installed template', () => {
    const faults: Array<{ type: FaultType; dist: number; origin: string }> = [
      { type: 'poisoned_data', dist: 4, origin: 'auto' },
      { type: 'stale_cache', dist: 2, origin: 'auto' },
      { type: 'model_drift', dist: 2, origin: 'auto' },
      { type: 'policy_misconfig', dist: 1, origin: 'auto' },
      { type: 'tool_timeout', dist: 3, origin: 'auto' },
      { type: 'prompt_injection', dist: 2, origin: 'auto' },
      { type: 'slow_dependency', dist: 2, origin: 'auto' },
      { type: 'context_bleed', dist: 2, origin: 'auto' },
      { type: 'duplicate_effect', dist: 1, origin: 'auto' },
      { type: 'handoff_race', dist: 2, origin: 'auto' },
      { type: 'lossy_handoff', dist: 1, origin: 'auto' },
      { type: 'contract_mismatch', dist: 1, origin: 'auto' },
      { type: 'misrouted_call', dist: 1, origin: 'auto' },
      { type: 'crossed_fields', dist: 3, origin: 'auto' },
      { type: 'partial_refresh', dist: 4, origin: 'auto' },
      { type: 'short_circuit', dist: 1, origin: 'auto' },
      { type: 'hot_swap', dist: 1, origin: 'auto' },
      { type: 'stand_in', dist: 4, origin: 'auto' },
      { type: 'renamed_setting', dist: 1, origin: 'auto' },
      { type: 'silent_refusal', dist: 1, origin: 'auto' },
      { type: 'reversed_grades', dist: 2, origin: 'auto' },
      { type: 'complement_ratio', dist: 1, origin: 'auto' },
      { type: 'paired_trigger', dist: 1, origin: 'auto' },
      { type: 'clipped_answer', dist: 1, origin: 'auto' },
    ];

    for (const tplId of ['credit', 'logistics', 'healthcare'] as const) {
      for (const f of faults) {
        const scn = {
          ...createDefaultScenario(tplId, 1024),
          size: { agents: 8, traces: 65, window: 'PT6H' },
          fault: {
            type: f.type,
            origin: f.origin,
            at: 'auto',
            blast_radius: 0.3,
          },
          path_length: f.dist,
        };
        const bundle = generateBundle(scn, 1024);
        const report = validateBundle(bundle);
        const errs = report.findings.filter((x) => x.severity === 'error');
        expect(errs, `${tplId}:${f.type}`).toEqual([]);
        expect(report.valid).toBe(true);
      }
    }
  });

  it('AC #4: catches broken parentSpanId (L1-003), dangling link (L1-004), and leaked blind fault event (L2-004)', () => {
    const scn = {
      ...createDefaultScenario('credit', 4217),
      size: { agents: 8, traces: 60, window: 'PT6H' },
      signals: ['traces'] as ('traces')[],
    };
    const bundle = generateBundle(scn, 4217);

    // 1. Broken parentSpanId
    const lines = bundle.files['traces.otlp.json'].trim().split('\n');
    const req0 = JSON.parse(lines[0]) as ExportTraceServiceRequest;
    req0.resourceSpans[0].scopeSpans[0].spans[1].parentSpanId = 'deadbeefdeadbeef';
    const brokenParentFiles = {
      ...bundle.files,
      'traces.otlp.json': [JSON.stringify(req0), ...lines.slice(1)].join('\n') + '\n',
    };
    // Omit manifest so we isolate L1-003 (and also verify L1-010 catches hash mismatch when manifest stays)
    const rParentWithManifest = validateBundleFiles(brokenParentFiles);
    expect(rParentWithManifest.findings.some((f) => f.ruleId === 'L1-003')).toBe(true);
    expect(rParentWithManifest.findings.some((f) => f.ruleId === 'L1-010')).toBe(true);

    // 2. Dangling link
    const reqLink = JSON.parse(lines[lines.length - 1]) as ExportTraceServiceRequest;
    reqLink.resourceSpans[0].scopeSpans[0].spans[0].links = [
      { traceId: 'f'.repeat(32), spanId: 'e'.repeat(16) },
    ];
    const brokenLinkReport = validateBundleFiles({
      'traces.otlp.json': [...lines.slice(0, -1), JSON.stringify(reqLink)].join('\n') + '\n',
    });
    expect(brokenLinkReport.findings.some((f) => f.ruleId === 'L1-004')).toBe(true);

    // 3. Leaked rootplant.fault event in blind mode
    const reqLeak = JSON.parse(lines[0]) as ExportTraceServiceRequest;
    reqLeak.resourceSpans[0].scopeSpans[0].spans[0].events = [
      { name: 'rootplant.fault', timeUnixNano: reqLeak.resourceSpans[0].scopeSpans[0].spans[0].startTimeUnixNano },
    ];
    const leakedReport = validateBundleFiles({
      'scenario.yaml': bundle.files['scenario.yaml'],
      'traces.otlp.json': [JSON.stringify(reqLeak), ...lines.slice(1)].join('\n') + '\n',
    });
    expect(leakedReport.findings.some((f) => f.ruleId === 'L2-004')).toBe(true);
  });

  it('AC #5 & RP-GEN-041..042: blind mode leaks nothing; annotated mode adds causal attrs and identical ground-truth', () => {
    const base = {
      ...createDefaultScenario('credit', 4217),
      size: { agents: 8, traces: 65, window: 'PT6H' },
    };
    const blindBundle = generateBundle({ ...base, annotation_mode: 'blind' }, 4217);
    const annBundle = generateBundle({ ...base, annotation_mode: 'annotated' }, 4217);

    // Ground truth is byte-identical between blind and annotated modes (RP-GEN-042)
    expect(blindBundle.files['ground-truth.json']).toBe(annBundle.files['ground-truth.json']);

    // Blind telemetry contains zero rootplant.* (apart from scope name rootplant.generator and the bundle's id, RP-OUT-010) or
    // ordinance.causal.* or leaked words
    expect(blindBundle.files['traces.otlp.json']).not.toMatch(/rootplant\.(?!generator\b|bundle\.id\b)|ordinance\.causal\.|root_cause|planted_fault/);

    const annReport = validateBundle(annBundle);
    expect(annReport.valid).toBe(true);
    // The Ordinance profile is off by default, so the causal attributes are in Rootplant's own namespace
    expect(annBundle.files['traces.otlp.json']).toContain('rootplant.causal.profile_version');
  });

  it('AC #13: ordinance_profile: false emits zero ordinance.* keys in both blind and annotated modes', () => {
    const base = {
      ...createDefaultScenario('credit', 4217),
      size: { agents: 8, traces: 65, window: 'PT6H' },
      ordinance_profile: false,
      signals: ['traces', 'logs', 'metrics'] as ('traces' | 'logs' | 'metrics')[],
    };

    const blindNeutral = generateBundle({ ...base, annotation_mode: 'blind' }, 4217);
    expect(blindNeutral.files['traces.otlp.json']).not.toContain('"ordinance.');
    expect(blindNeutral.files['logs.otlp.json']).not.toContain('"ordinance.');
    expect(validateBundle(blindNeutral).valid).toBe(true);

    const annNeutral = generateBundle({ ...base, annotation_mode: 'annotated' }, 4217);
    expect(annNeutral.files['traces.otlp.json']).not.toContain('"ordinance.');
    expect(annNeutral.files['traces.otlp.json']).toContain('rootplant.causal.role');
    expect(validateBundle(annNeutral).valid).toBe(true);
  });

  it('AC #14 & #15: every flow trace links to sync spans and causal signals survive stripping all span events', () => {
    const scn = createDefaultScenario('credit', 4217);
    const bundle = generateBundle(scn, 4217);

    // Strip all span.events[] from every span in traces.otlp.json
    const strippedLines = bundle.files['traces.otlp.json']
      .trim()
      .split('\n')
      .map((line) => {
        const req = JSON.parse(line) as ExportTraceServiceRequest;
        for (const rs of req.resourceSpans) {
          for (const ss of rs.scopeSpans) {
            for (const s of ss.spans) {
              delete s.events;
            }
          }
        }
        return JSON.stringify(req);
      });

    const report = validateBundleFiles({
      'scenario.yaml': bundle.files['scenario.yaml'],
      'ground-truth.json': bundle.files['ground-truth.json'],
      'traces.otlp.json': strippedLines.join('\n') + '\n',
    });
    expect(report.findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(report.valid).toBe(true);
  });

  it('AC #12 (RP-GEN-037): classifier seeing only span names & span counts on default patch does no better than chance', () => {
    const syncTools = new Set([
      'bureau_feed_sync',
      'sanctions_list_sync',
      'score_model_release',
      'policy_config_deploy',
    ]);

    const evalSeedAuc = (seed: number): { actualAuc: number; permPValue: number } => {
      const scn = createDefaultScenario('credit', seed); // 400 flow traces
      const bundle = generateBundle(scn, seed);
      const affectedSet = new Set(bundle.groundTruth.affected_trace_ids);

      const samples: Array<{ signature: string; affected: boolean }> = [];
      for (const line of bundle.files['traces.otlp.json'].trim().split('\n')) {
        const req = JSON.parse(line) as ExportTraceServiceRequest;
        const allSpans = req.resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans));
        const isSync = allSpans.some((s) => {
          const toks = s.name.split(' ');
          return toks[1] === 'execute_tool' && syncTools.has(toks[0]);
        });
        if (isSync) continue;

        const traceId = allSpans[0].traceId;
        const uniqueNames = Array.from(new Set(allSpans.map((s) => s.name))).sort();
        const sig = `${allSpans.length}|${uniqueNames.join(',')}`;
        samples.push({ signature: sig, affected: affectedSet.has(traceId) });
      }
      expect(samples.length).toBe(400);

      const calcAuc = (labels: boolean[]): number => {
        const countsBySig = new Map<string, { pos: number; tot: number }>();
        samples.forEach((s, idx) => {
          const entry = countsBySig.get(s.signature) ?? { pos: 0, tot: 0 };
          entry.tot += 1;
          if (labels[idx]) entry.pos += 1;
          countsBySig.set(s.signature, entry);
        });
        const baseRate = labels.filter(Boolean).length / labels.length;
        const scores = samples.map((s, idx) => {
          const entry = countsBySig.get(s.signature)!;
          const looTot = entry.tot - 1;
          const looPos = entry.pos - (labels[idx] ? 1 : 0);
          return (looPos + baseRate) / (looTot + 1);
        });

        let concordant = 0;
        let pairs = 0;
        for (let i = 0; i < samples.length; i++) {
          if (!labels[i]) continue;
          for (let j = 0; j < samples.length; j++) {
            if (labels[j]) continue;
            pairs += 1;
            if (scores[i] > scores[j]) concordant += 1;
            else if (scores[i] === scores[j]) concordant += 0.5;
          }
        }
        return pairs > 0 ? concordant / pairs : 0.5;
      };

      const trueLabels = samples.map((s) => s.affected);
      const actualAuc = calcAuc(trueLabels);

      // Deterministic permutation test under H0 (chance separation)
      let geCount = 0;
      const trials = 200;
      let state = (seed ^ 0x9e3779b9) >>> 0;
      const nextRand = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0x100000000;
      };
      for (let t = 0; t < trials; t++) {
        const perm = [...trueLabels];
        for (let k = perm.length - 1; k > 0; k--) {
          const j = Math.floor(nextRand() * (k + 1));
          [perm[k], perm[j]] = [perm[j], perm[k]];
        }
        if (calcAuc(perm) >= actualAuc) geCount += 1;
      }
      return { actualAuc, permPValue: (geCount + 1) / (trials + 1) };
    };

    const r1 = evalSeedAuc(4217);
    const r2 = evalSeedAuc(1024);
    const meanAuc = (r1.actualAuc + r2.actualAuc) / 2;

    // Mean AUC across seeds is near 0.50 (inside [0.43, 0.57]) and individual seed does not beat chance
    expect(r1.actualAuc).toBeLessThan(0.6);
    expect(r2.actualAuc).toBeLessThan(0.6);
    expect(meanAuc).toBeLessThan(0.56);
    expect(meanAuc).toBeGreaterThan(0.44);
  });

  it('RP-NFR-001 & RP-GEN-050: generates 200 traces (traces + logs) well under 5s and supports counterfactual twin', () => {
    const scn = {
      ...createDefaultScenario('credit', 4217),
      size: { agents: 8, traces: 200, window: 'PT6H' },
      signals: ['traces', 'logs'] as ('traces' | 'logs')[],
    };
    const t0 = performance.now();
    const bundle = generateBundle(scn, 4217, '0.4.0', { includeTwin: true });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(5000);
    expect(bundle.files['twin/traces.otlp.json']).toBeDefined();
    expect(bundle.files['twin/logs.otlp.json']).toBeDefined();
    expect(validateBundle(bundle).valid).toBe(true);
  });
});
