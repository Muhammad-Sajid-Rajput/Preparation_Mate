import React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { NAV_SECTIONS, NAV_ITEMS } from '../../constants/nav';

const Sidebar = ({ collapsed, notesCount, dueTodayCount }) => {
  const { user, logout } = useAuth();
  const location = useLocation();

  // Derive initials and display name from user
  const displayName = user?.name
    ? user.name.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase()
    : '?';
  const fullName = user?.name
    ? user.name.split(' ')[0] + (user.name.split(' ')[1] ? ` ${user.name.split(' ')[1][0]}.` : '')
    : 'User';
  const role = user?.role === 'admin' ? 'Admin' : 'Student';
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
      <aside className="w-[60px] h-screen fixed left-0 top-0 glass-sidebar flex flex-col items-center py-6 gap-6 z-50 select-none">
        <Link to="/" aria-label="Preparation Mate home" title="Preparation Mate home" className="text-white flex items-center justify-center rounded-lg hover:scale-110 transition-transform duration-200">
          <span aria-hidden="true" className="material-symbols-outlined text-2xl font-bold font-fill-1">bolt</span>
        </Link>
        <div className="flex flex-col gap-4 flex-grow w-full px-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              onMouseEnter={() => preloadMap[item.path]?.()}
              onFocus={() => preloadMap[item.path]?.()}
              className={({ isActive }) =>
                `w-10 h-10 flex items-center justify-center rounded-lg transition-all  hover:scale-105 duration-200 ${isActive
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
              title={item.name}
            >
              <span aria-hidden="true" className="material-symbols-outlined">{item.icon}</span>
            </NavLink>
          ))}
        </div>
        <div className="flex flex-col gap-4 pb-4 w-full px-2">
          <button
            onClick={() => logout()}
            className="w-10 h-10 flex items-center justify-center rounded-lg transition-all  hover:scale-105 duration-200 text-white/70 hover:bg-white/10 hover:text-white"
            title="Sign out"
            aria-label="Sign out"
          >
            <span aria-hidden="true" className="material-symbols-outlined">logout</span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-sidebar_width h-screen fixed left-0 top-0 glass-sidebar flex flex-col z-50 select-none">
      {/* Brand Header */}
      <Link to="/" aria-label="Preparation Mate home" className="p-4 flex items-center gap-2 rounded-lg transition hover:opacity-85">
        <span aria-hidden="true" className="material-symbols-outlined text-white font-fill-1 hover:rotate-12 transition-transform duration-200">bolt</span>
        <span className="font-h1 text-[14px] font-bold text-white tracking-tight">Preparation Mate</span>
      </Link>


      {/* Navigation List */}
      <nav className="flex-grow px-3 overflow-y-auto overscroll-contain scrollbar-hide space-y-6 mt-4">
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
                      ? 'bg-primary text-white font-bold '
                      : 'text-white/80 hover:bg-white/10 hover:text-white font-semibold'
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
                        ? 'bg-white/20 text-white'
                        : 'bg-white/15 text-primary-fixed'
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

      {/* Sidebar Footer */}
      <div className="p-4 border-t border-white/15">
        <div className="flex items-center gap-3 p-2 rounded-lg bg-white/10 border border-white/15">
          <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center text-white font-semibold text-xs shadow-sm">
            {displayName}
          </div>
          <div className="flex flex-col text-left flex-1 min-w-0">
            <span className="text-[13px] font-bold text-white leading-tight truncate">{fullName}</span>
            <span className="text-[12px] text-white/75 font-semibold mt-0.5">{role}</span>
          </div>
          <button
            onClick={() => logout()}
            aria-label="Sign out"
            title="Sign out"
            className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white transition-all"
          >
            <span aria-hidden="true" className="material-symbols-outlined">logout</span>
          </button>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
