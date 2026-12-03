import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api } from '../api';
import Icon from '../components/Icon';
import Modal from '../components/Modal';
import type { AppNotification, NotificationCategory, NotificationSetting } from '../types';

const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

const CATEGORY: Record<NotificationCategory, { label: string; hint: string }> = {
  INVITES: { label: 'Приглашения', hint: 'Заявки в друзья и приглашения в проекты' },
  ROADMAP: { label: 'Изменения на доске', hint: 'Смена статусов этапов RoadMap' },
  TODO: { label: 'Изменения в ToDo', hint: 'Смена статусов ToDo-задач' },
  CARD: { label: 'Мои карточки', hint: 'События в карточках, где вы исполнитель' },
  SYSTEM: { label: 'Расширения и модерация', hint: 'Проверка ваших расширений, баны, отключение расширений в проектах' },
};

function describe(n: AppNotification): { title: string; detail?: string; to?: string } {
  const p = n.payload;
  switch (n.type) {
    case 'PROJECT_INVITATION':
      return {
        title: `Приглашение в «${p.project_title}»`,
        detail: p.inviter_name,
        to: n.invitation_status === 'ACCEPTED' ? `/projects/${p.project_id}` : undefined,
      };
    case 'CARD_COMMENT':
      return {
        title: `Комментарий к «${p.card_title}»`,
        detail: p.author_name,
        to: p.todo_id ? `/projects/${p.project_id}/todo/${p.todo_id}?card=${p.card_id}` : `/projects/${p.project_id}`,
      };
    case 'TASK_STATUS_CHANGED':
      return { title: `«${p.task_title}» · ${p.status_name}`, detail: p.actor_name, to: `/projects/${p.project_id}` };
    case 'FRIEND_REQUEST':
      return { title: `Заявка в друзья · ${p.from_username}`, to: n.friend_state === 'ACCEPTED' ? '/friends' : undefined };
    case 'FRIEND_ACCEPTED':
      return { title: 'Заявка в друзья принята', detail: p.username, to: '/friends' };
    case 'EXTENSION_DISABLED':
      return { title: `«${p.extension_name}» отключено в «${p.project_title}»`, detail: p.reason, to: `/projects/${p.project_id}` };
    case 'EXTENSION_BAN':
      return { title: p.banned ? 'Публикация расширений ограничена' : 'Публикация расширений снова доступна', detail: p.banned ? p.reason : undefined, to: '/extensions' };
    case 'EXTENSION_REVIEW': {
      const what = `«${p.extension_name}»${p.version ? ` ${p.version}` : ''}`;
      const state = p.kind === 'SUBMITTED' ? 'На проверке'
        : p.kind === 'APPROVED' ? 'Одобрено'
        : p.kind === 'REJECTED' ? 'Отклонено' : 'Удалено модератором';
      return { title: `${what} · ${state}`, detail: p.note, to: '/extensions' };
    }
    default:
      return { title: 'Новое уведомление' };
  }
}

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const t = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(t) - start(d)) / 86_400_000);
  return diff === 0 ? 'Сегодня' : diff === 1 ? 'Вчера' : dayFmt.format(d);
};

/** Требует ответа: приглашение/заявка, которую ещё не приняли и не отклонили */
const isActionable = (n: AppNotification) =>
  (n.type === 'PROJECT_INVITATION' && n.invitation_status === 'PENDING') || (n.type === 'FRIEND_REQUEST' && n.friend_state === 'PENDING');

function resultLabel(n: AppNotification) {
  if (isActionable(n)) return undefined;
  if (n.type === 'FRIEND_REQUEST') return n.friend_state === 'ACCEPTED' ? 'Вы теперь друзья' : 'Заявка обработана';
  if (n.type !== 'PROJECT_INVITATION') return undefined;
  if (n.invitation_status === 'ACCEPTED') return 'Приглашение принято';
  if (n.invitation_status === 'CANCELED') return 'Приглашение отозвано';
  return 'Приглашение отклонено';
}

const FOLDERS = [{ id: 'main', label: 'Входящие' }, { id: 'hidden', label: 'Скрытые' }] as const;
const VIEWS = [
  { id: 'all', label: 'Все' },
  { id: 'unread', label: 'Непрочитанные' },
  { id: 'action', label: 'Требуют ответа' },
] as const;
type InboxView = (typeof VIEWS)[number]['id'];
const CATEGORY_ICON = { INVITES: 'user-plus', ROADMAP: 'roadmap', TODO: 'tasks', CARD: 'tasks', SYSTEM: 'puzzle' } as const;

export default function NotificationsPage() {
  const updateSidebar = useOutletContext<((count: number) => void) | undefined>();
  const [folder, setFolder] = useState<(typeof FOLDERS)[number]['id']>('main');
  const [view, setView] = useState<InboxView>('all');
  const [items, setItems] = useState<AppNotification[]>([]);
  const [counts, setCounts] = useState({ count: 0, hidden: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const listSelection = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);

  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    if (selectedId !== null && backButton.current?.getClientRects().length) backButton.current.focus();
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    Promise.all([api.notifications.list(folder), api.notifications.unreadCount()])
      .then(([list, unread]) => {
        if (!active) return;
        setItems(list);
        setCounts(unread);
        updateSidebar?.(unread.count);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить уведомления');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [folder, revision, updateSidebar]);

  const changeFolder = (next: typeof folder) => {
    if (folder === next) return;
    setItems([]);
    setLoading(true);
    setError('');
    setView('all');
    setSelectedId(null);
    setFolder(next);
  };

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Операция не выполнена');
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const answer = (n: AppNotification, accepted: boolean) => act(async () => {
    if (n.type === 'FRIEND_REQUEST') {
      await (accepted ? api.friends.accept(n.payload.friend_id) : api.friends.remove(n.payload.friend_id));
    } else {
      await (accepted ? api.invitations.accept(n.payload.invitation_id) : api.invitations.decline(n.payload.invitation_id));
    }
    await api.notifications.markRead(n.id);
  });

  const open = (n: AppNotification) => {
    if (n.is_read) return;
    api.notifications.markRead(n.id)
      .then(() => {
        setItems((current) => current.map((item) => item.id === n.id ? { ...item, is_read: true } : item));
        return api.notifications.unreadCount();
      })
      .then((unread) => {
        setCounts(unread);
        updateSidebar?.(unread.count);
      })
      .catch(() => undefined);
  };

  const actionCount = items.filter(isActionable).length;
  const unreadCount = items.filter((n) => !n.is_read).length;
  const viewCounts = { all: items.length, unread: unreadCount, action: actionCount };
  const groups = new Map<string, AppNotification[]>();
  for (const n of items) {
    if ((view === 'unread' && n.is_read) || (view === 'action' && !isActionable(n))) continue;
    const label = isActionable(n) ? 'Требуют ответа' : dayLabel(n.created_at);
    const group = groups.get(label);
    if (group) group.push(n);
    else groups.set(label, [n]);
  }
  const actionGroup = groups.get('Требуют ответа');
  groups.delete('Требуют ответа');
  const sections = actionGroup ? [['Требуют ответа', actionGroup] as const, ...groups] : [...groups];
  const selected = items.find((n) => n.id === selectedId);
  const content = selected && describe(selected);
  const result = selected && resultLabel(selected);

  return (
    <div className="work-page notif-page">
      <header className="work-heading">
        <h1>Уведомления</h1>
        <button className="icon-btn inbox-settings" type="button" aria-label="Настройки уведомлений" title="Настройки уведомлений" onClick={() => setShowSettings(true)}>
          <Icon name="settings" size={18} />
        </button>
      </header>

      {error && (
        <div className="notice notice-err" role="alert">
          {error}{' '}
          <button type="button" className="link-btn" onClick={() => { setError(''); refresh(); }}>Обновить</button>
        </div>
      )}

      <div className={'inbox-workspace' + (selected ? ' has-selection' : '')}>
        <div className="work-panel inbox-feed">
          <div className="work-tabs" role="group" aria-label="Папки уведомлений">
            {FOLDERS.map(({ id, label }) => {
              const count = id === 'main' ? counts.count : counts.hidden;
              return (
                <button key={id} type="button" aria-pressed={folder === id} onClick={() => changeFolder(id)}>
                  {label}
                  {count > 0 && <span className="work-pill" aria-label={'Непрочитанных ' + count}>{count}</span>}
                </button>
              );
            })}
          </div>

          <div className="work-toolbar panel-toolbar inbox-toolbar">
            <label className="work-select">
              <select aria-label="Показать уведомления" value={view} onChange={(e) => {
                setSelectedId(null);
                setView(e.target.value as InboxView);
              }}>
                {VIEWS.map(({ id, label }) => (
                  <option key={id} value={id}>{label} ({viewCounts[id]})</option>
                ))}
              </select>
              <Icon name="chevron-down" size={16} />
            </label>
            <button className="icon-btn inbox-bulk" type="button" aria-label="Отметить все прочитанными" title="Отметить все прочитанными"
              onClick={() => act(() => api.notifications.readAll(folder))} disabled={loading || busy || unreadCount === 0}>
              <Icon name="check" size={18} />
            </button>
          </div>

          {loading ? (
            <p className="work-empty muted" role="status">Загрузка уведомлений…</p>
          ) : sections.length === 0 ? (
            <div className="work-empty" role="status">
              <span className="work-symbol"><Icon name="bell" size={22} /></span>
              <h2>{view === 'unread' ? 'Непрочитанных нет' : view === 'action' ? 'Всё обработано' : 'Уведомлений пока нет'}</h2>
              {view !== 'all' && <button className="link-btn" type="button" onClick={() => setView('all')}>Показать все</button>}
            </div>
          ) : sections.map(([label, list]) => (
            <section key={label} className="inbox-group">
              <h2>{label}</h2>
              <ul className="inbox-list">
                {list.map((n) => (
                  <li key={n.id}>
                    <button className={'inbox-preview' + (n.is_read ? '' : ' is-unread')} type="button"
                      aria-current={selected?.id === n.id ? 'true' : undefined}
                      onClick={(event) => {
                        listSelection.current = event.currentTarget;
                        setSelectedId(n.id);
                      }}>
                      <span className="inbox-icon"><Icon name={CATEGORY_ICON[n.category]} size={16} /></span>
                      <span className="inbox-preview-title">
                        {!n.is_read && <span className="visually-hidden">Непрочитано. </span>}
                        {describe(n).title}
                      </span>
                      <time className="inbox-time" dateTime={n.created_at}>{timeFmt.format(new Date(n.created_at))}</time>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="work-panel inbox-detail-panel">
          {selected && content ? (
            <article className="inbox-reading" aria-labelledby="inbox-message-title">
              <button ref={backButton} className="btn btn-quiet inbox-back" type="button" onClick={() => {
                setSelectedId(null);
                requestAnimationFrame(() => listSelection.current?.focus());
              }}>К списку</button>
              <div className="inbox-reading-meta">
                <span className="inbox-icon"><Icon name={CATEGORY_ICON[selected.category]} size={20} /></span>
                <div>
                  <span>{CATEGORY[selected.category].label}</span>
                  <time className="inbox-time" dateTime={selected.created_at}>
                    {dayLabel(selected.created_at)} · {timeFmt.format(new Date(selected.created_at))}
                  </time>
                </div>
              </div>

              <h2 id="inbox-message-title">{content.title}</h2>
              {content.detail && <p className="inbox-detail">{content.detail}</p>}
              {result && <p className="inbox-note">{result}</p>}

              <div className="inbox-reading-actions">
                {isActionable(selected) ? (
                  <>
                    <button className="btn btn-primary" type="button" disabled={busy} onClick={() => answer(selected, true)}>Принять</button>
                    <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => answer(selected, false)}>Отклонить</button>
                  </>
                ) : (
                  <>
                    {content.to && <Link className="btn btn-primary" to={content.to} onClick={() => open(selected)}>Открыть</Link>}
                    {!selected.is_read && (
                      <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => act(() => api.notifications.markRead(selected.id))}>
                        Отметить прочитанным
                      </button>
                    )}
                    <button className="icon-btn inbox-delete" type="button" title="Удалить уведомление" aria-label="Удалить уведомление" disabled={busy}
                      onClick={() => act(() => api.notifications.remove(selected.id))}>
                      <Icon name="trash" size={18} />
                    </button>
                  </>
                )}
              </div>
            </article>
          ) : (
            <div className="work-empty inbox-no-selection">
              <span className="work-symbol"><Icon name="bell" size={22} /></span>
              <h2>Выберите уведомление</h2>
            </div>
          )}
        </div>
      </div>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} onSaved={refresh} />}
    </div>
  );
}


function SettingsModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [settings, setSettings] = useState<NotificationSetting[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.notifications.settings().then(setSettings).catch((e) => setError(e.message));
  }, []);

  const toggle = async (c: NotificationCategory, hidden: boolean) => {
    setSaving(true);
    setError('');
    try {
      await api.notifications.saveSettings({ [c]: hidden });
      setSettings((s) => s && s.map((x) => (x.category === c ? { ...x, hidden } : x)));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить настройки');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Настройки уведомлений" onClose={onClose}>
      <p className="hint">Выберите категории для вкладки «Входящие». Остальные будут доступны в «Скрытых».</p>
      {error && <div className="notice notice-err">{error}</div>}
      <ul className="notif-settings">
        {(settings ?? []).map((s) => (
          <li key={s.category}>
            <label>
              <input type="checkbox" checked={!s.hidden} disabled={saving} onChange={(e) => toggle(s.category, !e.target.checked)} />
              <span>
                <b>{CATEGORY[s.category].label}</b>
                <small className="muted">{CATEGORY[s.category].hint}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="modal-actions">
        <button className="btn btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
}
