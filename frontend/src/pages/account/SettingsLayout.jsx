import React from 'react';
import { NavLink } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';

// One settings shell for Profile, Account, and Notifications: the three
// pages keep their own routes, but share the header, sub-navigation, and
// form column so they read as one settings area instead of three pages.
const TABS = [
  { label: 'Profile', to: ROUTES.PROFILE, icon: 'account_circle' },
  { label: 'Account', to: ROUTES.SETTINGS, icon: 'settings' },
  { label: 'Notifications', to: ROUTES.NOTIFICATIONS, icon: 'notifications' },
];

export const fieldClass =
  'w-full h-11 px-3 rounded-lg border border-outline-variant bg-surface-container-low text-[14px] text-on-surface placeholder:text-secondary/70 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60';
export const labelClass = 'block text-[13px] font-semibold text-on-surface mb-1.5';
export const helperClass = 'text-[12px] text-secondary mt-1.5 leading-relaxed';

export const SettingsSection = ({ title, description, danger = false, children }) => (
  <section
    aria-label={title}
    className={`premium-card !p-0 overflow-hidden ${danger ? '!border-red-500/50' : ''}`}
  >
    <div className={`px-5 sm:px-6 pt-5 pb-4 border-b ${danger ? 'border-red-500/30' : 'border-outline-variant'}`}>
      <h2 className={`text-[15px] font-bold ${danger ? 'text-red-500' : 'text-on-surface'}`}>{title}</h2>
      {description && <p className="text-[13px] text-secondary mt-0.5 leading-relaxed">{description}</p>}
    </div>
    <div className="px-5 sm:px-6 py-5">{children}</div>
  </section>
);

const SettingsLayout = ({ children }) => (
  <div className="w-full max-w-5xl mx-auto text-left">
    <div className="mb-5">
      <h1 className="text-[24px] font-bold text-on-surface leading-tight tracking-tight">Settings</h1>
      <p className="text-[14px] text-secondary mt-1">Your profile, account security, and notifications.</p>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-[210px_minmax(0,1fr)] gap-5 items-start">
      <nav aria-label="Settings sections" className="premium-card !p-2 lg:sticky lg:top-4">
        <ul className="flex lg:flex-col gap-1">
          {TABS.map((tab) => (
            <li key={tab.to} className="flex-1 lg:flex-none">
              <NavLink
                to={tab.to}
                aria-current={undefined}
                className={({ isActive }) =>
                  `flex items-center justify-center lg:justify-start gap-2 h-10 px-3 rounded-lg text-[13px] font-semibold transition-colors ${
                    isActive
                      ? 'bg-primary text-white'
                      : 'text-secondary hover:bg-surface-container-low hover:text-on-surface'
                  }`
                }
              >
                <span aria-hidden="true" className="material-symbols-outlined !text-[18px] shrink-0">
                  {tab.icon}
                </span>
                <span className="truncate">{tab.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  </div>
);

export default SettingsLayout;
