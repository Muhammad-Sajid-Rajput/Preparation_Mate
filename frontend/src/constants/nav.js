import { ROUTES } from './routes';

// One navigation config driving the sidebar, mobile tabs/drawer, and
// topbar breadcrumb, so destinations never drift between shells.
export const NAV_SECTIONS = [
  {
    title: 'Study',
    items: [
      { name: 'Dashboard', path: ROUTES.DASHBOARD, icon: 'dashboard', mobile: 'tab' },
      { name: 'My Notes', path: ROUTES.NOTES, icon: 'description', mobile: 'tab', badgeKey: 'notes' },
      { name: 'Quizzes', path: ROUTES.QUIZZES, icon: 'quiz', mobile: 'tab' },
      { name: 'Knowledge Gaps', path: ROUTES.GAPS, icon: 'psychology', mobile: 'drawer' },
      { name: 'Study Planner', path: ROUTES.PLANNER, icon: 'calendar_today', mobile: 'tab', badgeKey: 'dueToday' },
      { name: 'AI Assistant', path: ROUTES.CHAT, icon: 'smart_toy', mobile: 'drawer' },
    ],
  },
  {
    title: 'Career',
    items: [
      { name: 'Interview Prep', path: ROUTES.INTERVIEW, icon: 'record_voice_over', mobile: 'drawer' },
      { name: 'Resume Review', path: ROUTES.RESUME, icon: 'article', mobile: 'drawer' },
    ],
  },
  {
    title: 'Account',
    items: [
      { name: 'Profile', path: ROUTES.PROFILE, icon: 'account_circle', mobile: 'drawer' },
      { name: 'Settings', path: ROUTES.SETTINGS, icon: 'settings', mobile: 'drawer' },
    ],
  },
];

export const NAV_ITEMS = NAV_SECTIONS.flatMap((section) =>
  section.items.map((item) => ({ ...item, section: section.title }))
);

export const MOBILE_TABS = NAV_ITEMS.filter((item) => item.mobile === 'tab').map((item) => ({
  ...item,
  name: item.path === ROUTES.DASHBOARD ? 'Home'
    : item.path === ROUTES.NOTES ? 'Notes'
      : item.path === ROUTES.PLANNER ? 'Planner'
        : item.path === ROUTES.QUIZZES ? 'Quiz' : item.name,
}));

export const MOBILE_DRAWER = NAV_ITEMS.filter((item) => item.mobile === 'drawer');

const SUBROUTE_LABELS = [
  ['/app/quizzes/generate', 'Generate Quiz', 'auto_awesome'],
  ['/results', 'Quiz Results', 'emoji_events'],
  ['/app/planner/create', 'Create Study Plan', 'edit_calendar'],
  ['/app/interview/history', 'Interview History', 'history'],
  ['/admin', 'Admin Dashboard', 'admin_panel_settings'],
];

export const routeInfoForPath = (path) => {
  for (const [prefix, label, icon] of SUBROUTE_LABELS) {
    if (path.includes(prefix)) {
      const parent = NAV_ITEMS.find((item) => path.startsWith(item.path));
      return { section: parent?.section || 'Admin', label, icon };
    }
  }
  const match = [...NAV_ITEMS]
    .sort((a, b) => b.path.length - a.path.length)
    .find((item) => path === item.path || path.startsWith(`${item.path}/`));
  if (match) return { section: match.section, label: match.name, icon: match.icon };
  return { section: '', label: 'Preparation Mate', icon: 'school' };
};
