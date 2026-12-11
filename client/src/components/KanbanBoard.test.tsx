import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { card, columns } from '../test/kanban';
import KanbanBoard from './KanbanBoard';

afterEach(() => vi.restoreAllMocks());

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const enter = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const column = (name: string) => screen.getByRole('region', { name: 'Колонка ' + name });
const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: '', dropEffect: '' });
function open(canManage = true, canMove = true, initial = columns) {
  const onReload = vi.fn(async () => {});
  const onOpenCard = vi.fn();
  const onError = vi.fn();
  const rendered = render(<KanbanBoard todoId={6} title="Доска" columns={initial} canManage={canManage} canMove={canMove}
    onReload={onReload} onOpenCard={onOpenCard} onError={onError} />);
  return { ...rendered, onReload, onOpenCard, onError };
}

it('показывает карточку и открывает её мышью и клавиатурой без прав редактирования', () => {
  const { onOpenCard } = open(false, false);
  const tile = screen.getByRole('article');
  fireEvent.keyDown(tile, { key: 'Enter' });
  fireEvent.click(tile);
  expect(onOpenCard.mock.calls).toEqual([[card], [card]]);
  expect(tile.getAttribute('draggable')).toBe('false');
  expect(screen.queryByRole('checkbox', { name: 'Выполнена' })).toBeNull();
  expect(screen.getByText('+1')).toBeTruthy();
  expect(screen.getByLabelText('Комментариев: 2')).toBeTruthy();
  expect(screen.getByLabelText('Вложений: 1')).toBeTruthy();
});

it('создаёт колонку и карточку только с непустыми названиями', async () => {
  const createColumn = vi.spyOn(api.kanban, 'createColumn').mockResolvedValue({ id: columns[0].column_id });
  const createCard = vi.spyOn(api.kanban, 'createCard').mockResolvedValue(card);
  const { onReload } = open();
  click('Добавить колонку');
  const newColumn = screen.getByLabelText('Название новой колонки');
  fireEvent.submit(newColumn.closest('form')!);
  expect(createColumn).not.toHaveBeenCalled();
  enter(newColumn, ' Новая ');
  fireEvent.submit(newColumn.closest('form')!);
  await waitFor(() => expect(createColumn).toHaveBeenCalledWith(6, 'Новая'));
  fireEvent.keyDown(newColumn, { key: 'Escape' });
  fireEvent.click(within(column('К выполнению')).getByRole('button', { name: 'Добавить карточку' }));
  const input = screen.getByPlaceholderText('Название карточки');
  fireEvent.submit(input.closest('form')!);
  expect(createCard).not.toHaveBeenCalled();
  enter(input, ' Новая проверка ');
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(createCard).toHaveBeenCalledWith({ columnId: 11, title: 'Новая проверка' }));
  await waitFor(() => expect(onReload).toHaveBeenCalledTimes(2));
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByPlaceholderText('Название карточки')).toBeNull();
});

it('переименовывает колонку, меняет порядок и цвет', async () => {
  const update = vi.spyOn(api.kanban, 'updateColumn').mockResolvedValue(columns[0]);
  open();
  click('К выполнению');
  let name = screen.getByRole('textbox', { name: 'Название колонки' });
  enter(name, 'Не сохранять');
  fireEvent.keyDown(name, { key: 'Escape' });
  expect(update).not.toHaveBeenCalled();
  click('Действия колонки: К выполнению');
  click('Переименовать');
  name = screen.getByRole('textbox', { name: 'Название колонки' });
  enter(name, ' Новый заголовок ');
  fireEvent.keyDown(name, { key: 'Enter' });
  await waitFor(() => expect(update).toHaveBeenCalledWith(11, { title: 'Новый заголовок' }));
  click('Действия колонки: К выполнению');
  expect((button('Сдвинуть влево') as HTMLButtonElement).disabled).toBe(true);
  click('Сдвинуть вправо');
  expect(update).toHaveBeenCalledWith(11, { position: 2 });
  click('Действия колонки: К выполнению');
  fireEvent.click(screen.getByText('Цвет колонки'));
  click('Цвет #2f9e5b');
  expect(update).toHaveBeenCalledWith(11, { color: '#2f9e5b' });
  click('Сбросить цвет');
  expect(update).toHaveBeenCalledWith(11, { color: null });
});

it.each([
  ['К выполнению', '12', { moveTo: 12 }],
  ['К выполнению', 'delete', { withCards: true }],
  ['Готово', null, {}],
] as const)('передаёт выбранный вариант удаления колонки %s', async (name, choice, options) => {
  const remove = vi.spyOn(api.kanban, 'deleteColumn').mockResolvedValue({ id: 11, movedCards: 0, deletedCards: 0 });
  const { onReload } = open();
  click('Действия колонки: ' + name);
  click('Удалить колонку');
  const dialog = within(screen.getByRole('dialog'));
  if (choice) fireEvent.change(dialog.getByRole('combobox', { name: 'Карточки' }), { target: { value: choice } });
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(remove.mock.calls[0]).toEqual([name === 'Готово' ? 12 : 11, options]));
  await waitFor(() => expect(onReload).toHaveBeenCalledOnce());
});

it('перетаскивает карточку и колонку с немедленным обновлением доски', async () => {
  const move = vi.spyOn(api.kanban, 'moveCard').mockResolvedValue({ ...card, kanban_column_id: 12 });
  const update = vi.spyOn(api.kanban, 'updateColumn').mockResolvedValue(columns[1]);
  const { container, onReload } = open();
  const tile = screen.getByRole('article');
  const target = column('Готово').querySelector('.kcol-body')!;
  const transfer = dataTransfer();
  fireEvent.dragStart(tile, { dataTransfer: transfer });
  fireEvent.dragOver(target, { dataTransfer: transfer });
  fireEvent.drop(target, { dataTransfer: transfer });
  expect(move).toHaveBeenCalledWith(31, 12, 0);
  expect(within(column('Готово')).getByText(card.title)).toBeTruthy();
  const heading = column('Готово').querySelector('header')!;
  const board = container.querySelector('.kboard')!;
  fireEvent.dragStart(heading, { dataTransfer: transfer });
  fireEvent.dragOver(board, { dataTransfer: transfer });
  fireEvent.drop(board, { dataTransfer: transfer });
  fireEvent.dragEnd(heading, { dataTransfer: transfer });
  expect(update).toHaveBeenCalledWith(12, { position: 1 });
  expect(screen.getAllByRole('region')[0].getAttribute('aria-label')).toBe('Колонка Готово');
  await waitFor(() => expect(onReload).toHaveBeenCalledTimes(2));
});

it('после отказа смены статуса передаёт ошибку и запрашивает актуальную доску', async () => {
  const status = vi.spyOn(api.kanban, 'updateCardStatus').mockRejectedValue(new Error('Смена статуса ограничена'));
  const { onOpenCard, onReload, onError } = open();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Выполнена' }));
  expect(status).toHaveBeenCalledWith(31, 1);
  expect(onOpenCard).not.toHaveBeenCalled();
  await waitFor(() => expect(onError).toHaveBeenCalledWith('Смена статуса ограничена'));
  expect(onReload).toHaveBeenCalledOnce();
});
