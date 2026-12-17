import React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { NAV_SECTIONS, NAV_ITEMS } from '../../constants/nav';
import Logo from '../ui/Logo';

const Sidebar = ({ collapsed, onToggle, notesCount, dueTodayCount }) => {
  const location = useLocation();

  const preloadMap = {
    '/app/dashboard': () => import('../../pages/dashboard/Dashboard'),
    '/app/notes': () => import('../../pages/notes/NotesList'),
    '/app/quizzes': () => import('../../pages/quizzes/QuizHistory'),
    '/app/gaps': () => import('../../pages/gaps/KnowledgeGaps'),
    '/app/chat': () => import('../../pages/chat/AIAssistant'),
    '/app/planner': () => import('../../pages/planner/ActivePlan'),
    '/app/interview': () => import('../../pages/interview/InterviewSetup'),
    '/app/resume': () => import('../../pages/resume/ResumeUpload'),
    '/app/profile': () => import('../../pages/account/Profile'),
    '/app/settings': () => import('../../pages/account/AccountSettings'),
  };

  const badges = { notes: notesCount, dueToday: dueTodayCount };
  const sections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.map((item) => ({ ...item, badge: item.badgeKey ? badges[item.badgeKey] : null })),
  }));

  if (collapsed) {
    return (
      <aside className="w-[60px] h-screen fixed left-0 top-0 glass-sidebar flex flex-col items-center py-4 gap-3 z-50 select-none">
        <Link to="/" aria-label="Preparation Mate home" title="Preparation Mate home" className="text-on-surface flex items-center justify-center rounded-lg hover:scale-110 transition-transform duration-200">
          <Logo size={28} />
        </Link>
        <button type="button" onClick={onToggle} aria-label="Expand sidebar" title="Expand sidebar" className="w-10 h-10 flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-lowest hover:text-accent transition-colors">
          <span aria-hidden="true" className="material-symbols-outlined">left_panel_open</span>
        </button>
        <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-y-auto scrollbar-hide w-full px-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              onMouseEnter={() => preloadMap[item.path]?.()}
              onFocus={() => preloadMap[item.path]?.()}
              className={({ isActive }) =>
                `w-10 h-10 flex items-center justify-center rounded-lg transition-all  hover:scale-105 duration-200 ${isActive
                  ? 'bg-surface-container-lowest text-accent border border-outline-variant'
                  : 'text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface'
                }`
              }
              title={item.name}
              aria-label={item.name}
            >
              <span aria-hidden="true" className="material-symbols-outlined">{item.icon}</span>
            </NavLink>
          ))}
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-sidebar_width h-screen fixed left-0 top-0 glass-sidebar flex flex-col z-50 select-none">
      {/* Brand Header */}
      <div className="p-4 flex items-center justify-between gap-2">
        <Link to="/" aria-label="Preparation Mate home" className="flex items-center gap-2 rounded-lg transition hover:opacity-85">
          <Logo size={26} className="text-on-surface" />
          <span className="font-h1 text-[14px] font-bold text-on-surface tracking-tight">Preparation Mate</span>
        </Link>
        <button type="button" onClick={onToggle} aria-label="Collapse sidebar" title="Collapse sidebar" className="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-lowest hover:text-accent transition-colors">
          <span aria-hidden="true" className="material-symbols-outlined">left_panel_close</span>
        </button>
      </div>


      {/* Navigation List */}
      <nav className="flex-grow px-3 pb-6 overflow-y-auto overscroll-contain scrollbar-hide space-y-6 mt-4">
        {sections.map((section, idx) => (
          <div key={idx}>
            <p className="px-3 text-overline text-secondary/80 uppercase mb-2 text-left">{section.title}</p>
            <div className="space-y-1">
              {section.items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onMouseEnter={() => preloadMap[item.path]?.()}
                  onFocus={() => preloadMap[item.path]?.()}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-3 px-3 py-2 rounded-lg transition-all   duration-200 ${isActive
                      ? 'bg-surface-container-lowest text-on-surface border border-outline-variant font-bold [&_.material-symbols-outlined]:text-accent'
                      : 'text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface font-semibold'
                    }`
                  }
                >
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="material-symbols-outlined">{item.icon}</span>
                    <span className="text-xs">{item.name}</span>
                  </div>
                  {item.badge != null && item.badge > 0 && (
                    <span className={`text-[12px] px-1.5 py-0.5 rounded-full font-bold transition-colors ${
                      location.pathname === item.path
                        ? 'bg-surface-container text-on-surface'
                        : 'bg-surface-container-lowest text-on-surface-variant border border-outline-variant'
                    }`}>
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

    </aside>
  );
};

export default Sidebar;
