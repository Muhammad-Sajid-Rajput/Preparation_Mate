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
      { name: 'Notifications', path: ROUTES.NOTIFICATIONS, icon: 'notifications', mobile: 'drawer' },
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

const SECTION_PARENTS = {
  Study: { label: 'Study', to: ROUTES.DASHBOARD },
  Career: { label: 'Career', to: ROUTES.INTERVIEW },
  Account: { label: 'Account', to: ROUTES.PROFILE },
  Admin: { label: 'Admin', to: ROUTES.ADMIN },
};

const crumb = (label, to) => ({ label, to });
const current = (label) => ({ label, to: null });

// Breadcrumb trail for a path: parent segments are links, the last
// segment is the current page (to: null). Human labels, not raw URLs.
export const breadcrumbsForPath = (path, noteTitle) => {
  const study = SECTION_PARENTS.Study;
  const career = SECTION_PARENTS.Career;
  const account = SECTION_PARENTS.Account;
  const admin = SECTION_PARENTS.Admin;

  if (path === ROUTES.DASHBOARD) return [crumb(study.label, study.to), current('Dashboard')];
  if (path === ROUTES.NOTES) return [crumb(study.label, study.to), current('My Notes')];
  if (/^\/app\/notes\/[^/]+$/.test(path)) {
    return [crumb(study.label, study.to), crumb('My Notes', ROUTES.NOTES), current(noteTitle || 'Note')];
  }
  if (path === ROUTES.QUIZZES) return [crumb(study.label, study.to), current('Quizzes')];
  if (path === ROUTES.QUIZ_GENERATE) {
    return [crumb(study.label, study.to), crumb('Quizzes', ROUTES.QUIZZES), current('Generate quiz')];
  }
  if (/^\/app\/quizzes\/[^/]+\/results$/.test(path)) {
    return [crumb(study.label, study.to), crumb('Quizzes', ROUTES.QUIZZES), current('Results')];
  }
  if (/^\/app\/quizzes\/[^/]+$/.test(path)) {
    return [crumb(study.label, study.to), crumb('Quizzes', ROUTES.QUIZZES), current('Take quiz')];
  }
  if (path === ROUTES.GAPS) return [crumb(study.label, study.to), current('Knowledge Gaps')];
  if (path === ROUTES.PLANNER) return [crumb(study.label, study.to), current('Study Planner')];
  if (path === ROUTES.PLANNER_CREATE) {
    return [crumb(study.label, study.to), crumb('Study Planner', ROUTES.PLANNER), current('Create plan')];
  }
  if (path === ROUTES.CHAT) return [crumb(study.label, study.to), current('AI Assistant')];
  if (path === ROUTES.INTERVIEW) return [crumb(career.label, career.to), current('Interview Prep')];
  if (path === ROUTES.INTERVIEW_HISTORY) {
    return [crumb(career.label, career.to), crumb('Interview Prep', ROUTES.INTERVIEW), current('History')];
  }
  if (/^\/app\/interview\/[^/]+$/.test(path)) {
    return [crumb(career.label, career.to), crumb('Interview Prep', ROUTES.INTERVIEW), current('Session')];
  }
  if (path === ROUTES.RESUME) return [crumb(career.label, career.to), current('Resume Review')];
  if (/^\/app\/resume\/[^/]+$/.test(path)) {
    return [crumb(career.label, career.to), crumb('Resume Review', ROUTES.RESUME), current('Analysis')];
  }
  if (path === ROUTES.PROFILE) return [crumb(account.label, account.to), current('Profile')];
  if (path === ROUTES.SETTINGS) return [crumb(account.label, account.to), current('Settings')];
  if (path === ROUTES.NOTIFICATIONS) return [crumb(account.label, account.to), current('Notifications')];
  if (path === '/admin' || path.startsWith('/admin/')) {
    return [crumb(admin.label, admin.to), current('Overview')];
  }
  return [crumb(study.label, study.to), current('Dashboard')];
};
