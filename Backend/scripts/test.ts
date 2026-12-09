import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

process.env.DATABASE_URL ??= "file:./test.db";

const prismaCli = require.resolve("prisma/build/index.js");
const vitestCli = resolve(__dirname, "../node_modules/vitest/vitest.mjs");

for (const args of [
  [prismaCli, "db", "push", "--schema", "prisma/schema.prisma"],
  [vitestCli, "run"],
]) {
  const result = spawnSync(process.execPath, args, {
    cwd: resolve(__dirname, ".."),
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
