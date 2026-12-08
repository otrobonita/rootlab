import type { Bundle, TemplateDefinition } from '../../src/core/types.ts';

/**
 * A correlation panel: what a dashboard does when it ranks the steps of a workflow by how strongly their values move with the
 * outcome. Each numeric attribute of a flow's spans is a column; a step scores the largest absolute Pearson correlation of its
 * columns with the target outcome. The outcome's own step is left out: its decision is the outcome, and every value derived from
 * it would win. This is the method step 4 of specs/causal-world-plan.md says a causal world must defeat.
 */
export function correlationRanking(bundle: Bundle, template: TemplateDefinition): Array<{ component: string; r: number }> {
  const [outcomeVar, outcomeValue] = template.symptom.target_outcome.split('=') as [string, string];
  const outcomeComponent = outcomeVar.split('.')[0];
  const rows: Array<Record<string, number>> = [];
  const outcome: number[] = [];
  for (const line of bundle.files['traces.otlp.json'].trim().split('\n')) {
    const row: Record<string, number> = {};
    let decided: string | undefined;
    for (const rs of JSON.parse(line).resourceSpans ?? []) {
      for (const ss of rs.scopeSpans ?? []) {
        for (const sp of ss.spans ?? []) {
          const component = String(sp.name).split(/\s+/)[0];
          for (const a of sp.attributes ?? []) {
            const v = a.value ?? {};
            if (`${component}.${a.key}` === outcomeVar) decided = v.stringValue;
            const n = v.doubleValue ?? (v.intValue !== undefined ? Number(v.intValue) : undefined);
            if (typeof n === 'number' && Number.isFinite(n)) row[`${component}\u0000${a.key}`] = n;
          }
        }
      }
    }
    if (decided === undefined) continue;
    rows.push(row);
    outcome.push(decided === outcomeValue ? 1 : 0);
  }
  const best = new Map<string, number>();
  const columns = new Set(rows.flatMap((r) => Object.keys(r)));
  for (const col of columns) {
    const component = col.split('\u0000')[0];
    if (component === outcomeComponent) continue;
    const xs: number[] = [];
    const ys: number[] = [];
    rows.forEach((r, i) => {
      if (col in r) {
        xs.push(r[col]);
        ys.push(outcome[i]);
      }
    });
    if (xs.length < 20) continue;
    const r = Math.abs(pearson(xs, ys));
    if (Number.isFinite(r) && r > (best.get(component) ?? -1)) best.set(component, r);
  }
  return [...best.entries()].map(([component, r]) => ({ component, r })).sort((a, b) => b.r - a.r);
}

function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sx += (x[i] - mx) ** 2;
    sy += (y[i] - my) ** 2;
  }
  return sx === 0 || sy === 0 ? 0 : sxy / Math.sqrt(sx * sy);
}
