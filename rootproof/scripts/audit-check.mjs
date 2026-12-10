#!/usr/bin/env node
// Runs `npm audit` and fails on moderate or higher findings, except for the advisories listed in ACCEPTED below.
// Each accepted advisory has a reason and a review date. When the date passes, the check fails again so the
// exception is looked at again.
import { spawnSync } from 'node:child_process';

const ACCEPTED = [
  {
    id: 'GHSA-fc5q-39xc-vjpf',
    package: 'picomatch',
    reason:
      'ReDoS in picomatch up to 4.0.7, the newest release. vite and vitest (dev tools only, not shipped) depend on it. No patched picomatch exists yet.',
    review: '2027-02-17',
  },
];

const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
const threshold = RANK.moderate;

// A fixed command with no arguments, so a shell is safe here. Without a shell, npm.cmd cannot start on Windows.
const result = spawnSync('npm audit --json', { encoding: 'utf8', shell: true });
let report;
try {
  if (result.error || !result.stdout) throw new Error(result.error?.message ?? 'no output');
  report = JSON.parse(result.stdout);
  // npm prints JSON even when it could not reach the registry: an error object and no metadata. That is no report.
  if (report.error) throw new Error(report.error.summary ?? report.error.code ?? 'npm reported an error');
  if (!report.metadata?.vulnerabilities) throw new Error('the report has no metadata');
} catch (error) {
  console.error(`npm audit did not return a report (${error.message}). Failing rather than passing an unread report.`);
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const acceptedIds = new Set(ACCEPTED.map((a) => a.id));
const findings = Object.entries(report.vulnerabilities ?? {}).filter(([, v]) => (RANK[v.severity] ?? 0) >= threshold);

// A package is accepted when every advisory behind it is accepted, or when all the packages it is reached through are accepted.
const acceptedPackages = new Map(); // name -> the accepted entry that covers it
const ids = (vuln) => (vuln.via ?? []).filter((v) => typeof v === 'object').map((a) => a.url?.split('/').pop() ?? a.title);
for (const [name, vuln] of findings) {
  const advisoryIds = ids(vuln);
  if (advisoryIds.length > 0 && advisoryIds.every((id) => acceptedIds.has(id))) {
    acceptedPackages.set(name, ACCEPTED.find((a) => a.id === advisoryIds[0]));
  }
}
let changed = true;
while (changed) {
  changed = false;
  for (const [name, vuln] of findings) {
    if (acceptedPackages.has(name) || ids(vuln).length > 0) continue;
    const through = (vuln.via ?? []).filter((v) => typeof v === 'string');
    if (through.length > 0 && through.every((p) => acceptedPackages.has(p))) {
      acceptedPackages.set(name, acceptedPackages.get(through[0]));
      changed = true;
    }
  }
}

const problems = [];
for (const [name, vuln] of findings) {
  if (!acceptedPackages.has(name)) {
    problems.push(`${name} (${vuln.severity}): ${ids(vuln).join(', ') || 'no advisory id'}`);
    continue;
  }
  const entry = acceptedPackages.get(name);
  if (today > entry.review) problems.push(`${name}: the accepted exception ${entry.id} is past its review date ${entry.review}`);
}

if (problems.length > 0) {
  console.error('npm audit found weaknesses that are not accepted:');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
const count = ACCEPTED.length;
console.log(`OK: no unaccepted moderate or higher weaknesses (${count} accepted exception${count === 1 ? '' : 's'}).`);
for (const a of ACCEPTED) console.log(`  accepted ${a.id} in ${a.package} until ${a.review}: ${a.reason}`);
