import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import * as notesApi from '../../api/notesApi';
import * as quizzesApi from '../../api/quizzesApi';
import { updateMe } from '../../api/userApi';
import { handleApiError } from '../../utils/handleApiError';
import { formatDate } from '../../utils/formatDate';
import Skeleton from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import ErrorBanner from '../../components/ui/ErrorBanner';
import { User } from 'lucide-react';
import AccountPage, { SettingsSection, fieldClass, labelClass, helperClass } from './SettingsLayout';

const GOALS = [
  { value: 'exam', label: 'Exam prep', hint: 'Quizzes and plans for an exam date' },
  { value: 'interview', label: 'Interview preparation', hint: 'Practice questions and resume review' },
  { value: 'both', label: 'Both', hint: 'Exam and interview preparation' },
  { value: 'learning', label: 'General learning', hint: 'Study any subject at your own pace, no exam date' },
];

const displayGoal = (preference) =>
  GOALS.find((g) => g.value === preference)?.label || 'Exam prep';

const Profile = () => {
  const { user, setUser, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [goal, setGoal] = useState(user?.goalPreference || 'exam');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(null);
  const [statsReload, setStatsReload] = useState(0);

  const dirty = name.trim() !== (user?.name || '') || goal !== (user?.goalPreference || 'exam');

  // Keep the form in sync when the signed-in user first loads
  // (adjusting state during render, per React docs, instead of an effect).
  const [syncedUserId, setSyncedUserId] = useState(user?.id);
  if (user && user.id !== syncedUserId) {
    setSyncedUserId(user.id);
    if (!dirty) {
      setName(user.name || '');
      setGoal(user.goalPreference || 'exam');
    }
  }

  useEffect(() => {
    refreshUser().catch(() => {});
    setStatsError(null);
    Promise.all([notesApi.getAllNotes(), quizzesApi.getAllQuizHistory()])
      .then(([notes, quizzes]) => {
        const scored = quizzes.filter((q) => typeof q.score === 'number');
        setStats({
          notesCount: notes.length,
          quizCount: quizzes.length,
          avgScore: scored.length
            ? Math.round(scored.reduce((s, q) => s + q.score, 0) / scored.length)
            : null,
          bestScore: scored.length ? Math.max(...scored.map((q) => q.score)) : null,
          streak: user?.studyStreak ?? 0,
        });
      })
      .catch(() =>
        setStatsError('Could not load your stats. The numbers below may be missing, this does not mean they are zero.')
      )
      .finally(() => setStatsLoading(false));
  }, [user?.studyStreak, refreshUser, statsReload]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Name is required');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updateMe({ name: name.trim(), goalPreference: goal });
      setUser(updated);
      setSaved(true);
      toast.success('Profile updated');
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(handleApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setName(user?.name || '');
    setGoal(user?.goalPreference || 'exam');
    setError(null);
  };

  const getInitials = (fullName, email) => {
    const source = (fullName || '').trim() || (email || '').trim();
    if (!source) return '?';
    return source.split(/[\s@._-]+/).filter(Boolean).map((n) => n[0]).join('').toUpperCase().slice(0, 2) || '?';
  };

  const statItems = [
    { label: 'Notes', value: stats ? stats.notesCount : '--' },
    { label: 'Quizzes taken (lifetime)', value: stats ? stats.quizCount : '--' },
    { label: 'Average score (lifetime)', value: stats?.avgScore != null ? `${stats.avgScore}%` : '--' },
    { label: 'Study streak', value: `${stats?.streak ?? user?.studyStreak ?? 0} days` },
  ];

  const achievements = [
    {
      icon: 'emoji_events',
      title: 'First Quiz',
      done: (stats?.quizCount || 0) > 0,
      detail: statsLoading ? 'Checking...' : stats?.quizCount > 0 ? 'Completed' : 'Take your first quiz to unlock',
    },
    {
      icon: 'calendar_month',
      title: 'Daily Habit',
      done: (user?.studyStreak || 0) >= 7,
      detail:
        (user?.studyStreak || 0) >= 7
          ? `Unlocked at ${user.studyStreak} day streak`
          : `${Math.min(user?.studyStreak || 0, 7)} of 7 streak days`,
    },
    {
      icon: 'target',
      title: 'High Scorer',
      done: (stats?.bestScore ?? 0) >= 90,
      detail: statsLoading
        ? 'Checking...'
        : stats?.bestScore >= 90
          ? `Best score ${stats.bestScore}%`
          : 'Score 90% or more to unlock',
    },
  ];

  return (
    <AccountPage icon={User} title="Profile" subtitle="Your details, goal, and study progress">
      {/* Identity */}
      <section aria-label="Your account" className="premium-card !p-5 sm:!p-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-14 h-14 shrink-0 rounded-full bg-action flex items-center justify-center text-on-action text-lg font-bold">
            {getInitials(user?.name, user?.email)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-bold text-on-surface leading-tight truncate">
                {user?.name || 'Your profile'}
              </h2>
              {user?.studyStreak > 0 && (
                <Badge variant="warning" className="flex items-center gap-0.5">
                  <span aria-hidden="true" className="material-symbols-outlined !text-[12px]">local_fire_department</span>
                  {user.studyStreak}d streak
                </Badge>
              )}
            </div>
            <p className="text-[13px] text-secondary truncate">{user?.email}</p>
            <p className="text-[12px] text-secondary mt-1">
              Goal: {displayGoal(user?.goalPreference)}
              {' · '}
              {user?.createdAt ? `Joined ${formatDate(user.createdAt)}` : 'Joined date unavailable'}
            </p>
          </div>
        </div>

        {statsError && (
          <div className="mt-4">
            <ErrorBanner
              message={statsError}
              onRetry={() => { setStatsLoading(true); setStatsReload((k) => k + 1); }}
              onDismiss={() => setStatsError(null)}
            />
          </div>
        )}

        <dl className="mt-5 pt-5 border-t border-outline-variant grid grid-cols-2 md:grid-cols-4 gap-4">
          {statItems.map((item) => (
            <div key={item.label} className="flex flex-col">
              <dt className="min-h-8 text-[12px] font-bold uppercase tracking-wide leading-tight text-secondary">{item.label}</dt>
              <dd className="mt-auto text-[20px] font-bold leading-tight text-on-surface">
                {statsLoading ? <Skeleton className="h-7 w-16 rounded-md" /> : item.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Editable profile details, inline instead of a modal */}
      <SettingsSection title="Profile details" description="Your name and what you are preparing for.">
        {error && (
          <div className="mb-4">
            <ErrorBanner message={error} onDismiss={() => setError(null)} />
          </div>
        )}
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="profile-name" className={labelClass}>Full name</label>
              <input
                id="profile-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
                className={fieldClass}
                required
              />
            </div>
            <div>
              <label htmlFor="profile-email" className={labelClass}>Email</label>
              <input
                id="profile-email"
                type="email"
                value={user?.email || ''}
                disabled
                readOnly
                className={`${fieldClass} opacity-70`}
              />
              <p className={helperClass}>Your sign-in email cannot be changed here.</p>
            </div>
          </div>

          <fieldset>
            <legend className={labelClass}>Learning goal</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Learning goal">
              {GOALS.map((opt) => {
                const selected = goal === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setGoal(opt.value)}
                    disabled={saving}
                    className={`text-left rounded-lg border px-3.5 py-3 transition-colors ${
                      selected
                        ? 'border-on-surface bg-surface-container'
                        : 'border-outline-variant bg-surface-container-low hover:border-on-surface'
                    }`}
                  >
                    <span className={`block text-[13px] font-bold ${selected ? 'text-on-surface' : 'text-on-surface'}`}>
                      {opt.label}
                    </span>
                    <span className="block text-[12px] text-secondary mt-0.5 leading-snug">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" variant="primary" disabled={saving || !dirty} className="h-10 px-5 text-[13px]">
              {saving ? 'Saving...' : saved && !dirty ? 'Saved' : 'Save changes'}
            </Button>
            {dirty && !saving && (
              <>
                <Button type="button" variant="secondary" onClick={discard} className="h-10 px-4 text-[13px]">
                  Discard
                </Button>
                <span className="text-[12px] font-semibold text-secondary" role="status">
                  You have unsaved changes
                </span>
              </>
            )}
          </div>
        </form>
      </SettingsSection>

      {/* Achievements as calm rows */}
      <SettingsSection title="Achievements" description="Earned from your real activity.">
        <ul className="divide-y divide-outline-variant">
          {achievements.map((item) => (
            <li key={item.title} className={`flex items-center gap-3 py-3 first:pt-0 last:pb-0 ${item.done ? '' : 'opacity-60'}`}>
              <span
                aria-hidden="true"
                className="material-symbols-outlined !text-[20px] text-on-surface shrink-0"
                style={{ fontVariationSettings: item.done ? "'FILL' 1" : "'FILL' 0" }}
              >
                {item.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-on-surface">{item.title}</p>
                <p className="text-[12px] text-secondary">{item.detail}</p>
              </div>
              {item.done && (
                <span aria-hidden="true" className="material-symbols-outlined !text-[18px] text-success shrink-0">
                  check_circle
                </span>
              )}
            </li>
          ))}
        </ul>
      </SettingsSection>
    </AccountPage>
  );
};

export default Profile;
