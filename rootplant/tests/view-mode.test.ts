import { describe, expect, it } from 'vitest';
import { readViewParam } from '../src/ui/view-mode.ts';

describe('the view named in the address (RP-UX-072)', () => {
  it('opens the simple view for ?view=simple and the full panel for ?view=advanced', () => {
    expect(readViewParam('?view=simple')).toBe(false);
    expect(readViewParam('?view=advanced')).toBe(true);
    expect(readViewParam('?host=ordinance&view=simple')).toBe(false);
  });

  it('leaves the saved choice in charge for anything else', () => {
    expect(readViewParam('')).toBeUndefined();
    expect(readViewParam('?view=')).toBeUndefined();
    expect(readViewParam('?view=Simple')).toBeUndefined();
    expect(readViewParam('?simplified=true')).toBeUndefined();
  });
});
