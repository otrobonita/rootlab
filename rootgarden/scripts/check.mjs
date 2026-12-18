#!/usr/bin/env node
// The file check: `node scripts/check.mjs`. It reads the files of today (tracked, plus new files git does not ignore)
// and fails on anything that must never ship in Rootgarden. It needs git and Node.js, and changes nothing.
// Each rule has an id, a sentence that says what it protects, and its own code. SECURITY.md names these ids.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate as generateValidators } from './compile-schemas.mjs';
import { LOCAL_PATH, MAIL, MAIL_OK, SECRETS } from './patterns.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .filter((f) => !f.endsWith('package-lock.json'));

const BINARY = /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|zip|gz|pdf)$/i;
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const textFiles = files.filter((f) => !BINARY.test(f) && !/^scripts\/(check|patterns)\.mjs$/.test(f));
const browserCode = files.filter((f) => (/^src\/.*\.(ts|js)$/.test(f) || /^public\/.*\.js$/.test(f)) && !f.endsWith('.d.ts'));
const styles = files.filter((f) => /^src\/.*\.css$/.test(f) || f === 'index.html');
const dataFiles = files.filter((f) => /^src\/.*\.(json|ya?ml)$/.test(f) || /^public\/.*\.json$/.test(f));
const userText = files.filter((f) => /\.md$/.test(f) || f === 'index.html');

function hits(file, re, allow = () => false) {
  const out = [];
  read(file)
    .split('\n')
    .forEach((line, i) => {
      if (re.test(line) && !allow(line)) out.push(`${file}:${i + 1}  ${line.trim().slice(0, 100)}`);
    });
  return out;
}

const URL_ALLOWED = [
  /^http:\/\/www\.w3\.org\/2000\/svg$/,
  /^https:\/\/opentelemetry\.io\/schemas\/\d+\.\d+\.\d+$/,
  /^https:\/\/rootplant\.vercel\.app\/schemas\/rootplant\/v1\/[a-z-]+\.schema\.json$/,
  /^https:\/\/json-schema\.org\/draft\/2020-12\/schema$/,
  /^https:\/\/github\.com\/otrobonita\/rootlab$/,
  /^https:\/\/rootplant\.vercel\.app$/,
];

/** The two requests of the example: by constants that hold a path beside the page, and with nothing sent along. */
function exampleOnly(line) {
  const names = [...line.matchAll(/\bfetch\(([^)]*)\)/g)].map((m) => m[1]);
  const text = read('src/ui/example.ts');
  return names.length > 0 && names.every((name) => /^EXAMPLE_[A-Z]+$/.test(name) && new RegExp(`^const ${name} = '\\./example/[a-z.-]+';$`, 'm').test(text));
}

function storageKeysInCode() {
  const keys = new Set();
  for (const f of browserCode) {
    const text = read(f);
    if (!/localStorage|sessionStorage|caches\./.test(text)) continue;
    for (const m of text.matchAll(/['"`](rootgarden[.-][A-Za-z0-9._-]*)['"`]/g)) {
      keys.add(m[1].startsWith('rootgarden-shell-') ? 'rootgarden-shell-<version>' : m[1]);
    }
  }
  return keys;
}

const RULES = {
  'no-html-strings': {
    what: 'Browser code never parses HTML from a string or runs a string as code (RG-019).',
    run: () =>
      browserCode.flatMap((f) =>
        hits(f, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/),
      ),
  },
  'no-inline-styles': {
    what: 'Browser code sets no inline styles, so style-src self needs no unsafe-inline.',
    run: () =>
      browserCode.flatMap((f) =>
        hits(f, /\.style\b|setAttribute\(\s*['"]style['"]/),
      ),
  },
  'no-remote-urls': {
    what: 'Browser code and styles name no server outside this computer, so nothing loads from another server (RG-018).',
    run: () =>
      [...browserCode, ...styles, ...dataFiles].flatMap((f) =>
        hits(f, /https?:\/\//, (line) =>
          (line.match(/https?:\/\/[^\s'"`)>,\]]+/g) || []).every((url) => URL_ALLOWED.some((re) => re.test(url))),
        ),
      ),
  },
  'no-network': {
    what: 'Browser code sends nothing anywhere: only public/sw.js fetches same-origin shell files, and src/ui/example.ts the two files of the example from the same place (RG-018).',
    run: () =>
      browserCode
        .filter((f) => f !== 'public/sw.js')
        .flatMap((f) => hits(f, /\bfetch\(|XMLHttpRequest|new WebSocket|sendBeacon|new EventSource/, (line) => f === 'src/ui/example.ts' && exampleOnly(line))),
  },
  'no-url-state': {
    what: 'The browser address never carries data from a file, trace/span ids, or whether the key is on (RG-020).',
    run: () =>
      browserCode.flatMap((f) =>
        hits(f, /history\.(?:pushState|replaceState)|location\.(?:hash|search|href|assign|replace)\s*[=(]/),
      ),
  },
  'storage-documented': {
    what: 'SECURITY.md lists every key the app keeps in the browser, and no key the app no longer uses.',
    run: () => {
      const used = storageKeysInCode();
      const listed = new Set([...read('SECURITY.md').matchAll(/^\| `(rootgarden[.-][^`]*)` \|/gm)].map((m) => m[1]));
      return [
        ...[...used].filter((k) => !listed.has(k)).map((k) => `SECURITY.md  does not list the key ${k}`),
        ...[...listed].filter((k) => !used.has(k)).map((k) => `SECURITY.md  lists ${k}, which the code no longer uses`),
      ];
    },
  },
  'readable-text': {
    what: 'Text is never smaller than its purpose allows: a size in the styles is one of the four named ones, or 1rem and more, and never in pixels.',
    run: () =>
      styles.flatMap((f) =>
        hits(f, /(?:^|[\s;{])font(?:-size)?:/, (line) => {
          if (/font:\s*inherit;/.test(line)) return true;
          const size = /font-size:\s*([^;]+);/.exec(line)?.[1].trim();
          return size !== undefined && (/^var\(--rg-(?:text|control|dense|compact)\)$/.test(size) || (/^[\d.]+rem$/.test(size) && Number.parseFloat(size) >= 1) || (/^[\d.]+%$/.test(size) && Number.parseFloat(size) >= 100));
        }),
      ),
  },
  'no-data-urls': {
    what: 'Styles and pages use no data: URLs, so the Content-Security-Policy can allow same-origin images only.',
    run: () => styles.flatMap((f) => hits(f, /url\(\s*["']?data:|src=["']data:/)),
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
  'no-claims': {
    what: 'Text for readers claims no conformity: no "compliant", "certified", "guaranteed" or "100 %".',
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
      if (!read('public/sw.js').includes("const CACHE_NAME = 'rootgarden-shell-__ROOTGARDEN_VERSION__';")) {
        out.push('public/sw.js  CACHE_NAME must hold the placeholder that the build fills in from Git');
      }
      for (const f of files.filter((x) => /^src\/.*\.ts$/.test(x) && x !== 'src/core/version.ts')) {
        const typed = /(?:rootgarden_?[Vv]ersion|app_?[Vv]ersion|ROOTGARDEN_VERSION)\s*=\s*'[^']*\d[^']*'/.exec(read(f));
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
