/**
 * Real-world noise on the flow traces (RP-GEN-070..076, specs/realism-spec.md).
 *
 * A scenario without `realism` is left exactly as it was: this module is not called, and no random stream that the generator
 * already uses is touched. With it, the flow traces get what customers' traces have: span links and attributes that an
 * instrumentation left out, tool calls that fail once and are tried again, and model calls with a slow first token or an
 * answer cut off at the length limit. None of it is a fault: the answer key is the same, and none of it names a cause
 * (RP-GEN-040). A cause may become harder to see, which is the point.
 *
 * Each knob is a share from 0 to 1 and draws from its own stream (`realism:<knob>`), so that turning one knob does not move
 * the draws of another.
 */
import { Xoshiro128StarStar } from './prng.ts';
import type { ExportTraceServiceRequest, OtlpKeyValue, OtlpSpan, Realism } from './types.ts';

/**
 * The keys every span keeps: what an OTel SDK or a semantic convention sets (L1-008), the profile's identifiers (L2-011), and the
 * outcome. What an instrumentation leaves out is the organisation's own attributes, the ones a developer adds by hand.
 */
const ALWAYS_KEPT = /^(service\.|telemetry\.|ordinance\.|gen_ai\.|error\.|http\.|rpc\.|server\.)/;

/** The shares the app's Real-world noise switch sets, and the benchmark's noisy set uses: noticeable, not crippling. */
export const REALISM_PRESET: Readonly<Required<Omit<Realism, 'error_propagation'>>> = {
  dropped_links: 0.15,
  dropped_attributes: 0.1,
  retries: 0.1,
  slow_first_token: 0.1,
  truncated_output: 0.05,
};

/** A slow first token, in seconds: far beyond the 0.2 to 1.2 s of a healthy call. */
const SLOW_FIRST_TOKEN = { min: 4, max: 14 };
const FIRST_TOKEN = { min: 0.2, max: 1.2 };

export interface RealismInput {
  isSync: boolean;
  request: ExportTraceServiceRequest;
}

export interface RealismOptions {
  seed: number;
  /** Attribute keys that are never left out: the outcome the question is about. */
  keep: ReadonlySet<string>;
  /** The semantic-convention keys of the profile in use. */
  keys: { toolName: string; finishReasons: string; outputTokens: string };
}

/** What was done, for the manifest's span counts and for the tests. */
export interface RealismReport {
  errorsPropagated: number;
  linksDropped: number;
  attributesDropped: number;
  retriesAdded: number;
  slowFirstTokens: number;
  truncatedOutputs: number;
}

const spansOf = (t: RealismInput): OtlpSpan[] => t.request.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
const valueOf = (span: OtlpSpan, key: string) => span.attributes.find((a) => a.key === key)?.value;
const share = (v: number | undefined) => (typeof v === 'number' && v > 0 ? Math.min(v, 1) : 0);

/** True when a realism block asks for anything. */
export function hasRealism(r: Realism | undefined): r is Realism {
  return Boolean(r && Object.values(r).some((v) => typeof v === 'number' && v > 0));
}

/** Applies the knobs to the flow traces, in place and in their order. Sync traces are left as they are. */
export function applyRealism(traces: RealismInput[], realism: Realism, o: RealismOptions): RealismReport {
  const report: RealismReport = { errorsPropagated: 0, linksDropped: 0, attributesDropped: 0, retriesAdded: 0, slowFirstTokens: 0, truncatedOutputs: 0 };
  const stream = (knob: string) => Xoshiro128StarStar.fromSeedAndLabel(o.seed, `realism:${knob}`);
  const flows = traces.filter((t) => !t.isSync);

  const pLinks = share(realism.dropped_links);
  if (pLinks) {
    const prng = stream('dropped_links');
    // a link is lost for the whole flow at once: the step that read the run and the root that mirrors it (RP-GEN-032) both
    // lack it, as when an instrumentation does not carry the context of that read
    for (const t of flows) {
      const spans = spansOf(t);
      const targets = [...new Set(spans.flatMap((s) => (s.links ?? []).map((l) => `${l.traceId}/${l.spanId}`)))];
      const lost = new Set(targets.filter(() => prng.nextFloat() < pLinks));
      if (!lost.size) continue;
      for (const span of spans) {
        if (!span.links?.length) continue;
        const kept = span.links.filter((l) => !lost.has(`${l.traceId}/${l.spanId}`));
        report.linksDropped += span.links.length - kept.length;
        if (kept.length) span.links = kept;
        else delete span.links;
      }
    }
  }

  const pAttrs = share(realism.dropped_attributes);
  if (pAttrs) {
    const prng = stream('dropped_attributes');
    for (const span of flows.flatMap(spansOf)) {
      const kept: OtlpKeyValue[] = [];
      for (const a of span.attributes) {
        if (ALWAYS_KEPT.test(a.key) || o.keep.has(a.key) || prng.nextFloat() >= pAttrs) kept.push(a);
        else report.attributesDropped++;
      }
      span.attributes = kept;
    }
  }

  // before the retries: a call that was tried again and succeeded fails nobody above it
  const pUp = share(realism.error_propagation);
  if (pUp) {
    const prng = stream('error_propagation');
    for (const t of flows) {
      const spans = spansOf(t);
      const byId = new Map(spans.map((s) => [s.spanId, s]));
      for (const failed of spans.filter((s) => s.status?.code === 2)) {
        // one draw per failed call: either the failure goes all the way up, or it stays where it is
        if (prng.nextFloat() >= pUp) continue;
        for (let up = byId.get(failed.parentSpanId ?? ''); up && up.status?.code !== 2; up = byId.get(up.parentSpanId ?? '')) {
          up.status = { code: 2 }; // no message: the profile is content-free (L2-008)
          report.errorsPropagated++;
        }
      }
    }
  }

  const pRetry = share(realism.retries);
  if (pRetry) {
    const prng = stream('retries');
    const used = new Set(flows.flatMap(spansOf).map((s) => s.spanId));
    for (const t of flows) {
      for (const scope of t.request.resourceSpans.flatMap((r) => r.scopeSpans)) {
        const out: OtlpSpan[] = [];
        for (const span of scope.spans) {
          if (valueOf(span, o.keys.toolName) && prng.nextFloat() < pRetry) {
            // the first try times out after a third of the call's time; the second try is the call as it was, in the rest
            const start = BigInt(span.startTimeUnixNano);
            const end = BigInt(span.endTimeUnixNano);
            const cut = start + (end - start) / 3n;
            let id = prng.nextHex(16);
            while (used.has(id)) id = prng.nextHex(16);
            used.add(id);
            out.push({
              ...structuredClone(span),
              spanId: id,
              endTimeUnixNano: cut.toString(),
              attributes: [...structuredClone(span.attributes).filter((a) => a.key !== o.keys.outputTokens), { key: 'error.type', value: { stringValue: 'timeout' } }],
              links: undefined,
              events: undefined,
              status: { code: 2 }, // no message: the profile is content-free (L2-008)
            });
            if (out[out.length - 1]!.links === undefined) delete out[out.length - 1]!.links;
            if (out[out.length - 1]!.events === undefined) delete out[out.length - 1]!.events;
            span.startTimeUnixNano = cut.toString();
            report.retriesAdded++;
          }
          out.push(span);
        }
        scope.spans = out;
      }
    }
  }

  // the model calls: a time to first token on every call once either knob is set, slow in a share of them
  const pSlow = share(realism.slow_first_token);
  const pCut = share(realism.truncated_output);
  if (pSlow || pCut) {
    const slow = stream('slow_first_token');
    const cut = stream('truncated_output');
    for (const span of flows.flatMap(spansOf)) {
      const reasons = valueOf(span, o.keys.finishReasons);
      if (!reasons) continue;
      const isSlow = pSlow > 0 && slow.nextFloat() < pSlow;
      const range = isSlow ? SLOW_FIRST_TOKEN : FIRST_TOKEN;
      const seconds = Math.round(slow.nextRange(range.min, range.max) * 1000) / 1000;
      span.attributes.push({ key: 'gen_ai.server.time_to_first_token', value: { doubleValue: seconds } });
      if (isSlow) report.slowFirstTokens++;
      const only = reasons.arrayValue?.values ?? [];
      // an answer that a filter stopped is left as it is: that is a refusal, not a length limit
      const stopped = only.length === 1 && only[0]?.stringValue === 'stop';
      if (pCut > 0 && cut.nextFloat() < pCut && stopped) {
        reasons.arrayValue = { values: [{ stringValue: 'length' }] };
        report.truncatedOutputs++;
      }
    }
  }

  return report;
}
