import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brain, ChevronDown, Search } from 'lucide-react';
import * as gapsApi from '../../api/gapsApi';
import { handleApiError } from '../../utils/handleApiError';
import { ROUTES } from '../../constants/routes';
import ErrorBanner from '../../components/ui/ErrorBanner';
import Button from '../../components/ui/Button';
import PageHeader from '../../components/layout/PageHeader';

// A topic needs at least this many answered questions before the page
// calls it weak or strong. One correct answer is not mastery, and one
// wrong answer is not proof of a critical gap.
const MIN_QUESTIONS_TO_JUDGE = 3;

const clampPercent = (value) => Math.min(100, Math.max(0, Math.round(Number(value) || 0)));

const normalizeTopic = (topic) => {
  const attempts = Math.max(0, Number(topic?.attempts) || 0);
  const correct = Math.min(attempts, Math.max(0, Number(topic?.correct) || 0));
  return {
    ...topic,
    name: topic?.name || 'Untitled topic',
    attempts,
    correct,
    mastery: clampPercent(topic?.mastery),
    quizCount: Math.max(0, Number(topic?.quizCount) || 0),
    noteTitle: topic?.noteTitle || 'General study',
    history: Array.isArray(topic?.history) ? topic.history : [],
  };
};

const topicKey = (topic) => `${topic.noteId || 'general'}:${topic.name}`;

const getStatus = (topic) => {
  if (topic.attempts < MIN_QUESTIONS_TO_JUDGE) {
    return {
      id: 'insufficient',
      label: 'Not enough data yet',
      textClass: 'text-secondary',
      dotClass: 'bg-secondary',
      barClass: 'bg-secondary/60',
    };
  }
  if (topic.mastery < 40) {
    return {
      id: 'needs-practice',
      label: 'Needs practice',
      textClass: 'text-danger',
      dotClass: 'bg-danger',
      barClass: 'bg-danger',
    };
  }
  if (topic.mastery < 60) {
    return {
      id: 'needs-practice',
      label: 'Needs practice',
      textClass: 'text-warning',
      dotClass: 'bg-warning',
      barClass: 'bg-warning',
    };
  }
  if (topic.mastery < 80) {
    return {
      id: 'developing',
      label: 'Developing',
      textClass: 'text-on-surface',
      dotClass: 'bg-action',
      barClass: 'bg-action',
    };
  }
  return {
    id: 'strong',
    label: 'Strong',
    textClass: 'text-success',
    dotClass: 'bg-success',
    barClass: 'bg-success',
  };
};

// Confirmed weak topics first, then topics that still need more
// questions, then developing and strong topics. Weakest first inside
// each group.
const priorityRank = (topic) => {
  const status = getStatus(topic).id;
  if (status === 'needs-practice') return 0;
  if (status === 'insufficient') return 1;
  if (status === 'developing') return 2;
  return 3;
};

const sortTopics = (topics) => [...topics].sort((a, b) => (
  priorityRank(a) - priorityRank(b)
  || a.mastery - b.mastery
  || b.attempts - a.attempts
  || a.name.localeCompare(b.name)
));

const plural = (count, singular, pluralForm) => `${count} ${count === 1 ? singular : pluralForm}`;

const formatDate = (value) => {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

const recommendationFor = (topic) => {
  const status = getStatus(topic).id;
  if (status === 'insufficient') {
    return `Only ${plural(topic.attempts, 'question', 'questions')} answered so far. Take a short targeted quiz before judging this topic.`;
  }
  if (status === 'needs-practice') {
    return 'This is one of your weakest confirmed topics. Practice it next, then check whether the score moves.';
  }
  if (status === 'developing') {
    return 'You are getting most of these right. A short targeted quiz can help make the remaining mistakes clear.';
  }
  return 'Your answers here are consistently correct. Review it occasionally so it stays fresh.';
};

const MasteryBar = ({ topic, status }) => (
  <div
    className="h-2 w-full overflow-hidden rounded-full bg-surface-container"
    role="progressbar"
    aria-label={`${topic.name}: ${topic.correct} of ${topic.attempts} correct`}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={topic.mastery}
  >
    <div
      className={`h-full rounded-full transition-[width] duration-300 ${status.barClass}`}
      style={{ width: `${topic.mastery}%` }}
    />
  </div>
);

const TrendChart = ({ topic }) => {
  const points = topic.history
    .filter((point) => point && Number.isFinite(Number(point.score)))
    .map((point) => ({ date: point.date, score: clampPercent(point.score) }));

  if (points.length < 2 || topic.quizCount < 2) {
    return (
      <p className="text-[13px] leading-relaxed text-secondary">
        {topic.quizCount <= 1
          ? 'Only one quiz so far. A trend needs more attempts.'
          : 'Your attempts so far fall on one day. A trend needs attempts on more days.'}
      </p>
    );
  }

  const first = points[0];
  const latest = points[points.length - 1];
  const direction = latest.score > first.score
    ? 'improving'
    : latest.score < first.score
      ? 'down from where it started'
      : 'unchanged overall';

  return (
    <div>
      <div
        className="flex h-24 items-end gap-2 border-b border-outline-variant px-1 pt-2"
        role="img"
        aria-label={`Score by day: ${points.map((point) => `${formatDate(point.date) || point.date}, ${point.score} percent`).join('; ')}`}
      >
        {points.map((point, index) => (
          <div key={`${point.date}-${index}`} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 self-stretch">
            <span className="text-[12px] font-semibold text-secondary">{point.score}%</span>
            <div
              className={`w-full max-w-10 rounded-t ${index === points.length - 1 ? 'bg-action' : 'bg-surface-container'}`}
              style={{ height: `${Math.max(4, point.score * 0.62)}px` }}
              title={`${formatDate(point.date) || point.date}: ${point.score}%`}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-start justify-between gap-3 text-[12px] text-secondary">
        <span>{formatDate(first.date) || first.date}</span>
        <span className="text-right">{formatDate(latest.date) || latest.date}</span>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-secondary">
        Latest score is {latest.score}%, {direction} compared with {first.score}% at the start.
      </p>
    </div>
  );
};

const TopicDetail = ({ topic, onPractice, onAskAi }) => {
  const status = getStatus(topic);
  const lastPracticed = formatDate(topic.history[topic.history.length - 1]?.date);

  return (
    <div className="min-w-0">
      <p className={`flex items-center gap-2 text-[12px] font-semibold ${status.textClass}`}>
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${status.dotClass}`} />
        {status.label}
      </p>
      <h2 className="mt-2 break-words text-[20px] font-bold leading-snug text-on-surface">
        {topic.name}
      </h2>
      <p className="mt-2 break-words text-[13px] leading-relaxed text-secondary">
        From {topic.noteTitle}
      </p>

      <dl className="mt-5 space-y-3 border-y border-outline-variant py-4 text-[13px]">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-secondary">Answers</dt>
          <dd className="text-right font-semibold text-on-surface">
            {topic.correct} of {topic.attempts} correct
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-secondary">Score so far</dt>
          <dd className="text-right font-semibold text-on-surface">{topic.mastery}%</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-secondary">Quizzes covering it</dt>
          <dd className="text-right font-semibold text-on-surface">
            {plural(topic.quizCount, 'quiz', 'quizzes')}
          </dd>
        </div>
        {lastPracticed && (
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-secondary">Last practiced</dt>
            <dd className="text-right font-semibold text-on-surface">{lastPracticed}</dd>
          </div>
        )}
      </dl>

      <div className="mt-5">
        <h3 className="text-[13px] font-bold text-on-surface">Progress</h3>
        <div className="mt-2">
          <TrendChart topic={topic} />
        </div>
      </div>

      <p className="mt-5 text-[13px] leading-relaxed text-secondary">
        {recommendationFor(topic)}
      </p>

      <div className="mt-5 grid gap-2">
        <Button variant="primary" fullWidth onClick={() => onPractice(topic)}>
          Practice this topic
        </Button>
        <Button variant="secondary" fullWidth onClick={() => onAskAi(topic)}>
          Ask AI to explain it
        </Button>
      </div>
    </div>
  );
};

const KnowledgeGaps = () => {
  const navigate = useNavigate();
  const [report, setReport] = useState(null);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('needs-practice');
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState(null);

  const loadReport = useCallback(() => Promise.allSettled([
    gapsApi.getGapsReport(),
    gapsApi.getReviewQueue(),
  ]), []);

  const applyReport = useCallback(([reportResult, queueResult]) => {

    if (reportResult.status === 'fulfilled') {
      const data = reportResult.value;
      const topics = sortTopics((data?.topics ?? []).map(normalizeTopic));
      setReport({ ...data, topics });
      setSelectedKey(topics[0] ? topicKey(topics[0]) : null);
      setFilter(topics.some((topic) => getStatus(topic).id === 'needs-practice') ? 'needs-practice' : 'all');
    } else {
      setError(handleApiError(reportResult.reason));
      setReport(null);
      setSelectedKey(null);
    }

    // The review queue is supporting information. If it fails, the
    // main report should still be usable.
    setReviewQueue(
      queueResult.status === 'fulfilled' && Array.isArray(queueResult.value?.queue)
        ? queueResult.value.queue
        : [],
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    loadReport().then((results) => {
      if (active) applyReport(results);
    });
    return () => { active = false; };
  }, [applyReport, loadReport]);

  const retryReport = () => {
    setLoading(true);
    setError(null);
    loadReport().then(applyReport);
  };

  const topics = useMemo(() => report?.topics ?? [], [report]);

  const counts = useMemo(() => ({
    needsPractice: topics.filter((topic) => getStatus(topic).id === 'needs-practice').length,
    insufficient: topics.filter((topic) => getStatus(topic).id === 'insufficient').length,
    strong: topics.filter((topic) => getStatus(topic).id === 'strong').length,
    all: topics.length,
    questions: topics.reduce((sum, topic) => sum + topic.attempts, 0),
    correct: topics.reduce((sum, topic) => sum + topic.correct, 0),
  }), [topics]);

  const visibleTopics = useMemo(() => {
    const query = search.trim().toLowerCase();
    return topics.filter((topic) => {
      const status = getStatus(topic).id;
      if (filter === 'needs-practice' && status !== 'needs-practice') return false;
      if (filter === 'strong' && status !== 'strong') return false;
      if (!query) return true;
      return topic.name.toLowerCase().includes(query)
        || topic.noteTitle.toLowerCase().includes(query);
    });
  }, [filter, search, topics]);

  const selectedTopic = topics.find((topic) => topicKey(topic) === selectedKey) || visibleTopics[0] || topics[0] || null;

  const chooseFilter = (nextFilter) => {
    setFilter(nextFilter);
    const first = topics.find((topic) => {
      const status = getStatus(topic).id;
      if (nextFilter === 'needs-practice') return status === 'needs-practice';
      if (nextFilter === 'strong') return status === 'strong';
      return true;
    });
    if (first) setSelectedKey(topicKey(first));
  };

  const practiceTopic = (topic) => {
    navigate(ROUTES.QUIZ_GENERATE, {
      state: {
        noteId: topic.noteId || undefined,
        noteTitle: topic.noteTitle,
        topic: topic.name || topic.topic,
      },
    });
  };

  const askAi = (topic) => {
    navigate(ROUTES.CHAT, {
      state: {
        noteId: topic.noteId || undefined,
        noteTitle: topic.noteTitle,
        topic: topic.name,
        draft: `Explain "${topic.name}" in simple words, using my note where possible.`,
      },
    });
  };

  const renderLoading = () => (
    <div aria-busy="true" aria-label="Loading knowledge gaps">
      <div className="h-4 w-72 max-w-full animate-pulse rounded bg-surface-container" />
      <div className="mt-5 flex gap-2">
        {[112, 96, 88].map((width) => (
          <div key={width} style={{ width }} className="h-10 animate-pulse rounded-lg bg-surface-container" />
        ))}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-surface-container" />
              <div className="mt-3 h-3 w-1/2 animate-pulse rounded bg-surface-container" />
              <div className="mt-4 h-2 animate-pulse rounded-full bg-surface-container" />
            </div>
          ))}
        </div>
        <div className="hidden h-96 animate-pulse rounded-xl border border-outline-variant bg-surface-container lg:block" />
      </div>
    </div>
  );

  const renderEmpty = () => {
    const zeroNotes = report?.noteCount === 0;
    return (
    <section className="rounded-xl border border-dashed border-outline-variant bg-surface-container-lowest px-5 py-10 text-center">
      <h2 className="text-[18px] font-bold text-on-surface">{zeroNotes ? 'No notes in your library' : 'No quiz answers yet'}</h2>
      <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-secondary">
        {zeroNotes
          ? 'Upload a note and take a quiz from it. Knowledge gaps from deleted notes are history, so nothing is shown here until new answers exist.'
          : 'Knowledge gaps appear after you answer quiz questions. Start from a note, take a short quiz, then come back to see what needs practice.'}
      </p>
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <Button variant="primary" onClick={() => navigate(ROUTES.NOTES)}>
          {zeroNotes ? 'Upload a note' : 'Go to My Notes'}
        </Button>
        {!zeroNotes && (
          <Button variant="secondary" onClick={() => navigate(ROUTES.QUIZ_GENERATE)}>
            Generate a quiz
          </Button>
        )}
      </div>
    </section>
    );
  };

  const renderReviewQueue = () => {
    if (!reviewQueue.length) return null;
    return (
      <section aria-labelledby="review-due-heading" className="mb-5 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="review-due-heading" className="text-[15px] font-bold text-on-surface">Due for review</h2>
          <p className="text-[12px] text-secondary">{plural(reviewQueue.length, 'topic', 'topics')}</p>
        </div>
        <ul className="mt-3 divide-y divide-outline-variant">
          {reviewQueue.slice(0, 3).map((item) => (
            <li key={`${item.noteId || 'general'}:${item.topic}`} className="flex min-w-0 flex-col gap-2 py-3 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="break-words text-[14px] font-semibold text-on-surface">{item.topic}</p>
                <p className="mt-0.5 break-words text-[12px] leading-relaxed text-secondary">
                  {(item.reasons || []).join('. ')}{(item.reasons || []).length ? '.' : ''}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="shrink-0 self-start sm:self-center"
                onClick={() => practiceTopic({ name: item.topic, noteId: item.noteId })}
              >
                Practice
              </Button>
            </li>
          ))}
        </ul>
        {reviewQueue.length > 3 && (
          <p className="mt-3 text-[12px] text-secondary">
            {reviewQueue.length - 3} more {reviewQueue.length - 3 === 1 ? 'topic is' : 'topics are'} also due. Start with the three above.
          </p>
        )}
      </section>
    );
  };

  const renderTopicRow = (topic) => {
    const status = getStatus(topic);
    const selected = selectedTopic && topicKey(topic) === topicKey(selectedTopic);
    const lastPracticed = formatDate(topic.history[topic.history.length - 1]?.date);

    return (
      <li
        key={topicKey(topic)}
        className={`min-w-0 rounded-xl border bg-surface-container-lowest transition-colors ${
          selected ? 'border-on-surface' : 'border-outline-variant hover:border-on-surface'
        }`}
      >
        <div className="flex min-w-0 items-stretch gap-2 p-4">
          <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setSelectedKey(topicKey(topic))}
            aria-pressed={selected}
            className="block w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <span className="flex min-w-0 items-start justify-between gap-3">
              <span className="min-w-0 break-words text-[15px] font-semibold leading-snug text-on-surface">
                {topic.name}
              </span>
              <ChevronDown
                aria-hidden="true"
                size={18}
                className={`mt-0.5 shrink-0 text-secondary transition-transform lg:hidden ${selected ? 'rotate-180' : ''}`}
              />
            </span>
            <span className="mt-1 block break-words text-[12px] leading-relaxed text-secondary">
              From {topic.noteTitle}
              {lastPracticed ? ` · Last practiced ${lastPracticed}` : ''}
            </span>
            <span className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
              <span className={`inline-flex items-center gap-1.5 font-semibold ${status.textClass}`}>
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${status.dotClass}`} />
                {status.label}
              </span>
              <span className="text-secondary">
                {topic.correct} of {topic.attempts} correct
              </span>
              <span className="font-semibold text-on-surface">
                {topic.mastery}%{status.id === 'insufficient' ? ' so far' : ' mastery'}
              </span>
            </span>
          </button>
          <div className="mt-2">
            <MasteryBar topic={topic} status={status} />
          </div>
          </div>

          {status.id === 'needs-practice' && (
            <Button
              variant="primary"
              size="sm"
              className="hidden shrink-0 self-center md:inline-flex"
              onClick={() => practiceTopic(topic)}
            >
              Practice
            </Button>
          )}
        </div>

        {selected && (
          <div className="border-t border-outline-variant px-4 py-5 lg:hidden">
            <TopicDetail topic={topic} onPractice={practiceTopic} onAskAi={askAi} />
          </div>
        )}
      </li>
    );
  };

  const renderContent = () => {
    if (loading) return renderLoading();

    if (error) {
      return (
        <div className="pb-6">
          <ErrorBanner message={error.message} onRetry={retryReport} />
          <section className="mt-4 rounded-xl border border-dashed border-outline-variant bg-surface-container-lowest px-5 py-10 text-center">
            <h2 className="text-[18px] font-bold text-on-surface">Knowledge gaps could not be loaded</h2>
            <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-secondary">
              This is a loading problem, not an empty report.
            </p>
            <Button variant="primary" className="mt-6" onClick={retryReport}>
              Retry
            </Button>
          </section>
        </div>
      );
    }

    if (!topics.length) {
      return (
        <div className="pb-6">
          {renderEmpty()}
        </div>
      );
    }

    const overallPercent = counts.questions
      ? Math.round((counts.correct / counts.questions) * 100)
      : 0;
    const filters = [
      { id: 'needs-practice', label: 'Needs practice', count: counts.needsPractice },
      { id: 'all', label: 'All topics', count: counts.all },
      { id: 'strong', label: 'Strong', count: counts.strong },
    ];

    return (
      <>
        <div className="shrink-0">
          <p className="max-w-3xl text-[14px] leading-relaxed text-secondary">
            <strong className="font-semibold text-on-surface">
              {counts.needsPractice
                ? `${plural(counts.needsPractice, 'topic needs', 'topics need')} practice.`
                : 'No confirmed weak topics yet.'}
            </strong>{' '}
            Based on {plural(counts.questions, 'question', 'questions')} answered across {plural(counts.all, 'topic', 'topics')}: {counts.correct} correct ({overallPercent}%).
            {counts.insufficient > 0 && (
              <> {plural(counts.insufficient, 'topic needs', 'topics need')} at least {MIN_QUESTIONS_TO_JUDGE} questions before we can judge {counts.insufficient === 1 ? 'it' : 'them'} fairly.</>
            )}
          </p>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2" aria-label="Filter topics">
              {filters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filter === item.id}
                  onClick={() => chooseFilter(item.id)}
                  className={`min-h-[40px] rounded-lg border px-3.5 text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    filter === item.id
                      ? 'border-on-surface bg-action text-on-action'
                      : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:border-on-surface'
                  }`}
                >
                  {item.label} <span className={filter === item.id ? 'text-on-action/80' : 'text-secondary'}>({item.count})</span>
                </button>
              ))}
            </div>

            {topics.length > 8 && (
              <label className="relative block w-full sm:w-64">
                <span className="sr-only">Search topics</span>
                <Search aria-hidden="true" size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search topics or notes" placeholder="Search topics or notes"
                  className="min-h-[40px] w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pl-10 pr-3 text-[14px] text-on-surface placeholder:text-secondary"
                />
              </label>
            )}
          </div>
        </div>

        <div className="mt-5 pb-6">
          {renderReviewQueue()}

          <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-labelledby="topics-heading" className="min-w-0">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="topics-heading" className="text-[15px] font-bold text-on-surface">
                  {filter === 'needs-practice'
                    ? 'Practice these first'
                    : filter === 'strong'
                      ? 'Strong topics'
                      : 'All topics, weakest first'}
                </h2>
                <p className="text-[12px] text-secondary">
                  Showing {visibleTopics.length} of {topics.length}
                </p>
              </div>

              {visibleTopics.length ? (
                <ul className="space-y-3">
                  {visibleTopics.map(renderTopicRow)}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-lowest px-5 py-8 text-center">
                  <h3 className="text-[15px] font-bold text-on-surface">
                    {search.trim() ? 'No topics match your search' : 'Nothing in this group yet'}
                  </h3>
                  <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-secondary">
                    {search.trim()
                      ? `No topic or note matches "${search.trim()}".`
                      : filter === 'needs-practice'
                        ? 'No topic with enough answers is below 60% right now. Topics with fewer than 3 questions are under All topics.'
                        : 'A topic is strong after at least 3 questions with 80% or more correct.'}
                  </p>
                  {(search.trim() || filter !== 'all') && (
                    <Button
                      variant="secondary"
                      className="mt-5"
                      onClick={() => {
                        setSearch('');
                        chooseFilter('all');
                      }}
                    >
                      Show all topics
                    </Button>
                  )}
                </div>
              )}
            </section>

            {selectedTopic && (
              <aside className="sticky top-4 hidden min-w-0 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 lg:block" aria-label="Selected topic details">
                <TopicDetail topic={selectedTopic} onPractice={practiceTopic} onAskAi={askAi} />
              </aside>
            )}
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="text-left font-sans text-on-surface antialiased">
      <div className="shrink-0">
        <PageHeader
          icon={Brain}
          title="Knowledge Gaps"
          subtitle="See which topics need practice, based on your quiz answers"
        />
      </div>
      {renderContent()}
    </div>
  );
};

export default KnowledgeGaps;
