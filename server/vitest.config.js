import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'], // los de ARCA (test-node/) corren con node --test
    globalSetup: ['./test/globalSetup.js'],
    setupFiles: ['./test/setup.js'],
    // Los archivos comparten una sola base en memoria: se corren de a uno para no pisarse los datos.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 120000,
  },
});
