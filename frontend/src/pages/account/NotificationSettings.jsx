import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';
import { Bell } from 'lucide-react';
import AccountPage, { SettingsSection } from './SettingsLayout';

// There is no notification delivery system yet (no push, email, or in-app
// notification service), so this page states that plainly instead of
// offering toggles that would not send anything.
const NotificationSettings = () => (
  <AccountPage icon={Bell} title="Notifications" subtitle="Study reminders and progress alerts">
    <SettingsSection
      title="Study reminders"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="material-symbols-outlined !text-[22px] text-primary shrink-0 mt-0.5"
        >
          notifications_off
        </span>
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-on-surface">
            Notifications are not available yet
          </h3>
          <p className="text-[13px] text-secondary leading-relaxed mt-1">
            Preparation Mate does not send study reminders, streak alerts, or
            email summaries at this time, so there are no notification
            preferences to set. Real controls will appear here once
            notifications are implemented.
          </p>
          <p className="text-[13px] text-secondary leading-relaxed mt-3">
            In the meantime, your{' '}
            <Link to={ROUTES.PLANNER} className="font-semibold text-primary hover:underline">
              study planner
            </Link>{' '}
            shows what is due today, and your{' '}
            <Link to={ROUTES.DASHBOARD} className="font-semibold text-primary hover:underline">
              dashboard
            </Link>{' '}
            shows reviews that are ready.
          </p>
        </div>
      </div>
    </SettingsSection>
  </AccountPage>
);

export default NotificationSettings;
