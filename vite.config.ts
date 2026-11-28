import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const resolveHtml = (name: string): string => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        landing: resolveHtml('index.html'),
        editor: resolveHtml('editor.html'),
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
