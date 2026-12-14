// Tests of what coding agents read (specs/rootlab-agents-spec.md): the skill's commands exist, and the files that start the
// server agree with the package. They run from a checkout: the skill and the manifests are outside cli/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(pkg, '..');
const bin = path.join(pkg, 'bin', 'rootlab.mjs');
const env = { ...process.env, NO_COLOR: '1' };
delete env.ROOTLAB_DISPATCH;
delete env.FORCE_COLOR;
const skillFile = path.join(root, 'skills', 'rootlab', 'SKILL.md');
const inCheckout = existsSync(skillFile);

const help = new Map();
const helpOf = (verb) => {
  if (!help.has(verb)) help.set(verb, spawnSync(process.execPath, [bin, verb, '--help'], { cwd: pkg, env, encoding: 'utf8' }).stdout);
  return help.get(verb);
};

test('the skill has the front matter every agent reads (RLA-030, RLA-031)', { skip: !inCheckout }, () => {
  const text = readFileSync(skillFile, 'utf8');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text.replace(/\r\n/g, '\n'));
  assert.ok(front, 'SKILL.md starts with front matter');
  const fields = Object.fromEntries(front[1].split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  assert.equal(fields.name, 'rootlab');
  assert.ok(fields.description.length > 100 && fields.description.length < 1024, `description is ${fields.description.length} characters`);
  assert.doesNotMatch(fields.description, /[<>]/);
  assert.ok(text.split('\n').length < 500);
});

test('every rootlab command in the skill uses verbs and flags that exist (RLA-032)', { skip: !inCheckout }, () => {
  const text = readFileSync(skillFile, 'utf8');
  const commands = [...text.matchAll(/npx -y rootlab ([a-z]+)([^\n`]*)/g)];
  assert.ok(commands.length >= 8);
  const verbs = new Set();
  for (const [line, verb, rest] of commands) {
    if (verb === 'mcp' || line.includes('<verb>')) continue;
    const usage = helpOf(verb);
    assert.match(usage, new RegExp(`^Usage: rootlab ${verb}`), `${verb} is a verb`);
    for (const [flag] of rest.matchAll(/--[a-z-]+/g)) assert.ok(usage.includes(`${flag} `) || usage.includes(`${flag}\n`), `${verb} has ${flag}`);
    verbs.add(verb);
  }
  for (const verb of ['list', 'generate', 'suite', 'prepare', 'validate', 'baseline', 'score', 'compare']) assert.ok(verbs.has(verb), `the skill shows ${verb}`);
});

test('llms-full.txt holds the help of every verb as it is now (RLA-050)', { skip: !inCheckout }, () => {
  const text = readFileSync(path.join(root, 'docs', 'llms-full.txt'), 'utf8').replace(/\r\n/g, '\n');
  for (const verb of ['list', 'scenario', 'generate', 'suite', 'validate', 'schema', 'prepare', 'baseline', 'score', 'compare', 'inspect', 'mcp']) {
    assert.ok(text.includes(helpOf(verb).replace(/\r\n/g, '\n').trimEnd()), `the help of ${verb} in docs/llms-full.txt is not the help of now: write it again`);
  }
  assert.match(readFileSync(path.join(root, 'docs', 'llms.txt'), 'utf8'), /llms-full\.txt/);
});

test('the front page carries JSON-LD of the software, with no version (RLA-053)', { skip: !inCheckout }, () => {
  const page = readFileSync(path.join(root, 'docs', 'index.html'), 'utf8');
  const blocks = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const ld = JSON.parse(blocks[0][1]);
  assert.equal(ld['@type'], 'SoftwareApplication');
  assert.equal(ld.name, 'Rootlab');
  assert.equal(ld.codeRepository, 'https://github.com/otrobonita/rootlab');
  assert.deepEqual(ld.author, { '@type': 'Person', name: 'Jesper Karlsson (aka Otrobonita)', url: 'https://github.com/otrobonita' });
  assert.equal(ld.softwareVersion, undefined);
});

/** The files that start the server for an agent, and the version each must carry: the package's (RLA-043, RLA-044). */
const MANIFESTS = [
  ['.claude-plugin/plugin.json', (m) => m.version, (m) => m.mcpServers.rootlab],
  ['gemini-extension.json', (m) => m.version, (m) => m.mcpServers.rootlab],
];

test('every manifest carries the package version and starts rootlab mcp with npx (RLA-043, RLA-044)', { skip: !inCheckout }, () => {
  const { version } = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  for (const [file, versionOf, serverOf] of MANIFESTS) {
    const manifest = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
    assert.equal(versionOf(manifest), version, `${file} says ${versionOf(manifest)}, cli/package.json ${version}`);
    const server = serverOf(manifest);
    assert.equal(server.command, 'npx', file);
    assert.equal(server.args[0], '-y', file);
    assert.match(server.args[1], /^rootlab@\^\d+\.\d+\.\d+$/, `${file} names a range that starts at a release with mcp`);
    assert.deepEqual(server.args.slice(2), ['mcp'], file);
  }
});

test('the npm keywords name what Rootlab is and how an agent reaches it (RLA-051)', () => {
  const { keywords } = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  for (const k of ['mcp', 'mcp-server', 'model-context-protocol', 'root-cause-analysis', 'rca', 'opentelemetry', 'ai-agents', 'agent-evaluation', 'benchmark', 'fault-injection', 'observability', 'traces', 'claude-code', 'agent-skills']) {
    assert.ok(keywords.includes(k), k);
  }
});

test('the MCP Registry entry names the package, and the package names the entry (RLA-060)', () => {
  const pkgJson = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  const server = JSON.parse(readFileSync(path.join(pkg, 'server.json'), 'utf8'));
  assert.equal(server.name, 'io.github.otrobonita/rootlab');
  assert.equal(pkgJson.mcpName, server.name);
  assert.equal(server.version, pkgJson.version);
  assert.ok(server.description.length <= 100);
  const [npm] = server.packages;
  assert.equal(npm.registryType, 'npm');
  assert.equal(npm.identifier, pkgJson.name);
  assert.equal(npm.version, pkgJson.version);
  assert.deepEqual(npm.transport, { type: 'stdio' });
  assert.deepEqual(npm.packageArguments, [{ type: 'positional', value: 'mcp' }]);
});

test('the Gemini CLI extension is named rootlab and takes the shared skills (RLA-041)', { skip: !inCheckout }, () => {
  const ext = JSON.parse(readFileSync(path.join(root, 'gemini-extension.json'), 'utf8'));
  assert.equal(ext.name, 'rootlab');
  assert.ok(existsSync(path.join(root, 'skills', 'rootlab', 'SKILL.md')));
});

test('the marketplace lists the plugin at the root (RLA-040)', { skip: !inCheckout }, () => {
  const market = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.name, 'rootlab');
  assert.equal(market.owner.name, 'Jesper Karlsson (aka Otrobonita)');
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['rootlab', './']]);
  assert.equal(existsSync(path.join(root, '.mcp.json')), false, 'no root .mcp.json: it would be the MCP config of everyone who opens the repository');
});
