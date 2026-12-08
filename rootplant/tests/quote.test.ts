import { describe, expect, it } from 'vitest';
import { QUOTES, sessionQuoteIndex } from '../src/ui/quote';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  } as unknown as Storage;
}

describe('The quote above Validation Lights', () => {
  it('stays the same however many times the panel renders', () => {
    const session = memory();
    const local = memory();
    const first = sessionQuoteIndex(session, local);
    for (let i = 0; i < 20; i++) expect(sessionQuoteIndex(session, local)).toBe(first);
  });

  it('shows the other quote in the next session', () => {
    const local = memory();
    const first = sessionQuoteIndex(memory(), local);
    expect(sessionQuoteIndex(memory(), local)).toBe(first === 0 ? 1 : 0);
  });

  it('falls back to the first quote without storage', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(sessionQuoteIndex(broken, broken)).toBe(0);
  });

  it('has two quotes with text and an author', () => {
    expect(QUOTES).toHaveLength(2);
    expect(QUOTES.every((q) => q.text.length > 0 && q.by.length > 0)).toBe(true);
  });
});
