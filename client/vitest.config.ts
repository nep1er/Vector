import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Покрытие включает исполняемые модули src, в том числе ещё не импортированные тестами.
export default defineConfig({
  plugins: [react()],
  // Иконки лежат в ../resources (как и в vite.config.ts) — разрешаем читать их из тестов
  server: { fs: { allow: ['..'] } },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/contract/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      all: true,
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/types.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'text', 'html', 'lcov'],
      thresholds: { lines: 95, statements: 95, functions: 75, branches: 80 },
    },
  },
});
