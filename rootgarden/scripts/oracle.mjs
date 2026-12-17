#!/usr/bin/env node
// The filters on real bundles: `npm run oracle [-- <folder of bundles>]`. Each requirement passes or fails by itself:
//   RG-ACC-012 outcome    the flows a filter on the outcome keeps are the rows with `y = 1` in `tabular.json`
//   RG-ACC-012 time       the flows a filter on time keeps are the rows that `start_ms` in `tabular.json` selects
//   RG-ACC-013 attribute  the traces a filter on an attribute keeps are those of the brute force over `traces.otlp.json`
//   RG-012 text           the same for text and for the affected traces of the key
//   RG-ACC-014 logs       each span has the log records that `logs.otlp.json` says, and the rest is listed apart
//   RG-ACC-015 exemplars  each exemplar of `metrics.otlp.json` leads to its span, or says that the span is not there
//   RG-ACC-005 golden     the golden cases G1 to G5 of Rootproof, suspect by suspect, against its scorer
//   RG-ACC-010 scorecard  every row of the baseline's scorecard opens its bundle and the baseline's answer, which reads as the row
//   RG-015 answer         an answer reads against the key as its row in the scorecard of `rootlab score` does
// `tabular.json` is made by `rootlab prepare`, and the brute force is `reference-oracle.mjs`; neither shares code with
// Rootgarden. Which attributes there are is read from `traces.otlp.json` too, so one that the index forgets is found.
// Without a folder it makes two small bundles, one of them with noise. It needs rootplant/ and rootproof/ installed
// (`npm run setup` at the root), and it is slow on purpose: the brute force goes through every span for every query.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { createServer } from 'vite';
import { referenceAttributes, referenceQuery, referenceSignals, referenceTraces } from './reference-oracle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(path.join(tmpdir(), 'rootgarden-oracle-'));
const rootlab = (...args) => execFileSync(process.execPath, [path.join(root, '..', 'cli', 'bin', 'rootlab.mjs'), ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const text = (bytes) => new TextDecoder().decode(bytes);

const ANY_TRACE = { kind: 'all', text: '', attributes: [], fromMs: null, toMs: null, outcome: false };
const checks = Object.fromEntries(
  ['RG-ACC-012 outcome', 'RG-ACC-012 time', 'RG-ACC-013 attribute', 'RG-012 text', 'RG-015 answer', 'RG-ACC-010 scorecard', 'RG-ACC-014 logs', 'RG-ACC-015 exemplars', 'RG-ACC-005 golden'].map((name) => [name, { queries: 0, kept: 0, telling: 0, problems: [] }]),
);
let bundles = 0;

/** Answers that read against a key in every way scoring.md knows, also those that do not fit it (section 1). */
const ANSWERS = {
  'the cause': (key) => ({ suspects: [key.root_cause?.origin ?? 'nobody'] }),
  'its service, then the cause': (key) => ({ suspects: [key.root_cause?.service ?? 'nobody', key.root_cause?.origin ?? 'nobody'] }),
  'a hop of the path': (key) => ({ suspects: [key.chain.at(-1)?.agent ?? key.chain.at(-1)?.step ?? 'nobody', 'nobody'] }),
  'a decoy, then the cause': (key) => ({ suspects: [key.decoys[0]?.decoy_id ?? 'nobody', key.root_cause?.origin ?? 'nobody'] }),
  'nobody that is there': () => ({ suspects: ['nobody'] }),
  'nothing found': () => ({ status: 'nothing_found' }),
  'an error': () => ({ status: 'error' }),
  'the cause of another outcome': (key) => ({ suspects: [key.root_cause?.origin ?? 'nobody'], target: 'another.outcome=yes' }),
  'nothing found for another outcome': () => ({ status: 'nothing_found', target: 'another.outcome=yes' }),
};
const answerOf = (kind, key, bundleId) => {
  const { suspects = [], status = 'found', target = key.target_outcome } = ANSWERS[kind](key);
  const answer = { answer_version: '0.1', bundle_id: bundleId, target_outcome: target, tool: { name: 'oracle', version: '1' }, status, suspects: suspects.map((component) => ({ component })) };
  return JSON.stringify(status === 'error' ? { ...answer, error: 'it broke' } : answer);
};
const vite = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  let folder = process.argv[2] && path.resolve(process.argv[2]);
  if (!folder) {
    folder = path.join(work, 'bundles');
    const make = (...args) => rootlab('generate', '--seed', '7', '--traces', '120', '--signals', 'traces,logs,metrics', '--out', folder, '--quiet', ...args);
    make('--template', 'credit', '--fault', 'stale_cache');
    make('--template', 'logistics', '--fault', 'lossy_handoff', '--realism', 'dropped_links=0.15,dropped_attributes=0.1,retries=0.1');
  }
  rootlab('prepare', '--bundles', folder, '--out', path.join(work, 'blind'), '--projection', 'tabular', '--quiet');
  const { BundleSession } = await vite.ssrLoadModule('/src/core/bundle-session.ts');

  // The scorecards: one for each kind of answer, and one for the baseline (RG-ACC-010)
  const files = readdirSync(folder).filter((f) => f.endsWith('.zip')).sort();
  const entry = (file, name) => text(unzipSync(new Uint8Array(readFileSync(path.join(folder, file))), { filter: (f) => f.name === name })[name]);
  const rows = {};
  const cards = {};
  const score = (kind, answers) => {
    const card = path.join(work, 'cards', String(Object.keys(rows).length));
    rootlab('score', '--bundles', folder, '--answers', answers, '--out', card, '--quiet');
    cards[kind] = path.join(card, 'scorecard.json');
    rows[kind] = new Map(JSON.parse(readFileSync(path.join(card, 'scorecard.json'), 'utf8')).rows.map((row) => [row.bundle_id, row]));
  };
  for (const kind of Object.keys(ANSWERS)) {
    const answers = path.join(work, 'answers', kind.replaceAll(/\W/g, '-'));
    mkdirSync(answers, { recursive: true });
    for (const file of files) {
      const bundleId = JSON.parse(entry(file, 'manifest.json')).bundle_id;
      writeFileSync(path.join(answers, `${bundleId}.json`), answerOf(kind, JSON.parse(entry(file, 'ground-truth.json')), bundleId));
    }
    score(kind, answers);
  }
  rootlab('baseline', '--blind', path.join(work, 'blind'), '--out', path.join(work, 'baseline'), '--quiet');
  score('the baseline', path.join(work, 'baseline'));

  // RG-ACC-010: the folder a person would open, with the bundles, the answers and the scorecard each in a folder of its own
  const { openCase, openCaseAnswer, openFolder } = await vite.ssrLoadModule('/src/core/open-file.ts');
  const from = (dir, at) => readdirSync(dir).map((name) => ({ path: `work/${at}/${name}`, file: new Uint8Array(readFileSync(path.join(dir, name))) }));
  const whole = new BundleSession();
  const view = await openFolder(whole, 'work', [
    ...from(folder, 'set').filter((f) => !/\.sha256$/.test(f.path)),
    ...from(path.join(work, 'baseline'), 'answers'),
    { path: 'work/card/scorecard.json', file: new Uint8Array(readFileSync(cards['the baseline'])) },
  ]);
  const byRow = checks['RG-ACC-010 scorecard'];
  const told = JSON.stringify(view);
  for (const file of files) if (told.includes(file)) byRow.problems.push(`${file}  the list names the file`);
  if (view.cases.length !== rows['the baseline'].size) byRow.problems.push(`${view.cases.length} cases for ${rows['the baseline'].size} rows`);
  for (const [at, line] of view.cases.entries()) {
    const row = rows['the baseline'].get(line.bundleId);
    let opened = null;
    byRow.queries += 1;
    byRow.telling += 1;
    if (row.rank !== null) byRow.kept += 1;
    try {
      await openCase(whole, at, { opened: (head) => (opened = head.meta.bundleId), rows: () => {} });
      const found = await openCaseAnswer(whole, at, view.cardTool);
      whole.setKeyVisible(true);
      const { rank, service_rank, first_suspect } = whole.readAnswer();
      const got = [opened, found.answer.tool.name, rank, service_rank, first_suspect];
      const wanted = [row.bundle_id, 'rootproof-baseline-rank-corr', row.rank, row.service_rank, row.first_suspect];
      if (JSON.stringify(got) !== JSON.stringify(wanted)) byRow.problems.push(`${row.file}  ${JSON.stringify(got)}, the row has ${JSON.stringify(wanted)}`);
    } catch (err) {
      byRow.problems.push(`${row.file}  ${err.message}`);
    }
  }

  for (const file of files) {
    const zip = new Uint8Array(readFileSync(path.join(folder, file)));
    const unzipped = unzipSync(zip);
    const key = JSON.parse(text(unzipped['ground-truth.json']));
    const session = new BundleSession();
    const { meta, traces } = session.openBundle(file, zip);
    session.setKeyVisible(true);
    const table = JSON.parse(readFileSync(path.join(work, 'blind', 'cases', meta.bundleId, 'tabular.json'), 'utf8'));
    const reference = referenceTraces(text(unzipped['traces.otlp.json']));
    const flows = reference.filter((t) => !t.run).map((t) => t.id);

    bundles += 1;

    /** One query: the index has to keep the traces of `wanted`, in the same order. */
    const same = (name, what, query, wanted) => {
      const check = checks[name];
      check.queries += 1;
      check.kept += wanted.length;
      if (wanted.length > 0 && wanted.length < reference.length) check.telling += 1;
      let got;
      try {
        got = [...session.query({ ...ANY_TRACE, ...query })].map((at) => traces[at].traceId);
      } catch (err) {
        check.problems.push(`${file}  ${what}: ${err.message}`);
        return;
      }
      if (got.join() === wanted.join()) return;
      const missing = wanted.filter((id) => !got.includes(id)).length;
      const extra = got.filter((id) => !wanted.includes(id)).length;
      check.problems.push(`${file}  ${what}: ${missing} missing, ${extra} too many${missing + extra === 0 ? ', another order' : ''}`);
    };

    // RG-ACC-012, against the table: its rows are the flows in the order of their start
    if (flows.length !== table.flows) checks['RG-ACC-012 outcome'].problems.push(`${file}  ${flows.length} flows, tabular.json has ${table.flows}`);
    const flowsWhere = (test) => flows.filter((_, i) => test(i));
    same('RG-ACC-012 outcome', key.target_outcome, { outcome: true }, flowsWhere((i) => table.y[i] === 1));
    const at = (share) => table.start_ms[Math.floor(share * (table.flows - 1))];
    const last = at(1);
    const windows = [[0, 0], [0, last], [last, last], [last + 1, null], [at(0.25), null], [null, at(0.5)], [at(0.75), at(0.25)]];
    // from one row to another, both ends included, and the same without its ends
    for (const share of [0.1, 0.3, 0.5, 0.7]) windows.push([at(share), at(share + 0.2)], [at(share) + 1, at(share + 0.2) - 1]);
    for (const [fromMs, toMs] of windows) {
      const wanted = flowsWhere((i) => (fromMs === null || table.start_ms[i] >= fromMs) && (toMs === null || table.start_ms[i] <= toMs));
      same('RG-ACC-012 time', `${fromMs} to ${toMs} ms`, { kind: 'flow', fromMs, toMs }, wanted);
    }

    // RG-ACC-013, against the brute force: the smallest, the middle and the largest value of every attribute, every comparison
    const ask = (name, query) =>
      same(name, JSON.stringify(query), query, referenceQuery(reference, { ...ANY_TRACE, ...query }, { targetOutcome: key.target_outcome, affected: key.affected_trace_ids }));
    for (const [name, values] of referenceAttributes(reference)) {
      const some = new Set([values[0], values[values.length >> 1], values.at(-1)]);
      for (const value of some) for (const op of ['=', '>=', '<=']) ask('RG-ACC-013 attribute', { attributes: [{ key: name, op, value }] });
    }
    for (const words of ['deny', 'AGENT', 'tool:', '0.', reference.at(-1).id.slice(3, 9), 'not there']) ask('RG-012 text', { text: words });
    ask('RG-012 text', { kind: 'affected', text: 'e' });
    // RG-ACC-014 and RG-ACC-015: the logs of every span and every exemplar, against the raw files
    if (unzipped['logs.otlp.json'] || unzipped['metrics.otlp.json']) {
      const raw = referenceSignals(unzipped['logs.otlp.json'] && text(unzipped['logs.otlp.json']), unzipped['metrics.otlp.json'] && text(unzipped['metrics.otlp.json']));
      const there = new Set(reference.flatMap((t) => t.spans.map((s) => `${s.traceId}:${s.spanId}`)));
      const signals = await session.readSignals();
      const told = (name, what, got, wanted) => {
        const check = checks[name];
        check.queries += 1;
        check.telling += wanted.length > 0 ? 1 : 0;
        check.kept += wanted.length;
        if (JSON.stringify(got) !== JSON.stringify(wanted)) check.problems.push(`${file}  ${what}: ${JSON.stringify(got).slice(0, 80)}, the file has ${JSON.stringify(wanted).slice(0, 80)}`);
      };
      const bySpan = new Map();
      for (const log of raw.logs) if (log.span && there.has(log.span)) bySpan.set(log.span, [...(bySpan.get(log.span) ?? []), log.body]);
      for (const t of reference) {
        for (const s of session.trace(t.id).spans) {
          told('RG-ACC-014 logs', s.spanId, s.logs.map((l) => l.body).sort(), (bySpan.get(`${s.traceId}:${s.spanId}`) ?? []).sort());
        }
      }
      told('RG-ACC-014 logs', 'apart', session.logsApart(0, 1e9).records.map((l) => l.body).sort(), raw.logs.filter((l) => !l.span || !there.has(l.span)).map((l) => l.body).sort());
      const exemplars = (signals.metrics ?? []).flatMap((m) => m.points.flatMap((p) => p.exemplars));
      told('RG-ACC-015 exemplars', 'exemplars', exemplars.map((e) => `${e.traceId}:${e.spanId} ${e.found}`).sort(), raw.exemplars.map((e) => `${e} ${there.has(e)}`).sort());
      for (const e of exemplars) if (e.found && !session.trace(e.traceId).spans.some((s) => s.spanId === e.spanId)) checks['RG-ACC-015 exemplars'].problems.push(`${file}  ${e.spanId} leads nowhere`);
    }

    // RG-015: what the page says of an answer, against the row of the scorecard
    const check = checks['RG-015 answer'];
    for (const kind of Object.keys(rows)) {
      const answer = kind === 'the baseline' ? readFileSync(path.join(work, 'baseline', `${meta.bundleId}.answer.json`)) : answerOf(kind, key, meta.bundleId);
      session.openAnswer(typeof answer === 'string' ? new TextEncoder().encode(answer) : new Uint8Array(answer));
      const { rank, service_rank, first_suspect, false_alarm } = session.readAnswer();
      const row = rows[kind].get(meta.bundleId);
      const control = row.kind === 'negative_control';
      // the row of a negative control has no false alarm of its own: it is a suspect named where there is nothing to find
      const wanted = { rank: row.rank, service_rank: row.service_rank, first_suspect: row.first_suspect, false_alarm: control ? row.first_suspect === 'other' : null };
      const got = { rank, service_rank, first_suspect, false_alarm };
      check.queries += 1;
      check.telling += 1;
      if (row.rank !== null) check.kept += 1;
      if (JSON.stringify(got) !== JSON.stringify(wanted)) check.problems.push(`${file}  ${kind}: ${JSON.stringify(got)}, the scorecard has ${JSON.stringify(wanted)}`);
    }
    process.stdout.write(process.stdout.isTTY ? `\r${bundles} bundles` : '');
  }

  // RG-ACC-005: the micro-fixture of Rootproof's golden cases, each suspect classed by the page and by `inspect`, and each row
  // Vite takes a path with `/` on every system
  const rootproof = (file) => vite.ssrLoadModule(`/@fs/${path.join(root, '..', 'rootproof', file).replaceAll('\\', '/')}`);
  const fixtures = await rootproof('tests/fixtures.ts');
  const { score: scoreAnswers } = await rootproof('src/core/scorer.ts');
  const { inspect } = await rootproof('src/core/inspect.ts');
  const { CLI_LIMITS } = await rootproof('src/core/archive.ts');
  const small = fixtures.microFixture();
  const nothing = (b) => fixtures.answer(b, 'nothing_found');
  const GOLDEN = {
    'G1 oracle': (b) => (b.origin ? fixtures.answer(b, 'found', [b.origin]) : nothing(b)),
    'G2 service only': (b) => (b.origin ? fixtures.answer(b, 'found', [b.service]) : nothing(b)),
    'G3 misled': (b) => (b.origin ? fixtures.answer(b, 'found', [b.decoyId, 'someone_else', b.origin]) : nothing(b)),
    'G4 false alarms': (b) => fixtures.answer(b, 'found', [b.origin ?? 'anything']),
    'G5 abstains': nothing,
  };
  const golden = checks['RG-ACC-005 golden'];
  for (const [name, answerTo] of Object.entries(GOLDEN)) {
    const answers = small.map(answerTo);
    const bytes = (value) => new TextEncoder().encode(JSON.stringify(value));
    const { scorecard } = scoreAnswers({
      bundles: small.map((b) => ({ name: b.file, bytes: b.bytes })), indexText: null, answers: answers.map((a, i) => ({ name: `${i}.json`, bytes: bytes(a) })),
      set: null, kind: 'public', unseen: null, scorerVersion: 'oracle', validators: fixtures.validators, limits: CLI_LIMITS,
    });
    small.forEach((b, i) => {
      const session = new BundleSession();
      session.openBundle(b.file, b.bytes);
      session.openAnswer(bytes(answers[i]));
      session.setKeyVisible(true);
      const { classes, rank, service_rank, first_suspect } = session.readAnswer();
      const row = scorecard.rows.find((r) => r.bundle_id === b.bundleId);
      const seen = inspect({ file: b.file, bytes: b.bytes, answer: () => ({ file: 'a', value: answers[i] }), validators: fixtures.validators, limits: CLI_LIMITS });
      const got = JSON.stringify([classes, rank, service_rank, first_suspect]);
      const wanted = JSON.stringify([seen.answer.suspects.map((s) => s.class), row.rank, row.service_rank, row.first_suspect]);
      golden.queries += 1;
      golden.telling += 1;
      golden.kept += row.rank === null ? 0 : 1;
      if (got !== wanted) golden.problems.push(`${name}, ${b.file}: ${got}, the scorer has ${wanted}`);
    });
  }
} finally {
  await vite.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`${process.stdout.isTTY ? '\r' : ''}${bundles} bundles, against rootlab prepare, rootlab score and a brute force over traces.otlp.json\n`);
let failed = 0;
for (const [name, { queries, kept, telling, problems }] of Object.entries(checks)) {
  // a check that asked nothing, or only what keeps every trace or none, has shown nothing
  // a folder whose bundles have no logs or metrics says nothing of them
  if (queries === 0 && /ACC-01[45]/.test(name)) {
    console.log(`----  ${name.padEnd(21)} the bundles have none`);
    continue;
  }
  const passed = problems.length === 0 && telling > 0;
  if (!passed) failed += 1;
  const WORDS = {
    'RG-015 answer': ['answers', 'name the cause'],
    'RG-ACC-005 golden': ['answers', 'name the cause'],
    'RG-ACC-010 scorecard': ['rows   ', 'name the cause'],
    'RG-ACC-014 logs': ['spans  ', 'log records'],
    'RG-ACC-015 exemplars': ['bundles', 'exemplars'],
  };
  const of = WORDS[name] ?? ['queries', 'traces to keep'];
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name.padEnd(21)} ${String(queries).padStart(5)} ${of[0]}, ${String(kept).padStart(7)} ${of[1]}${problems.length ? `, ${problems.length} wrong` : ''}`);
  for (const p of problems.slice(0, 3)) console.log(`        ${p.slice(0, 220)}`);
  if (problems.length > 3) console.log(`        and ${problems.length - 3} more`);
}
console.log(failed ? `\nFAIL: ${failed} of ${Object.keys(checks).length} checks` : '\nOK: every filter keeps the traces that the references keep, and every answer reads as the scorecard has it');
process.exit(failed ? 1 : 0);
