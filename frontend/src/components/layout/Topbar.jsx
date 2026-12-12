import React, { useContext } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { breadcrumbsForPath } from '../../constants/nav';
import { getTheme, setTheme } from '../../utils/theme';


const Topbar = ({ onToggleMobileMenu, notes }) => {
  const location = useLocation();
  const { user, logout } = useContext(AuthContext);

  const noteId = location.pathname.match(/^\/app\/notes\/([^/]+)$/)?.[1];
  const noteTitle = noteId
    ? (notes || []).find((n) => String(n.id || n._id) === noteId)?.title
    : undefined;
  const breadcrumbs = breadcrumbsForPath(location.pathname, noteTitle);
  const parentCrumb = breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : null;
  const [theme, setThemeState] = React.useState(() => getTheme());
  React.useEffect(() => {
    const onTheme = (e) => setThemeState(e.detail);
    window.addEventListener('pm:theme', onTheme);
    return () => window.removeEventListener('pm:theme', onTheme);
  }, []);

  const [menuOpen, setMenuOpen] = React.useState(false);
  const menuRef = React.useRef(null);
  React.useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (e) => { if (!menuRef.current?.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // Initials from user name
  const initials = user?.name
    ? user.name.split(' ').filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : 'U';

  const isAdmin = location.pathname.includes('/admin/');

  return (
    <header className="h-topbar_height glass-nav flex items-center justify-between px-4 md:px-6 z-45 shrink-0">
      {/* LEFT: Mobile menu + Breadcrumb */}
      <div className="flex items-center gap-3">
        {onToggleMobileMenu && (
          <button
            onClick={onToggleMobileMenu}
            className="md:hidden p-1 text-on-primary-fixed-variant hover:text-primary transition-all active:scale-95 duration-200"
          >
            <span aria-hidden="true" className="material-symbols-outlined">menu</span>
          </button>
        )}

        <Link to="/" aria-label="Preparation Mate home" className="flex items-center gap-1.5 rounded-lg transition hover:opacity-80 md:hidden">
          <span aria-hidden="true" className="material-symbols-outlined !text-[20px] font-fill-1 text-primary">bolt</span>
          <span className="text-[13px] font-extrabold tracking-tight text-on-surface">Preparation Mate</span>
        </Link>
        {/* Mobile: parent back link only, to avoid crowding */}
        {parentCrumb?.to && parentCrumb.to !== location.pathname && (
          <Link
            to={parentCrumb.to}
            className="flex sm:hidden items-center gap-1 rounded-lg text-[13px] font-semibold text-secondary hover:text-primary transition-colors"
          >
            <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">arrow_back</span>
            {parentCrumb.label}
          </Link>
        )}
        <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-2 min-w-0">
          <ol className="flex items-center gap-2 min-w-0">
            {breadcrumbs.map((item, i) => (
              <li key={`${item.label}-${i}`} className="flex items-center gap-2 min-w-0">
                {i > 0 && (
                  <span aria-hidden="true" className="text-secondary/60 text-[13px] select-none">/</span>
                )}
                {item.to ? (
                  <Link
                    to={item.to}
                    className="text-[13px] font-semibold text-secondary hover:text-primary transition-colors whitespace-nowrap rounded"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span aria-current="page" title={item.label} className="text-[13px] font-bold text-on-surface truncate max-w-[220px]">
                    {item.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {isAdmin && <span className="text-[12px] font-semibold bg-danger text-white px-2 py-0.5 rounded-full shrink-0">Admin mode</span>}
        </nav>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-pressed={theme === 'dark'}
          className="w-10 h-10 flex items-center justify-center rounded-lg border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary transition-all"
        >
          <span aria-hidden="true" className="material-symbols-outlined !text-[20px]">
            {theme === 'dark' ? 'light_mode' : 'dark_mode'}
          </span>
        </button>
        <button
          onClick={() => window.dispatchEvent(new Event('pm:open-command-palette'))}
          aria-label="Search notes, pages, and actions"
          className="flex items-center gap-2 h-10 px-3 rounded-lg border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary transition-all"
        >
          <span aria-hidden="true" className="material-symbols-outlined !text-[20px]">search</span>
          <span className="hidden lg:inline text-xs font-bold">Search</span>
          <kbd className="hidden lg:inline text-[12px] font-bold border border-outline-variant rounded px-1 py-0.5">Ctrl K</kbd>
        </button>
        <div className="w-px h-5 bg-primary-fixed" />

        {/* Avatar menu: profile, settings, sign out */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-surface-container-low transition-colors"
          >
            <span className="w-[30px] h-[30px] rounded-full bg-primary flex items-center justify-center shadow-sm">
              <span className="text-white text-[12px] font-bold leading-none">{initials}</span>
            </span>
          </button>
          {menuOpen && (
            <div
              role="menu"
              aria-label="Account"
              className="absolute right-0 top-[calc(100%+8px)] w-52 rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-xl z-50"
            >
              <div className="px-3 py-2 border-b border-outline-variant mb-1">
                <p className="text-[13px] font-bold text-on-surface truncate">{user?.name || 'Your account'}</p>
                <p className="text-[12px] text-secondary truncate">{user?.email}</p>
              </div>
              {[
                { to: '/app/profile', icon: 'account_circle', label: 'Profile' },
                { to: '/app/settings', icon: 'settings', label: 'Settings' },
                { to: '/app/notifications', icon: 'notifications', label: 'Notifications' },
              ].map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 h-10 px-3 rounded-lg text-[13px] font-semibold text-on-surface hover:bg-surface-container-low transition-colors"
                >
                  <span aria-hidden="true" className="material-symbols-outlined !text-[18px] text-secondary">{item.icon}</span>
                  {item.label}
                </Link>
              ))}
              <button
                type="button"
                role="menuitem"
                onClick={() => { setMenuOpen(false); logout(); }}
                className="flex w-full items-center gap-2.5 h-10 px-3 rounded-lg text-[13px] font-semibold text-red-500 hover:bg-red-500/10 transition-colors"
              >
                <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">logout</span>
                Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Topbar;
