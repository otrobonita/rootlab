// Publishes the templates with the build: public/data/v1/templates/<id>.yaml and index.json (RP-TPL-006).
// The copies are byte-identical to src/content/templates/, and tests/published-templates.test.ts keeps them so.
// The readable view of each template (<id>.view.json) is written by a test, which knows the view model:
//   node scripts/publish-templates.mjs && UPDATE_PUBLISHED_TEMPLATES=1 npx vitest run tests/template-window.test.ts
// Run both after a template changes.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';

const from = 'src/content/templates';
const to = 'public/data/v1/templates';
mkdirSync(to, { recursive: true });

const index = [];
for (const file of readdirSync(from).filter((f) => f.endsWith('.yaml')).sort()) {
  const text = readFileSync(`${from}/${file}`, 'utf8');
  const tpl = parse(text);
  writeFileSync(`${to}/${file}`, text);
  index.push({ id: tpl.id, name: tpl.name, file, view: file.replace(".yaml", ".view.json"), risk_class: tpl.risk_class, faults: Object.keys(tpl.faults) });
}
writeFileSync(`${to}/index.json`, `${JSON.stringify({ version: 1, templates: index }, null, 2)}\n`);
console.log(`Published ${index.length} templates to ${to}`);
