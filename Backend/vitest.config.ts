const { defineConfig } = require("vitest/config");

module.exports = defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    testTimeout: 15000,
    setupFiles: ["tests/setup.ts"],
  },
});
