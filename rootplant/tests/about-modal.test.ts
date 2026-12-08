import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ABOUT_HIDDEN_STORAGE_KEY, ABOUT_SHOWN_SESSION_KEY } from '../src/ui/about-modal.ts';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';
import { ROOTPLANT_VERSION, displayVersion } from '../src/core/version.ts';

describe('About modal on startup (RP-UX-050)', () => {
  let host: HTMLElement;
  let app: RootplantAppInstance | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    app?.dispose();
    app = null;
    document.body.innerHTML = '';
  });

  const aboutIsOpen = () => host.querySelector('[data-testid="about-modal-backdrop"]') !== null;

  it('shows once per browser session, so a later mount in the same session does not reopen it', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(aboutIsOpen()).toBe(true);
    expect(window.sessionStorage.getItem(ABOUT_SHOWN_SESSION_KEY)).toBe('true');

    // Close it with Start, then mount again as a reload would
    host.querySelector<HTMLButtonElement>('.rp-about-start-btn')!.click();
    app.dispose();
    app = null;
    host.innerHTML = '';

    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(aboutIsOpen()).toBe(false);
  });

  it('shows again in a new browser session when it was not hidden', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    app.dispose();
    app = null;
    host.innerHTML = '';

    // A new browser session has no session marker
    window.sessionStorage.clear();
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(aboutIsOpen()).toBe(true);
  });

  it("does not open on startup in a host's frame, leaves the stored choices alone, and still opens from the header (RP-ARC-008 e)", () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, host: 'ordinance' });
    expect(aboutIsOpen()).toBe(false);
    expect(window.localStorage.getItem(ABOUT_HIDDEN_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(ABOUT_SHOWN_SESSION_KEY)).toBeNull();
    app.openAboutModal();
    expect(aboutIsOpen()).toBe(true);
  });

  it('never reopens when the user chose "Don\'t show"', () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    window.sessionStorage.clear();
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(aboutIsOpen()).toBe(false);
  });

  it('shows the version it was built with in the serial, the footer and the attribution line (RP-UX-055)', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    const shown = displayVersion(ROOTPLANT_VERSION);
    expect(host.querySelector('.rp-about-serial')?.textContent).toBe(`SN // RP-${shown}`);
    expect(host.querySelector('.rp-about-footer')?.textContent).toContain(`Rootplant ${shown}`);
    expect(host.querySelector('.rp-footer')?.textContent).toContain(`Rootplant ${shown} ·`);
  });

  it('carries no maker credit line on the panel footer (RP-UX-001)', () => {
    app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
    expect(host.querySelector('.rp-about-origin')).toBeNull();
    expect(host.querySelector('.rp-footer')?.textContent).not.toContain('Otrobonita');
  });
});

describe('The version as shown (RP-UX-055)', () => {
  it('shows a release with a v and anything else as it is', () => {
    expect(displayVersion('1.0.0')).toBe('v1.0.0');
    expect(displayVersion('1.2.3-rc.1')).toBe('v1.2.3-rc.1');
    expect(displayVersion('1.0.0-dirty')).toBe('v1.0.0-dirty');
    expect(displayVersion('903c443')).toBe('903c443');
    expect(displayVersion('903c443-dirty')).toBe('903c443-dirty');
    expect(displayVersion('unversioned')).toBe('unversioned');
  });
});
