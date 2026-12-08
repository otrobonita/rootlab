import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectHost, isHostReady, readHost } from '../src/ui/host-link.ts';
import { isSoundEnabled, playClick, setSoundEnabled } from '../src/ui/sound.ts';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';
import { ABOUT_HIDDEN_STORAGE_KEY } from '../src/ui/about-modal.ts';

describe('Embedded in a host (RP-ARC-008)', () => {
  it('reads the host from the address, and nothing else', () => {
    expect(readHost('?host=ordinance')).toBe('ordinance');
    expect(readHost('?a=1&host=ordinance')).toBe('ordinance');
    expect(readHost('?host=other')).toBeUndefined();
    expect(readHost('')).toBeUndefined();
  });

  it('knows the host\'s answer, and only that', () => {
    expect(isHostReady({ source: 'ordinance', type: 'ordinance:ready', accepts: ['bundle'] })).toBe(true);
    expect(isHostReady({ source: 'ordinance', type: 'ordinance:ready' })).toBe(false);
    expect(isHostReady({ source: 'other', type: 'ordinance:ready', accepts: ['bundle'] })).toBe(false);
    expect(isHostReady({ source: 'ordinance', type: 'ordinance:ready', accepts: [1] })).toBe(false);
    expect(isHostReady(null)).toBe(false);
    expect(isHostReady('ordinance:ready')).toBe(false);
  });

  describe('the link to the parent window', () => {
    const origin = 'http://localhost:3000';
    let posted: Array<{ message: any; target: string; transfer?: unknown[] }>;
    let listeners: Array<(ev: MessageEvent) => void>;
    let parent: Window;
    let win: Window;

    beforeEach(() => {
      posted = [];
      listeners = [];
      parent = {
        postMessage: (message: unknown, target: string, transfer?: unknown[]) => posted.push({ message, target, transfer }),
      } as unknown as Window;
      win = {
        parent,
        location: { origin },
        addEventListener: (_: string, fn: (ev: MessageEvent) => void) => listeners.push(fn),
        removeEventListener: (_: string, fn: (ev: MessageEvent) => void) => {
          listeners = listeners.filter((l) => l !== fn);
        },
      } as unknown as Window;
    });

    const say = (data: unknown, overrides: Partial<{ source: unknown; origin: string }> = {}) => {
      const ev = { data, source: 'source' in overrides ? overrides.source : parent, origin: overrides.origin ?? origin } as MessageEvent;
      for (const l of [...listeners]) l(ev);
    };
    const ready = { source: 'ordinance', type: 'ordinance:ready', accepts: ['bundle'] };

    it('announces itself to the parent, on the same origin only', () => {
      connectHost(win, '0.4.0', () => {});
      expect(posted).toEqual([{ message: { source: 'rootplant', type: 'rootplant:hello', version: '0.4.0' }, target: origin, transfer: undefined }]);
    });

    it('says nothing, and listens to nothing, without a parent window', () => {
      const alone = { ...win, parent: undefined } as unknown as Window;
      (alone as { parent: Window }).parent = alone;
      const onReady = vi.fn();
      const link = connectHost(alone, '0.4.0', onReady);
      expect(posted).toEqual([]);
      expect(link.sendBundle('a.zip', new Uint8Array([1]))).toBe(false);
    });

    it('takes the parent\'s answer, and ignores a message from another window, another origin or another shape', () => {
      const onReady = vi.fn();
      connectHost(win, '0.4.0', onReady);
      say(ready, { source: {} as Window });
      say(ready, { origin: 'https://example.com' });
      say({ ...ready, accepts: ['something else'] });
      say({ source: 'ordinance', type: 'other', accepts: ['bundle'] });
      expect(onReady).not.toHaveBeenCalled();
      say(ready);
      expect(onReady).toHaveBeenCalledTimes(1);
    });

    it('sends a bundle only after the parent has said that it takes one, as a copy of the zip in a transferred buffer', () => {
      const link = connectHost(win, '0.4.0', () => {});
      const zip = new Uint8Array([80, 75, 3, 4]);
      expect(link.sendBundle('rootplant-x-1.zip', zip)).toBe(false);
      expect(posted).toHaveLength(1); // only the hello
      say(ready);
      expect(link.sendBundle('rootplant-x-1.zip', zip)).toBe(true);
      const sent = posted[1];
      expect(sent.target).toBe(origin);
      expect(sent.message.source).toBe('rootplant');
      expect(sent.message.type).toBe('rootplant:bundle');
      expect(sent.message.filename).toBe('rootplant-x-1.zip');
      expect([...new Uint8Array(sent.message.zip)]).toEqual([80, 75, 3, 4]);
      expect(sent.transfer).toEqual([sent.message.zip]);
      expect([...zip]).toEqual([80, 75, 3, 4]); // the download's own bytes are untouched
    });

    it('stops listening when it is let go', () => {
      const link = connectHost(win, '0.4.0', () => {});
      expect(listeners).toHaveLength(1);
      link.dispose();
      expect(listeners).toHaveLength(0);
    });
  });

  describe('the panel in a host\'s frame', () => {
    let host: HTMLElement;
    let app: RootplantAppInstance | null = null;

    beforeEach(() => {
      window.localStorage.clear();
      window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
      window.sessionStorage.clear();
      document.body.innerHTML = '';
      host = document.createElement('div');
      document.body.appendChild(host);
      setSoundEnabled(true);
    });

    afterEach(() => {
      app?.dispose();
      app = null;
      document.body.innerHTML = '';
      setSoundEnabled(true);
    });

    it('offers Send on its own, as before', () => {
      app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360 });
      expect(host.querySelector('.rp-split')).not.toBeNull();
      expect(host.textContent).not.toContain('Analyse in Ordinance');
      expect(host.textContent).not.toContain('Sound');
      expect(isSoundEnabled()).toBe(true);
    });

    it('offers no Send, turns the sound off, and shows a Sound switch that is off', () => {
      app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, host: 'ordinance' });
      expect(host.querySelector('.rp-split')).toBeNull();
      expect(host.textContent).not.toContain('Send to');
      expect(isSoundEnabled()).toBe(false);
      const sound = [...host.querySelectorAll('.rp-topbar-right button, .rp-topbar-right [role="switch"], .rp-topbar-right input')].find((e) => /sound/i.test(e.getAttribute('aria-label') ?? e.textContent ?? '') || /sound/i.test(e.closest('label')?.textContent ?? ''));
      expect(sound).toBeDefined();
      expect(() => playClick()).not.toThrow();
    });

    it('does not store the sound choice', () => {
      app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, host: 'ordinance' });
      const keys = Object.keys(window.localStorage).concat(Object.keys(window.sessionStorage));
      expect(keys.filter((k) => /sound/i.test(k))).toEqual([]);
    });

    it('puts the sound back when it is let go', () => {
      app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, host: 'ordinance' });
      expect(isSoundEnabled()).toBe(false);
      app.dispose();
      app = null;
      expect(isSoundEnabled()).toBe(true);
    });

    it('shows no Analyse in Ordinance without a parent window to answer', () => {
      app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, host: 'ordinance' });
      expect(host.textContent).not.toContain('Analyse in Ordinance');
    });

    it('announces itself, shows Analyse in Ordinance only after the parent answers, and hands over the zip that Download would write', async () => {
      const posted: Array<{ message: any; target: string; transfer?: unknown[] }> = [];
      const fakeParent = {
        postMessage: (message: unknown, target: string, transfer?: unknown[]) => posted.push({ message, target, transfer }),
      };
      Object.defineProperty(window, 'parent', { value: fakeParent, configurable: true });
      try {
        app = mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, host: 'ordinance' });
        expect(posted.map((p) => p.message.type)).toEqual(['rootplant:hello']);
        expect(posted[0].target).toBe(window.location.origin);
        expect(host.textContent).not.toContain('Analyse in Ordinance');

        // a message that does not come from the parent window is ignored
        const stranger = new MessageEvent('message', { data: { source: 'ordinance', type: 'ordinance:ready', accepts: ['bundle'] }, origin: window.location.origin });
        window.dispatchEvent(stranger);
        expect(host.textContent).not.toContain('Analyse in Ordinance');

        const answer = new MessageEvent('message', { data: { source: 'ordinance', type: 'ordinance:ready', accepts: ['bundle'] }, origin: window.location.origin });
        Object.defineProperty(answer, 'source', { value: fakeParent });
        window.dispatchEvent(answer);

        const analyse = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Analyse in Ordinance')!;
        expect(analyse).toBeDefined();
        expect(analyse.disabled).toBe(true); // nothing to hand over yet

        [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Generate dataset')!.click();
        await vi.waitFor(
          () => expect([...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Analyse in Ordinance')!.disabled).toBe(false),
          { timeout: 20000, interval: 100 },
        );
        [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Analyse in Ordinance')!.click();

        const bundleMessage = posted.find((p) => p.message.type === 'rootplant:bundle')!;
        // Named by the bundle id, as Send names it, never by the scenario name, which names the fault
        const planted = app.getLastPlanted()!.bundle;
        expect(bundleMessage.message.filename).toBe(`rootplant-${planted.manifest.bundle_id}.zip`);
        expect(bundleMessage.message.filename).not.toContain(planted.scenario.name);
        expect([...new Uint8Array(bundleMessage.message.zip)]).toEqual([...app.getLastPlanted()!.zipBytes]);
        expect(bundleMessage.target).toBe(window.location.origin);
        expect(bundleMessage.transfer).toEqual([bundleMessage.message.zip]);
      } finally {
        app?.dispose();
        app = null;
        delete (window as unknown as Record<string, unknown>).parent;
      }
    }, 40000);
  });
});
