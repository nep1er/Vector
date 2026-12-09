import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const [profile, ...args] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const loopback = 'http://127.0.0.1:5000';
const dev = profile === 'dev';
const e2e = profile === 'e2e';
const androidDebug = profile === 'android-debug';
const android = profile === 'android' || androidDebug;
const release = profile === 'build' || profile === 'android';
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
  const privateIPv4 = /^(127\.|10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)\d+(?:\.\d+){1,2}$/.test(url.hostname);
  const localHttp = url.protocol === 'http:' &&
    ((dev && url.hostname === '127.0.0.1') || (androidDebug && privateIPv4));
  if (url.protocol !== 'https:' && !localHttp) {
    throw new Error(`${name} требует HTTPS. Локальный HTTP доступен в dev и android-debug.`);
  }
  if (release && (/^(localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[::1\])$/i.test(url.hostname))) {
    throw new Error(`${name} должен указывать на развёрнутый сервис.`);
  }
  return url.origin;
}

try {
  if (!dev && !release && !androidDebug && !Object.hasOwn(bundledOrigins, profile)) {
    throw new Error('Неизвестный профиль сборки Vector.');
  }
  const api = bundledOrigins[profile] ?? readOrigin('VITE_API_URL', dev ? loopback : '');
  const extensions = bundledOrigins[profile] ?? readOrigin('VITE_EXT_URL', dev || androidDebug ? api : '');
  if (release && api === extensions) throw new Error('API и расширения должны иметь разные origin.');
  const csp = {
    'connect-src': ['ipc:', 'http://ipc.localhost', dev ? "'self' ws://127.0.0.1:1420" : '', api].filter(Boolean).join(' '),
    'frame-src': extensions || "'none'",
    'img-src': ["'self' data: blob: https:", api, extensions].filter(Boolean).join(' '),
  };
  const config = {
    app: { security: { [dev ? 'devCsp' : 'csp']: csp } },
    ...(!release && !android && { identifier: `io.github.nep1er.vector.${profile}` }),
    ...(productNames[profile] && { productName: productNames[profile] }),
  };
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
  const command = android ? ['android', 'build', '--apk'] : [dev ? 'dev' : 'build'];
  const options = [...command, '--config', JSON.stringify(config), ...args];
  if (androidDebug) options.push('--debug');
  if (e2e) options.push('--no-bundle');
  const cleartextHosts = androidDebug
    ? [...new Set([api, extensions].map(origin => new URL(origin))
      .filter(url => url.protocol === 'http:').map(url => url.hostname))].join(',')
    : '';
  const result = spawnSync(process.execPath, [cli, ...options], {
    stdio: 'inherit',
    env: {
      ...process.env,
      VECTOR_DESKTOP_API_ORIGIN: api,
      VECTOR_ANDROID_CLEAR_HOSTS: cleartextHosts,
      VITE_VECTOR_PLATFORM: android ? 'android' : 'desktop',
      VITE_API_URL: api,
      VITE_EXT_URL: extensions,
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
