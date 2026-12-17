import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import securityHeaders from './security-headers.json' with { type: 'json' };
import { gitVersion } from './scripts/version.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { 'Content-Security-Policy': _csp, ...devHeaders } = securityHeaders;

export default defineConfig({
  base: './',
  define: { __ROOTGARDEN_VERSION__: JSON.stringify(gitVersion()) },
  resolve: {
    alias: {
      // Rootproof's archive reader lives outside rootgarden/ and imports fflate; resolve it from rootgarden's lockfile.
      fflate: path.resolve(here, 'node_modules/fflate'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4421,
    strictPort: true,
    headers: devHeaders,
    fs: {
      allow: [here, path.resolve(here, '../rootproof/src/core'), path.resolve(here, '../schema')],
    },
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
