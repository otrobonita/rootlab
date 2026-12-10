import { defineConfig } from 'vitest/config';
import { gitVersion } from './scripts/version.mjs';

// Phase A has no page: this file gives the tests their settings and the code its version (src/core/version.ts).
export default defineConfig({
  define: { __ROOTPROOF_VERSION__: JSON.stringify(gitVersion()) },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
  },
});
