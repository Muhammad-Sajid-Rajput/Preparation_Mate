import React, { useState, useEffect, useContext } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import StatCard from '../../components/ui/StatCard';
import { AuthContext } from '../../context/AuthContext';
import { getGapsReport } from '../../api/gapsApi';
import * as quizzesApi from '../../api/quizzesApi';
import * as plannerApi from '../../api/plannerApi';
import TodaysMission from '../../components/planner/TodaysMission';
import ReviewToday from '../../components/dashboard/ReviewToday';
import ErrorBanner from '../../components/ui/ErrorBanner';
import { clearGetCache } from '../../api/axiosInstance';
import { ROUTES } from '../../constants/routes';
import PageHeader from '../../components/layout/PageHeader';
import { LayoutDashboard } from 'lucide-react';

// A topic needs at least this many answered questions before the
// dashboard calls it weak. Below that it is not enough data yet,
// the same rule the Knowledge Gaps page uses.
const MIN_ATTEMPTS = 3;

const scoreOf = (quiz) => quiz?.results?.score ?? quiz?.score ?? null;

const formatTime = (iso, nowMs) => {
  const diffMins = Math.floor((nowMs - new Date(iso)) / 60000);
  if (Number.isNaN(diffMins)) return '';
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const days = Math.floor(diffHours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
};

const GapSkeleton = () => (
  <div className="space-y-2" aria-hidden="true">
    <div className="flex justify-between items-center">
      <div className="h-3.5 w-32 bg-surface-container-high/60 rounded animate-shimmer" />
      <div className="h-3.5 w-12 bg-surface-container-high/60 rounded animate-shimmer" />
    </div>
    <div className="h-1.5 w-full bg-surface-container-high/40 rounded-full animate-shimmer" />
  </div>
);

const SectionTitle = ({ children, action }) => (
  <div className="flex items-center justify-between mb-4">
    <div className="pm-section-label">
      <h3 className="text-[13px] font-bold text-on-surface">{children}</h3>
    </div>
    {action}
  </div>
);

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, refreshUser } = useContext(AuthContext);
  const { notes, notesError, fetchNotes } = useOutletContext();

  const [quizzes, setQuizzes] = useState([]);
  const [quizzesLoading, setQuizzesLoading] = useState(true);
  const [gaps, setGaps] = useState([]);
  const [gapsTopicCount, setGapsTopicCount] = useState(null);
  const [gapsJudgedCount, setGapsJudgedCount] = useState(null);
  const [gapsLoading, setGapsLoading] = useState(true);
  const [plan, setPlan] = useState(null);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [readinessScore, setReadinessScore] = useState(null);
  const [loadErrors, setLoadErrors] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [nowMs] = useState(() => Date.now());

  useEffect(() => {
    const noteError = (label) => setLoadErrors((prev) => [...new Set([...prev, label])]);
    refreshUser().catch(() => {});

    getGapsReport()
      .then((report) => {
        const topicsList = report?.topics || [];
        setGapsTopicCount(topicsList.length);
        setGapsJudgedCount(topicsList.filter((t) => (t.attempts || 0) >= MIN_ATTEMPTS).length);
        setGaps(
          topicsList
            .map((t) => ({
              name: t.name,
              mastery: t.mastery,
              noteId: t.noteId,
              noteTitle: t.noteTitle,
              correct: t.correct,
              attempts: t.attempts,
            }))
            // Minimum-data rule first: a topic with 1-2 answers is
            // not weak yet, however low its percentage looks.
            .filter((t) => (t.attempts || 0) >= MIN_ATTEMPTS && t.mastery < 60)
            .sort((a, b) => a.mastery - b.mastery)
            .slice(0, 5)
        );
      })
      .catch(() => noteError('knowledge gaps'))
      .finally(() => setGapsLoading(false));

    quizzesApi.getAllQuizHistory()
      .then((history) => setQuizzes(Array.isArray(history) ? history : []))
      .catch(() => noteError('quiz history'))
      .finally(() => setQuizzesLoading(false));

    plannerApi.getPlan()
      .then((planData) => {
        setPlan(planData);
        const expired = Boolean(planData) && (planData.expired || planData.status === 'expired');
        // Readiness is a current-state number. An ended plan has
        // none, so it is never fetched or shown for one.
        if (planData && !expired) {
          plannerApi.getReadinessScore()
            .then((data) => {
              if (data && typeof data.score === 'number') setReadinessScore(data.score);
            })
            .catch(() => noteError('readiness score'));
        }
      })
      .catch((err) => {
        setPlan(null);
        if (err?.response?.status !== 404) noteError('study plan');
      })
      .finally(() => setPlanLoaded(true));
    // refreshUser identity is stable via AuthContext; reloadKey is the
    // explicit retry trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const notesLoaded = notes !== null && notes !== undefined;
  const notesCount = notesLoaded ? notes.length : '--';
  const quizHistoryFailed = loadErrors.includes('quiz history');
  const scored = quizzes.map(scoreOf).filter((s) => typeof s === 'number');
  const quizCount = quizHistoryFailed ? '--' : quizzesLoading ? '--' : quizzes.length;
  const avgScore = quizHistoryFailed || scored.length === 0
    ? '--'
    : `${Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)}%`;

  const planExpired = Boolean(plan) && (plan.expired || plan.status === 'expired');
  const daysLeft = plan?.examDate
    ? Math.max(0, Math.ceil((new Date(plan.examDate) - nowMs) / 86400000))
    : 0;
  const planDaysLabel = planExpired
    ? 'Plan ended'
    : plan?.examToday
      ? 'Exam today'
      : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;

  // Planned time done: only tasks that carry a real estimate count.
  // A missing estimate is unknown time, not an invented 30 minutes.
  const weekly = (() => {
    if (!plan || planExpired || !plan.tasks) return { value: '--', label: 'Planned time done this week' };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(today);
    const dayOfWeek = today.getDay();
    startOfWeek.setDate(today.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1));
    const done = plan.tasks.filter(
      (t) => t.completed && t.completedAt && new Date(t.completedAt) >= startOfWeek);
    const estimated = done.filter((t) => typeof t.estimatedMins === 'number' && t.estimatedMins > 0);
    if (done.length > 0 && estimated.length === 0) {
      return { value: '--', label: `Planned time done this week (${done.length} done, no estimates)` };
    }
    const mins = estimated.reduce((sum, t) => sum + t.estimatedMins, 0);
    return {
      value: `${(mins / 60).toFixed(1)}h`,
      label: estimated.length < done.length
        ? `Planned time done this week (${estimated.length} of ${done.length} tasks estimated)`
        : 'Planned time done this week',
    };
  })();

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const displayName = user?.name?.split(' ')[0] || 'there';
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long', day: 'numeric', month: 'long',
  });
  const streak = user?.studyStreak ?? 0;
  const last7Days = Array.isArray(user?.last7Days) && user.last7Days.length === 7
    ? user.last7Days
    : Array.from({ length: 7 }, () => ({ date: null, active: false }));

  const noNotes = notesLoaded && notes.length === 0;
  const latestNote = notesLoaded && notes.length > 0 ? notes[0] : null;
  const latestQuiz = quizzes.length > 0 ? quizzes[0] : null;
  const recentQuizzes = quizzes.slice(0, 4);

  const activities = [
    ...(notesLoaded ? notes.slice(0, 4).map((n) => ({
      id: `note-${n.id || n._id}`,
      type: 'upload',
      text: `Uploaded notes: "${n.title}"`,
      timestamp: n.createdAt,
      meta: `${n.chunkCount || 0} chunks indexed`,
    })) : []),
    ...quizzes.slice(0, 4).map((q) => ({
      id: `quiz-${q.id || q._id}`,
      type: 'quiz',
      text: `Completed quiz: "${q.title}"`,
      timestamp: q.createdAt || q.completedAt,
      meta: scoreOf(q) != null ? `Score: ${Math.round(scoreOf(q))}%` : 'No score yet',
    })),
  ].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 6);

  const quickActions = [
    { icon: 'upload_file', label: 'Upload Notes', sub: 'PDF only', to: ROUTES.NOTES },
    { icon: 'auto_awesome', label: 'Take a Quiz', sub: 'From your notes', to: ROUTES.QUIZ_GENERATE },
    { icon: 'forum', label: 'Ask AI', sub: 'Chat with Assistant', to: ROUTES.CHAT },
    { icon: 'event_note', label: "Today's Plan", sub: 'Review schedule', to: ROUTES.PLANNER },
  ];

  return (
    <div className="space-y-5">
      {(loadErrors.length > 0 || notesError) && (
        <ErrorBanner
          message={`Could not load ${[...loadErrors, ...(notesError ? ['notes'] : [])].join(', ')}. Sections below may be incomplete, this does not mean they are empty.`}
          onRetry={() => { clearGetCache(); fetchNotes(true); setLoadErrors([]); setReloadKey((k) => k + 1); }}
        />
      )}

      {/* Greeting and streak */}
      <PageHeader
        icon={LayoutDashboard}
        title={`${greeting}, ${displayName}.`}
        subtitle={`${todayLabel}. ${noNotes ? 'Upload a note to start studying.' : 'Here is where your studying stands today.'}`}
        className="!mb-0"
        action={(
        <div className="flex items-center gap-5 rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3 self-start md:self-auto">
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-1 text-warning">
              <span aria-hidden="true" className="material-symbols-outlined font-fill-1 !text-[22px]">local_fire_department</span>
              <span className="font-data-mono text-[22px] font-bold leading-none">{streak}</span>
            </div>
            <span className="text-[12px] text-secondary font-semibold mt-0.5">day streak</span>
          </div>
          <div className="flex gap-1.5" aria-label="Last 7 days of recorded activity">
            {last7Days.map((day, i) => {
              const label = day.date
                ? new Date(`${day.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'narrow', timeZone: 'UTC' })
                : ['M', 'T', 'W', 'T', 'F', 'S', 'S'][i];
              return (
                <div
                  key={day.date || i}
                  className="flex flex-col items-center gap-1"
                  title={day.date ? `${day.date}: ${day.active ? 'active' : 'no recorded activity'}` : undefined}
                >
                  <div className={`w-3 h-3 rounded-full ${i === 6 ? 'ring-2 ring-on-surface ring-offset-1 ' : ''}${day.active ? 'bg-warning' : 'bg-surface-container'}`} />
                  <span className="text-[12px] font-bold text-secondary">{label}</span>
                </div>
              );
            })}
          </div>
        </div>
        )}
      />

      {/* Zero notes: one clear first step. History stays below. */}
      {noNotes && (
        <section className="premium-card text-left" aria-label="Upload your first note">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <span aria-hidden="true" className="material-symbols-outlined text-on-surface !text-[36px] shrink-0">upload_file</span>
            <div className="flex-1 min-w-0">
              <h3 className="text-[16px] font-bold text-on-surface">Upload your first note</h3>
              <p className="text-[13px] text-secondary mt-0.5">
                Your library is empty. Upload a PDF and Preparation Mate will summarise it,
                find its topics, and build quizzes from it.
                {quizzes.length > 0 ? ' Your past quiz history below is kept.' : ''}
              </p>
            </div>
            <button
              onClick={() => navigate(ROUTES.NOTES)}
              className="min-h-[44px] px-5 rounded-lg bg-action text-on-action text-[13px] font-bold shrink-0 hover:bg-action/85 transition-colors"
            >
              Upload Notes
            </button>
          </div>
        </section>
      )}

      {/* Today first: mission handles active, ended, and no plan */}
      <TodaysMission />
      <ReviewToday />

      {/* Continue where you left off */}
      {(latestNote || latestQuiz) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {latestNote && (
            <button
              onClick={() => navigate(`/app/notes/${latestNote.id || latestNote._id}`)}
              className="premium-card text-left hover:border-on-surface transition-all"
            >
              <p className="text-[12px] font-bold uppercase tracking-wider text-on-surface">Continue with your latest note</p>
              <p className="text-[15px] font-bold text-on-surface mt-1 truncate">{latestNote.title}</p>
              <p className="text-[12px] text-secondary font-semibold mt-0.5">
                {(latestNote.processingStatus || 'ready') === 'pending'
                  ? 'Still processing'
                  : latestNote.processingStatus === 'failed'
                    ? 'Processing failed, open to retry'
                    : 'Open note, summary and topics'}
              </p>
            </button>
          )}
          {latestQuiz && (
            <button
              onClick={() => navigate(ROUTES.QUIZZES)}
              className="premium-card text-left hover:border-on-surface transition-all"
            >
              <p className="text-[12px] font-bold uppercase tracking-wider text-on-surface">Your latest quiz</p>
              <p className="text-[15px] font-bold text-on-surface mt-1 truncate">{latestQuiz.title || 'Quiz'}</p>
              <p className="text-[12px] text-secondary font-semibold mt-0.5">
                {scoreOf(latestQuiz) != null
                  ? `Scored ${Math.round(scoreOf(latestQuiz))}%. Open quiz history to review.`
                  : 'Not scored yet. Open quiz history to continue.'}
              </p>
            </button>
          )}
        </div>
      )}

      {/* Stats: current library first, lifetime history labelled */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${planLoaded && plan ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
        <StatCard
          title="Notes in library"
          onClick={() => navigate(ROUTES.NOTES)}
          value={notesCount}
          icon="description"
          accentColor="rgb(var(--c-on-surface))"
        />
        <StatCard
          title="Quizzes taken (lifetime)"
          onClick={() => navigate(ROUTES.QUIZZES)}
          value={quizCount}
          icon="quiz"
          accentColor="#2e2e2e"
        />
        <StatCard
          title={scored.length ? `Avg score, lifetime (${scored.length} scored)` : 'Avg score (lifetime)'}
          onClick={() => navigate(ROUTES.QUIZZES)}
          value={avgScore}
          icon="emoji_events"
          accentColor="#D97706"
        />
        <StatCard
          title={weekly.label}
          onClick={() => navigate(ROUTES.PLANNER)}
          value={weekly.value}
          icon="schedule"
          accentColor="#16A34A"
        />
        {planLoaded && plan && (planExpired ? (
          <div className="premium-card flex flex-col justify-between !pt-[14px] !pb-3 !px-4 text-left">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[13px] text-secondary font-semibold">Study plan</span>
              <span aria-hidden="true" className="material-symbols-outlined !text-[18px] text-secondary">event_busy</span>
            </div>
            <p className="text-[15px] font-bold text-on-surface leading-tight">Plan ended</p>
            <button
              onClick={() => navigate(ROUTES.PLANNER_CREATE)}
              className="text-primary text-[12px] font-bold hover:underline text-left mt-1 min-h-[24px]"
            >
              Create a new plan
            </button>
          </div>
        ) : (
          <div className="premium-card flex flex-col justify-between overflow-hidden relative !pt-[14px] !pb-3 !px-4 text-left">
            <div
              className="absolute top-0 left-0 right-0 h-[3px] rounded-t-xl"
              style={{
                background: readinessScore === null ? 'rgb(var(--c-on-surface-variant))'
                  : readinessScore >= 70 ? '#16A34A'
                    : readinessScore >= 40 ? '#D97706'
                      : '#DC2626',
              }}
            />
            <div className="flex items-center justify-between mb-1">
              <span className="text-[12px] uppercase tracking-wider text-secondary font-bold">Exam readiness</span>
              <span aria-hidden="true" className="material-symbols-outlined !text-[18px] text-secondary">assessment</span>
            </div>
            <span className="font-data-mono text-[22px] font-bold tabular-nums tracking-tight text-on-surface leading-none">
              {readinessScore !== null ? `${readinessScore}%` : '--'}
            </span>
            <span className="text-[12px] text-secondary font-semibold mt-1 truncate" title={`${plan.examName} · ${planDaysLabel}`}>
              {plan.examName} · {planDaysLabel}
            </span>
          </div>
        ))}
      </div>

      {/* Weakest topics and quick actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 premium-card flex flex-col text-left">
          <SectionTitle
            action={(
              <button
                onClick={() => navigate(ROUTES.GAPS)}
                className="text-primary text-[12px] font-bold hover:underline flex items-center gap-0.5 min-h-[24px]"
              >
                View All
                <span aria-hidden="true" className="material-symbols-outlined !text-[14px]">chevron_right</span>
              </button>
            )}
          >
            Weakest Topics
          </SectionTitle>
          <div className="space-y-5">
            {gapsLoading ? (
              <>
                <GapSkeleton />
                <GapSkeleton />
                <GapSkeleton />
              </>
            ) : gaps.length === 0 ? (
              <p className="text-body text-secondary py-2">
                {loadErrors.includes('knowledge gaps')
                  ? 'Knowledge gaps could not be loaded, so this section cannot say whether you have weak topics. Use the retry above.'
                  : noNotes
                    ? 'No topics to practise yet. Upload a note and take a quiz, and weak topics from that note will appear here.'
                    : gapsTopicCount === 0
                      ? 'No topics measured yet. Take a quiz from a note and your weak topics will appear here.'
                      : gapsJudgedCount === 0
                        ? `No topic has ${MIN_ATTEMPTS} answered questions yet, so none can be called weak. Answer a few more quiz questions and this will fill in.`
                        : `No weak topics among the ${gapsJudgedCount} topic${gapsJudgedCount === 1 ? '' : 's'} with at least ${MIN_ATTEMPTS} answers. Each is at 60% mastery or above.`}
              </p>
            ) : (
              gaps.map((topic) => {
                const enoughData = (topic.attempts || 0) >= MIN_ATTEMPTS;
                const colorClass = !enoughData
                  ? 'text-secondary'
                  : topic.mastery < 40 ? 'text-[#DC2626]' : 'text-[#D97706]';
                const barColor = !enoughData
                  ? 'bg-outline-variant'
                  : topic.mastery < 40 ? 'bg-[#DC2626]' : 'bg-[#D97706]';
                return (
                  <div key={`${topic.noteId || 'note'}-${topic.name}`} className="space-y-2">
                    <div className="flex justify-between items-center gap-3 text-[13px]">
                      <div className="min-w-0">
                        <p className="font-semibold text-on-surface truncate">{topic.name}</p>
                        {topic.noteTitle && (
                          <p className="text-[12px] text-secondary truncate">From {topic.noteTitle}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`font-data-mono font-bold ${colorClass}`}>
                          {enoughData
                            ? `${topic.correct ?? 0}/${topic.attempts} · ${topic.mastery}%`
                            : 'Not enough data yet'}
                        </span>
                        <button
                          onClick={() => navigate(ROUTES.QUIZ_GENERATE, {
                            state: { noteId: topic.noteId, topic: topic.name },
                          })}
                          className="px-3 min-h-[32px] bg-action text-on-action rounded-full text-[12px] font-bold hover:bg-action/85 transition-colors"
                        >
                          Practice
                        </button>
                      </div>
                    </div>
                    <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-full h-1.5 overflow-hidden">
                      <div className={`h-1.5 rounded-full ${barColor}`} style={{ width: `${topic.mastery}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="premium-card text-left">
            <SectionTitle>Quick Actions</SectionTitle>
            <div className="grid grid-cols-2 gap-3">
              {quickActions.map((action) => (
                <button
                  key={action.label}
                  onClick={() => navigate(action.to)}
                  className="flex flex-col items-start p-3 bg-surface-container-lowest border border-outline-variant rounded-lg hover:border-on-surface text-left w-full transition-colors"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-on-surface mb-2">{action.icon}</span>
                  <span className="text-[13px] font-bold text-on-surface">{action.label}</span>
                  <span className="text-[12px] text-secondary">{action.sub}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="premium-card text-left flex-1">
            <SectionTitle
              action={recentQuizzes.length > 0 ? (
                <button
                  onClick={() => navigate(ROUTES.QUIZZES)}
                  className="text-primary text-[12px] font-bold hover:underline min-h-[24px]"
                >
                  All quizzes
                </button>
              ) : null}
            >
              Recent Quizzes
            </SectionTitle>
            {quizzesLoading ? (
              <div className="space-y-3" aria-hidden="true">
                <div className="h-3.5 w-40 bg-surface-container-high/60 rounded animate-shimmer" />
                <div className="h-3.5 w-32 bg-surface-container-high/40 rounded animate-shimmer" />
              </div>
            ) : recentQuizzes.length === 0 ? (
              <p className="text-body text-secondary">
                {quizHistoryFailed
                  ? 'Quiz history could not be loaded. This does not mean you have no quizzes.'
                  : 'No quizzes yet. Generate one from a note and it will show up here.'}
              </p>
            ) : (
              <ul className="space-y-3">
                {recentQuizzes.map((quiz) => (
                  <li key={quiz.id || quiz._id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-on-surface truncate">{quiz.title || 'Quiz'}</p>
                      <p className="text-[12px] text-secondary">{formatTime(quiz.createdAt || quiz.completedAt, nowMs)}</p>
                    </div>
                    <span className="font-data-mono text-[13px] font-bold text-on-surface shrink-0">
                      {scoreOf(quiz) != null ? `${Math.round(scoreOf(quiz))}%` : 'Not scored'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Recent activity */}
      <div className="premium-card text-left">
        <SectionTitle>Recent Activity</SectionTitle>
        {quizzesLoading && !notesLoaded ? (
          <div className="space-y-4" aria-hidden="true">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="flex gap-4 items-center">
                <div className="w-2.5 h-2.5 rounded-full bg-surface-container-high/60 animate-shimmer shrink-0" />
                <div className="h-3 w-48 bg-surface-container-high/60 rounded animate-shimmer" />
              </div>
            ))}
          </div>
        ) : activities.length === 0 ? (
          <p className="text-body text-secondary py-2">
            No activity yet. Upload a note or take a quiz and it will appear here.
          </p>
        ) : (
          <div className="space-y-4">
            {activities.map((act) => (
              <div key={act.id} className="flex gap-4 items-center">
                <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${act.type === 'quiz' ? 'bg-action' : 'bg-success'}`} />
                <div className="min-w-0">
                  <p className="text-body font-semibold text-on-surface truncate">{act.text}</p>
                  <p className="text-[12px] text-secondary">{act.meta} · {formatTime(act.timestamp, nowMs)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
