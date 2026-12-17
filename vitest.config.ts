import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Same alias SvelteKit gives the app, so tests can import `$lib/...` modules.
  resolve: {
    alias: {
      $lib: path.resolve('./src/lib')
    }
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts']
  },
});
