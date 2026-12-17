import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The app serves public/schemas/rootplant/v1/ at rootplant.vercel.app/schemas/rootplant/v1/ (RP-SCH-001).
// It must be byte-identical to the canonical ../schema/ the validator compiles, or the published contract drifts.
describe('published schemas match the canonical schemas', () => {
  for (const name of ['scenario', 'ground-truth', 'manifest', 'taxonomy', 'template', 'bundle-index', 'answer', 'scorecard', 'comparison']) {
    it(`${name}.schema.json`, () => {
      const canonical = readFileSync(`../schema/${name}.schema.json`, 'utf8');
      const published = readFileSync(`public/schemas/rootplant/v1/${name}.schema.json`, 'utf8');
      expect(published).toBe(canonical);
    });
  }

  it('taxonomy data', () => {
    expect(readFileSync('public/data/v1/taxonomy.json', 'utf8')).toBe(
      readFileSync('src/content/data/taxonomy.v1.json', 'utf8'),
    );
  });
});
