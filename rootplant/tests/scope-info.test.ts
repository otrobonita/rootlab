// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';

describe('Inspector info icon (RP-UX-024)', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  it('has an info button in the causal timeline header with the section help label', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    const info = host.querySelector<HTMLButtonElement>('[data-section="scope"] .rp-info-btn');
    expect(info).not.toBeNull();
    expect(info?.getAttribute('aria-label')).toBe('Help: Inspector');
  });
});
