import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { LibraryExtension } from '../../types';
import { UNUSABLE_LABEL } from '../../utils/extensions';
import Icon from '../Icon';
import { ExtensionEntry } from './CatalogTab';

export default function LibraryTab({ q, refreshKey, onChanged }: { q: string; refreshKey: number; onChanged: () => void }) {
  const [items, setItems] = useState<LibraryExtension[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setItems(await api.extensions.library());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить библиотеку');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const remove = async (id: number) => {
    setBusy(true);
    setError('');
    try {
      await api.extensions.removeFromLibrary(id);
      setItems((items) => items.filter((item) => item.id !== id));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось убрать расширение');
    } finally {
      setBusy(false);
    }
  };
  const term = q.toLocaleLowerCase('ru');
  const visible = items.filter((e) => [e.name, e.author_name, e.summary].join(' ').toLocaleLowerCase('ru').includes(term));

  if (loading) return <p className="work-empty muted" role="status">Загрузка…</p>;
  return (
    <>
      {error && <div className="notice notice-err">{error}</div>}
      {visible.length === 0 ? (
        <div className="work-empty">
          <span className="work-symbol"><Icon name="puzzle" size={22} /></span>
          <h2>{q ? 'Расширения не найдены' : 'Библиотека пуста'}</h2>
        </div>
      ) : (
          <ul className="extension-directory">
            {visible.map((e) => (
              <ExtensionEntry
                key={e.id}
                extension={e}
                status={e.unusable ? UNUSABLE_LABEL[e.unusable] : undefined}
                inLibrary
                busy={busy}
                onToggle={() => remove(e.id)}
              />
            ))}
          </ul>
      )}
    </>
  );
}
