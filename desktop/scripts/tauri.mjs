import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const [profile, ...args] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const loopback = 'http://127.0.0.1:5000';
const dev = profile === 'dev';
const e2e = profile === 'e2e';
const release = profile === 'build';
const bundledOrigins = {
  local: loopback,
  preview: '',
  e2e: 'http://127.0.0.1:45317',
};
const productNames = {
  local: 'Vector Local',
  preview: 'Vector Preview',
};

function readOrigin(name, fallback) {
  const raw = process.env[name] || fallback;
  const url = raw && new URL(raw);
  if (!url || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} должен содержать origin целиком.`);
  }
  if (url.protocol !== 'https:' && !(dev && url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw new Error(`${name} требует HTTPS. HTTP на 127.0.0.1 разрешён только в dev.`);
  }
  if (release && (/^(localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[::1\])$/i.test(url.hostname))) {
    throw new Error(`${name} должен указывать на развёрнутый сервис.`);
  }
  return url.origin;
}

try {
  if (!dev && !release && !Object.hasOwn(bundledOrigins, profile)) {
    throw new Error('Ожидается dev, build, local, preview или e2e.');
  }
  const api = bundledOrigins[profile] ?? readOrigin('VITE_API_URL', dev ? loopback : '');
  const extensions = bundledOrigins[profile] ?? readOrigin('VITE_EXT_URL', dev ? api : '');
  if (release && api === extensions) throw new Error('API и расширения должны иметь разные origin.');
  const csp = {
    'connect-src': ['ipc:', 'http://ipc.localhost', dev ? "'self' ws://127.0.0.1:1420" : '', api].filter(Boolean).join(' '),
    'frame-src': extensions || "'none'",
    'img-src': ["'self' data: blob: https:", api, extensions].filter(Boolean).join(' '),
  };
  const config = {
    app: { security: { [dev ? 'devCsp' : 'csp']: csp } },
    ...(!release && { identifier: `io.github.nep1er.vector.${profile}` }),
    ...(productNames[profile] && { productName: productNames[profile] }),
  };
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
  const options = [dev ? 'dev' : 'build', '--config', JSON.stringify(config), ...args];
  if (e2e) options.push('--no-bundle');
  const result = spawnSync(process.execPath, [cli, ...options], {
    stdio: 'inherit',
    env: { ...process.env, VECTOR_DESKTOP_API_ORIGIN: api, VITE_API_URL: api, VITE_EXT_URL: extensions },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
