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
