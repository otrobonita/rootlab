/**
 * The help texts and the guide (RG-007). One content file each; nothing of them is repeated in the code.
 */

import { parse } from 'yaml';
import guideYaml from './guide.en.yaml?raw';
import helpYaml from './help.en.yaml?raw';

export interface SectionHelp {
  title: string;
  body: string;
}

export interface GuideSection {
  id: string;
  title: string;
  paragraphs: string[];
  /** Lines to copy: commands, or a text to give to a tool. */
  commands?: string[];
}

export interface GuidePart {
  title: string;
  sections: GuideSection[];
}

export type SectionId = 'open' | 'traces' | 'waterfall' | 'span' | 'key' | 'answer' | 'signals' | 'files' | 'cases' | 'scorecard';

export const SECTION_HELP: Readonly<Record<SectionId, SectionHelp>> = Object.fromEntries(
  Object.entries(parse(helpYaml) as Record<SectionId, SectionHelp>).map(([id, { title, body }]) => [id, { title, body: body.trim() }]),
) as Record<SectionId, SectionHelp>;

/** The first part is also the guide through the example. */
export const GUIDE: readonly GuidePart[] = (parse(guideYaml) as { parts: GuidePart[] }).parts.map((part) => ({
  ...part,
  sections: part.sections.map((section) => ({ ...section, paragraphs: section.paragraphs.map((text) => text.trim()) })),
}));
