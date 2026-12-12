#!/usr/bin/env node
// The file check: `node scripts/check.mjs`. It reads the files of today (tracked, plus new files git does not ignore) and
// fails on anything that must never ship in Rootproof. It needs git and Node.js, and changes nothing.
// Each rule has an id, a sentence that says what it protects, and its own code. RULES is the only place a check is
// written; SECURITY.md names these ids.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate as generateValidators } from './compile-schemas.mjs';
import { LOCAL_PATH, MAIL, MAIL_OK, SECRETS } from './patterns.mjs';

// The package's own folder, not the repository's: this package lives in a folder of the rootlab repository
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .filter((f) => !f.endsWith('package-lock.json'));
const BINARY = /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|zip|gz|pdf)$/i;
const read = (f) => readFileSync(path.join(root, f), 'utf8');
// The check scripts hold the patterns themselves, so they are left out
const textFiles = files.filter((f) => !BINARY.test(f) && !/^scripts\/(check|patterns)\.mjs$/.test(f));
// Code of the package: what runs in the command and, from phase C, in the browser
const sourceCode = files.filter((f) => /^src\/.*\.(ts|js)$/.test(f) && !f.endsWith('.d.ts'));
// The code that scores and compares, and the command around it (PRF-SEC-005)
const scorerCode = [...sourceCode, ...files.filter((f) => /^bin\/.*\.mjs$/.test(f))];

/** Lines of a file that match a pattern, as "file:line  text". */
function hits(file, re, allow = () => false) {
  const out = [];
  read(file)
    .split('\n')
    .forEach((line, i) => {
      if (re.test(line) && !allow(line)) out.push(`${file}:${i + 1}  ${line.trim().slice(0, 100)}`);
    });
  return out;
}

// Each allowed address is matched whole, so a longer address that starts the same way is not let through
const URL_ALLOWED = [
  /^https:\/\/rootplant\.ordinance\.eu\/schemas\/rootplant\/v1\/[a-z-]+\.schema\.json$/, // the schema ids of this repository
  /^https:\/\/json-schema\.org\/draft\/2020-12\/schema$/, // the JSON Schema dialect id inside the compiled validators
  /^https:\/\/github\.com\/otrobonita\/rootlab$/, // link to the public source repository, never fetched
];

/** Keys the code keeps in a browser: storage keys and the name of an offline cache. */
function storageKeysInCode() {
  const keys = new Set();
  for (const f of sourceCode) {
    const text = read(f);
    if (!/localStorage|sessionStorage|caches\./.test(text)) continue;
    for (const m of text.matchAll(/['"`](rootproof[.-][A-Za-z0-9.-]*)['"`]/g)) {
      keys.add(m[1].startsWith('rootproof-shell-') ? 'rootproof-shell-<version>' : m[1]);
    }
  }
  return keys;
}

const RULES = {
  'scorer-offline': {
    what: 'The scorer and the command start no process, load no adapter and open no connection (PRF-SEC-005, SC-005).',
    run: () =>
      scorerCode.flatMap((f) =>
        hits(
          f,
          /['"]node:(child_process|cluster|worker_threads|https?|http2|net|tls|dgram|dns|vm)['"]|\b(fetch|spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\(|XMLHttpRequest|new WebSocket|sendBeacon|new EventSource|\.listen\(|adapters\//,
        ),
      ),
  },
  'no-html-strings': {
    what: 'Code never parses HTML from a string or runs a string as code (PRF-SEC-001).',
    run: () =>
      sourceCode.flatMap((f) => hits(f, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/)),
  },
  'no-remote-urls': {
    what: 'Code names no server outside this computer, so nothing loads from another server (PRF-SEC-002).',
    run: () =>
      sourceCode.flatMap((f) =>
        // A line passes only when every address on it is one of the allowed ones, matched whole
        hits(f, /https?:\/\//, (line) =>
          (line.match(/https?:\/\/[^\s'"`)>,\]]+/g) || []).every((url) => URL_ALLOWED.some((re) => re.test(url))),
        ),
      ),
  },
  'storage-documented': {
    what: 'SECURITY.md lists every key the code keeps in a browser, and no key the code no longer uses.',
    run: () => {
      const used = storageKeysInCode();
      const listed = new Set([...read('SECURITY.md').matchAll(/^\| `(rootproof[.-][^`]*)` \|/gm)].map((m) => m[1]));
      return [
        ...[...used].filter((k) => !listed.has(k)).map((k) => `SECURITY.md  does not list the key ${k}`),
        ...[...listed].filter((k) => !used.has(k)).map((k) => `SECURITY.md  lists ${k}, which the code no longer uses`),
      ];
    },
  },
  'exact-versions': {
    what: 'Every dependency is pinned to one exact version, and the Node.js version is declared.',
    run: () => {
      const pkg = JSON.parse(read('package.json'));
      const out = [];
      for (const field of ['dependencies', 'devDependencies']) {
        for (const [name, version] of Object.entries(pkg[field] ?? {})) {
          if (!/^\d+\.\d+\.\d+$/.test(version)) out.push(`package.json  ${field}.${name} is "${version}", not one exact version`);
        }
      }
      if (!pkg.engines?.node) out.push('package.json  engines.node is not set');
      return out;
    },
  },
  'schemas-compiled': {
    what: 'The precompiled schema validators match the schemas, so what runs is what the schemas say.',
    run: () =>
      [...generateValidators()]
        .filter(([file, text]) => !files.includes(file) || read(file) !== text)
        .map(([file]) => `${file}  is out of date: run node scripts/compile-schemas.mjs`),
  },
  'version-from-git': {
    what: 'The version comes from Git (scripts/version.mjs): no version number is typed in package.json or the code.',
    run: () => {
      const out = [];
      const version = JSON.parse(read('package.json')).version;
      if (version !== '0.0.0') out.push(`package.json  version is ${version}: it stays 0.0.0, because the version is the Git tag or commit`);
      for (const f of sourceCode.filter((x) => x !== 'src/core/version.ts')) {
        // the version of Rootproof itself; the version of a data format is data, and stays in text
        const typed = /(?:rootproof_?[Vv]ersion|scorer_?[Vv]ersion|ROOTPROOF_VERSION)\s*=\s*'[^']*\d[^']*'/.exec(read(f));
        if (typed) out.push(`${f}  a version typed by hand: ${typed[0]}`);
      }
      return out;
    },
  },
  'notice-complete': {
    what: 'NOTICE.md lists every package the built command bundles, with the version the lockfile installs.',
    run: () => {
      const lock = JSON.parse(read('package-lock.json'));
      const notice = read('NOTICE.md');
      return Object.entries(lock.packages)
        .filter(([key, info]) => key && !info.dev)
        .map(([key, info]) => [key.replace(/^.*node_modules\//, ''), info.version])
        .filter(([name, version]) => !notice.includes(`| \`${name}\` | ${version} |`))
        .map(([name, version]) => `NOTICE.md  ${name} ${version} is not listed`);
    },
  },
  'no-local-paths': {
    what: "No file holds a path of someone's computer.",
    run: () => textFiles.flatMap((f) => hits(f, LOCAL_PATH)),
  },
  'no-secrets': {
    what: 'No file holds a private key, a token or a password with a value.',
    run: () => textFiles.flatMap((f) => SECRETS.flatMap(([re, what]) => hits(f, re).map((h) => `${h}  (${what})`))),
  },
  'no-personal-addresses': {
    what: 'No file holds the email address of a person.',
    run: () =>
      textFiles.flatMap((f) =>
        hits(f, new RegExp(MAIL.source), (line) =>
          (line.match(MAIL) || []).every((m) => MAIL_OK.test(m) || /\.(png|svg|woff2|json|js|ts)$/.test(m)),
        ),
      ),
  },
  'no-env-files': {
    what: 'No environment file is part of the repository: secrets live in a secrets manager.',
    run: () => files.filter((f) => /(^|\/)\.env(?!\.example$)/.test(f)).map((f) => `${f}  an environment file`),
  },
};

let failed = 0;
for (const [id, rule] of Object.entries(RULES)) {
  const found = rule.run();
  if (found.length === 0) {
    console.log(`ok    ${id}`);
    continue;
  }
  failed += found.length;
  console.log(`FAIL  ${id}: ${rule.what}`);
  for (const h of found) console.log(`        ${h}`);
}
console.log(`\n${files.length} files read, ${Object.keys(RULES).length} rules.`);
console.log(failed ? `${failed} problems` : 'OK');
process.exit(failed ? 1 : 0);
