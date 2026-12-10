import { afterEach, expect, it, vi } from 'vitest';
import { prepareAvatar } from './image';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  [320, 120, 100, 0],
  [120, 320, 0, 100],
])('обрезает изображение %i × %i по центру и сохраняет PNG 256 × 256', async (width, height, x, y) => {
  const bitmap = { width, height, close: vi.fn() };
  const decode = vi.fn().mockResolvedValue(bitmap);
  vi.stubGlobal('createImageBitmap', decode);
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const output = new Blob(['image'], { type: 'image/png' });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type) {
    expect([this.width, this.height, type]).toEqual([256, 256, 'image/png']);
    done(output);
  });
  const file = new File(['image'], 'avatar.webp', { type: 'image/webp' });
  expect(await prepareAvatar(file)).toBe(output);
  expect(decode).toHaveBeenCalledWith(file);
  expect(drawImage).toHaveBeenCalledWith(bitmap, x, y, 120, 120, 0, 0, 256, 256);
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it('проверяет формат и предельный размер до декодирования', async () => {
  const decode = vi.fn();
  vi.stubGlobal('createImageBitmap', decode);
  const unsupported = new File(['image'], 'avatar.gif', { type: 'image/gif' });
  const oversized = new File([], 'avatar.png', { type: 'image/png' });
  Object.defineProperty(oversized, 'size', { value: 15 * 1024 * 1024 + 1 });
  await expect(prepareAvatar(unsupported)).rejects.toThrow('Выберите изображение PNG, JPEG или WebP');
  await expect(prepareAvatar(oversized)).rejects.toThrow('Файл слишком большой');
  expect(decode).not.toHaveBeenCalled();
});

it('сообщает об ошибке декодирования и обработки изображения', async () => {
  const bitmap = { width: 120, height: 120, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValueOnce(new Error('decode')).mockResolvedValue(bitmap));
  const file = new File(['invalid'], 'avatar.png', { type: 'image/png' });
  await expect(prepareAvatar(file)).rejects.toThrow('Не удалось прочитать изображение');
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValueOnce(null)
    .mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(null));
  await expect(prepareAvatar(file)).rejects.toThrow('Не удалось обработать изображение');
  await expect(prepareAvatar(file)).rejects.toThrow('Не удалось обработать изображение');
  expect(context).toHaveBeenCalledTimes(2);
});
