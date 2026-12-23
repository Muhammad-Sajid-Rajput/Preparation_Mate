import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Calendar as CalendarIcon, BookOpen, ClipboardList, RefreshCw, CheckSquare } from 'lucide-react';
import * as plannerApi from '../../api/plannerApi';
import { handleApiError, operationErrorMessage } from '../../utils/handleApiError';
import { formatDate, daysFromNow, toLocalDateString, localDateStringPlusDays } from '../../utils/formatDate';
import { ROUTES, buildRoute } from '../../constants/routes';
import EmptyState from '../../components/ui/EmptyState';
import ErrorBanner from '../../components/ui/ErrorBanner';
import PageHeader from '../../components/layout/PageHeader';
import { useAuth } from '../../hooks/useAuth';
import TodaysMission from '../../components/planner/TodaysMission';
import { useFocusTrap } from '../../hooks/useFocusTrap';

const ActivePlan = () => {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [recalculating, setRecalculating] = useState(false);
  const [showAutoRecalcBanner, setShowAutoRecalcBanner] = useState(false);
  const [showPastPlan, setShowPastPlan] = useState(false);

  // Selected date on the calendar, formatted as YYYY-MM-DD (default: today)
  const [selectedDate, setSelectedDate] = useState(toLocalDateString());

  // Current calendar month view state
  const [currentMonthDate, setCurrentMonthDate] = useState(new Date());

  // Subjective confidence modal states
  const [showConfidenceModal, setShowConfidenceModal] = useState(false);
  const [confidenceTask, setConfidenceTask] = useState(null);
  const [confidenceBefore, setConfidenceBefore] = useState(null);
  const [confidenceAfter, setConfidenceAfter] = useState(null);
  const confidenceDialogRef = useFocusTrap(showConfidenceModal, () => setShowConfidenceModal(false));

  const fetchPlan = useCallback(async (isInitial = false) => {
    try {
      if (isInitial) setLoading(true);
      setError(null);
      const planData = await plannerApi.getPlan();
      setPlan(planData);
      
      if (isInitial && planData && planData.examDate) {
        // Center calendar on the exam date month. For an ended plan also
        // open on the target date so the past schedule is what shows.
        setCurrentMonthDate(new Date(planData.examDate));
        if (planData.expired || planData.meta?.expired || planData.status === 'expired') {
          setSelectedDate(String(planData.examDate).split('T')[0]);
        }
      }

      if (planData?.meta?.wasAutoRecalculated) {
        setShowAutoRecalcBanner(true);
        const timer = setTimeout(() => {
          setShowAutoRecalcBanner(false);
        }, 5000);
        return () => clearTimeout(timer);
      }
    } catch (err) {
      const formatted = handleApiError(err);
      if (formatted.status === 404) {
        setPlan(null);
      } else {
        setError(formatted);
      }
    } finally {
      if (isInitial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPlan(true);
  }, [fetchPlan]);

  const isExpiredPlan = (p) => Boolean(p) && (
    p.expired || p.meta?.expired || p.status === 'expired'
    || (p.examDate && String(p.examDate).split('T')[0] < toLocalDateString())
  );

  const handleToggleTask = async (task) => {
    if (isExpiredPlan(plan)) return;
    if (!task.completed) {
      setConfidenceTask(task);
      setConfidenceBefore(task.confidenceBefore ?? null);
      setConfidenceAfter(task.confidenceAfter ?? null);
      setShowConfidenceModal(true);
    } else {
      await performToggleTask(task, false, null, null);
    }
  };

  // Cancelling the confidence modal leaves the task incomplete and
  // records nothing. Previously both buttons completed the task, so
  // opening the modal was a one-way door.
  const closeConfidenceModal = useCallback(() => {
    setShowConfidenceModal(false);
    setConfidenceTask(null);
    setConfidenceBefore(null);
    setConfidenceAfter(null);
  }, []);

  useEffect(() => {
    if (!showConfidenceModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeConfidenceModal(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showConfidenceModal, closeConfidenceModal]);

  const performToggleTask = async (task, newCompleted, beforeVal, afterVal) => {
    // Optimistic Update
    setPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === task.id ? { 
            ...t, 
            completed: newCompleted,
            confidenceBefore: beforeVal,
            confidenceAfter: afterVal,
            confidenceGain: afterVal && beforeVal ? afterVal - beforeVal : null
          } : t
        )
      };
    });

    try {
      await plannerApi.updateTask(task.id, newCompleted, beforeVal, afterVal);
      refreshUser().catch(() => {});
      // Refresh backend state to update progress bar and other metadata
      await fetchPlan(false);
    } catch {
      // Rollback on failure
      setPlan((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === task.id ? { ...t, completed: task.completed } : t
          )
        };
      });
      toast.error('Could not update task.');
    }
  };

  const handleMoveToToday = async (task) => {
    try {
      await plannerApi.moveTask(task.id, toLocalDateString(), toLocalDateString());
      toast.success('Moved to today');
      await fetchPlan(false);
    } catch (err) {
      toast.error(handleApiError(err).message || 'Could not move task');
    }
  };

  const handleRecalculate = async () => {
    if (isExpiredPlan(plan)) return;
    setRecalculating(true);
    try {
      const result = await plannerApi.recalculatePlan();
      toast.success(result.data?.message || result.message || 'Plan updated.');
      await fetchPlan(false);
    } catch (err) {
      toast.error(operationErrorMessage(err,
        'Recalculation took longer than expected and may still finish on the server. Refresh the plan before recalculating again.'));
      fetchPlan(false);
    } finally {
      setRecalculating(false);
    }
  };

  const formatDateString = (d) => {
    if (!d) return '';
    if (typeof d === 'string') return d.split('T')[0];
    if (d instanceof Date) return toLocalDateString(d);
    return '';
  };

  // Calendar math
  const getCalendarDays = () => {
    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 is Sun, 1 is Mon...
    const startOffset = firstDayIndex === 0 ? 6 : firstDayIndex - 1;
    const totalDays = new Date(year, month + 1, 0).getDate();

    const days = [];
    // Previous month padding
    const prevMonthTotalDays = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      days.push({
        dateStr: '',
        dayNum: prevMonthTotalDays - i,
        isCurrentMonth: false
      });
    }

    // Current month days
    for (let d = 1; d <= totalDays; d++) {
      const dateObj = new Date(year, month, d);
      const dateStr = toLocalDateString(dateObj);
      days.push({
        dateStr,
        dayNum: d,
        isCurrentMonth: true
      });
    }

    return days;
  };

  const changeMonth = (offset) => {
    const newDate = new Date(
      currentMonthDate.getFullYear(),
      currentMonthDate.getMonth() + offset,
      1
    );
    setCurrentMonthDate(newDate);
  };

  if (loading) {
    return (
      <div className="space-y-6 font-sans antialiased text-on-surface text-left animate-pulse">
        <div className="h-20 bg-surface-container-high rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4 h-72 bg-surface-container-high rounded-xl" />
          <div className="md:col-span-8 h-72 bg-surface-container-high rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6 font-sans antialiased text-on-surface text-left">
        <PageHeader icon={CalendarIcon} title="Study Planner" subtitle="Your day-by-day revision schedule" />
        <ErrorBanner message={error.message} onRetry={() => fetchPlan(true)} />
        <EmptyState
          icon={CalendarIcon}
          heading="Plan could not be loaded"
          description="This is a loading problem. Retry to see your study plan."
          actionLabel="Retry"
          onAction={() => fetchPlan(true)}
        />
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="space-y-6 font-sans antialiased text-on-surface text-left">
        <PageHeader
          icon={CalendarIcon}
          title="Study Planner"
          subtitle="Your day-by-day revision schedule"
        />
        <EmptyState
          icon={CalendarIcon}
          heading="No study plan yet"
          description="Create a dynamic daily revision plan based on your notes and target exam dates."
          actionLabel="Create study plan"
          onAction={() => navigate(ROUTES.PLANNER_CREATE)}
        />
      </div>
    );
  }

  const tasksList = plan.tasks || [];
  const todayStr = toLocalDateString();
  const todaysTasks = tasksList.filter((t) => t.dateAssigned && formatDateString(t.dateAssigned) === selectedDate);
  const examDateStr = plan.examDate ? formatDateString(plan.examDate) : '';
  const daysLeft = plan.examDate ? Math.max(0, daysFromNow(plan.examDate)) : 0;

  const rawMeta = plan.meta || {
    totalTasks: tasksList.length,
    completedTasks: tasksList.filter(t => t.completed).length,
    overdueTasks: tasksList.filter(t => !t.completed && t.dateAssigned && new Date(t.dateAssigned) < new Date() && formatDateString(t.dateAssigned) !== todayStr).length,
    progressPct: tasksList.length > 0 ? Math.round((tasksList.filter(t => t.completed).length / tasksList.length) * 100) : 0,
    daysUntilExam: daysLeft,
    healthStatus: 'on_track',
    recalcNeeded: false,
    wasAutoRecalculated: false
  };
  // Never render a negative countdown, whatever the API sent.
  const meta = { ...rawMeta, daysUntilExam: Math.max(0, rawMeta.daysUntilExam ?? daysLeft) };
  const expired = isExpiredPlan(plan);
  const examToday = !expired && examDateStr === todayStr;
  const summary = plan.summary || null;

  const getDayStatus = (dateStr) => {
    const dayTasks = tasksList.filter(
      t => formatDateString(t.dateAssigned) === dateStr
    );
    if (dayTasks.length === 0) return 'none';
    
    const allDone = dayTasks.every(t => t.completed);
    if (allDone) return 'complete';

    const anyDone = dayTasks.some(t => t.completed);

    const taskDate = new Date(dateStr + 'T00:00:00');
    const today = new Date();
    today.setHours(0,0,0,0);

    if (taskDate < today) {
      return 'overdue';
    }
    return anyDone ? 'partial' : 'pending';
  };

  const calendarDays = getCalendarDays();

  // Helper to format date header
  const getSelectedDateLabel = () => {
    const d = new Date(selectedDate + 'T00:00:00');
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric'
    });
  };

  const formatMins = (mins) => {
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remaining = mins % 60;
    return remaining > 0 ? `${hrs}h ${remaining}m` : `${hrs}h`;
  };

  // Next 2 days tasks previews
  const tomorrowStr = localDateStringPlusDays(1);
  const dayAfterStr = localDateStringPlusDays(2);

  const tomorrowTasks = tasksList.filter(t => t.dateAssigned && formatDateString(t.dateAssigned) === tomorrowStr);
  const dayAfterTasks = tasksList.filter(t => t.dateAssigned && formatDateString(t.dateAssigned) === dayAfterStr);

  const estimatedMinsOf = (tasks) => tasks
    .filter((t) => typeof t.estimatedMins === 'number' && t.estimatedMins > 0)
    .reduce((sum, t) => sum + t.estimatedMins, 0);
  const tomorrowMins = estimatedMinsOf(tomorrowTasks);
  const dayAfterMins = estimatedMinsOf(dayAfterTasks);

  const readinessScore = typeof plan.readinessScore === 'number' ? plan.readinessScore : null;
  const overdueList = tasksList
    .filter((task) => !task.completed && task.dateAssigned && formatDateString(task.dateAssigned) < todayStr)
    .sort((a, b) => String(a.dateAssigned).localeCompare(String(b.dateAssigned)));
  const ratedTasks = tasksList.filter((task) => typeof task.confidenceGain === 'number');
  const avgConfidenceGain = ratedTasks.length
    ? (ratedTasks.reduce((s, task) => s + task.confidenceGain, 0) / ratedTasks.length)
    : null;

  return (
    <div className="space-y-4 text-left select-none relative -mt-4 font-sans">
      {/* Page Header */}
      <PageHeader
        icon={CalendarIcon}
        title="Study Planner"
        subtitle="Your day-by-day revision schedule"
      />
      
      {/* PLAN HEADER */}
      <div className="premium-card p-4  flex flex-col gap-4">
        <div className="flex justify-between items-start flex-col sm:flex-row gap-4 w-full">
          <div className="flex-1">
            <div className="flex items-center gap-3">
              <h2 className="text-[16px] font-bold text-on-surface">{plan.examName}</h2>
              <span className="text-secondary text-[13px] font-bold">
                {expired ? 'Plan ended' : examToday ? 'Exam today' : `${meta.daysUntilExam} ${meta.daysUntilExam === 1 ? 'day' : 'days'} left`}
              </span>
            </div>
            {plan.examDate && (
              <p className="text-[12px] text-secondary mt-0.5">
                Target date: {formatDate(plan.examDate)}
              </p>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0 self-end sm:self-auto">
            {/* Readiness score badge: current plans only. An ended
                plan shows its frozen score as small history text in
                the summary below, not as a live-looking ring. */}
            {!expired && (
            <div className="flex flex-col items-center justify-center p-2.5 bg-surface-container-lowest border border-outline-variant rounded-xl min-w-[100px] text-center select-none ">
              <span className="text-[12px] font-bold text-secondary uppercase tracking-wider">Readiness</span>
              <div className={`mt-1.5 w-10 h-10 rounded-full border-4 flex items-center justify-center font-bold text-[13px] ${
                readinessScore >= 70 ? 'border-success text-success bg-success-light'
                : readinessScore >= 40 ? 'border-warning text-warning bg-warning-light'
                : 'border-danger text-danger bg-danger-light'
              }`}>
                {readinessScore === null ? 'Not yet' : `${readinessScore}%`}
              </div>
            </div>
            )}

            <div className="flex items-center gap-2">
              {expired ? (
                <Link to={ROUTES.PLANNER_CREATE}>
                  <button className="h-btn_height_default px-4 premium-btn-primary rounded-lg font-bold text-[13px]  duration-200">
                    Create New Plan
                  </button>
                </Link>
              ) : (
                <>
                  {!examToday && (
                    <button
                      onClick={handleRecalculate}
                      disabled={recalculating}
                      className="px-3 h-btn_height_default text-secondary border border-outline bg-surface-container-lowest hover:bg-surface-container-lowest rounded-lg font-bold text-[13px] hover: transition-all duration-200 disabled:opacity-70"
                    >
                      {recalculating ? 'Recalculating...' : 'Recalculate'}
                    </button>
                  )}
                  <button
                    onClick={() => navigate(ROUTES.PLANNER_CREATE, { state: { editPlan: {
                      examName: plan.examName,
                      examDate: examDateStr,
                      dailyHours: plan.dailyTargetHours,
                      weekdayHours: plan.weekdayHours,
                      weekendHours: plan.weekendHours,
                    } } })}
                    className="h-btn_height_default px-4 premium-btn-primary rounded-lg font-bold text-[13px]  duration-200"
                  >
                    Edit Parameters
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Progress Bar in Header */}
        <div className="w-full">
          <div style={{
            height: 6, background: 'rgb(var(--c-surface-container))', borderRadius: 3,
            overflow: 'hidden', marginTop: 8,
          }}>
            <div style={{
              height: '100%',
              width: `${meta.progressPct}%`,
              background: meta.progressPct >= 80 ? '#16A34A'
                        : meta.progressPct >= 40 ? 'rgb(var(--c-on-surface))'
                        : '#BA1A1A',
              borderRadius: 3,
              transition: 'width 0.5s ease',
            }} />
          </div>
          <div className="mt-2">
            <span style={{ fontSize: 12, color: 'rgb(var(--c-on-surface-variant))', fontWeight: 600 }}>
              {meta.completedTasks} of {meta.totalTasks} tasks complete · {expired ? `Plan ended ${formatDate(plan.examDate)}` : examToday ? 'Exam today' : `${meta.daysUntilExam} ${meta.daysUntilExam === 1 ? 'day' : 'days'} to exam`}
            </span>
          </div>
        </div>
      </div>

      {/* EXPIRED SUMMARY (read-only past plan) */}
      {expired && (
        <div className="bg-surface-container-lowest border border-outline-variant border-l-[4px] rounded-r-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3 animate-fade-in mb-4">
          <div className="flex-1">
            <span className="text-[13px] font-bold text-on-surface flex items-center gap-1.5">
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] align-middle">event_available</span>
              Plan ended
            </span>
            <p className="text-[13px] text-secondary font-semibold mt-1">
              Target date was {formatDate(summary?.targetDate || plan.examDate)}. You completed {summary?.completedTasks ?? meta.completedTasks} of {summary?.totalTasks ?? meta.totalTasks} tasks, with final readiness (history) at {(summary?.readinessScore ?? readinessScore) === null ? 'not calculated' : `${summary?.readinessScore ?? readinessScore}%`}. This plan is read-only now.
            </p>
          </div>
          <button
            onClick={() => setShowPastPlan((v) => !v)}
            aria-expanded={showPastPlan}
            className="shrink-0 h-btn_height_default px-4 border border-accent bg-accent rounded-lg font-bold text-[13px] text-white hover:bg-accent/85 duration-200">
            {showPastPlan ? 'Hide past plan' : 'View past plan'}
          </button>
        </div>
      )}

      {/* HEALTH BANNER (AUTO-SHOWS) */}
      {!expired && plan.recoveryMode && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning-light p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[13px] font-bold text-on-surface">
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] align-middle">build_circle</span>
              Recovery Mode Active
            </span>
            <button 
              onClick={handleRecalculate}
              disabled={recalculating}
              className="min-h-[40px] shrink-0 rounded-lg bg-action px-4 text-[13px] font-bold text-on-action disabled:opacity-70">
              {recalculating ? 'Recalculating...' : 'Recalculate Schedule'}
            </button>
          </div>
          <span className="text-[13px] font-medium text-secondary">
            To keep you on track, we have compressed your remaining schedule, prioritizing weak areas and high-impact topics. Review sessions and lower-priority tasks have been optimized out.
          </span>
        </div>
      )}

      {!expired && !plan.recoveryMode && meta.healthStatus === 'falling_behind' && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-warning/40 bg-warning-light p-4">
          <span className="flex flex-1 items-center gap-2 text-[13px] font-semibold text-on-surface">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-warning align-middle">warning</span>
            Falling behind. You have {meta.overdueTasks} overdue tasks. Recalculate to get back on track.
          </span>
          <button 
            onClick={handleRecalculate}
            disabled={recalculating}
            className="min-h-[40px] shrink-0 rounded-lg bg-action px-4 text-[13px] font-bold text-on-action disabled:opacity-70">
            {recalculating ? 'Recalculating...' : 'Recalculate'}
          </button>
        </div>
      )}

      {!expired && !plan.recoveryMode && meta.healthStatus === 'critical' && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-danger/40 bg-danger-light p-4">
          <span className="flex flex-1 items-center gap-2 text-[13px] font-semibold text-on-surface">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-danger align-middle">error</span>
            Plan needs recalculation. You have {meta.overdueTasks} overdue tasks.
          </span>
          <button 
            onClick={handleRecalculate}
            disabled={recalculating}
            className="min-h-[40px] shrink-0 rounded-lg bg-action px-4 text-[13px] font-bold text-on-action disabled:opacity-70">
            {recalculating ? 'Recalculating...' : 'Recalculate Now'}
          </button>
        </div>
      )}

      {/* Auto-recalculated toast-like banner */}
      {showAutoRecalcBanner && (
        <div className="bg-success-light border border-success border-l-[4px] rounded-r-lg p-3.5 flex items-center justify-between transition-all animate-fade-in mb-4">
          <span className="text-[13px] font-bold text-success flex items-center gap-1.5">
            <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-success">check_circle</span>
            We automatically adjusted your schedule to keep you on track.
          </span>
        </div>
      )}

      {!expired && overdueList.length > 0 && (
        <section aria-label="Overdue tasks" className="premium-card p-4 text-left border-danger/30">
          <h3 className="text-[13px] font-bold text-danger">Overdue tasks ({overdueList.length})</h3>
          <p className="text-[12px] text-secondary font-semibold mt-1">
            Move a task to today, or recalculate the whole plan. Nothing moves on its own.
          </p>
          <ul className="mt-3 space-y-2">
            {overdueList.map((task) => (
              <li key={task.id} className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border border-outline-variant bg-surface-container-lowest">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-on-surface truncate">{task.title}</p>
                  <p className="text-[12px] font-semibold text-secondary">
                    Was due {formatDate(task.dateAssigned)}{typeof task.estimatedMins === 'number' && task.estimatedMins > 0 ? ` · ${task.estimatedMins} min planned` : ''}
                  </p>
                </div>
                <button onClick={() => handleMoveToToday(task)}
                  className="px-4 h-10 bg-action text-on-action rounded-lg text-[12px] font-bold shrink-0">
                  Move to today
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {avgConfidenceGain !== null && (
        <p className="text-[12px] font-semibold text-secondary text-left">
          Confidence change across {ratedTasks.length} rated {ratedTasks.length === 1 ? 'task' : 'tasks'}: {avgConfidenceGain > 0 ? '+' : ''}{avgConfidenceGain.toFixed(1)} points on your own 1 to 5 ratings.
        </p>
      )}

      {/* MAIN GRID: ended plans collapse calendar/tasks behind
          the View past plan toggle above. */}
      {(!expired || showPastPlan) && (
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        {/* LEFT COLUMN - Calendar */}
        <div className="md:col-span-4 w-full">
          <div className="premium-card p-4 ">
            <div className="flex items-center justify-between mb-4 px-1">
              <button
                onClick={() => changeMonth(-1)}
                className="material-symbols-outlined text-secondary hover:bg-surface-container p-1 rounded-full flex items-center justify-center transition-all active:scale-90"
              >
                chevron_left
              </button>
              <span className="text-[13px] font-bold text-on-surface">
                {currentMonthDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </span>
              <button
                onClick={() => changeMonth(1)}
                className="material-symbols-outlined text-secondary hover:bg-surface-container p-1 rounded-full flex items-center justify-center transition-all active:scale-90"
              >
                chevron_right
              </button>
            </div>
            <div className="grid grid-cols-7 gap-y-2 text-center select-none">
              {/* Headers */}
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((h) => (
                <div
                  key={h}
                  className="text-[12px] font-bold text-secondary uppercase tracking-wider"
                >
                  {h}
                </div>
              ))}
              {/* Days cells */}
              {calendarDays.map((cell, idx) => {
                if (!cell.isCurrentMonth) {
                  return (
                    <div
                      key={`prev-${idx}`}
                      className="flex flex-col items-center justify-center h-9 text-secondary/30 text-[12px]"
                    >
                      {cell.dayNum}
                    </div>
                  );
                }

                const isSelected = selectedDate === cell.dateStr;
                const isToday = cell.dateStr === todayStr;
                const isExam = cell.dateStr === examDateStr;

                return (
                  <button
                    type="button"
                    key={`active-${idx}`}
                    onClick={() => setSelectedDate(cell.dateStr)}
                    aria-pressed={isSelected}
                    aria-label={`${cell.dateStr}${isToday ? ', today' : ''}${isExam ? ', exam day' : ''}`}
                    className="flex flex-col items-center justify-center h-9 cursor-pointer group rounded-lg"
                  >
                    {isExam ? (
                      <div
                        className={`w-8 h-8 rounded-lg bg-danger/10 border border-danger text-danger text-[12px] font-bold flex items-center justify-center relative ${
                          isSelected ? 'ring-2 ring-danger/20' : ''
                        }`}
                        title="Exam Target"
                      >
                        {cell.dayNum}
                        <span className="absolute -bottom-1 text-[8px] leading-none font-bold text-danger uppercase tracking-tighter">Exam</span>
                      </div>
                    ) : isToday ? (
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-on-action text-[12px] font-bold transition-all bg-action ${
                          isSelected ? 'ring-4 ring-primary/20' : ''
                        }`}
                      >
                        {cell.dayNum}
                      </div>
                    ) : (
                      <div
                        className={`w-8 h-8 rounded-full flex flex-col items-center justify-center text-[12px] transition-all relative ${
                          isSelected
                            ? 'border border-accent bg-surface-container text-on-surface font-bold '
                            : 'text-on-surface hover:bg-surface-container hover:text-on-surface'
                        }`}
                      >
                        <span>{cell.dayNum}</span>
                        {(() => {
                          const status = getDayStatus(cell.dateStr);
                          if (status === 'none') return null;
                          const dotColor = status === 'complete' ? '#16A34A'
                                         : status === 'partial' ? '#D97706'
                                         : status === 'pending' ? 'rgb(var(--c-on-surface))'
                                         : '#BA1A1A';
                          return (
                            <div
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                backgroundColor: dotColor,
                                position: 'absolute',
                                bottom: 2,
                              }}
                            />
                          );
                        })()}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-8 border-t border-outline/50 pt-4 space-y-3">
              <div className="flex flex-wrap gap-x-4 gap-y-1 justify-center text-[12px] font-semibold text-secondary">
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" /> All done</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Partly done</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-action" /> Upcoming</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-error" /> Overdue</span>
              </div>
              <div className="text-center">
                <button
                  onClick={() => { setSelectedDate(todayStr); setCurrentMonthDate(new Date()); }}
                  className="px-4 h-10 rounded-lg border border-outline text-[12px] font-bold text-on-surface hover:border-on-surface transition-all"
                >
                  Jump to today
                </button>
                <p className="text-[12px] text-secondary font-medium mt-2">Click any date to view tasks</p>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN - Task List */}
        <div className="md:col-span-8 w-full flex flex-col gap-4">
          
          {/* Mission Widget (at the top if today is selected) */}
          {!expired && selectedDate === todayStr && (
            <TodaysMission 
              compact={false} 
              planTasks={tasksList} 
              examNameProp={plan.examName} 
              examDateProp={plan.examDate} 
            />
          )}

          {/* Date task checklist */}
          <div className="premium-card p-[16px_20px]  text-left">
            <h3 className="text-[13px] font-bold text-secondary mb-3 border-b border-outline-variant pb-2">
              {getSelectedDateLabel()}
            </h3>
            {todaysTasks.length === 0 ? (
              <p className="text-body text-secondary/85 py-4 italic">
                No revision tasks scheduled for this date.
              </p>
            ) : (
              <div className="space-y-2">
                {todaysTasks.map((task) => (
                  <div
                    key={task.id || task._id}
                    id={`task-card-${task.id || task._id}`}
                    className={`p-3 border rounded-xl flex items-center justify-between gap-3 bg-surface-container-lowest transition-all ${
                      task.completed ? 'opacity-60 border-outline/20 bg-surface-container-low/50' : 'border-outline-variant hover:'
                    }`}
                  >
                    <div className="flex items-center gap-3 truncate flex-grow">
                      {/* Checkbox (disabled on an ended, read-only plan) */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={Boolean(task.completed)}
                        aria-label={`${task.completed ? 'Mark incomplete' : 'Mark complete'}: ${task.title}`}
                        disabled={expired}
                        onClick={() => handleToggleTask(task)}
                        title={expired ? 'This plan has ended' : undefined}
                        className={`w-[16px] h-[16px] border border-outline rounded-[4px] flex items-center justify-center transition-colors shrink-0 ${
                          expired ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-on-surface'
                        } ${
                          task.completed ? 'bg-success border-success text-white' : 'bg-surface-container-lowest'
                        }`}
                      >
                        {task.completed && (
                          <span aria-hidden="true"
                            className="material-symbols-outlined text-white text-[12px] font-bold"
                            style={{ fontVariationSettings:"'FILL' 1" }}
                          >
                            check
                          </span>
                        )}
                      </button>

                      {/* Type Icon */}
                      {(() => {
                        const Icon = task.type === 'read' ? BookOpen
                                   : task.type === 'quiz' ? ClipboardList
                                   : task.type === 'review' ? RefreshCw
                                   : CheckSquare;
                        const colorClass = task.type === 'read' ? 'text-on-surface'
                                         : task.type === 'quiz' ? 'text-on-surface'
                                         : task.type === 'review' ? 'text-[#D97706]'
                                         : 'text-secondary';
                        return <Icon className={`w-4 h-4 shrink-0 ${colorClass}`} />;
                      })()}

                      {/* Title & metadata */}
                      <div className="flex flex-col truncate">
                        <span className={`text-[13px] font-bold text-on-surface truncate ${task.completed ? 'line-through opacity-60' : ''}`}>
                          {task.title}
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          {task.sourceNoteTitle && (
                            <span className="px-1.5 py-0.5 bg-surface-container border border-outline/20 text-on-surface text-[12px] rounded font-bold truncate max-w-[120px]" title={task.sourceNoteTitle}>
                              {task.sourceNoteTitle}
                            </span>
                          )}
                          {task.metadata?.suggestedPages && (
                            <span className="text-[12px] font-bold text-secondary flex items-center gap-0.5">
                              <span aria-hidden="true" className="material-symbols-outlined text-[12px] align-middle">book</span>
                              {task.metadata.suggestedPages}
                            </span>
                          )}
                          {typeof task.estimatedMins === 'number' && task.estimatedMins > 0 && (
                            <span className="text-[12px] font-bold text-secondary flex items-center gap-0.5">
                              <span aria-hidden="true" className="material-symbols-outlined text-[12px] align-middle">schedule</span>
                              {task.estimatedMins} min
                            </span>
                          )}
                          {typeof task.confidenceGain === 'number' && (
                            <span className="text-[12px] font-bold text-on-surface">
                              Confidence {task.confidenceBefore} to {task.confidenceAfter} ({task.confidenceGain > 0 ? '+' : ''}{task.confidenceGain})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right badges & actions */}
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="flex flex-col items-end gap-1 select-none">
                        <span className={`px-2 py-0.5 rounded-full text-[12px] font-bold uppercase tracking-wider ${
                          task.type === 'read' ? 'bg-surface-container text-on-surface'
                          : task.type === 'quiz' ? 'bg-surface-container text-on-surface'
                          : task.type === 'review' ? 'bg-[#D97706]/10 text-[#D97706]'
                          : 'bg-secondary/10 text-secondary'
                        }`}>
                          {task.type}
                        </span>
                        <div className="flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${
                            task.priority === 'high' ? 'bg-danger'
                            : task.priority === 'medium' ? 'bg-warning'
                            : 'bg-success'
                          }`} />
                          <span className="text-[12px] font-bold text-secondary uppercase tracking-wider">{task.priority}</span>
                        </div>
                      </div>

                      {/* Action button */}
                      {!expired && !task.completed && (() => {
                        if (task.type === 'quiz') {
                          return (
                            <button
                              onClick={() => navigate(ROUTES.QUIZ_GENERATE, { state: { noteId: task.sourceNoteId, topic: task.topic } })}
                              className="px-2.5 py-1.5 bg-action text-on-action text-[12px] font-bold rounded-lg hover:bg-action-dark transition-all  "
                            >
                              Start Quiz
                            </button>
                          );
                        }
                        if (task.type === 'read' && task.sourceNoteId) {
                          return (
                            <button
                              onClick={() => navigate(buildRoute(ROUTES.NOTE_DETAIL, { id: task.sourceNoteId }))}
                              className="px-2.5 py-1.5 bg-action text-on-action text-[12px] font-bold rounded-lg hover:bg-action-dark transition-all  "
                            >
                              Open Note
                            </button>
                          );
                        }
                        if (task.type === 'review') {
                          return (
                            <button
                              onClick={() => navigate(ROUTES.GAPS)}
                              className="px-2.5 py-1.5 bg-action text-on-action text-[12px] font-bold rounded-lg hover:bg-action-dark transition-all  "
                            >
                              Review Gaps
                            </button>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming Schedule Previews */}
          {!expired && selectedDate === todayStr && (
            <div className="border-t border-outline/20 pt-4 text-left">
              <h4 className="text-[12px] font-bold text-on-surface uppercase tracking-wider mb-2">Upcoming Schedule</h4>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setSelectedDate(tomorrowStr)}
                  className="w-full p-3 bg-surface-container-lowest hover:bg-surface-container-low border border-outline/25 rounded-lg flex justify-between items-center text-[13px] font-semibold cursor-pointer transition-all text-left"
                >
                  <span className="text-on-surface">Tomorrow</span>
                  <span className="text-secondary font-bold">{tomorrowTasks.length} tasks ({formatMins(tomorrowMins)})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(dayAfterStr)}
                  className="w-full p-3 bg-surface-container-lowest hover:bg-surface-container-low border border-outline/25 rounded-lg flex justify-between items-center text-[13px] font-semibold cursor-pointer transition-all text-left"
                >
                  <span className="text-on-surface">Day after tomorrow</span>
                  <span className="text-secondary font-bold">{dayAfterTasks.length} tasks ({formatMins(dayAfterMins)})</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* How confident do you feel? Modal */}
      {showConfidenceModal && confidenceTask && createPortal(
        <div
          className="app-overlay z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in"
          onClick={closeConfidenceModal}
        >
          <div
            ref={confidenceDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Rate your confidence"
            className="bg-surface-container-lowest rounded-xl shadow-lg p-6 max-w-[400px] w-full mx-4 text-left border border-outline/20"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-on-surface uppercase tracking-wider mb-2">How confident do you feel?</h3>
            <p className="text-[13px] text-secondary font-bold mb-4">
              Optional: rate confidence for "{confidenceTask.title}" before and after. Skip rating to just complete it, or cancel to leave it incomplete. No rating is recorded unless you pick numbers.
            </p>
            
            {/* Confidence Before Rating */}
            <div className="mb-4">
              <label className="text-[13px] font-bold text-on-surface block mb-1.5">Before studying (1 to 5)</label>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setConfidenceBefore(val)}
                    className={`w-[44px] h-[34px] rounded-lg border font-bold text-[13px] transition-all duration-200 ${
                      confidenceBefore === val
                        ? 'bg-action text-on-action border-on-surface '
                        : 'border-outline-variant bg-surface-container-low text-secondary hover:bg-surface-container-low'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            {/* Confidence After Rating */}
            <div className="mb-6">
              <label className="text-[13px] font-bold text-on-surface block mb-1.5">After studying (1 to 5)</label>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setConfidenceAfter(val)}
                    className={`w-[44px] h-[34px] rounded-lg border font-bold text-[13px] transition-all duration-200 ${
                      confidenceAfter === val
                        ? 'bg-action text-on-action border-on-surface '
                        : 'border-outline-variant bg-surface-container-low text-secondary hover:bg-surface-container-low'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3 border-t border-outline/20 pt-3">
              <button
                type="button"
                onClick={closeConfidenceModal}
                className="px-4 h-btn_height_default text-[12px] font-bold text-secondary hover:text-error rounded-lg transition-all"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  performToggleTask(confidenceTask, true, null, null);
                  closeConfidenceModal();
                }}
                className="px-4 h-btn_height_default text-[12px] font-bold border border-outline text-secondary bg-surface-container-lowest hover:bg-surface-container-lowest rounded-lg transition-all"
              >
                Skip rating, complete
              </button>
              <button
                onClick={() => {
                  performToggleTask(confidenceTask, true, confidenceBefore, confidenceAfter);
                  closeConfidenceModal();
                }}
                className="px-5 h-btn_height_default text-[12px] font-bold premium-btn-primary rounded-lg  transition-all"
              >
                Save & Complete
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default ActivePlan;
