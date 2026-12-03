import { Link, NavLink } from 'react-router-dom';
import Icon from './Icon';
import Logo from './Logo';
import UserMenu from './UserMenu';

export default function Sidebar({ open, unread, onNavigate }: { open: boolean; unread: number; onNavigate: () => void }) {
  return (
    <aside id="workspace-sidebar" className={open ? 'sidebar open' : 'sidebar'}>
      <Link to="/" className="sidebar-brand" aria-label="Vector — проекты" onClick={onNavigate}>
        <Logo />
      </Link>

      <nav className="side-nav" aria-label="Основная навигация">
        <div className="side-group">
          <NavLink to="/" end className="side-link" onClick={onNavigate}>
            <Icon name="folder" size={18} />
            Проекты
          </NavLink>
          <NavLink to="/tasks" className="side-link" onClick={onNavigate}>
            <Icon name="tasks" size={18} />
            Задачи
          </NavLink>
          <NavLink to="/extensions" className="side-link" onClick={onNavigate}>
            <Icon name="puzzle" size={18} />
            Расширения
          </NavLink>
        </div>
        <div className="side-group">
          <NavLink to="/notifications" className="side-link" onClick={onNavigate}>
            <Icon name="bell" size={18} />
            Уведомления
            {unread > 0 && <span className="count-badge">{unread}</span>}
          </NavLink>
          <NavLink to="/friends" className="side-link" onClick={onNavigate}>
            <Icon name="users" size={18} />
            Друзья
          </NavLink>
        </div>
      </nav>

      <div className="sidebar-foot">
        <UserMenu />
      </div>
    </aside>
  );
}
