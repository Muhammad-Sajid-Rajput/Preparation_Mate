import React from 'react';
import PageHeader from '../../components/layout/PageHeader';

// Shared pieces for the account pages (Profile, Settings, Notifications).
// Each page is a normal app page: same PageHeader, same AppShell container
// width, same premium-card sections as Dashboard, Notes, and Quizzes.
// There is no settings sub-navigation; the sidebar ACCOUNT section and the
// topbar avatar menu are how users move between these pages.
export const fieldClass =
  'w-full h-11 px-3 rounded-lg border border-outline-variant bg-surface-container-low text-[14px] text-on-surface placeholder:text-secondary/70 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60';
export const labelClass = 'block text-[13px] font-semibold text-on-surface mb-1.5';
export const helperClass = 'text-[12px] text-secondary mt-1.5 leading-relaxed';

export const SettingsSection = ({ title, description, danger = false, children }) => (
  <section
    aria-label={title}
    className={`premium-card !p-0 overflow-hidden ${danger ? '!border-red-500/50' : ''}`}
  >
    <div className={`px-5 pt-5 pb-4 border-b ${danger ? 'border-red-500/30' : 'border-outline-variant'}`}>
      <h2 className={`text-[15px] font-bold ${danger ? 'text-red-500' : 'text-on-surface'}`}>{title}</h2>
      {description && <p className="text-[13px] text-secondary mt-0.5 leading-relaxed">{description}</p>}
    </div>
    <div className="px-5 py-5">{children}</div>
  </section>
);

const AccountPage = ({ icon, title, subtitle, children }) => (
  <div className="text-left">
    <PageHeader icon={icon} title={title} subtitle={subtitle} />
    <div className="space-y-4">{children}</div>
  </div>
);

export default AccountPage;
