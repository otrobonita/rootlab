#!/usr/bin/env node
// The file check: `node scripts/check.mjs`. It reads the files of today (tracked, plus new files git does not ignore)
// and fails on anything that must never ship in Rootplant. It needs git and Node.js, and changes nothing.
// Each rule has an id, a sentence that says what it protects, and its own code. A rule without code, or code without
// a rule, cannot exist: RULES is the only place a check is written. SECURITY.md names these ids.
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
// The pipeline lives in the repository's own .github folder, one level up, and is read as part of this package's files
files.push(
  ...execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '../.github/workflows'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((f) => `../${f}`.replace(/^\.\.\/\.\.\//, '../')),
);
// Every file is read as text except the known binary kinds, so a file without an extension is checked too
const BINARY = /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|zip|gz|pdf)$/i;
const read = (f) => readFileSync(path.join(root, f), 'utf8');
// The check scripts hold the patterns themselves, so they are left out
const textFiles = files.filter((f) => !BINARY.test(f) && !/^scripts\/(check|history-check|patterns)\.mjs$/.test(f));
// Code that runs in the browser: the app, the generated validators and the service worker
const browserCode = files.filter((f) => (/^src\/.*\.(ts|js)$/.test(f) || /^public\/.*\.js$/.test(f)) && !f.endsWith('.d.ts'));
const styles = files.filter((f) => /^src\/.*\.css$/.test(f) || f === 'index.html');
// Data the app ships: content files and published data
const dataFiles = files.filter((f) => /^src\/.*\.(json|ya?ml)$/.test(f) || /^public\/.*\.json$/.test(f));
// Prose a reader of the app or the repository is told: it must not claim what nothing checks
const userText = files.filter(
  (f) => /\.md$/.test(f) || f === 'index.html' || /^src\/content\/.*\.ya?ml$/.test(f) || f === 'src/ui/about-modal.ts',
);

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
  /^http:\/\/www\.w3\.org\/2000\/svg$/, // the SVG namespace, never fetched
  /^https:\/\/opentelemetry\.io\/schemas\/\d+\.\d+\.\d+$/, // the OTel schemaUrl written into the data, never fetched
  /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/, // the default Send targets on this computer (connect-src allows loopback)
  /^https:\/\/rootplant\.ordinance\.eu\/schemas\/rootplant\/v1\/[a-z-]+\.schema\.json$/, // the schema ids of this repository
  /^https:\/\/json-schema\.org\/draft\/2020-12\/schema$/, // the JSON Schema dialect id inside the compiled validators
  /^https:\/\/github\.com\/otrobonita\/rootlab$/, // link to the public source repository, never fetched
];

/** Keys the app keeps in the browser: storage keys and the service worker's cache name. */
function storageKeysInCode() {
  const keys = new Set();
  for (const f of browserCode) {
    const text = read(f);
    if (!/localStorage|sessionStorage|caches\./.test(text)) continue;
    for (const m of text.matchAll(/['"`](rootplant[.-][A-Za-z0-9.-]*)['"`]/g)) {
      keys.add(m[1].startsWith('rootplant-shell-') ? 'rootplant-shell-<version>' : m[1]);
    }
  }
  return keys;
}

const RULES = {
  'no-html-strings': {
    what: 'Browser code never parses HTML from a string or runs a string as code.',
    run: () =>
      browserCode.flatMap((f) =>
        hits(f, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/),
      ),
  },
  'no-remote-urls': {
    what: 'Browser code and styles name no server outside this computer, so nothing loads from another server.',
    run: () =>
      [...browserCode, ...styles, ...dataFiles].flatMap((f) =>
        // A line passes only when every address on it is one of the allowed ones, matched whole
        hits(f, /https?:\/\//, (line) =>
          (line.match(/https?:\/\/[^\s'"`)>,\]]+/g) || []).every((url) => URL_ALLOWED.some((re) => re.test(url))),
        ),
      ),
  },
  'network-in-one-place': {
    what: 'Browser code reaches the network only from src/ui/analysis-targets.ts (Send) and public/sw.js (offline cache).',
    run: () =>
      browserCode
        .filter((f) => f !== 'src/ui/analysis-targets.ts' && f !== 'public/sw.js')
        .flatMap((f) => hits(f, /\bfetch\(|XMLHttpRequest|new WebSocket|sendBeacon|new EventSource/)),
  },
  'cli-apart': {
    what: 'The command line (src/cli, bin) and the page share only the core: neither imports the other, and the command line opens no connection.',
    run: () => {
      const cli = files.filter((f) => /^src\/cli\/.*\.ts$/.test(f) || /^bin\/.*\.mjs$/.test(f));
      const page = files.filter((f) => /^src\/(ui|worker|core)\/.*\.ts$/.test(f) || f === 'src/main.ts');
      return [
        ...cli.flatMap((f) => hits(f, /from\s+['"][^'"]*\/(ui|worker)\//)),
        ...cli.flatMap((f) => hits(f, /['"]node:(https?|http2|net|tls|dgram|dns)['"]|\bfetch\(|\.listen\(/)),
        ...page.flatMap((f) => hits(f, /from\s+['"][^'"]*\/cli\//)),
      ];
    },
  },
  'storage-documented': {
    what: 'SECURITY.md lists every key the app keeps in the browser, and no key the app no longer uses.',
    run: () => {
      const used = storageKeysInCode();
      const listed = new Set([...read('SECURITY.md').matchAll(/^\| `(rootplant[.-][^`]*)` \|/gm)].map((m) => m[1]));
      return [
        ...[...used].filter((k) => !listed.has(k)).map((k) => `SECURITY.md  does not list the key ${k}`),
        ...[...listed].filter((k) => !used.has(k)).map((k) => `SECURITY.md  lists ${k}, which the code no longer uses`),
      ];
    },
  },
  'no-data-urls': {
    what: 'Styles and pages use no data: URLs, so the Content-Security-Policy can allow same-origin images only.',
    run: () => styles.flatMap((f) => hits(f, /url\(\s*["']?data:|src=["']data:/)),
  },
  'no-local-paths': {
    what: "No file holds a path of someone's computer.",
    run: () =>
      textFiles.flatMap((f) => hits(f, LOCAL_PATH)),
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
  'no-claims': {
    what: 'Text for readers claims no conformity: no "compliant", "certified", "guaranteed" or "100 %".',
    // A word inside quotes or backticks is named, not claimed (as in AGENTS.md, which lists the words)
    run: () =>
      userText.flatMap((f) =>
        hits(f, /\b(?:compliant|certified|guarantee[sd]?|guaranteeing)\b|\b100 ?%/i, (line) =>
          !/\b(?:compliant|certified|guarantee[sd]?|guaranteeing)\b|\b100 ?%/i.test(line.replace(/`[^`]*`|"[^"]*"/g, '')),
        ),
      ),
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
  'notice-complete': {
    what: 'NOTICE.md lists every package the built app bundles, with the version the lockfile installs.',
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
  'schemas-compiled': {
    what: 'The precompiled schema validators match the schemas, so what runs is what the schemas say.',
    run: () =>
      [...generateValidators()]
        .filter(([file, text]) => !files.includes(file) || read(file) !== text)
        .map(([file]) => `${file}  is out of date: run node scripts/compile-schemas.mjs`),
  },
  pipeline: {
    what: 'The CI pipeline uses no third-party action, reads the repository only, and keeps event values out of commands.',
    run: () =>
      files
        .filter((f) => /^(\.\.\/)?\.github\/workflows\/.*\.ya?ml$/.test(f))
        .flatMap((f) => {
          const text = read(f);
          const out = hits(f, /^\s*-?\s*uses:/).map((h) => `${h}  (an action from another project)`);
          if (!/^permissions:\n {2}contents: read\s*$/m.test(text)) out.push(`${f}  permissions is not "contents: read"`);
          // An event value may only reach a step as an environment variable, or decide an `if:`
          out.push(
            ...hits(f, /\$\{\{/, (line) => /^\s+[A-Z_]+: \$\{\{[^}]*\}\}\s*$/.test(line) || /^\s+if:/.test(line)).map(
              (h) => `${h}  (an event value inside a command)`,
            ),
          );
          if (/https:\/\/[^"\s]*\$TOKEN|x-access-token:\$/.test(text.replace(/printf 'x-access-token:%s' "\$TOKEN"/g, ''))) {
            out.push(`${f}  the token is part of an address`);
          }
          return out;
        }),
  },
  'host-headers': {
    what: 'The host sends the headers of security-headers.json on every path: vercel.json holds exactly that list.',
    run: () => {
      const wanted = JSON.parse(read('security-headers.json'));
      const rules = JSON.parse(read('vercel.json')).headers ?? [];
      const all = rules.find((r) => r.source === '/(.*)');
      if (!all) return ['vercel.json  has no headers for every path ("source": "/(.*)")'];
      const sent = Object.fromEntries((all.headers ?? []).map(({ key, value }) => [key, value]));
      const out = [];
      for (const [key, value] of Object.entries(wanted)) {
        if (sent[key] !== value) out.push(`vercel.json  ${key} differs from security-headers.json`);
      }
      for (const key of Object.keys(sent)) {
        if (!(key in wanted)) out.push(`vercel.json  sends ${key}, which security-headers.json does not hold`);
      }
      // Another rule could override a header on some paths; only the one list for every path may set them
      if (rules.some((r) => r !== all && (r.headers ?? []).some(({ key }) => key in wanted))) {
        out.push('vercel.json  another rule sets one of the security headers');
      }
      return out;
    },
  },
  'version-from-git': {
    what: 'The version comes from Git (scripts/version.mjs): no version number is typed in package.json, the code or the offline cache name.',
    run: () => {
      const out = [];
      const version = JSON.parse(read('package.json')).version;
      if (version !== '0.0.0') out.push(`package.json  version is ${version}: it stays 0.0.0, because the version is the Git tag or commit`);
      if (!read('public/sw.js').includes("const CACHE_NAME = 'rootplant-shell-__ROOTPLANT_VERSION__';")) out.push('public/sw.js  CACHE_NAME must hold the placeholder that the build fills in from Git');
      for (const f of files.filter((x) => /^src\/.*\.ts$/.test(x) && x !== 'src/core/version.ts')) {
        // the version of Rootplant itself; the version of a data format or of a convention it follows is data, and stays in text
        const typed = /(?:generator_?[Vv]ersion|rootplant_?[Vv]ersion|app_?[Vv]ersion|ROOTPLANT_VERSION|GENERATOR_VERSION)\s*=\s*'[^']*\d[^']*'/.exec(read(f));
        if (typed) out.push(`${f}  a version typed by hand: ${typed[0]}`);
      }
      return out;
    },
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
