import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import ProjectExtensionsMenu from '../components/extensions/ProjectExtensionsMenu';
import TaskExtensionPanels from '../components/extensions/TaskExtensionPanels';
import { installed, manifest } from '../test/extension';
import { ThemeProvider } from '../theme/ThemeContext';
import type { ProjectExtension } from '../types';
import ExtensionViewPage from './ExtensionViewPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
afterEach(() => vi.restoreAllMocks());

const available: ProjectExtension = { ...installed, granted_permissions: ['ui:view', 'ui:task-panel'], update: null };
const pathname = '/projects/7/ext/10/overview';

function open(url = pathname) {
  return render(<MemoryRouter initialEntries={[url]}>
    <ThemeProvider>
      <Routes>
        <Route path="/projects/:projectId/ext/:extensionId/:viewId" element={<ExtensionViewPage />} />
        <Route path="/projects/7" element={<><ProjectExtensionsMenu projectId={7} /><TaskExtensionPanels projectId={7} taskId={2} /></>} />
      </Routes>
    </ThemeProvider>
  </MemoryRouter>);
}

it('показывает недоступность после ответа с пустым списком расширений', async () => {
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([]);
  open();
  expect(screen.getByText('Загрузка…')).toBeTruthy();
  expect(await screen.findByText('Расширение не подключено к этому проекту')).toBeTruthy();
  expect(screen.queryByText('Загрузка…')).toBeNull();
});

it.each([
  ['отключено', { ...available, enabled: false }, pathname, /отключено администратором/],
  ['нет одобренной версии', { ...available, unusable: 'no_version' }, pathname, /Расширение недоступно/],
  ['нет права', { ...available, granted_permissions: [] }, pathname, /право показывать страницы/],
  ['нет страницы', available, '/projects/7/ext/10/unknown', /Такой страницы нет/],
] satisfies [string, ProjectExtension, string, RegExp][])('объясняет недоступность (%s)', async (_label, ext, url, message) => {
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([ext]);
  open(url);
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.queryByTitle(manifest.views[0].title)).toBeNull();
});

it('показывает сообщение сервера при отказе загрузки', async () => {
  vi.spyOn(api.extensions, 'forProject').mockRejectedValue(new Error('Нет доступа к проекту'));
  open();
  expect(await screen.findByText('Нет доступа к проекту')).toBeTruthy();
  expect(screen.queryByText('Загрузка…')).toBeNull();
});

it('открывает только рабочие страницы и панели и применяет размер панели', async () => {
  const blocked = { ...available, id: 21, usable: false, manifest: {
    ...manifest, views: [{ ...manifest.views[0], title: 'Закрытая страница' }],
    taskPanels: [{ ...manifest.taskPanels[0], title: 'Закрытая панель' }],
  } };
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([available, blocked]);
  open('/projects/7');
  const panel = await screen.findByTitle<HTMLIFrameElement>(manifest.taskPanels[0].title);
  expect(panel.style.height).toBe('160px');
  const post = vi.spyOn(panel.contentWindow!, 'postMessage').mockImplementation(() => {});
  fireEvent(window, new MessageEvent('message', { source: panel.contentWindow,
    data: { vector: 1, method: 'ui.resize', params: { height: 300 }, id: 2 } }));
  await vi.waitFor(() => expect(panel.style.height).toBe('300px'));
  expect(post).toHaveBeenCalledWith({ vector: 1, id: 2, ok: true, result: { height: 300 } }, '*');
  expect(screen.queryByTitle('Закрытая панель')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Расширения проекта' }));
  expect(screen.queryByText('Закрытая страница')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: /График поставки/ }));
  const frame = await screen.findByTitle(manifest.views[0].title);
  expect(frame.getAttribute('src')).toContain('/ext/21/index.html');
  expect(screen.getByRole('link', { name: /К проекту/ }).getAttribute('href')).toBe('/projects/7');
});
