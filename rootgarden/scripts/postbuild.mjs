#!/usr/bin/env node
// Runs after `vite build` (`npm run build`). Writes the Git version into dist/sw.js, copies the full licence text of
// every bundled package into dist/licenses/<package>/LICENSE, and writes a deterministic CycloneDX SBOM to dist/sbom.cdx.json.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitVersion } from './version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
if (!existsSync(dist)) {
  console.error('dist/ does not exist: run vite build first.');
  process.exit(1);
}

const version = gitVersion();
const sw = path.join(dist, 'sw.js');
const swText = readFileSync(sw, 'utf8');
if (!swText.includes('__ROOTGARDEN_VERSION__')) {
  console.error('dist/sw.js has no place for the version: public/sw.js must name its cache rootgarden-shell-__ROOTGARDEN_VERSION__');
  process.exit(1);
}
writeFileSync(sw, swText.replaceAll('__ROOTGARDEN_VERSION__', version));

const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const bundled = Object.entries(lock.packages)
  .filter(([key, info]) => key && !info.dev)
  .map(([key, info]) => ({ dir: path.join(root, key), name: key.replace(/^.*node_modules\//, ''), version: info.version }));

let missing = 0;
for (const pkg of bundled) {
  const file = readdirSync(pkg.dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  if (!file) {
    console.error(`No licence file in ${pkg.name}`);
    missing++;
    continue;
  }
  const target = path.join(dist, 'licenses', pkg.name);
  mkdirSync(target, { recursive: true });
  copyFileSync(path.join(pkg.dir, file), path.join(target, 'LICENSE'));
}

const pkgJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const purl = (name, ver) => `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${ver}`;
const sha512 = (integrity) => {
  const m = /^sha512-(.+)$/.exec(integrity ?? '');
  return m ? [{ alg: 'SHA-512', content: Buffer.from(m[1], 'base64').toString('hex') }] : [];
};
const sbom = {
  $schema: 'http://cyclonedx.org/schema/bom-1.6.schema.json',
  bomFormat: 'CycloneDX',
  specVersion: '1.6',
  version: 1,
  metadata: {
    component: {
      type: 'application',
      'bom-ref': purl(pkgJson.name, version),
      name: pkgJson.name,
      version,
      licenses: [{ license: { id: pkgJson.license } }],
      supplier: { name: 'Jesper Karlsson (aka Otrobonita)' },
    },
  },
  components: bundled
    .map((pkg) => {
      const info = lock.packages[`node_modules/${pkg.name}`];
      if (sha512(info.integrity).length === 0) {
        console.error(`No SHA-512 integrity in the lockfile for ${pkg.name}: the SBOM would be incomplete`);
        missing++;
      }
      return {
        type: 'library',
        'bom-ref': purl(pkg.name, pkg.version),
        name: pkg.name,
        version: pkg.version,
        purl: purl(pkg.name, pkg.version),
        licenses: info.license ? [{ license: { id: info.license } }] : [],
        hashes: sha512(info.integrity),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name)),
};
writeFileSync(path.join(dist, 'sbom.cdx.json'), JSON.stringify(sbom, null, 2) + '\n');

console.log(`postbuild: version ${version}, ${bundled.length - missing} licences in dist/licenses, SBOM with ${sbom.components?.length ?? 0} components.`);
process.exit(missing ? 1 : 0);
