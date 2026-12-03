/// <reference types="vitest" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
};

export default defineConfig({
  base: '/influence-sensor/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts'],
      reporter: ['text'],
      thresholds: {
        autoUpdate: (value: number) => Math.floor(value),
        lines: 90,
        branches: 82,
        functions: 92,
        statements: 90,
      },
    },
    globals: true,
    environment: 'node',
    passWithNoTests: true,
  },
});
