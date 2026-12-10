import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { ShiftPlan, ShiftRecord } from '../types';
import ShiftModal from './ShiftModal';

const date = '2026-03-08T12:00:00Z';
const record: ShiftRecord = {
  id: 18, roadmap_id: 2, roadmap_title: 'План', from_date: '2026-03-08', shift_days: -14,
  tasks_count: 1, comment: 'Сроки изменены', created_at: date, created_by_name: 'Анна',
  reverted_at: null, reverted_by_name: null,
};
const planned = { id: 4, title: 'Проверка сборки', type: 'ROADMAP' as const, status_id: 3,
  old_start: date, old_end: date, new_start: '2026-03-09T12:00:00Z', new_end: '2026-03-10T12:00:00Z', is_container: false };
const plan: ShiftPlan = { scope: { id: 2, title: 'План' }, items: [planned], containers: [{ ...planned, id: 2, title: 'План', is_container: true }] };
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(date));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function open(canManage = true) {
  const onChanged = vi.fn(async () => {});
  const onClose = vi.fn();
  render(<ShiftModal projectId={3} roadmapId={2} roadmapTitle="План" canManage={canManage} onClose={onClose} onChanged={onChanged} />);
  return { onChanged, onClose };
}

it('проверяет период, рассчитывает предварительный сдвиг и записывает результат в историю', async () => {
  const history = vi.spyOn(api.shifts, 'history').mockResolvedValueOnce([]).mockResolvedValue([record]);
  const preview = vi.spyOn(api.shifts, 'preview').mockResolvedValue(plan);
  const apply = vi.spyOn(api.shifts, 'apply').mockResolvedValue({ ...record, containers_extended: 1 });
  const { onChanged } = open();
  const days = screen.getByRole('spinbutton', { name: 'На сколько дней' });
  fireEvent.change(days, { target: { value: '3651' } });
  expect(screen.getByText('Укажите дату и число дней от 1 до 3650.')).toBeTruthy();
  expect(button('Сместить').disabled).toBe(true);
  fireEvent.click(button('14 дней'));
  fireEvent.click(button('Раньше'));
  expect(await screen.findByText('Границы «План» будут расширены')).toBeTruthy();
  expect(preview).toHaveBeenLastCalledWith(3, { roadmapId: 2, fromDate: '2026-03-08', days: -14 });
  fireEvent.change(screen.getByLabelText('Комментарий (необязательно)'), { target: { value: 'Сроки изменены' } });
  fireEvent.click(button('Сместить 1 задачу'));
  expect(await screen.findByText('Готово: перенесено задач — 1')).toBeTruthy();
  expect(await screen.findByText('Сроки изменены')).toBeTruthy();
  expect(apply).toHaveBeenCalledWith(3, { roadmapId: 2, fromDate: '2026-03-08', days: -14, comment: 'Сроки изменены' });
  expect(onChanged).toHaveBeenCalledOnce();
  expect(history).toHaveBeenCalledTimes(2);
});

it('открывает подробности и отменяет сдвиг после подтверждения', async () => {
  vi.spyOn(api.shifts, 'history').mockResolvedValueOnce([record])
    .mockResolvedValue([{ ...record, reverted_at: date, reverted_by_name: 'Анна' }]);
  vi.spyOn(api.shifts, 'preview').mockResolvedValue({ ...plan, items: [], containers: [] });
  const details = vi.spyOn(api.shifts, 'details').mockResolvedValue({
    shift: record, items: [{ id: 29, task_id: 4, task_title: planned.title, task_type: 'ROADMAP',
      is_container: false, old_start: date, old_end: date, new_start: planned.new_start, new_end: planned.new_end }],
  });
  const undo = vi.spyOn(api.shifts, 'undo').mockResolvedValue({ id: 18, restored: 1, skipped: 1 });
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  const { onChanged } = open();
  fireEvent.click(await screen.findByRole('tab', { name: 'История (1)' }));
  fireEvent.click(button(/задач: 1/));
  expect(await screen.findByText('Проверка сборки')).toBeTruthy();
  fireEvent.click(button(/задач: 1/));
  fireEvent.click(button(/задач: 1/));
  expect(details).toHaveBeenCalledExactlyOnceWith(18);
  fireEvent.click(button('Отменить смещение'));
  expect(undo).not.toHaveBeenCalled();
  fireEvent.click(button('Отменить смещение'));
  expect(await screen.findByText(/пропущено \(менялись вручную\) 1/)).toBeTruthy();
  expect(await screen.findByText('Отменено')).toBeTruthy();
  await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
});

it('наблюдатель видит историю без предпросмотра и возможности отмены', async () => {
  const preview = vi.spyOn(api.shifts, 'preview');
  vi.spyOn(api.shifts, 'history').mockResolvedValue([record]);
  vi.spyOn(api.shifts, 'details').mockResolvedValue({ shift: record, items: [] });
  const { onClose } = open(false);
  fireEvent.click(await screen.findByRole('button', { name: /задач: 1/ }));
  expect(screen.queryByRole('tab', { name: 'Сместить' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Отменить смещение' })).toBeNull();
  expect(preview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Закрыть', { selector: 'button' }));
  expect(onClose).toHaveBeenCalledOnce();
});
