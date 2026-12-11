import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,mjs}'],
    environment: 'node',
    fileParallelism: false, // اختبارات القاعدة بتشارك قاعدة وحدة
  },
});
