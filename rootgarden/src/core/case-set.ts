/**
 * An opened folder: its cases, the answers of each tool and the scorecards (RG-002, RG-016, RG-017). It runs in the worker and
 * reads a file only when it is needed.
 *
 * A folder tells about the answer keys without opening one: a file name can name the fault, `index.json` lists the faults, and
 * the order of the names groups them. So the page gets bundle ids only, sorted by id (RG-014). Of a blind folder nothing is
 * read but `blind-index.json`, the telemetry, answers and scorecards: a `ground-truth.json` in a folder is never read, and in
 * a held-out folder no bundle is either.
 */

import { sha256Hex } from '../../../rootproof/src/core/sha256.ts';
import type { Row, Scorecard } from '../../../rootproof/src/core/types.ts';
import validateIndex from '../generated/bundle-index-schema.validate.js';
import validateScorecard from '../generated/scorecard-schema.validate.js';
import type { CardView, CaseRow, SetFile, SetView } from './types.ts';
import { GardenError } from './utf8.ts';

export type { SetFile } from './types.ts';

const MAX_FILES = 50_000;
const MAX_JSON_BYTES = 20 * 1000 * 1000;
const BUNDLE_ID = /^[0-9a-f]{12}$/;
/** Files of the formats that are neither an answer nor a scorecard, by name: they are not read to find that out. */
const NO_ANSWER = /^(ground-truth|manifest|index|blind-index|query|tabular|comparison|package|package-lock|tsconfig)\.json$|\.otlp\.json$/i;
/** JSON files read at one time. */
const AT_ONCE = 32;

export async function bytesOf(file: SetFile['file']): Promise<Uint8Array> {
  return ArrayBuffer.isView(file) ? file : new Uint8Array(await file.arrayBuffer());
}
const sizeOf = (file: SetFile['file']): number => (ArrayBuffer.isView(file) ? file.length : file.size);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const folderOf = (path: string): string => path.slice(0, path.length - baseName(path).length);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

async function readJson(file: SetFile['file']): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await bytesOf(file)));
  } catch {
    return undefined;
  }
}

interface Named {
  name: string;
  version: string;
}
const namedText = (n: Named): string => `${n.name} ${n.version}`;
const isNamed = (v: unknown): v is Named => isRecord(v) && typeof v.name === 'string' && typeof v.version === 'string';
/** One tool, run one way, as scoring tells them apart (scoring.md section 1). */
const toolKey = (tool: Named, adapter: Named | null | undefined): string =>
  JSON.stringify([tool.name, tool.version, adapter ? [adapter.name, adapter.version] : null]);

interface Tool {
  key: string;
  tool: Named;
  adapter: Named | null;
  /** The answer files of the tool by bundle id, the first by path when there are more. */
  answers: Map<string, SetFile>;
}

interface IndexEntry {
  bytes: number;
  sha256: string;
}

interface Zip {
  file: SetFile;
  /** From the end of its name, as Rootplant writes it; null when the name does not end so. */
  bundleId: string | null;
  entry: IndexEntry | null;
}

interface BlindCase {
  bundleId: string;
  targetOutcome: string;
  traces: SetFile | null;
  signals: SetFile[];
}

interface Card {
  label: string;
  card: Scorecard;
}

/** A case of the list: a row of the scorecard that shows, or else a bundle or a blind case of the folder. */
interface Case {
  bundleId: string | null;
  row: Row | null;
  zip: Zip | null;
  blind: BlindCase | null;
}

export class CaseSet {
  private readonly name: string;
  private readonly heldOut: boolean;
  private readonly blind: BlindCase[] | null;
  private readonly zips: Zip[];
  private readonly tools: Tool[];
  private readonly cards: Card[];
  private readonly notes: string[];
  /** The cases of the list that shows. */
  private cases: Case[] = [];

  private constructor(parts: { name: string; heldOut: boolean; blind: BlindCase[] | null; zips: Zip[]; tools: Tool[]; cards: Card[]; notes: string[] }) {
    this.name = parts.name;
    this.heldOut = parts.heldOut;
    this.blind = parts.blind;
    this.zips = parts.zips;
    this.tools = parts.tools;
    this.cards = parts.cards;
    this.notes = parts.notes;
    this.view(this.cards.length > 0 ? 0 : null);
  }

  /** Finds out what the files are. `check` throws when the reader of the page has opened something else since. */
  static async open(name: string, files: readonly SetFile[], check: () => void = () => {}): Promise<CaseSet> {
    if (files.length > MAX_FILES) throw new GardenError('invalid_folder', `the folder holds ${files.length} files, more than ${MAX_FILES}`);
    const sorted = [...files].sort((a, b) => byText(a.path, b.path));
    const byPath = new Map(sorted.map((f) => [f.path, f]));
    const notes: string[] = [];

    // A blind folder that says held-out decides for the whole folder, whatever lies beside it (RG-017)
    const blinds: Array<{ at: string; heldOut: boolean; cases: BlindCase[] }> = [];
    for (const f of sorted.filter((x) => baseName(x.path) === 'blind-index.json')) {
      const index = await readJson(f.file);
      if (!isRecord(index) || !Array.isArray(index.cases)) {
        notes.push(`${f.path} is not a blind index.`);
        continue;
      }
      const at = folderOf(f.path);
      const cases = index.cases.flatMap((c): BlindCase[] => {
        if (!isRecord(c) || typeof c.bundle_id !== 'string' || !BUNDLE_ID.test(c.bundle_id)) return [];
        const traces = byPath.get(`${at}cases/${c.bundle_id}/traces.otlp.json`) ?? null;
        const signals = ['logs', 'metrics'].flatMap((name) => byPath.get(`${at}cases/${c.bundle_id}/${name}.otlp.json`) ?? []);
        return [{ bundleId: c.bundle_id, targetOutcome: String(c.target_outcome ?? ''), traces, signals }];
      });
      // anything but a plain false is taken for held-out: the mistake that shows too little is the better one
      blinds.push({ at, heldOut: index.held_out !== false, cases });
    }
    const heldOutFolder = blinds.find((b) => b.heldOut);
    const zipFiles = heldOutFolder ? [] : sorted.filter((f) => /\.zip$/i.test(f.path));
    const blind = heldOutFolder ?? (zipFiles.length === 0 ? blinds[0] : undefined);
    if (heldOutFolder && sorted.some((f) => /\.zip$/i.test(f.path))) notes.push('The folder is held-out: the .zip files in it are left alone.');
    if (blind?.cases.some((c) => c.traces === null)) notes.push('Some cases hold no traces: they were prepared as tables only.');

    const entries = new Map<string, IndexEntry>();
    const indexed = new Set<string>();
    if (zipFiles.length > 0) {
      for (const f of sorted.filter((x) => baseName(x.path) === 'index.json')) {
        const at = folderOf(f.path);
        if (!zipFiles.some((z) => folderOf(z.path) === at)) continue;
        const index = await readJson(f.file);
        if (!validateIndex(index)) {
          notes.push(`${f.path} does not hold to its schema, so the bundles beside it are not checked against it.`);
          continue;
        }
        indexed.add(at);
        for (const e of (index as { bundles: Array<IndexEntry & { file: string }> }).bundles) entries.set(at + e.file, { bytes: e.bytes, sha256: e.sha256 });
      }
      const strangers = zipFiles.filter((z) => indexed.has(folderOf(z.path)) && !entries.has(z.path)).length;
      if (strangers > 0) notes.push(`${strangers} of the bundles are not in the index.json beside them.`);
      const gone = [...entries.keys()].filter((path) => !byPath.has(path)).length;
      if (gone > 0) notes.push(`index.json lists ${gone} bundles that are not in the folder.`);
    }
    const zips = zipFiles.map((file): Zip => ({ file, bundleId: /-([0-9a-f]{12})\.zip$/i.exec(file.path)?.[1]?.toLowerCase() ?? null, entry: entries.get(file.path) ?? null }));

    // Answers and scorecards have no fixed name, so the JSON files that can be one are read
    const tools = new Map<string, Tool>();
    const cards: Card[] = [];
    let doubles = 0;
    const candidates = sorted.filter((f) => /\.json$/i.test(f.path) && !NO_ANSWER.test(baseName(f.path)) && sizeOf(f.file) <= MAX_JSON_BYTES);
    for (let from = 0; from < candidates.length; from += AT_ONCE) {
      const part = candidates.slice(from, from + AT_ONCE);
      const values = await Promise.all(part.map((f) => readJson(f.file)));
      check();
      part.forEach((f, i) => {
        const value = values[i];
        if (!isRecord(value)) return;
        if ('scorecard_version' in value) {
          if (validateScorecard(value)) cards.push({ label: f.path, card: value as unknown as Scorecard });
          else notes.push(`${f.path} is not a scorecard that this version reads.`);
          return;
        }
        if (!('answer_version' in value) || typeof value.bundle_id !== 'string' || !isNamed(value.tool)) return;
        const adapter = isNamed(value.adapter) ? value.adapter : null;
        const key = toolKey(value.tool, adapter);
        let tool = tools.get(key);
        if (!tool) tools.set(key, (tool = { key, tool: value.tool, adapter, answers: new Map() }));
        if (tool.answers.has(value.bundle_id)) doubles += 1;
        else tool.answers.set(value.bundle_id, f);
      });
    }
    if (doubles > 0) notes.push(`${doubles} answers are there more than once for one tool and bundle: the first by path is used.`);
    if (!blind && zips.length === 0 && cards.length === 0) {
      throw new GardenError('invalid_folder', 'the folder holds no bundle (.zip), no blind folder and no scorecard');
    }
    return new CaseSet({ name, heldOut: Boolean(blind?.heldOut), blind: blind?.cases ?? null, zips, tools: [...tools.values()], cards, notes });
  }

  /** A set that is one scorecard, for the bundles to be opened later. */
  static async ofCard(fileName: string, file: SetFile['file']): Promise<CaseSet> {
    const set = new CaseSet({ name: fileName, heldOut: false, blind: null, zips: [], tools: [], cards: [], notes: [] });
    await set.addCard(fileName, file);
    return set;
  }

  /** Adds a scorecard from another place and gives its number. */
  async addCard(fileName: string, file: SetFile['file']): Promise<number> {
    const value = await readJson(file);
    if (!isRecord(value) || !('scorecard_version' in value)) throw new GardenError('invalid_scorecard', 'it is not a scorecard.json of rootlab score');
    if (!validateScorecard(value)) {
      const first = validateScorecard.errors?.[0];
      throw new GardenError('invalid_scorecard', `it does not hold to scorecard.schema.json${first ? ` at ${first.instancePath || '/'}: ${first.message ?? first.keyword}` : ''}`);
    }
    this.cards.push({ label: fileName, card: value as unknown as Scorecard });
    return this.cards.length - 1;
  }

  get cardCount(): number {
    return this.cards.length;
  }

  /** The list for one scorecard, or for the folder itself. */
  view(cardAt: number | null): SetView {
    const chosen = cardAt === null ? null : (this.cards[cardAt] ?? null);
    const cardHeldOut = chosen?.card.dataset.kind === 'held-out';
    const heldOut = this.heldOut || cardHeldOut;
    // the row of a case says how an answer reads against the key, so a held-out folder shows none (RG-017)
    const rows = chosen && !this.heldOut ? (chosen.card.rows ?? []) : null;
    const fromFolder = (): Case[] =>
      this.blind
        ? this.blind.map((blind) => ({ bundleId: blind.bundleId, row: null, zip: null, blind }))
        : this.zips.map((zip) => ({ bundleId: zip.bundleId, row: null, zip, blind: null }));
    // of two archives with one id or one name, the first by path
    const zipOf = new Map([...this.zips].reverse().map((z) => [z.bundleId ?? baseName(z.file.path), z]));
    const blindOf = new Map(this.blind?.map((b) => [b.bundleId, b]));
    const cases = rows
      ? rows.map((row): Case => ({
          bundleId: row.bundle_id,
          row,
          zip: zipOf.get(row.bundle_id) ?? zipOf.get(row.file) ?? null,
          blind: blindOf.get(row.bundle_id) ?? null,
        }))
      : fromFolder();
    this.cases = cases.sort((a, b) => byText(a.bundleId ?? '~', b.bundleId ?? '~'));
    const cardKey = chosen ? toolKey(chosen.card.tool, chosen.card.adapter) : null;
    const cardTool = this.tools.findIndex((t) => t.key === cardKey);
    const notes = [...this.notes];
    if (rows && !cardHeldOut) {
      const there = this.zips.length || this.blind?.length || 0;
      const others = there - this.cases.filter((c) => c.zip ?? c.blind).length;
      if (others > 0) notes.push(`${others} cases of the folder are not in this scorecard.`);
    }
    return {
      name: this.name,
      kind: this.blind ? 'blind' : 'bundles',
      heldOut,
      cases: this.cases.map((c): CaseRow => ({
        bundleId: c.bundleId,
        hasBundle: Boolean(c.zip ?? c.blind?.traces),
        verdict: c.row && { kind: c.row.kind, rank: c.row.rank, serviceRank: c.row.service_rank, firstSuspect: c.row.first_suspect },
        answers: c.bundleId === null ? [] : this.tools.flatMap((t, i) => (t.answers.has(c.bundleId!) ? [i] : [])),
      })),
      tools: this.tools.map((t) => ({ label: namedText(t.tool), adapter: t.adapter && namedText(t.adapter) })),
      cards: this.cards.map(({ label, card }): CardView => ({
        label,
        tool: namedText(card.tool),
        adapter: card.adapter ? namedText(card.adapter) : null,
        set: card.dataset.name,
        heldOut: card.dataset.kind === 'held-out',
        scoringVersion: card.scoring_version,
        scorer: namedText(card.scorer),
        totals: { with_cause: card.totals.with_cause, negative_controls: card.totals.negative_controls.all },
        rows: card.rows?.length ?? 0,
      })),
      card: chosen ? cardAt : null,
      cardTool: cardTool < 0 ? null : cardTool,
      notes,
    };
  }

  private caseAt(at: number): Case {
    const found = this.cases[at];
    if (!found) throw new GardenError('invalid_folder', 'the list holds no such case');
    return found;
  }

  isBlind(at: number): boolean {
    return this.caseAt(at).blind !== null;
  }

  /** The archive of a case, when index.json says the same of it. `expected` is the bundle it has to be. */
  async bundleOf(at: number, checkSize: (bytes: number) => void = () => {}): Promise<{ bytes: Uint8Array; expected: string | null }> {
    const { zip, row, bundleId } = this.caseAt(at);
    if (!zip) throw new GardenError('missing_file', `${row?.file ?? 'the bundle'} is not in the folder, so case ${bundleId} cannot be opened`);
    checkSize(sizeOf(zip.file.file));
    const bytes = await bytesOf(zip.file.file);
    if (zip.entry && (zip.entry.bytes !== bytes.length || zip.entry.sha256 !== sha256Hex(bytes))) {
      throw new GardenError('invalid_folder', 'the bundle is not the bytes that index.json says');
    }
    return { bytes, expected: bundleId };
  }

  /** The telemetry of a blind case. */
  blindOf(at: number): { bundleId: string; targetOutcome: string; heldOut: boolean; traces: SetFile['file']; signals: SetFile[] } {
    const { blind } = this.caseAt(at);
    if (!blind?.traces) throw new GardenError('missing_file', 'the case holds no traces.otlp.json: it was prepared as a table only');
    return { bundleId: blind.bundleId, targetOutcome: blind.targetOutcome, heldOut: this.heldOut, traces: blind.traces.file, signals: blind.signals };
  }

  /** The answer of a tool to a case, or null when the folder has none. */
  async answerOf(at: number, tool: number): Promise<{ fileName: string; bytes: Uint8Array } | null> {
    const { bundleId } = this.caseAt(at);
    const file = bundleId === null ? undefined : this.tools[tool]?.answers.get(bundleId);
    return file ? { fileName: file.path, bytes: await bytesOf(file.file) } : null;
  }
}
