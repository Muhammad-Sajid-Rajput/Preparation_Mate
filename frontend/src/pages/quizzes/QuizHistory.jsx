import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, ClipboardList, ChevronRight } from 'lucide-react';
import * as quizzesApi from '../../api/quizzesApi';
import { handleApiError } from '../../utils/handleApiError';
import { formatRelativeTime } from '../../utils/formatDate';
import { getScoreColor } from '../../utils/formatScore';
import { ROUTES } from '../../constants/routes';
import EmptyState from '../../components/ui/EmptyState';
import ErrorBanner from '../../components/ui/ErrorBanner';
import PageHeader from '../../components/layout/PageHeader';
import { loadSessionState, clearSessionState } from '../../utils/sessionState';
import StatCard from '../../components/ui/StatCard';

const QuizHistory = () => {
  const navigate = useNavigate();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [unfinished, setUnfinished] = useState(() => {
    try {
      return Object.keys(sessionStorage)
        .filter((k) => k.startsWith('pm_quiz_taking_'))
        .map((k) => ({ key: k, id: k.replace('pm_quiz_taking_', ''), saved: loadSessionState(k) }))
        .filter((x) => x.saved?.quiz);
    } catch { return []; }
  });

  const fetchHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await quizzesApi.getQuizHistory(1, 50);
      setHistory(data || []);
      setPage(1);
      setHasMore(Array.isArray(data) && data.length === 50);
    } catch (err) {
      setError(handleApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const loadMore = async () => {
    try {
      setLoadingMore(true);
      const nextPage = page + 1;
      const data = await quizzesApi.getQuizHistory(nextPage, 50);
      const batch = Array.isArray(data) ? data : [];
      setHistory((prev) => {
        const seen = new Set(prev.map((i) => String(i.id)));
        return [...prev, ...batch.filter((i) => !seen.has(String(i.id)))];
      });
      setPage(nextPage);
      setHasMore(batch.length === 50);
    } catch (err) {
      setError(handleApiError(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const handleRowClick = (item) => {
    navigate(ROUTES.QUIZ_RESULTS.replace(':id', item.id), {
      state: { results: item.results, quiz: item }
    });
  };

  const getScoreTextClass = (score) => {
    if (score >= 80) {
      return 'text-[#16A34A] bg-[#DCFCE7] border-[#16A34A]/25';
    }
    if (score >= 60) {
      return 'text-[#D97706] bg-[#FFFBEB] border-[#D97706]/25';
    }
    return 'text-[#DC2626] bg-[#FEE2E2] border-[#DC2626]/25';
  };

  const getDiffPill = (diff) => {
    const d = (diff || 'medium').toLowerCase();
    if (d === 'easy') {
      return (
        <span className="px-2 py-0.5 bg-primary-fixed text-primary rounded text-[12px] font-bold">
          Easy
        </span>
      );
    }
    if (d === 'hard') {
      return (
        <span className="px-2 py-0.5 bg-[#FEE2E2] text-error rounded text-[12px] font-bold">
          Hard
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 bg-surface-container text-secondary rounded text-[12px] font-bold">
        Medium
      </span>
    );
  };

  const getTypeLabel = (type) => {
    const t = type || 'multiple_choice';
    if (t === 'true_false' || t === 'true-false') return 'T/F';
    if (t === 'mixed') return 'Mixed';
    return 'MCQ';
  };

  const RowSkeleton = () => (
    <div className="grid grid-cols-12 min-h-[56px] items-center gap-3 px-4 border-b last:border-0 border-primary-fixed-dim/50 animate-pulse">
      {/* Quiz info */}
      <div className="col-span-5 flex flex-col gap-2 py-2 text-left">
        <div className="h-[12px] bg-surface-container rounded-md w-[220px]" />
        <div className="h-[9px] bg-surface-container rounded-md w-[140px]" />
      </div>

      {/* Details (centered) */}
      <div className="col-span-2 flex flex-col gap-2 items-center justify-center py-2">
        <div className="h-[18px] bg-surface-container rounded-md w-14" />
        <div className="h-[8px] bg-surface-container rounded-md w-8" />
      </div>

      {/* Score */}
      <div className="col-span-3 flex items-center gap-3">
        <div className="flex-1 bg-surface-container h-[6px] rounded-full" />
        <div className="h-[18px] w-12 bg-surface-container rounded-full shrink-0" />
      </div>

      {/* Activity */}
      <div className="col-span-2 flex items-center justify-end gap-3">
        <div className="h-[14px] w-14 bg-surface-container rounded-md shrink-0" />
        <div className="h-[14px] w-[32px] bg-surface-container rounded-md shrink-0" />
      </div>
    </div>
  );

  /* Summary stats calculations */
  const avgScore = history.length
    ? Math.round(history.reduce((s, i) => s + (i.score || 0), 0) / history.length)
    : null;
  const totalQ = history.reduce((s, i) => s + (i.totalQuestions || i.questions?.length || 0), 0);

  const renderContent = () => {
    if (loading) {
      return (
        <div className="premium-card flex-1 min-h-0 flex flex-col overflow-hidden p-0 text-left hover:translate-y-0 hover:shadow-[0_12px_45px_rgba(15,82,186,0.04)] hover:border-outline transition-all duration-300">
          <div className="grid grid-cols-12 h-10 items-center gap-3 px-4 bg-primary-fixed-dim/40 border-b border-primary-fixed-dim select-none shrink-0">
            <div className="col-span-5 text-overline text-on-primary-fixed-variant font-bold">Quiz</div>
            <div className="col-span-2 text-overline text-on-primary-fixed-variant font-bold text-center">Details</div>
            <div className="col-span-3 text-overline text-on-primary-fixed-variant font-bold">Score</div>
            <div className="col-span-2 text-overline text-on-primary-fixed-variant font-bold text-right">Activity</div>
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-hide divide-y divide-primary-fixed-dim/50">
            {Array.from({ length: 5 }).map((_, idx) => (
              <RowSkeleton key={idx} />
            ))}
          </div>
        </div>
      );
    }

    if (error && history.length === 0) {
      return (
        <div className="space-y-4">
          <ErrorBanner message={error.message} onRetry={fetchHistory} />
          <EmptyState
            heading="History could not be loaded"
            description="This is a loading problem, not an empty history. Retry to see your past sessions."
            actionLabel="Retry"
            onAction={fetchHistory}
          />
        </div>
      );
    }

    if (history.length === 0) {
      return (
        <EmptyState
          icon={Award}
          heading="No quizzes taken yet"
          description="Create a quiz or upload study materials to assess your learning progress."
          actionLabel="Generate a quiz"
          onAction={() => navigate(ROUTES.NOTES)}
        />
      );
    }

    return (
      <div className="premium-card flex-1 min-h-0 flex flex-col overflow-hidden p-0 text-left hover:translate-y-0 hover:shadow-[0_12px_45px_rgba(15,82,186,0.04)] hover:border-outline transition-all duration-300">
        {/* Column headers */}
        <div className="grid grid-cols-12 h-10 items-center gap-3 px-4 bg-primary-fixed-dim/40 border-b border-primary-fixed-dim select-none shrink-0">
          <div className="col-span-5 text-overline text-on-primary-fixed-variant font-bold">Quiz</div>
          <div className="col-span-2 text-overline text-on-primary-fixed-variant font-bold text-center">Details</div>
          <div className="col-span-3 text-overline text-on-primary-fixed-variant font-bold">Score</div>
          <div className="col-span-2 text-overline text-on-primary-fixed-variant font-bold text-right">Activity</div>
        </div>

        {/* Rows */}
        <div className="flex-1 overflow-y-auto scrollbar-hide divide-y divide-primary-fixed-dim/50">
          {history.map((item) => {
            const score = item.score || item.results?.score || 0;
            return (
              <div
                key={item.id}
                onClick={() => handleRowClick(item)}
                className="grid grid-cols-12 min-h-[56px] items-center gap-3 px-4 border-b last:border-0 border-primary-fixed-dim/50 hover:bg-surface/90 transition-colors group cursor-pointer"
              >
                <div className="col-span-5 flex flex-col justify-center py-2 text-left">
                  <span className="text-on-primary-fixed font-bold text-[13px] truncate max-w-[280px]">
                    {item.subject || item.title || 'Quiz'}
                  </span>
                  <span className="text-[12px] text-secondary font-semibold mt-1 truncate max-w-[280px]">
                    {item.noteTitle ? `From: ${item.noteTitle}` : 'Custom Quiz'}
                  </span>
                </div>
                <div className="col-span-2 flex flex-col gap-1 items-center justify-center py-2">
                  {getDiffPill(item.difficulty)}
                  <span className="text-[12px] font-bold text-secondary uppercase font-sans tracking-wide">
                    {getTypeLabel(item.quizType)}
                  </span>
                </div>
                <div className="col-span-3 flex items-center gap-3">
                  <div className="flex-1 bg-surface/90 border border-primary-fixed-dim/40 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${score}%`,
                        backgroundColor: getScoreColor(score)
                      }}
                    ></div>
                  </div>
                  <span className={`text-[12px] font-bold ${getScoreTextClass(score)} px-2 py-0.5 rounded-full border`}>
                    {score}%
                  </span>
                </div>
                <div className="col-span-2 flex items-center justify-end gap-2">
                  <span className="text-[12px] text-on-primary-fixed-variant/70 font-semibold whitespace-nowrap">
                    {formatRelativeTime(item.completedAt || item.createdAt)}
                  </span>
                  <ChevronRight
                    className="w-4 h-4 text-gray-300 group-hover:text-primary group-hover:translate-x-0.5 transition-all duration-150 shrink-0"
                    strokeWidth={2}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-4 font-sans antialiased text-on-background">
      {/* Page Header */}
      <div className="shrink-0">
        <PageHeader
          icon={ClipboardList}
          title="Quizzes"
          subtitle="Test your knowledge and track your scores"
          action={
            <button
              onClick={() => navigate('/app/quizzes/generate')}
              className="h-btn_height_default px-4 premium-btn-primary rounded-lg flex items-center gap-2 font-bold hover:shadow-lg active:scale-95 transition-all duration-200 text-[13px]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">auto_awesome</span>
              Generate Quiz
            </button>
          }
        />
      </div>

      {unfinished.length > 0 && (
        <div className="shrink-0 space-y-2">
          {unfinished.map(({ key, id, saved }) => {
            const total = saved.quiz.questions?.length || 0;
            const answered = Object.keys(saved.answers || {}).length;
            return (
              <div key={key} className="premium-card !p-4 flex items-center justify-between gap-3 flex-wrap text-left border-amber-300">
                <div>
                  <p className="text-[13px] font-bold text-on-primary-fixed">Unfinished quiz: {saved.quiz.title || saved.quiz.subject || 'Quiz'}</p>
                  <p className="text-[12px] text-on-primary-fixed-variant font-semibold">{answered} of {total} answered in this browser tab session.</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => navigate(`/app/quizzes/${id}`, { state: { quiz: saved.quiz } })}
                    className="px-4 h-10 bg-primary text-white rounded-lg text-[13px] font-bold">Resume</button>
                  <button onClick={() => { clearSessionState(key); setUnfinished((prev) => prev.filter((x) => x.key !== key)); }}
                    className="px-4 h-10 border border-primary-fixed-dim rounded-lg text-[13px] font-bold text-on-primary-fixed-variant">Discard</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Summary stats — show skeleton when loading, or real cards when loaded */}
      {loading ? (
        <div className="grid grid-cols-3 gap-6 shrink-0 select-none animate-pulse">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="premium-card flex flex-col justify-between overflow-hidden relative !pt-[14px] !pb-3 !px-4 h-[78px] border-primary-fixed-dim/50"
            >
              <div className="flex items-center justify-between mb-1">
                <div className="h-3 bg-surface-container rounded w-20" />
                <div className="h-4 w-4 bg-surface-container rounded" />
              </div>
              <div className="flex items-baseline justify-between mt-1">
                <div className="h-7 bg-surface-container rounded w-12" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        !error && history.length > 0 && (
          <div className="grid grid-cols-3 gap-6 shrink-0 select-none">
            <StatCard title="Quizzes taken" value={history.length} icon="quiz" accentColor="#7C3AED" />
            <StatCard title="Average score" value={`${avgScore}%`} icon="emoji_events" accentColor="#D97706" />
            <StatCard title="Questions answered" value={totalQ} icon="local_fire_department" accentColor="#16A34A" />
          </div>
        )
      )}

      {error && history.length > 0 && (
        <ErrorBanner message={error.message} onRetry={loadMore} onDismiss={() => setError(null)} />
      )}

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {renderContent()}
      </div>

      {hasMore && (
        <div className="shrink-0 text-center space-y-1">
          <p className="text-[12px] font-semibold text-on-primary-fixed-variant">
            Showing the {history.length} most recent quizzes. Summary numbers above cover only these.
          </p>
          <button onClick={loadMore} disabled={loadingMore} className="text-xs font-bold text-primary hover:underline disabled:opacity-50">
            {loadingMore ? 'Loading...' : 'Load more quizzes'}
          </button>
        </div>
      )}
    </div>
  );
};

export default QuizHistory;
