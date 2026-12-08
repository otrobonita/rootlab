import { defineConfig } from 'vitest/config';
// One list of security headers for every server of the app. Whoever hosts the built app sends the same list.
import securityHeaders from './security-headers.json' with { type: 'json' };
import { gitVersion } from './scripts/version.mjs';

// The dev server gets every header except the Content-Security-Policy: Vite's live reload injects styles and opens a
// websocket, which the policy rightly blocks. The policy is tested against the built app (scripts/browser-tests.mjs).
const { 'Content-Security-Policy': _csp, ...devHeaders } = securityHeaders;

// One fixed address. A browser keeps a service worker and saved settings per port, so a server that moved to the next
// free port would open as a different site; when the port is busy, the server stops and says so instead.
export default defineConfig({
  base: './',
  // the version comes from Git (scripts/version.mjs), and reaches the code as one constant (src/core/version.ts)
  define: { __ROOTPLANT_VERSION__: JSON.stringify(gitVersion()) },
  server: {
    host: '127.0.0.1',
    port: 4420,
    strictPort: true,
    headers: devHeaders,
  },
  preview: {
    host: '127.0.0.1',
    port: 4420,
    strictPort: true,
    headers: securityHeaders,
  },
  build: {
    // Never inline assets as data: URLs; the Content-Security-Policy allows images and fonts from the same origin only
    assetsInlineLimit: 0,
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
});
