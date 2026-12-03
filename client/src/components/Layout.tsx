import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import Icon from './Icon';
import Logo from './Logo';
import Sidebar from './Sidebar';

export default function Layout() {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const { pathname } = useLocation();

  // На телефоне после перехода по ссылке закрываем выезжающее меню
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (pathname === '/notifications') return;
    let active = true;
    api.notifications.unreadCount()
      .then(({ count }) => { if (active) setUnread(count); })
      .catch(() => { if (active) setUnread(0); });
    return () => { active = false; };
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  return (
    <div className="shell">
      <header className="mobile-bar">
        <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Меню" aria-controls="workspace-sidebar" aria-expanded={open}>
          <Icon name="menu" />
        </button>
        <Logo height={26} />
      </header>

      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <Sidebar open={open} unread={unread} onNavigate={() => setOpen(false)} />

      <main className="main">
        <div className="main-inner">
          <Outlet context={setUnread} />
        </div>
      </main>
    </div>
  );
}
