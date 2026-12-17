import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Award, ClipboardList, ChevronRight } from 'lucide-react';
import * as quizzesApi from '../../api/quizzesApi';
import { handleApiError } from '../../utils/handleApiError';
import { formatRelativeTime } from '../../utils/formatDate';
import { getScoreColor } from '../../utils/formatScore';
import { ROUTES } from '../../constants/routes';
import EmptyState from '../../components/ui/EmptyState';
import ErrorBanner from '../../components/ui/ErrorBanner';
import PageHeader from '../../components/layout/PageHeader';
import { listSessionState, clearSessionState } from '../../utils/sessionState';

const QuizHistory = () => {
 const navigate = useNavigate();
 const { notes } = useOutletContext() || {};
 const hasNotes = Array.isArray(notes) && notes.length > 0;
 const [history, setHistory] = useState([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState(null);
 const [page, setPage] = useState(1);
 const [hasMore, setHasMore] = useState(false);
 const [loadingMore, setLoadingMore] = useState(false);
 // Only this account's unfinished attempts: session state is
 // user-scoped, so another account's saved quiz is never listed here.
 const [unfinished, setUnfinished] = useState(() =>
 listSessionState('pm_quiz_taking_').filter((x) => x.saved?.quiz));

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
 <div className="col-span-7 sm:col-span-5 flex min-w-0 flex-col gap-2 py-2 text-left">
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
 // Unscored quizzes are excluded from the average, never counted
 // as 0. The label below shows the scored denominator.
 const scoredHistory = history.filter(
 (i) => typeof (i.score ?? i.results?.score) === 'number');
 const avgScore = scoredHistory.length
 ? Math.round(scoredHistory.reduce((s, i) => s + (i.score ?? i.results?.score), 0) / scoredHistory.length)
 : null;
 const totalQ = history.reduce((s, i) => s + (i.totalQuestions || i.questions?.length || 0), 0);

 const renderContent = () => {
 if (loading) {
 return (
 <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-left">
 <div className="grid grid-cols-12 h-10 items-center gap-3 px-4 bg-surface-container-low border-b border-outline-variant select-none shrink-0">
 <div className="col-span-7 sm:col-span-5 text-overline text-secondary font-bold">Quiz</div>
 <div className="hidden sm:block sm:col-span-2 text-overline text-secondary font-bold text-center">Details</div>
 <div className="col-span-3 text-overline text-secondary font-bold">Score</div>
 <div className="col-span-2 text-overline text-secondary font-bold text-right">Activity</div>
 </div>
 <div className="divide-y divide-outline-variant">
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
 <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-left">
 {/* Column headers */}
 <div className="grid grid-cols-12 h-10 items-center gap-3 px-4 bg-surface-container-low border-b border-outline-variant select-none shrink-0">
 <div className="col-span-7 sm:col-span-5 text-overline text-secondary font-bold">Quiz</div>
 <div className="hidden sm:block sm:col-span-2 text-overline text-secondary font-bold text-center">Details</div>
 <div className="col-span-3 text-overline text-secondary font-bold">Score</div>
 <div className="col-span-2 text-overline text-secondary font-bold text-right">Activity</div>
 </div>

 {/* Rows */}
 <div className="divide-y divide-outline-variant">
 {history.map((item) => {
 const score = typeof (item.score ?? item.results?.score) === 'number'
 ? (item.score ?? item.results?.score) : null;
 return (
 <button
 type="button"
 key={item.id}
 onClick={() => handleRowClick(item)}
 aria-label={`Open quiz ${item.subject || item.title || 'Quiz'}${score === null ? ', not scored yet' : `, scored ${score}%`}`}
 className="grid w-full grid-cols-12 min-h-[56px] items-center gap-3 px-4 border-b last:border-0 border-outline-variant hover:bg-surface-container-low transition-colors group cursor-pointer text-left"
 >
 <div className="col-span-7 sm:col-span-5 flex min-w-0 flex-col justify-center py-2 text-left">
 <span className="text-on-surface font-bold text-[13px] truncate max-w-full">
 {item.subject || item.title || 'Quiz'}
 </span>
 <span className="text-[12px] text-secondary font-semibold mt-1 truncate max-w-full">
 {item.noteTitle ? `From: ${item.noteTitle}${item.noteDeleted ? ' (note deleted)' : ''}` : 'Custom Quiz'}
 </span>
 </div>
 <div className="hidden sm:flex sm:col-span-2 flex-col gap-1 items-center justify-center py-2">
 {getDiffPill(item.difficulty)}
 <span className="text-[12px] font-bold text-secondary uppercase font-sans tracking-wide">
 {getTypeLabel(item.quizType)}
 </span>
 </div>
 <div className="col-span-3 flex items-center gap-3">
 <div className="flex-1 bg-surface-container-lowest border border-outline-variant h-1.5 rounded-full overflow-hidden">
 <div
 className="h-full rounded-full"
 style={{
 width: `${score ?? 0}%`,
 backgroundColor: score === null ? 'transparent' : getScoreColor(score)
 }}
 ></div>
 </div>
 {score === null ? (
 <span className="text-[12px] font-bold text-secondary px-2 py-0.5 rounded-full border border-outline-variant">
 Not scored
 </span>
 ) : (
 <span className={`text-[12px] font-bold ${getScoreTextClass(score)} px-2 py-0.5 rounded-full border`}>
 {score}%
 </span>
 )}
 </div>
 <div className="col-span-2 flex items-center justify-end gap-2">
 <span className="text-[12px] text-secondary font-semibold whitespace-nowrap">
 {formatRelativeTime(item.completedAt || item.createdAt)}
 </span>
 <ChevronRight
 aria-hidden="true"
 className="w-4 h-4 text-outline-variant group-hover:text-primary transition-all duration-150 shrink-0"
 strokeWidth={2}
 />
 </div>
 </button>
 );
 })}
 </div>
 </div>
 );
 };

 return (
 <div className="space-y-4 font-sans antialiased text-on-background">
 {/* Page Header */}
 <div className="shrink-0">
 <PageHeader
 icon={ClipboardList}
 title="Quizzes"
 subtitle="Test your knowledge and track your scores"
 action={
 <button
 onClick={() => navigate(hasNotes ? '/app/quizzes/generate' : ROUTES.NOTES)}
 title={hasNotes ? undefined : 'Upload a note first'}
 className="h-btn_height_default px-4 premium-btn-primary rounded-lg flex items-center gap-2 font-bold transition-all duration-200 text-[13px]"
 >
 <span aria-hidden="true" className="material-symbols-outlined text-[16px]">auto_awesome</span>
 {hasNotes ? 'Generate Quiz' : 'Upload a note first'}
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
 <div key={key} className="premium-card !p-4 flex items-center justify-between gap-3 flex-wrap text-left border-warning/30">
 <div>
 <p className="text-[13px] font-bold text-on-surface">Unfinished quiz: {saved.quiz.title || saved.quiz.subject || 'Quiz'}</p>
 <p className="text-[12px] text-secondary font-semibold">{answered} of {total} answered in this browser tab session.</p>
 </div>
 <div className="flex gap-2">
 <button onClick={() => navigate(`/app/quizzes/${id}`)}
 className="px-4 h-10 bg-primary text-white rounded-lg text-[13px] font-bold">Resume</button>
 <button onClick={() => { clearSessionState(key); setUnfinished((prev) => prev.filter((x) => x.key !== key)); }}
 className="px-4 h-10 border border-primary-fixed-dim rounded-lg text-[13px] font-bold text-secondary">Discard</button>
 </div>
 </div>
 );
 })}
 </div>
 )}

 {!loading && !error && history.length > 0 && (
 <p className="shrink-0 text-[13px] font-medium text-secondary">{history.length} {history.length === 1 ? 'quiz' : 'quizzes'} · {avgScore === null ? 'no scored quizzes yet' : `${avgScore}% average across ${scoredHistory.length} scored`} · {totalQ} questions answered</p>
 )}

 {error && history.length > 0 && (
 <ErrorBanner message={error.message} onRetry={loadMore} onDismiss={() => setError(null)} />
 )}

 {/* Main Content */}
 <div>
 {renderContent()}
 </div>

 {hasMore && (
 <div className="shrink-0 text-center space-y-1">
 <p className="text-[12px] font-semibold text-secondary">
 Showing the {history.length} most recent quizzes. Summary numbers above cover only these.
 </p>
 <button onClick={loadMore} disabled={loadingMore} className="text-[13px] font-bold text-primary hover:underline disabled:opacity-50">
 {loadingMore ? 'Loading...' : 'Load more quizzes'}
 </button>
 </div>
 )}
 </div>
 );
};

export default QuizHistory;
