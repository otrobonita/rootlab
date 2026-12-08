#!/usr/bin/env node
// Runs after `vite build` (`npm run build`). It adds to dist/ what an auditor of the built app needs:
//   dist/licenses/<package>/LICENSE  the full licence text of every bundled package (the fonts' OFL requires it)
//   dist/sbom.cdx.json               a CycloneDX software bill of materials of the bundled packages
// The SBOM is written from the lockfile, with no time stamp and no random serial number, so the same lockfile always gives
// the same file. Dev tools are left out: they are not part of the built app.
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

// the version of this build, from Git: in the offline cache's name, so that this build replaces the cache of the one before
const version = gitVersion();
const sw = path.join(dist, 'sw.js');
const swText = readFileSync(sw, 'utf8');
if (!swText.includes('__ROOTPLANT_VERSION__')) {
  console.error('dist/sw.js has no place for the version: public/sw.js must name its cache rootplant-shell-__ROOTPLANT_VERSION__');
  process.exit(1);
}
writeFileSync(sw, swText.replaceAll('__ROOTPLANT_VERSION__', version));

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

// The SBOM is written from the lockfile, which is what was installed. `npm sbom` was not used: it left out bundled
// packages and named the root after the folder. Each component carries the registry's SHA-512 of its package.
const pkgJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const purl = (name, version) => `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${version}`;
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
      // Without the lockfile's hash the SBOM could not tie the component to the bytes that were installed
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
