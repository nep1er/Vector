import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { root, todo } from '../test/kanban';
import ProjectGraph from './ProjectGraph';

const stage = { ...root, id: 8, title: 'Проверка интерфейса', parent_roadmap_id: root.id, children: [todo] };
const tree = { ...root, children: [stage, { ...todo, id: 7, title: 'Документация' }] };
const viewPreference = 'vector_project_graph_view';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const graph = () => screen.getByRole('dialog', { name: 'Граф проекта' });
const click = (name: string | RegExp) => fireEvent.click(button(name));

function Location() {
  return <output aria-label="Текущий маршрут">{useLocation().pathname}</output>;
}

function open() {
  render(<MemoryRouter initialEntries={['/projects/1/roadmap/8']}>
    <Location />
    <ProjectGraph projectId={1} projectTitle="Vector" root={tree} currentId={8} />
  </MemoryRouter>);
  click('Граф проекта');
  return graph();
}

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } },
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 200, 200));
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(320);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(180);
});
afterEach(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  vi.restoreAllMocks();
});

it('показывает иерархию, выделяет текущий путь и запоминает карточный вид', () => {
  const dialog = open();
  const links = within(dialog).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '/projects/1', '/projects/1/roadmap/8', '/projects/1/todo/6', '/projects/1/todo/7',
  ]);
  expect(within(dialog).getByRole('link', { current: 'page' }).textContent).toBe(stage.title);
  expect(dialog.querySelectorAll('svg path.project-graph-line.is-current')).toHaveLength(2);
  click('Карточки');
  expect(button('Карточки').getAttribute('aria-pressed')).toBe('true');
  expect(localStorage.getItem(viewPreference)).toBe('cards');
  expect(dialog.querySelectorAll('svg.project-graph-connections path')).toHaveLength(3);
  expect(within(dialog).getByRole('link', { current: 'page' }).textContent).toContain('Текущий');
  click('Закрыть граф');
  click('Граф проекта');
  expect(button('Карточки').getAttribute('aria-pressed')).toBe('true');
  click('Ветки');
  expect(localStorage.getItem(viewPreference)).toBe('branches');
});

it('ищет без учёта регистра, фокусирует результат и открывает маршрут узла', () => {
  const dialog = open();
  const input = within(dialog).getByRole('searchbox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'нет совпадений' } });
  expect(within(dialog).getByRole('status').textContent).toBe('Ничего не найдено');
  fireEvent.change(input, { target: { value: '  РЕЛИЗА  ' } });
  const result = within(dialog).getByRole('button', { name: /Проверка релиза.*ToDo/ });
  fireEvent.click(result);
  const target = within(dialog).getByRole('link', { name: /Проверка релиза/ });
  expect(document.activeElement).toBe(target);
  expect((input as HTMLInputElement).value).toBe('');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'интерфейса' } });
  fireEvent.submit(within(dialog).getByRole('search'));
  expect(document.activeElement).toBe(within(dialog).getByRole('link', { current: 'page' }));
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'интерфейса' } });
  fireEvent.blur(input, { relatedTarget: button('Карточки') });
  expect(within(dialog).queryByRole('button', { name: /Проверка интерфейса/ })).toBeNull();
  fireEvent.click(target);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText('Текущий маршрут').textContent).toBe('/projects/1/todo/6');
});

it('ограничивает масштаб, вписывает схему и закрывает диалог без смены текущего маршрута', () => {
  const dialog = open();
  click('Увеличить масштаб');
  click('Увеличить масштаб');
  expect((button('Увеличить масштаб') as HTMLButtonElement).disabled).toBe(true);
  expect(button(/150.*Сбросить/)).toBeTruthy();
  click(/Сбросить масштаб/);
  expect(button(/100.*Сбросить/)).toBeTruthy();
  click('Уменьшить масштаб');
  expect(button(/80.*Сбросить/)).toBeTruthy();
  click('Вместить граф');
  expect(button(/Сбросить масштаб/).textContent).not.toContain('100');
  click('К текущему');
  const current = within(dialog).getByRole('link', { current: 'page' });
  expect(document.activeElement).toBe(current);
  document.addEventListener('click', (event) => event.preventDefault(), { once: true });
  fireEvent.click(current, { ctrlKey: true });
  expect(graph()).toBe(dialog);
  fireEvent.click(current);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText('Текущий маршрут').textContent).toBe('/projects/1/roadmap/8');
  click('Граф проекта');
  fireEvent(graph(), new Event('cancel', { bubbles: true, cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  click('Граф проекта');
  fireEvent.click(graph());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('прокручивает схему мышью до потери захвата указателя', () => {
  const dialog = open();
  const viewport = within(dialog).getByRole('region');
  const capture = vi.fn();
  Object.defineProperty(viewport, 'setPointerCapture', { value: capture });
  const pointer = (name: string, x: number, y: number) => {
    const event = new MouseEvent(name, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperties(event, { pointerType: { value: 'mouse' }, pointerId: { value: 7 } });
    fireEvent(viewport, event);
  };
  viewport.scrollLeft = 100;
  viewport.scrollTop = 90;
  pointer('pointerdown', 120, 110);
  expect(capture).toHaveBeenCalledWith(7);
  pointer('pointermove', 60, 80);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([160, 120]);
  fireEvent(viewport, new Event('lostpointercapture', { bubbles: true }));
  pointer('pointermove', 30, 60);
  expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([160, 120]);
});
