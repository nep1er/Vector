import snapshotPaths from './snapshot-paths.json' with { type: 'json' };

const apiPath = new RegExp(`^/api/(?:${snapshotPaths.join('|')})$`);

export function cacheable(method: string, path: string): boolean {
  return method === 'GET' && path.length <= 180 && apiPath.test(path);
}

export function unavailable(status: number): boolean {
  return [0, 408, 500, 502, 503, 504].includes(status);
}

export function restorableRoute(path: string | null | undefined): string | null {
  if (!path || path.length > 512) return null;
  const [pathname, query] = path.split('?', 2);
  if (!/^\/(?:tasks|friends|extensions(?:\/\d+)?|notifications|profile|projects\/\d+(?:\/(?:roadmap\/\d+|todo\/\d+|dashboard|ext\/\d+\/[\w.-]+))?)?$/.test(pathname)) {
    return null;
  }
  if (/^\/projects\/\d+\/todo\/\d+$/.test(pathname) && /^card=\d+$/.test(query ?? '')) {
    return path;
  }
  return pathname;
}
