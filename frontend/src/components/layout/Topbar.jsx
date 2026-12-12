import React, { useContext } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { routeInfoForPath } from '../../constants/nav';
import { getTheme, setTheme } from '../../utils/theme';


const Topbar = ({ onToggleMobileMenu }) => {
  const location = useLocation();
  const { user } = useContext(AuthContext);

  const { section, label, icon } = routeInfoForPath(location.pathname);
  const [theme, setThemeState] = React.useState(() => getTheme());
  React.useEffect(() => {
    const onTheme = (e) => setThemeState(e.detail);
    window.addEventListener('pm:theme', onTheme);
    return () => window.removeEventListener('pm:theme', onTheme);
  }, []);

  // Initials from user name
  const initials = user?.name
    ? user.name.split(' ').filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : 'U';

  const isAdmin = location.pathname.includes('/admin/');

  return (
    <header className="h-topbar_height glass-nav flex items-center justify-between px-6 z-45 shrink-0">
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

        {/* Breadcrumb row */}
        <div className="flex items-center gap-2 select-none">
          <span aria-hidden="true" className="material-symbols-outlined !text-[18px] text-primary shrink-0">{icon}</span>

          {section && (
            <>
              <span className="text-[12px] font-semibold text-secondary hidden sm:inline">{section}</span>
              <span className="text-[12px] text-secondary hidden sm:inline">/</span>
            </>
          )}

          <h1 className="text-[14px] font-semibold text-on-surface tracking-tight leading-none">
            {label}
          </h1>

          {isAdmin && (
            <div className="flex items-center gap-2 ml-2 flex-wrap">
              <span className="text-[12px] font-semibold uppercase tracking-widest bg-red-500 text-white px-2 py-0.5 rounded-full">
                Admin mode
              </span>
            </div>
          )}
        </div>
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

        {/* Initials Avatar */}
        <Link to="/app/profile">
          <div className="w-[30px] h-[30px] rounded-full bg-primary flex items-center justify-center cursor-pointer hover:scale-105 transition-all duration-200 shadow-sm">
            <span className="text-white text-[12px] font-bold leading-none">{initials}</span>
          </div>
        </Link>
      </div>
    </header>
  );
};

export default Topbar;
