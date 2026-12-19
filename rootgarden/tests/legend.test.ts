import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { LEGEND } from '../src/content/help.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { CLASS_LABEL } from '../src/ui/answer-panel.ts';
import { EXAMPLE_TRACE, ERROR_TRACE } from '../src/ui/example.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';

/** A badge as the legend names it: a number stands for any number, and the case of letters is the style's. */
const plain = (text: string): string => text.trim().toLowerCase().replace(/\d+/g, '#');
const named = new Set(LEGEND.flatMap((group) => group.marks.flatMap((mark) => ('badge' in mark ? [plain(mark.badge)] : []))));
const settle = (ms = 120): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('the legend (RG-023)', () => {
  it('names every mark of an answer and of a list of test cases', () => {
    for (const label of Object.values(CLASS_LABEL)) expect(named).toContain(plain(label));
    for (const label of ['found first', 'found at rank 2', 'missed', 'misled', 'right: nothing to find', 'false alarm', 'error']) expect(named).toContain(plain(label));
    for (const group of LEGEND) for (const { means } of group.marks) expect(means.split(/\s+/).length, means).toBeLessThanOrEqual(20);
  });

  it('names every mark that the example shows, and none of the key while the key is hidden', async () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('example.zip', new Uint8Array(readFileSync('public/example/medicine-orders.zip')));
    await vi.waitFor(() => expect(host.querySelector('.rg-trace-row')).not.toBeNull());
    const seen = new Set<string>();
    const collect = () => {
      for (const badge of host.querySelectorAll('.rg-badge')) if (!badge.closest('.rg-legend')) seen.add(plain(badge.textContent!));
    };
    const legend = () => host.querySelector<HTMLElement>('.rg-legend')!;
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    const open = async (traceId: string) => {
      search.value = traceId;
      search.dispatchEvent(new Event('input'));
      await settle();
      host.querySelector<HTMLButtonElement>('.rg-trace-row')!.click();
      await settle();
    };
    const guess = async (component: string) => {
      [...host.querySelectorAll<HTMLButtonElement>('button[data-span-id]')].find((b) => b.textContent!.includes(component))!.click();
      host.querySelector<HTMLButtonElement>('.rg-guess-btn')!.click();
      await settle();
    };

    await open(ERROR_TRACE);
    collect();
    await open(EXAMPLE_TRACE);
    await guess('agent:dose_capacity_agent');
    await guess('agent:dose_verification_agent');
    collect();
    expect(legend().textContent).toContain('Your own guess');
    expect(legend().textContent).not.toMatch(/root cause\s*Where|false lead|harmed|wrong outcome/i);
    await app.setKeyVisible(true);
    await settle();
    collect();
    expect(legend().textContent).toContain('With the answer key shown');

    expect(seen.size).toBeGreaterThan(10);
    expect([...seen].filter((mark) => !named.has(mark))).toEqual([]);
    legend().setAttribute('open', '');
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
    app.dispose();
  });
});
