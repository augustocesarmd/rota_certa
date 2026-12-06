import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Os testes de banco compartilham a mesma base; rodam um arquivo por vez.
    fileParallelism: false,
  },
});
