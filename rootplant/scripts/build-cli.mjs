#!/usr/bin/env node
// `npm run build:cli`: writes the `rootplant` command as one file, dist-cli/rootplant.mjs, which needs only Node
// (specs/cli-spec.md RP-CLI-009). The file holds the commands, the core, the templates and the packages they use.
//
//   node scripts/build-cli.mjs [--out <folder>]
//
// The version is read from Git here and written into the file (scripts/version.mjs). Each bundled package's licence text
// is put at the end of the file, since the file travels alone and the licences ask that their text travels with the code.
// The same commit and the same lockfile give the same bytes.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import { gitVersion } from './version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: { out: { type: 'string', default: 'dist-cli' } } });
const out = path.resolve(root, values.out);
const version = gitVersion();
const fail = (message) => {
  console.error(`build-cli: ${message}`);
  process.exit(1);
};

const result = await build({
  root,
  configFile: false,
  logLevel: 'warn',
  define: { __ROOTPLANT_VERSION__: JSON.stringify(version) },
  // every package is bundled: the file must run where nothing is installed
  ssr: { noExternal: true },
  build: {
    ssr: 'bin/single-file.mjs',
    write: false,
    minify: false,
    target: 'node22',
    rollupOptions: { output: { format: 'es', entryFileNames: 'rootplant.mjs', codeSplitting: false } },
  },
});

const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
if (chunks.length !== 1 || chunks[0].type !== 'chunk') fail(`expected one file, got ${chunks.map((c) => c.fileName).join(', ')}`);
const [chunk] = chunks;
// only Node itself may be left to import
const outside = chunk.imports.filter((id) => !isBuiltin(id));
if (outside.length > 0) fail(`the file would still import ${outside.join(', ')}`);

// the packages that went into the file, from the modules the bundler says it holds
const slash = (id) => id.replaceAll('\\', '/');
const names = new Set();
for (const id of chunk.moduleIds.map(slash)) {
  const at = id.lastIndexOf('/node_modules/');
  if (at < 0) continue;
  const parts = id.slice(at + '/node_modules/'.length).split('/');
  names.add(parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]);
}
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const packages = [...names].sort().map((name) => {
  const dir = path.join(root, 'node_modules', name);
  const info = lock.packages[`node_modules/${name}`];
  const file = existsSync(dir) ? readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f)) : undefined;
  if (!info || !file) fail(`no ${info ? 'licence file' : 'lockfile entry'} for the bundled package ${name}`);
  return { name, version: info.version, licence: info.license ?? 'see text', text: readFileSync(path.join(dir, file), 'utf8') };
});

// a comment cannot be ended from inside, and line ends are the same on every computer
const comment = (text) => text.replaceAll('\r\n', '\n').replaceAll('*/', '* /').trimEnd();
const head = [
  '#!/usr/bin/env node',
  `// rootplant ${version}: the Rootplant command line as one file. Needs Node ${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).engines.node}.`,
  '// (c) 2026 Jesper Karlsson (aka Otrobonita). Licensed under the Apache License, Version 2.0.',
  `// Holds ${packages.map((p) => `${p.name} ${p.version} (${p.licence})`).join(', ')}; their licence texts are at the end of this file.`,
  '',
].join('\n');
const tail = packages.map((p) => `\n/*\n${p.name} ${p.version}\n\n${comment(p.text)}\n*/\n`).join('');
const code = chunk.code.replace(/^#![^\n]*\n/, '').replaceAll('\r\n', '\n');
const content = `${head}${code}${code.endsWith('\n') ? '' : '\n'}${tail}`;

// whole or not at all, as the command itself writes (CLI-042)
mkdirSync(out, { recursive: true });
const target = path.join(out, 'rootplant.mjs');
writeFileSync(`${target}.part`, content, { mode: 0o755 });
renameSync(`${target}.part`, target);

const bytes = Buffer.byteLength(content);
console.log(`build-cli: ${path.relative(root, target) || target}  version ${version}  ${bytes} bytes  sha256 ${createHash('sha256').update(content).digest('hex')}`);
console.log(`build-cli: holds ${packages.map((p) => `${p.name} ${p.version}`).join(', ')}`);
if (version.endsWith('-dirty') || version === 'unversioned') {
  console.error(`build-cli: warning: the version is "${version}". Build from a clean commit before the file is given to anyone.`);
}
