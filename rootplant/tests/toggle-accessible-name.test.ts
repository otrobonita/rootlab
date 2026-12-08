import { describe, expect, it } from 'vitest';
import { createSafetyCoverModeSwitch, createToggleSwitch } from '../src/ui/controls';

// Regression: a switch's accessible name must contain its visible text.
// An aria-label that differs from the visible text fails "label in name" (WCAG 2.5.3).
describe('toggle accessible names', () => {
  it('createToggleSwitch: name comes from the visible text, not a separate aria-label', () => {
    const el = createToggleSwitch({
      label: 'Auto',
      checked: true,
      onChange: () => {},
    });
    const btn = el.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(btn.hasAttribute('aria-label')).toBe(false);
    expect(btn.textContent).toContain('Auto');
    expect(btn.textContent).toContain('ON');
  });

  it('createSafetyCoverModeSwitch: name is the visible readout', () => {
    const el = createSafetyCoverModeSwitch({
      mode: 'blind',
      coverOpen: true,
      onToggleCover: () => {},
      onChangeMode: () => {},
    });
    const sw = el.querySelector<HTMLButtonElement>('.rp-annotated-switch')!;
    expect(sw.hasAttribute('aria-label')).toBe(false);
    expect(sw.textContent).toContain('MODE: BLIND');
  });
});
