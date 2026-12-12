import React from 'react';
import { Bell } from 'lucide-react';
import Card from '../../components/ui/Card';
import PageHeader from '../../components/layout/PageHeader';

// There is no notification delivery system yet (no push, email, or in-app
// notification service), so this page states that plainly instead of
// offering toggles that would not send anything.
const NotificationSettings = () => {
  return (
    <div className="flex flex-col items-center w-full py-4 text-left animate-fade-up">
      <div className="w-full max-w-[560px]">
        <PageHeader
          icon={Bell}
          title="Notifications"
          subtitle="Notifications and account preferences"
        />

        <Card className="!p-6 border border-primary-fixed-dim/60 shadow-sm">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="material-symbols-outlined text-primary text-[22px]">
              notifications_off
            </span>
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-on-primary-fixed-variant">
                Notifications are not available yet
              </h2>
              <p className="text-xs font-medium text-on-primary-fixed-variant/80 leading-relaxed">
                Preparation Mate does not send study reminders, streak alerts, or
                email summaries at this time, so there are no notification
                preferences to set. This page will offer real controls once
                notifications are implemented.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default NotificationSettings;
