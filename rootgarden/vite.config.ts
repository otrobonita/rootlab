import { defineConfig } from 'vitest/config';
import securityHeaders from './security-headers.json' with { type: 'json' };
import { gitVersion } from './scripts/version.mjs';

const { 'Content-Security-Policy': _csp, ...devHeaders } = securityHeaders;

export default defineConfig({
  base: './',
  define: { __ROOTGARDEN_VERSION__: JSON.stringify(gitVersion()) },
  server: {
    host: '127.0.0.1',
    port: 4421,
    strictPort: true,
    headers: devHeaders,
  },
  preview: {
    host: '127.0.0.1',
    port: 4421,
    strictPort: true,
    headers: securityHeaders,
  },
  build: {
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
