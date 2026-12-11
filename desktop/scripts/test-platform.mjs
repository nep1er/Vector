import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [platform, ...options] = process.argv.slice(2);
const runner = fileURLToPath(new URL('../../client/node_modules/vitest/vitest.mjs', import.meta.url));
const result = spawnSync(process.execPath, [runner, 'run', ...options], {
  stdio: 'inherit',
  env: { ...process.env, VECTOR_TEST_PLATFORM: platform },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
