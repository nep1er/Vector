import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import type { CatalogExtension } from '../../types';
import Icon from '../Icon';
import ExtCover from './ExtCover';

interface Props {
  q: string;
  refreshKey: number;
  onChanged: () => void;
}

const installs = (n: number) => {
  const m = n % 10;
  const w = n % 100 >= 11 && n % 100 <= 14 ? 'установок' : m === 1 ? 'установка' : m >= 2 && m <= 4 ? 'установки' : 'установок';
  return `${n} ${w}`;
};

interface EntryProps {
  extension: Pick<CatalogExtension, 'id' | 'name' | 'slug' | 'author_name' | 'summary'>;
  onToggle: () => void;
  inLibrary: boolean;
  busy: boolean;
  count?: number;
  status?: string;
}

export function ExtensionEntry({ extension: e, onToggle, inLibrary, busy, count, status }: EntryProps) {
  const footer = status ?? (count === undefined ? undefined : installs(count));
  return (
    <li className="extension-entry">
      <Link className="extension-entry-link" to={`/extensions/${e.id}`}>
        <ExtCover name={e.name} slug={e.slug} />
        <div className="extension-entry-info">
          <h2>{e.name}</h2>
          {e.summary && <p className="extension-summary">{e.summary}</p>}
          <p className="extension-author">{e.author_name}</p>
        </div>
      </Link>
      <div className="extension-entry-footer">
        {footer && <p className={status ? 'extension-status' : 'extension-author'}>{footer}</p>}
        <button
          className={`btn extension-action ${inLibrary ? 'btn-quiet' : 'btn-secondary'}`}
          type="button"
          disabled={busy}
          onClick={onToggle}
          title={inLibrary ? 'Убрать из библиотеки' : 'Добавить в библиотеку'}
          aria-label={`${inLibrary ? 'Убрать из библиотеки' : 'Добавить в библиотеку'} ${e.name}`}
        >
          <Icon name={inLibrary ? 'minus' : 'plus'} size={16} />
          {inLibrary ? 'Убрать' : 'Добавить'}
        </button>
      </div>
    </li>
  );
}

export default function CatalogTab({ q, refreshKey, onChanged }: Props) {
  const [items, setItems] = useState<CatalogExtension[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const list = await api.extensions.catalog(q);
        if (active) {
          setItems(list);
          setError('');
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить каталог');
      } finally {
        if (active) setLoading(false);
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [q, refreshKey]);

  const toggle = async (e: CatalogExtension) => {
    setBusy(true);
    setError('');
    try {
      if (e.in_library) await api.extensions.removeFromLibrary(e.id);
      else await api.extensions.addToLibrary(e.id);
      setItems((items) => items.map((item) => item.id === e.id ? {
        ...item,
        in_library: !item.in_library,
        library_count: Math.max(0, item.library_count + (item.in_library ? -1 : 1)),
      } : item));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось изменить библиотеку');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <div className="notice notice-err">{error}</div>}
      {loading ? (
        <p className="work-empty muted" role="status">Загрузка…</p>
      ) : items.length === 0 ? (
        <div className="work-empty">
          <span className="work-symbol"><Icon name="puzzle" size={22} /></span>
          <h2>{q ? 'Расширения не найдены' : 'В каталоге пока пусто'}</h2>
        </div>
      ) : (
        <ul className="extension-directory">
          {items.map((e) => (
            <ExtensionEntry key={e.id} extension={e} onToggle={() => toggle(e)} count={e.library_count} inLibrary={e.in_library} busy={busy} />
          ))}
        </ul>
      )}
    </>
  );
}
