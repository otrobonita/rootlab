/**
 * Plain-English section help loader & word-count checker (RP-UX-024..028, Appendix A).
 */

import { parse as parseYaml } from 'yaml';
import helpEnYamlRaw from '../content/help.en.yaml?raw';
import guideEnYamlRaw from '../content/guide.en.yaml?raw';
import type { SectionId } from '../core/types.ts';

export interface SectionHelpEntry {
  title: string;
  body: string;
}

export interface GuideEntry {
  id: string;
  title: string;
  paragraphs: string[];
}

const parsedHelp = parseYaml(helpEnYamlRaw) as Record<SectionId, SectionHelpEntry>;

export const HELP_ENTRIES: Readonly<Record<SectionId, SectionHelpEntry>> = Object.fromEntries(
  Object.entries(parsedHelp).map(([k, v]) => [k, { title: v.title, body: v.body.trim() }]),
) as Record<SectionId, SectionHelpEntry>;

// Ordered guide shown at the top of the Help window (RP-UX-056).
const parsedGuide = parseYaml(guideEnYamlRaw) as { sections: GuideEntry[] };

export const GUIDE_ENTRIES: readonly GuideEntry[] = parsedGuide.sections.map((s) => ({
  id: s.id,
  title: s.title,
  paragraphs: s.paragraphs.map((p) => p.trim()),
}));

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function getSectionHelp(sectionId: SectionId): SectionHelpEntry {
  const entry = HELP_ENTRIES[sectionId];
  if (!entry) {
    throw new Error(`Missing help entry for section "${sectionId}" in help.en.yaml`);
  }
  return entry;
}
