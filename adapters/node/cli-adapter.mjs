#!/usr/bin/env node
// Runs any command once per case of a blind folder and writes its answers (rootproof-spec.md section 6.2, AD-001..009).
//
//   node cli-adapter.mjs --blind <dir> --out <answers-dir> --tool-name <n> --tool-version <v>
//     [--timeout-ms 30000] [--setting k=v ...] [--force] -- <command> [args...]
//
// For each case the adapter copies only traces.otlp.json and query.json into a new temporary folder, and runs the command
// there, without a shell. The arguments may hold {case_dir}, {traces}, {query} and {answer}, which become paths in that folder.
//
// The answer contract: the command prints its answer as one JSON object on stdout, or, when an argument holds {answer},
// writes it to that file and stdout is not read. The object holds at least `status` and `suspects`
// (schema/answer.schema.json); the adapter writes `answer_version`, `bundle_id`, `target_outcome`, `tool` and `adapter`.
// A time-out, an exit code other than 0, output that is not a valid answer, or a failure to start gives an answer of status
// error, and the next case runs (AD-003, AD-008).
//
// On Windows a command that is a .cmd or .bat file needs its interpreter named, as `cmd /c tool.cmd`, because no shell is used.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { adapterVersion, commonOptions, completeAnswer, errorAnswer, main, parseArgs, readBlindIndex, readCase, runCases, UsageError } from './common.mjs';

const NAME = 'rootproof-cli-adapter';
const MAX_OUTPUT = 16 * 1024 * 1024;
// how long to wait for the streams to close once the process tree is killed
const AFTER_KILL_MS = 5000;

/** Kills a process and every process it started: taskkill /T on Windows, the process group elsewhere. */
function killTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }
}

/** Runs the command in `cwd`; resolves with what happened, never rejects. */
function runCommand(command, args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    try {
      // detached on POSIX makes the child the leader of a group, so the whole group can be killed
      child = spawn(command, args, { cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ failed: `The command could not start: ${err.message}` });
      return;
    }
    const chunks = [];
    let size = 0;
    let why = null;
    let done = false;
    let fallback;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(fallback);
      resolve(result);
    };
    const stop = (reason) => {
      if (why !== null) return;
      why = reason;
      killTree(child);
      // a process that keeps the pipes open after the kill does not hold up the run
      fallback = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish({ failed: why });
      }, AFTER_KILL_MS);
    };
    const timer = setTimeout(() => stop(`The command ran past the time limit of ${timeoutMs} ms and was stopped.`), timeoutMs);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) stop(`The command wrote more than ${MAX_OUTPUT} bytes to stdout and was stopped.`);
      else chunks.push(chunk);
    });
    // stderr is the tool's own; it is drained and not copied into the answer
    child.stderr.resume();
    child.on('error', (err) => finish({ failed: `The command could not start: ${err.message}` }));
    child.on('close', (code, signal) => {
      if (why !== null) finish({ failed: why });
      else if (code !== 0) finish({ failed: code === null ? `The command was stopped by ${signal}.` : `The command exited with code ${code}.` });
      else finish({ stdout: Buffer.concat(chunks).toString('utf8') });
    });
  });
}

const PLACEHOLDER = /\{(case_dir|traces|query|answer)\}/g;

async function run(argv) {
  const { flags, command } = parseArgs(argv, { blind: 'string', out: 'string', 'tool-name': 'string', 'tool-version': 'string', 'timeout-ms': 'string', force: 'boolean' });
  const common = commonOptions(flags);
  if (command.length === 0) throw new UsageError('Give the command to run after --.');
  const index = readBlindIndex(common.blind);
  const usesAnswerFile = command.slice(1).some((a) => a.includes('{answer}'));
  const opts = {
    ...common,
    adapterName: NAME,
    adapterVersion: adapterVersion(),
    adapterSettings: { timeout_ms: common.timeoutMs, answer_from: usesAnswerFile ? 'file' : 'stdout' },
  };
  const work = mkdtempSync(path.join(tmpdir(), 'rootproof-cli-adapter-'));
  try {
    await runCases(opts, index, async (c) => {
      const { dir, query, traces } = readCase(common.blind, c);
      if (!existsSync(traces)) return errorAnswer(opts, query, 'The case has no traces.otlp.json.');
      // the command sees a folder of its own with the two files a fair test allows, and nothing else (AD-001)
      const caseDir = path.join(work, c.bundle_id);
      mkdirSync(caseDir);
      const paths = {
        case_dir: caseDir,
        traces: path.join(caseDir, 'traces.otlp.json'),
        query: path.join(caseDir, 'query.json'),
        answer: path.join(caseDir, 'answer.json'),
      };
      copyFileSync(traces, paths.traces);
      copyFileSync(path.join(dir, 'query.json'), paths.query);
      try {
        const args = command.slice(1).map((a) => a.replace(PLACEHOLDER, (_, key) => paths[key]));
        const result = await runCommand(command[0], args, caseDir, common.timeoutMs);
        if (result.failed) return errorAnswer(opts, query, result.failed);
        let text = result.stdout;
        if (usesAnswerFile) {
          if (!existsSync(paths.answer)) return errorAnswer(opts, query, 'The command wrote no answer file.');
          text = readFileSync(paths.answer, 'utf8');
        }
        let given;
        try {
          given = JSON.parse(text);
        } catch {
          return errorAnswer(opts, query, `The command's answer is not JSON${usesAnswerFile ? '' : ' on stdout'}.`);
        }
        return completeAnswer(opts, query, given);
      } finally {
        rmSync(caseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    });
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main(NAME, run);
