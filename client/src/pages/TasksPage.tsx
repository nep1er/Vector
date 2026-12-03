import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Icon from '../components/Icon';
import type { MyTaskBucket, MyTaskItem, MyTasksProject } from '../types';
import { dayIndex, formatDay, todayIndex } from '../utils/dates';
import { statusById } from '../utils/status';

type DeadlineFilter = MyTaskBucket | 'all';
const DEADLINES: { id: DeadlineFilter; label: string }[] = [
  { id: 'overdue', label: 'Просроченные' },
  { id: 'soon', label: 'Ближайшие 3 дня' },
  { id: 'current', label: 'Позже и без срока' },
  { id: 'all', label: 'Все задачи' },
];
const KIND_LABEL: Record<MyTaskItem['type'], string> = { ROADMAP: 'Этап RoadMap', TODO: 'Доска ToDo', CARD: 'Карточка' };

function taskLink(projectId: number, item: MyTaskItem) {
  const base = '/projects/' + projectId;
  if (item.kind === 'card') return base + '/todo/' + item.task_id + '?card=' + item.id;
  return base + (item.type === 'TODO' ? '/todo/' : '/roadmap/') + item.id;
}

export default function TasksPage() {
  const [data, setData] = useState<MyTasksProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [selected, setSelected] = useState<DeadlineFilter | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    api.myTasks.list().then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Не удалось загрузить задачи'))
      .finally(() => setLoading(false));
  }, []);

  const defaultView = useMemo(
    () => DEADLINES.find(({ id }) => data.some(({ items }) => items.some((item) => item.bucket === id)))?.id ?? 'all',
    [data],
  );
  const deadline = selected ?? (query.trim() ? 'all' : defaultView);
  const { groups, totals } = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('ru');
    const counts = { all: 0, overdue: 0, soon: 0, current: 0 };
    const byProject = data.map(({ project, items }) => ({
      project,
      items: items.filter((item) => {
        if (onlyMine && !item.mine && !item.targeted) return false;
        const searchable = [item.title, project.title, item.parent_title, item.column_title].join(' ').toLocaleLowerCase('ru');
        if (term && !searchable.includes(term)) return false;
        counts.all++;
        counts[item.bucket]++;
        return deadline === 'all' || deadline === item.bucket;
      }),
    })).filter(({ items }) => items.length > 0);
    return { groups: byProject, totals: counts };
  }, [data, onlyMine, deadline, query]);

  const filtering = onlyMine || Boolean(query.trim());
  const today = todayIndex();
  const heading = DEADLINES.find(({ id }) => id === deadline)?.label;

  return (
    <div className="work-page tasks-page">
      <header className="work-heading">
        <h1>Задачи</h1>
        {data.length > 0 && (
          <div className="task-tools">
            <label className="work-search">
              <Icon name="search" size={18} />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Найти задачу" aria-label="Найти задачу" />
            </label>
            <label className="work-check">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              <span>Мои и для моей роли</span>
            </label>
          </div>
        )}
      </header>

      {error && <div className="notice notice-err" role="alert">{error}</div>}
      {loading && <p className="muted" role="status">Загрузка задач…</p>}

      {!loading && !error && (
        <div className="task-workspace">
          <div className="work-panel task-nav" role="group" aria-label="Группы по срокам">
            {DEADLINES.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={deadline === id} onClick={() => setSelected(id)}>
                <span>{label}</span>
                <span className="work-pill">{totals[id]}</span>
              </button>
            ))}
          </div>

          <section className="work-panel task-results" aria-labelledby="task-results-title">
            <div className="task-results-head">
              <h2 id="task-results-title">{heading}</h2>
            </div>
            {groups.length === 0 ? (
              <div className="work-empty" role="status">
                <span className="work-symbol"><Icon name="tasks" size={22} /></span>
                <h3>{filtering ? 'Задачи не найдены' : 'Здесь пока нет задач'}</h3>
                {filtering && (
                  <button className="link-btn" type="button" onClick={() => { setQuery(''); setOnlyMine(false); }}>Сбросить фильтры</button>
                )}
              </div>
            ) : (
              <>
                <div className="task-columns task-row-grid" aria-hidden="true">
                  <span>Задача</span><span>Статус</span><span>Срок</span>
                </div>
                {groups.map(({ project, items }) => (
                  <section key={project.id} className="task-group">
                    <h3 className="task-group-title">
                      <Link to={'/projects/' + project.id}><Icon name="folder" size={16} />{project.title}</Link>
                      <span className="work-pill">{items.length}</span>
                    </h3>
                    <ul className="task-list">
                      {items.map((item) => {
                        const status = item.status_id != null ? statusById(item.status_id) : null;
                        const due = item.due_date ? dayIndex(item.due_date) : null;
                        const dueLabel = due == null ? 'Без срока' : due === today ? 'Сегодня' : formatDay(due);
                        const who = item.mine ? 'Вы исполнитель' : item.targeted ? 'Для вашей роли' : null;
                        return (
                          <li key={item.kind + '-' + item.id}>
                            <Link className="task-row task-row-grid" to={taskLink(project.id, item)}>
                              <span className="task-identity">
                                <span className="task-name">{item.title}</span>
                                <span className="task-path">
                                  {[item.parent_title || KIND_LABEL[item.type], item.column_title].filter(Boolean).join(' / ')}
                                  {who && <span className="task-owner">{who}</span>}
                                </span>
                              </span>
                              <span className="task-state">
                                {status && <><span className="visually-hidden">Статус </span><i style={{ background: status.color }} />{status.name}</>}
                              </span>
                              <span className={'task-deadline' + (item.bucket === 'overdue' ? ' is-late' : '')}>
                                <span className="visually-hidden">Срок </span>
                                {item.bucket === 'overdue' && <span className="visually-hidden">Просрочено. </span>}
                                {item.due_date ? <time dateTime={item.due_date}>{dueLabel}</time> : dueLabel}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
