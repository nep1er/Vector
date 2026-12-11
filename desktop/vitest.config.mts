import { fileURLToPath } from 'node:url';

const clientModules = fileURLToPath(new URL('../client/node_modules/', import.meta.url));
const target = process.env.VECTOR_TEST_PLATFORM === 'android' ? 'android' : 'desktop';

export default {
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: [
      { find: /^vitest$/, replacement: clientModules + 'vitest/dist/index.js' },
      { find: /^@vitest\/coverage-v8$/, replacement: clientModules + '@vitest/coverage-v8/dist/index.js' },
      { find: /^(react(?:-dom)?|react-router(?:-dom)?|@testing-library\/react)(?=\/|$)/, replacement: clientModules + '$1' },
    ],
  },
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://tauri.localhost/' } },
    include: ['tests/unit/**/*.test.{ts,tsx,mts}'],
    env: { VITE_VECTOR_PLATFORM: target },
    coverage: {
      provider: 'v8',
      all: true,
      include: ['src/**/*.{ts,tsx,mts}'],
      reporter: ['text', 'html', 'json-summary', 'lcov'],
      reportsDirectory: `coverage/${target}`,
      thresholds: { lines: 90 },
    },
  },
};
