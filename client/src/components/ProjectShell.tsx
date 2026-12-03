import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Participant } from '../types';
import Avatar from './Avatar';
import Icon from './Icon';
import Dropdown from './Dropdown';
import Logo from './Logo';
import ProjectGraph from './ProjectGraph';
import type { ProjectGraphProps } from './ProjectGraph';
import ProjectExtensionsMenu from './extensions/ProjectExtensionsMenu';
import ThemeSwitcher from './ThemeSwitcher';

export interface Crumb {
  label: string;
  to?: string;
}

interface Props {
  crumbs: Crumb[];
  /** id проекта — для меню расширений */
  projectId?: number;
  participants: Participant[];
  canInvite: boolean;
  /** Кнопка настроек видна всем; без ADMIN она открывает окно «О проекте» только для чтения */
  canSettings: boolean;
  canManage: boolean;
  /** Кнопка «Фильтры» с выпадающим меню */
  filterSlot?: ReactNode;
  graph?: Omit<ProjectGraphProps, 'projectId'>;
  /** Кнопка «Смещение сроков» (волшебная кнопка RoadMap) */
  onShift?: () => void;
  /** Кнопка «Дашборд» (только руководителям) */
  onDashboard?: () => void;
  onParticipants: () => void;
  onAddMember: () => void;
  onAddTask?: () => void;
  onSettings: () => void;
  children: ReactNode;
}

/**
 * Изолированный экран проекта: без глобального меню «Проекты / Задачи / Уведомления».
 * Слева — тонкая панель (участники, «Добавить задачу», «Настройки»),
 * сверху — хлебные крошки, всё остальное место занимает RoadMap.
 */
export default function ProjectShell(p: Props) {
  return (
    <div className="pshell">
      <header className="project-header">
        <Link to="/" className="project-brand" title="К списку проектов" aria-label="Vector — к списку проектов">
          <Logo height={24} />
        </Link>
        <nav className="crumbs pcrumbs" aria-label="Путь">
          {p.crumbs.map((c, i) => (
            <span key={`${i}-${c.label}`} className="crumb-group">
              {i > 0 && <span className="crumb-sep" aria-hidden="true">/</span>}
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span className="crumb-current" aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
      </header>

      <aside className="rail" aria-label="Панель проекта">
        <div className="rail-section">
          <button
            className="rail-btn"
            title="Участники"
            aria-label="Участники проекта"
            onClick={p.onParticipants}
          >
            <Icon name="users" />
          </button>
          <div className="rail-avatars">
            {p.participants.map((m) => (
              <span key={m.participant_id} title={`${m.username}${m.roles[0] ? ` — ${m.roles[0].name}` : ''}`}>
                <Avatar user={m} size={30} />
              </span>
            ))}
          </div>
          {p.canInvite && (
            <button
              className="rail-btn"
              title="Добавить участника"
              aria-label="Добавить участника"
              onClick={p.onAddMember}
            >
              <Icon name="user-plus" />
            </button>
          )}
        </div>

        <div className="rail-section rail-bottom">
          {p.projectId && p.graph && <ProjectGraph {...p.graph} key={p.projectId} projectId={p.projectId} />}
          {p.filterSlot}
          {p.projectId && <ProjectExtensionsMenu projectId={p.projectId} />}
          {p.onDashboard && (
            <button className="rail-btn" title="Дашборд" aria-label="Дашборд" onClick={p.onDashboard}>
              <Icon name="dashboard" />
            </button>
          )}
          {p.onShift && (
            <button className="rail-btn" title="Смещение сроков" aria-label="Смещение сроков" onClick={p.onShift}>
              <Icon name="shift" />
            </button>
          )}
          {p.onAddTask && (
            <button
              className="rail-btn"
              title="Добавить задачу"
              aria-label="Добавить задачу"
              onClick={p.onAddTask}
            >
              <Icon name="plus" />
            </button>
          )}
          <Dropdown
            placement="right"
            buttonClassName="rail-btn"
            ariaLabel="Тема оформления"
            title="Тема"
            button={<Icon name="theme" />}
          >
            <div className="theme-panel">
              <strong>Тема оформления</strong>
              <ThemeSwitcher />
            </div>
          </Dropdown>
          {p.canSettings && (
            <button className="rail-btn" title={p.canManage ? 'Настройки' : 'О проекте'} aria-label={p.canManage ? 'Настройки' : 'О проекте'} onClick={p.onSettings}>
              <Icon name="settings" />
            </button>
          )}
        </div>
      </aside>

      <div className="pmain">
        <div className="pcontent">{p.children}</div>
      </div>
    </div>
  );
}
