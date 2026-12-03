import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import Avatar from '../components/Avatar';
import Icon from '../components/Icon';
import Modal from '../components/Modal';
import type { FriendRow } from '../types';

const TABS = [
  { id: 'friends', label: 'Друзья', empty: 'Друзей пока нет' },
  { id: 'incoming', label: 'Входящие', empty: 'Новых заявок нет' },
  { id: 'outgoing', label: 'Отправленные', empty: 'Нет заявок, ожидающих ответа' },
] as const;
type FriendTab = (typeof TABS)[number]['id'];

export default function FriendsPage() {
  const [rows, setRows] = useState<FriendRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<FriendTab>('friends');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<FriendRow | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.friends.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить список');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (action: () => Promise<unknown>, message?: string) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await action();
      if (message) setInfo(message);
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Операция не выполнена');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const closeAdd = () => {
    if (busy) return;
    setAdding(false);
    setIdentifier('');
    setError('');
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const value = identifier.trim();
    if (!value) return;
    if (await run(() => api.friends.sendRequest(value), 'Заявка отправлена')) {
      setAdding(false);
      setIdentifier('');
      setQ('');
      setTab('outgoing');
    }
  };

  const lists = {
    friends: rows.filter((r) => r.status === 'ACCEPTED'),
    incoming: rows.filter((r) => r.status === 'PENDING' && r.direction === 'INCOMING'),
    outgoing: rows.filter((r) => r.status === 'PENDING' && r.direction === 'OUTGOING'),
  };
  const term = q.trim().toLocaleLowerCase('ru');
  const visible = lists[tab].filter((r) => (r.username + ' ' + r.email).toLocaleLowerCase('ru').includes(term));
  const emptyLabel = TABS.find((t) => t.id === tab)?.empty;

  return (
    <div className="work-page friends-page">
      <header className="work-heading">
        <h1>Друзья</h1>
        <button className="btn btn-primary" type="button" onClick={() => { setError(''); setAdding(true); }}>
          <Icon name="user-plus" size={18} /> Добавить
        </button>
      </header>

      {!adding && error && <div className="notice notice-err" role="alert">{error}</div>}
      {info && <div className="notice notice-ok" role="status">{info}</div>}

      <div className="work-panel">
        <div className="work-tabs" role="group" aria-label="Друзья и заявки">
          {TABS.map(({ id, label }) => (
            <button type="button" key={id} aria-pressed={tab === id} onClick={() => {
              if (id === tab) return;
              setQ('');
              setTab(id);
            }}>
              {label}
              {lists[id].length > 0 && <span className="work-pill">{lists[id].length}</span>}
            </button>
          ))}
        </div>

        {lists[tab].length > 0 && (
          <div className="work-toolbar panel-toolbar">
            <label className="work-search">
              <Icon name="search" size={18} />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Имя или email" aria-label="Поиск по имени или email" />
            </label>
          </div>
        )}

        {loading ? (
          <p className="work-empty muted" role="status">Загрузка…</p>
        ) : visible.length === 0 ? (
          <div className="work-empty" role="status">
            <span className="work-symbol"><Icon name="users" size={22} /></span>
            <h2>{term ? 'Никого не найдено' : emptyLabel}</h2>
            {term && <button className="link-btn" type="button" onClick={() => setQ('')}>Сбросить поиск</button>}
          </div>
        ) : (
          <ul className="people-list">
            {visible.map((r) => (
              <li className="people-row" key={r.id}>
                <div className="person-info">
                  <Avatar user={{ username: r.username, avatar_url: r.avatar_url }} size={38} />
                  <div className="person-identity">
                    <strong>{r.username}</strong>
                    <span>{r.email}</span>
                  </div>
                </div>
                <div className="person-actions">
                  {tab === 'incoming' ? (
                    <>
                      <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => run(() => api.friends.remove(r.id))}>Отклонить</button>
                      <button className="btn btn-primary" type="button" disabled={busy} onClick={() => run(() => api.friends.accept(r.id), 'Заявка принята')}>Принять</button>
                    </>
                  ) : tab === 'outgoing' ? (
                    <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => run(() => api.friends.remove(r.id))}>Отменить заявку</button>
                  ) : (
                    <button className="icon-btn person-remove" type="button" disabled={busy} title="Удалить из друзей" aria-label={'Удалить из друзей: ' + r.username} onClick={() => setRemoving(r)}>
                      <Icon name="trash" size={18} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {adding && (
        <Modal title="Добавить в друзья" onClose={closeAdd}>
          <form onSubmit={send}>
            <label className="field">
              <span>Имя пользователя или email</span>
              <input autoFocus value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
            </label>
            {error && <div className="notice notice-err" role="alert">{error}</div>}
            <div className="modal-actions">
              <button className="btn btn-secondary" type="button" onClick={closeAdd} disabled={busy}>Отмена</button>
              <button className="btn btn-primary" type="submit" disabled={busy || !identifier.trim()}>Отправить заявку</button>
            </div>
          </form>
        </Modal>
      )}

      {removing && (
        <Modal title="Удалить из друзей?" onClose={() => setRemoving(null)}>
          <p>{removing.username}</p>
          <div className="modal-actions">
            <button className="btn btn-secondary" type="button" onClick={() => setRemoving(null)}>Отмена</button>
            <button className="btn btn-danger" type="button" onClick={() => { setRemoving(null); run(() => api.friends.remove(removing.id)); }}>Удалить</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
