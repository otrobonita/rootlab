#!/usr/bin/env node
// Posts each case of a blind folder to a tool that listens on HTTP and writes its answers (rootproof-spec.md section 6.2,
// AD-001..010).
//
//   node http-adapter.mjs --blind <dir> --out <answers-dir> --url <http(s)://...> --tool-name <n> --tool-version <v>
//     [--timeout-ms 30000] [--allow-remote] [--setting k=v ...] [--force]
//
// Each case is one POST of `{ "bundle_id", "target_outcome", "traces_otlp_jsonl" }` (the text of traces.otlp.json), as JSON.
// The reply is the answer, one JSON object, by the same contract as cli-adapter.mjs: at least `status` and `suspects`; the
// adapter writes `answer_version`, `bundle_id`, `target_outcome`, `tool` and `adapter`.
//
// The address must be on loopback: 127.0.0.0/8, [::1], or the name localhost, which is taken as it is written and never
// looked up. Any other name or address needs --allow-remote, and is refused for a blind folder made with --held-out even
// with it (PRF-BLD-005). A refusal stops the adapter with exit code 2 before any request is sent.
// A reply that is not 2xx (a redirect is not followed, so a case never goes to another address), a time-out, or a reply
// that is not a valid answer gives an answer of status error, and the next case runs (AD-008).
// The address is not written into the answers, since it may hold a key.
import { readFileSync } from 'node:fs';
import { adapterVersion, commonOptions, completeAnswer, errorAnswer, main, parseArgs, readBlindIndex, readCase, runCases, UsageError } from './common.mjs';

const NAME = 'rootproof-http-adapter';
const MAX_REPLY = 16 * 1024 * 1024;

/** Whether a URL's host is loopback, by its literal form only. The URL parser has already turned 127.1 into 127.0.0.1. */
function isLoopback(url) {
  const host = url.hostname;
  if (host === 'localhost' || host === '[::1]') return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return v4 !== null && v4[1] === '127' && v4.slice(2).every((n) => Number(n) <= 255);
}

function checkUrl(text, allowRemote, heldOut) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new UsageError(`--url "${text}" is not an address.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UsageError('--url must start with http:// or https://.');
  if (isLoopback(url)) return url;
  if (heldOut) {
    throw new UsageError(`Refused: the blind folder is held out, and ${url.hostname} is not a loopback address. A held-out set is never sent off this computer, even with --allow-remote (PRF-BLD-005).`);
  }
  if (!allowRemote) throw new UsageError(`Refused: ${url.hostname} is not a loopback address. Give --allow-remote to send the cases to it.`);
  return url;
}

async function run(argv) {
  const { flags } = parseArgs(argv, {
    blind: 'string', out: 'string', url: 'string', 'tool-name': 'string', 'tool-version': 'string', 'timeout-ms': 'string', 'allow-remote': 'boolean', force: 'boolean',
  });
  const common = commonOptions(flags);
  if (typeof flags.url !== 'string') throw new UsageError('Give --url.');
  const index = readBlindIndex(common.blind);
  const url = checkUrl(flags.url, flags['allow-remote'] === true, index.held_out);
  const opts = {
    ...common,
    adapterName: NAME,
    adapterVersion: adapterVersion(),
    adapterSettings: { timeout_ms: common.timeoutMs, remote: !isLoopback(url) },
  };
  await runCases(opts, index, async (c) => {
    const { query, traces } = readCase(common.blind, c);
    let jsonl;
    try {
      jsonl = readFileSync(traces, 'utf8');
    } catch {
      return errorAnswer(opts, query, 'The case has no traces.otlp.json.');
    }
    const body = JSON.stringify({ bundle_id: query.bundle_id, target_outcome: query.target_outcome, traces_otlp_jsonl: jsonl });
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), common.timeoutMs);
    let text;
    try {
      const reply = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, redirect: 'manual', signal: abort.signal });
      if (reply.status < 200 || reply.status > 299) {
        await reply.body?.cancel();
        return errorAnswer(opts, query, `The tool replied with HTTP status ${reply.status}.`);
      }
      text = await reply.text();
    } catch (err) {
      if (abort.signal.aborted) return errorAnswer(opts, query, `The tool did not answer within the time limit of ${common.timeoutMs} ms.`);
      // only the kind of failure: the message of a network error may name the address
      return errorAnswer(opts, query, `The request failed (${err?.cause?.code ?? err?.name ?? 'error'}).`);
    } finally {
      clearTimeout(timer);
    }
    if (text.length > MAX_REPLY) return errorAnswer(opts, query, `The reply is longer than ${MAX_REPLY} characters.`);
    let given;
    try {
      given = JSON.parse(text);
    } catch {
      return errorAnswer(opts, query, 'The reply is not JSON.');
    }
    return completeAnswer(opts, query, given);
  });
}

main(NAME, run);
