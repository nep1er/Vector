import type { CatalogExtension, ExtManifest, ExtensionDetails, ExtVersion, LibraryExtension, ProjectExtension } from '../types';

export const extensionDate = '2026-03-05T12:00:00Z';
export const manifest: ExtManifest = {
  apiVersion: 1, id: 'release-plan', name: 'План релиза', version: '1.0.0', description: 'Подробный план поставки',
  author: 'Анна', icon: null, permissions: ['tasks:read', 'ui:view'],
  views: [{ id: 'overview', title: 'График поставки', entry: 'index.html' }],
  taskPanels: [{ id: 'meta', title: 'Детали этапа', entry: 'panel.html' }],
  guards: [{ type: 'task-blocked-by', collection: 'notes', field: 'ids', statuses: [2], cards: false }],
};
export const version: ExtVersion = {
  id: 21, version: manifest.version, manifest, warnings: [], size_bytes: 4096, file_count: 3,
  status: 'APPROVED', review_note: 'Проверено', created_at: extensionDate,
};
export const catalogEntry: CatalogExtension = {
  id: 10, slug: manifest.id, name: manifest.name, summary: 'Сводка этапов', author_id: 3, author_name: 'Анна',
  version_id: version.id, version: version.version, manifest, library_count: 2, in_library: false,
};
export const libraryEntry: LibraryExtension = { ...catalogEntry, added_at: extensionDate, unusable: null };
export const details: ExtensionDetails = { ...catalogEntry, status: 'ACTIVE', author_banned: false, versions: [version] };
export const installed: ProjectExtension = {
  id: 28, extension_id: catalogEntry.id, version_id: version.id, slug: manifest.id, name: manifest.name,
  author_name: catalogEntry.author_name, version: version.version, manifest, granted_permissions: ['tasks:read'],
  enabled: true, unusable: null, usable: true, update: { version: '2.0.0', new_permissions: ['tasks:write'] },
};
