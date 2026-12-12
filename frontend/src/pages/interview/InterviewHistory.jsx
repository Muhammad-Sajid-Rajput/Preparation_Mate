import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserCheck, Calendar, ChevronRight, Plus, ArrowLeft, Mic } from 'lucide-react';
import { getInterviewHistory } from '../../api/careerApi';
import { handleApiError } from '../../utils/handleApiError';
import { formatRelativeTime } from '../../utils/formatDate';
import { ROUTES } from '../../constants/routes';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import EmptyState from '../../components/ui/EmptyState';
import ErrorBanner from '../../components/ui/ErrorBanner';
import PageHeader from '../../components/layout/PageHeader';

const InterviewHistory = () => {
  const navigate = useNavigate();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await getInterviewHistory(1, 50);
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
      const data = await getInterviewHistory(nextPage, 50);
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
    navigate(ROUTES.INTERVIEW_QA.replace(':id', item.id), {
      state: { session: item }
    });
  };

  const SessionRowSkeleton = () => (
    <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-primary-fixed-dim/30 last:border-0 animate-pulse">
      <div className="space-y-2 flex-1">
        <div className="h-4 bg-primary-fixed/40 rounded w-1/3" />
        <div className="h-3 bg-primary-fixed/20 rounded w-1/2" />
      </div>
      <div className="h-8 bg-primary-fixed/30 rounded w-24 shrink-0" />
    </div>
  );

  const renderContent = () => {
    if (loading) {
      return (
        <Card className="space-y-4">
          <div className="pb-2 border-b border-primary-fixed-dim/40 select-none text-left">
            <h3 className="text-xs font-bold text-primary uppercase tracking-wider">Session Logs</h3>
          </div>
          {Array.from({ length: 4 }).map((_, idx) => (
            <SessionRowSkeleton key={idx} />
          ))}
        </Card>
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
          icon={UserCheck}
          heading="No mock sessions taken yet"
          description="Tailor an interview session to start practicing questions and reviewing model answers."
          actionLabel="Start setup"
          onAction={() => navigate(ROUTES.INTERVIEW)}
        />
      );
    }

    return (
      <Card className="space-y-4">
        <div className="pb-2 border-b border-primary-fixed-dim/40 text-left select-none">
          <h3 className="text-xs font-bold text-primary uppercase tracking-wider">Session Logs</h3>
          <p className="text-xs text-primary-fixed-dim font-bold mt-1">Review generated questions, categorize, and critique histories.</p>
        </div>

        {(() => {
          const avgs = history.map((item) => {
            const scored = (item.qas || []).filter((q) => typeof q.score === 'number');
            return scored.length ? scored.reduce((s, q) => s + q.score, 0) / scored.length : null;
          }).filter((v) => v !== null);
          if (avgs.length < 2) return null;
          const latest = avgs[0];
          const previous = avgs[1];
          const delta = latest - previous;
          return (
            <p className="text-xs font-bold text-on-primary-fixed-variant text-left">
              Latest session average {latest.toFixed(1)} / 10, {delta === 0 ? 'same as' : `${delta > 0 ? 'up' : 'down'} ${Math.abs(delta).toFixed(1)} from`} the previous scored session ({previous.toFixed(1)} / 10).
            </p>
          );
        })()}
        <div className="divide-y divide-primary-fixed-dim/30 text-left">
          {history.map((item) => (
            <div
              key={item.id}
              onClick={() => handleRowClick(item)}
              className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-primary-fixed/30 rounded-lg p-2.5 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <h4 className="text-sm font-bold text-on-primary-fixed-variant truncate">
                  {item.role || 'Software Engineer'}
                </h4>
                <div className="flex flex-wrap items-center gap-2 text-xs text-primary-fixed-dim font-bold">
                  <span className="flex items-center">
                    <Calendar size={13} className="mr-1" />
                    {formatRelativeTime(item.createdAt || new Date())}
                  </span>
                  <span>•</span>
                  <span>{item.qas?.length || 0} Questions</span>
                  <span>•</span>
                  <span>
                    {(() => {
                      const scored = (item.qas || []).filter((q) => typeof q.score === 'number');
                      return scored.length
                        ? `Avg ${(scored.reduce((s, q) => s + q.score, 0) / scored.length).toFixed(1)} / 10 across ${scored.length} answered`
                        : 'No answers scored yet';
                    })()}
                  </span>
                  <span>•</span>
                  <Badge variant="brand" className="scale-90 origin-left">
                    {item.experienceLevel || 'Mid-level'}
                  </Badge>
                </div>
              </div>

              <div className="flex items-center space-x-4 self-end sm:self-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRowClick(item);
                  }}
                  className="flex items-center text-xs h-8"
                >
                  Review Q&A <ChevronRight size={12} className="ml-1" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6 font-sans antialiased text-on-surface animate-fade-up">
      {/* Navigator header */}
      <div className="flex items-center justify-between pb-1 select-none">
        <Link
          to={ROUTES.INTERVIEW}
          className="inline-flex items-center text-xs font-bold text-primary-fixed-dim hover:text-primary transition-colors"
        >
          <ArrowLeft size={14} className="mr-1" /> Back to Setup
        </Link>
      </div>

      <PageHeader
        icon={Mic}
        title="Interview Practice History"
        subtitle="Track performance and read details of past simulated interviews."
        action={
          <Link to={ROUTES.INTERVIEW}>
            <Button variant="primary" size="sm" className="shadow-md shadow-primary/10 flex items-center h-8">
              <Plus size={14} className="mr-1" /> Start New Session
            </Button>
          </Link>
        }
      />

      {error && history.length > 0 && (
        <ErrorBanner message={error.message} onRetry={loadMore} onDismiss={() => setError(null)} />
      )}

      {/* Main Content */}
      {renderContent()}

      {hasMore && (
        <div className="text-center space-y-1">
          <p className="text-[11px] font-semibold text-on-primary-fixed-variant">
            Showing the {history.length} most recent sessions.
          </p>
          <button onClick={loadMore} disabled={loadingMore} className="text-xs font-bold text-primary hover:underline disabled:opacity-50">
            {loadingMore ? 'Loading...' : 'Load more sessions'}
          </button>
        </div>
      )}
    </div>
  );
};

export default InterviewHistory;
