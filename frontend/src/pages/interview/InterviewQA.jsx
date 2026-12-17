import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Mic } from 'lucide-react';
import toast from 'react-hot-toast';
import { setupInterview, evaluateAnswer, getInterviewHistory } from '../../api/careerApi';
import { handleApiError, isTimeoutError, operationErrorMessage } from '../../utils/handleApiError';
import { formatDate } from '../../utils/formatDate';
import { ROUTES } from '../../constants/routes';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import MarkdownText from '../../components/ui/MarkdownText';
import PageHeader from '../../components/layout/PageHeader';
import VoiceAnswer from '../../components/interview/VoiceAnswer';
import { saveSessionState, loadSessionState, clearSessionState } from '../../utils/sessionState';

const InterviewQA = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams();
  // Always load saved progress for this session ID, even when the
  // session arrives via router state (history row click), or typed
  // answers are dropped and then overwritten by the save effect.
  const saved = loadSessionState(`pm_interview_${id}`);
  const restored = saved?.session && String(saved.session.id || saved.session._id || id) === String(id)
    ? saved
    : null;
  const session = location.state?.session || restored?.session || null;

  // Guard: if no session and nothing restorable, back to setup
  useEffect(() => {
    if (!session) {
      navigate(ROUTES.INTERVIEW, { replace: true });
    }
  }, [session, navigate]);

  const [reviewed, setReviewed] = useState(() => ({
    ...(restored?.reviewed || {}),
    ...Object.fromEntries((session?.qas || []).filter(q => q.reviewed).map(q => [q.id, true])),
  }));
  const [answers, setAnswers] = useState(restored?.answers || {});
  // Server-reviewed results win over any older saved copy.
  const [evaluations, setEvaluations] = useState(() => ({
    ...(restored?.evaluations || {}),
    ...Object.fromEntries((session?.qas || []).filter(q => q.reviewed).map(q => [q.id,
      { score: q.score, feedback: q.feedback, modelAnswer: q.modelAnswer, rubric: q.rubric, userAnswer: q.userAnswer }])),
  }));

  useEffect(() => {
    if (session) saveSessionState(`pm_interview_${id}`, { session, reviewed, answers, evaluations });
  }, [session, reviewed, answers, evaluations, id]);

  // All questions open by default so the whole test can be answered in
  // one pass before the single Evaluate button at the bottom.
  const [expanded, setExpanded] = useState(() =>
    Object.fromEntries((session?.qas || []).map(q => [q.id, true])));
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [evaluatingAll, setEvaluatingAll] = useState(false);
  const [evalProgress, setEvalProgress] = useState(null); // { done, total }
  const [failures, setFailures] = useState({}); // questionId -> message
  const [highlightId, setHighlightId] = useState(null);
  const questionRefs = useRef({});

  if (!session) return null;

  const qas = session.qas || [];
  const isEvaluated = (qa) => !!evaluations[qa.id] || !!reviewed[qa.id];
  const hasAnswer = (qa) => isEvaluated(qa) || !!(answers[qa.id] || '').trim();
  const answeredCount = qas.filter(hasAnswer).length;
  const unevaluated = qas.filter((qa) => !isEvaluated(qa));
  const missing = unevaluated.filter((qa) => !(answers[qa.id] || '').trim());
  const failedIds = unevaluated.filter((qa) => failures[qa.id]);
  const allEvaluated = qas.length > 0 && unevaluated.length === 0;
  const progressPercent = qas.length > 0 ? Math.round((answeredCount / qas.length) * 100) : 0;
  const scored = qas.map((qa) => evaluations[qa.id]?.score).filter((s) => s != null);
  const averageScore = scored.length
    ? (scored.reduce((sum, s) => sum + s, 0) / scored.length).toFixed(1)
    : null;
  const typedUnevaluated = unevaluated.filter((qa) => (answers[qa.id] || '').trim()).length;

  const jumpToQuestion = (qa) => {
    setExpanded((prev) => ({ ...prev, [qa.id]: true }));
    setHighlightId(qa.id);
    // Wait for the panel to open before scrolling and focusing.
    requestAnimationFrame(() => {
      questionRefs.current[qa.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById(`answer-${qa.id}`)?.focus({ preventScroll: true });
    });
  };

  // One evaluation for the whole test. The backend evaluates per
  // question (quota and one-shot 409 rules live there), so this runs
  // sequentially: successes are kept, failures are listed and only
  // those are retried. Already evaluated questions are never resent.
  const handleEvaluateAll = async () => {
    if (evaluatingAll || missing.length > 0 || unevaluated.length === 0) return;
    const queue = [...unevaluated];
    setEvaluatingAll(true);
    setHighlightId(null);
    let succeeded = 0;
    const failedNow = [];
    const alreadyDone = []; // 409: evaluated elsewhere or by a timed-out request
    for (let i = 0; i < queue.length; i += 1) {
      const qa = queue[i];
      setEvalProgress({ done: i, total: queue.length });
      const answerText = (answers[qa.id] || '').trim();
      try {
        const result = await evaluateAnswer({ sessionId: session.id, questionId: qa.id, answerText });
        result.userAnswer = result.userAnswer || answerText;
        setEvaluations((prev) => ({ ...prev, [qa.id]: result }));
        setReviewed((prev) => ({ ...prev, [qa.id]: true }));
        setFailures((prev) => {
          const next = { ...prev };
          delete next[qa.id];
          return next;
        });
        succeeded += 1;
      } catch (err) {
        const { message, status } = handleApiError(err);
        if (status === 409 && /already been evaluated/i.test(message)) {
          // Already scored on the server (another tab, or an earlier
          // request that timed out here but completed there). Retrying
          // can only 409 again, so recover the saved result below
          // instead of leaving a retry-into-409 dead end.
          alreadyDone.push({ qa, answerText });
          continue;
        }
        failedNow.push(qa);
        setFailures((prev) => ({
          ...prev,
          [qa.id]: status === 409
            ? 'This question is already being evaluated. Wait a moment, then retry.'
            : isTimeoutError(err)
              ? 'Evaluation took longer than expected and may still finish on the server. Retry in a moment: if it already scored, the saved result will be loaded instead of scoring twice.'
              : (message || 'Evaluation failed. Please try again.'),
        }));
      }
    }
    // Recover the saved results for already-evaluated questions from
    // history. If that read fails, still mark them evaluated (with no
    // invented score) so they leave the retry queue for good.
    let recovered = 0;
    if (alreadyDone.length > 0) {
      let serverQas = [];
      try {
        const history = await getInterviewHistory(1, 50);
        const serverSession = (Array.isArray(history) ? history : [])
          .find((s) => String(s.id) === String(session.id));
        serverQas = serverSession?.qas || [];
      } catch { /* placeholder recovery below */ }
      const recoveredEvals = {};
      for (const { qa, answerText } of alreadyDone) {
        const serverQa = serverQas.find((q) => String(q.id) === String(qa.id) && q.reviewed);
        recoveredEvals[qa.id] = serverQa
          ? { score: serverQa.score, feedback: serverQa.feedback, modelAnswer: serverQa.modelAnswer, rubric: serverQa.rubric, userAnswer: serverQa.userAnswer || answerText }
          : { alreadyEvaluated: true, userAnswer: answerText };
        recovered += 1;
      }
      setEvaluations((prev) => ({ ...prev, ...recoveredEvals }));
      setReviewed((prev) => ({
        ...prev,
        ...Object.fromEntries(alreadyDone.map(({ qa }) => [qa.id, true])),
      }));
      setFailures((prev) => {
        const next = { ...prev };
        for (const { qa } of alreadyDone) delete next[qa.id];
        return next;
      });
    }
    setEvalProgress(null);
    setEvaluatingAll(false);
    if (failedNow.length === 0) {
      toast.success(recovered > 0
        ? `${succeeded + recovered} answers evaluated. ${recovered} had already been scored, so the saved ${recovered === 1 ? 'result was' : 'results were'} loaded.`
        : `All ${succeeded} answers evaluated.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (succeeded + recovered > 0) {
      toast.error(`${succeeded + recovered} evaluated, ${failedNow.length} failed. Your successful scores are kept. Retry evaluates only the failed questions.`);
    } else {
      toast.error('Evaluation failed. Your answers are still here, please try again.');
    }
  };

  const handleExit = () => {
    if (evaluatingAll) return;
    if (typedUnevaluated > 0) {
      setShowExitConfirm(true);
      return;
    }
    clearSessionState(`pm_interview_${id}`);
    navigate(ROUTES.INTERVIEW);
  };

  const confirmExit = () => {
    setShowExitConfirm(false);
    clearSessionState(`pm_interview_${id}`);
    navigate(ROUTES.INTERVIEW);
  };

  const toggleExpanded = (questionId) => {
    setExpanded((prev) => ({ ...prev, [questionId]: !prev[questionId] }));
  };

  const handleRegenerateConfirm = async () => {
    setIsRegenerating(true);
    setShowRegenConfirm(false);
    try {
      const newSession = await setupInterview({
        role: session.role,
        experienceLevel: session.experienceLevel,
        specialization: session.specialization,
        count: qas.length
      });
      toast.success('Questions regenerated successfully!');
      navigate(ROUTES.INTERVIEW_QA.replace(':id', newSession.id), {
        state: { session: newSession },
        replace: true
      });
    } catch (err) {
      toast.error(operationErrorMessage(err,
        'Regeneration took longer than expected and may still finish on the server. Check Interview History before regenerating again, so you do not spend quota twice.'));
    } finally {
      setIsRegenerating(false);
    }
  };

  const getCategoryVariant = (cat) => {
    const clean = (cat || '').toLowerCase();
    if (clean.includes('technical')) return 'brand';
    if (clean.includes('behavioral')) return 'warning';
    return 'gray';
  };

  return (
    <div className="space-y-5 font-sans antialiased text-on-surface">
      <PageHeader
        className="max-w-4xl mx-auto w-full px-4"
        icon={Mic}
        title={`${session.role} · ${session.experienceLevel}`}
        subtitle={`${qas.length} questions generated · ${formatDate(session.createdAt || new Date())}`}
        action={
          <div className="flex gap-2 ">
            <Button
              variant="secondary"
              onClick={() => setShowRegenConfirm(true)}
              disabled={isRegenerating || evaluatingAll}
              className="h-9 px-4 flex items-center gap-1.5 text-[13px] font-semibold"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-base">refresh</span>
              Regenerate
            </Button>
          </div>
        }
      />

      <div className="w-full max-w-4xl mx-auto px-4 pb-4">

      {/* Progress Tracker */}
      <div className="flex items-center gap-4 mb-2">
        <span className="text-[13px] font-bold text-on-surface whitespace-nowrap">
          {answeredCount} of {qas.length} answered
        </span>
        <div
          className="flex-1 max-w-[300px] h-[6px] bg-surface-container rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={answeredCount}
          aria-valuemin={0}
          aria-valuemax={qas.length}
          aria-label="Questions answered"
        >
          <div
            className="h-full bg-accent rounded-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          ></div>
        </div>
      </div>
      {!allEvaluated && (
        <p className="text-[13px] font-semibold text-secondary mb-6">
          Answer every question, then use the one Evaluate button at the bottom. Model answers stay hidden until then.
        </p>
      )}

      {/* Completed summary */}
      {allEvaluated && (
        <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-5 mb-6">
          <p className="text-[15px] font-bold text-on-surface">
            {averageScore != null ? (
              <>Test complete. Average score {averageScore} / 10
              <span className="text-secondary font-semibold"> across {scored.length} of {qas.length} questions</span></>
            ) : (
              <>Test complete. Every question was already evaluated, so the saved results are in your interview history.</>
            )}
          </p>
          <p className="text-[13px] font-semibold text-secondary mt-1">
            Review your feedback and the model answers below, or start a new interview.
          </p>
          <Button
            variant="primary"
            onClick={() => navigate(ROUTES.INTERVIEW)}
            className="mt-4 h-10 px-4 text-[13px] font-semibold"
          >
            Start a new interview
          </Button>
        </div>
      )}

      {/* Question Accordion List */}
      <section className="flex flex-col gap-3">
        {qas.map((qa, idx) => {
          const isExpanded = !!expanded[qa.id];
          const evaluated = isEvaluated(qa);
          const answered = hasAnswer(qa);

          return (
            <article
              key={qa.id || idx}
              ref={(el) => { questionRefs.current[qa.id] = el; }}
              className={`premium-card !p-0 border shadow-sm overflow-hidden bg-surface-container-lowest transition-all duration-200 ${
                highlightId === qa.id && !answered
                  ? 'border-error ring-2 ring-error/40'
                  : 'border-outline-variant hover:border-on-surface'
              }`}
            >
              {/* Accordion Trigger Header */}
              <button
                type="button"
                className="w-full flex items-center min-h-[56px] py-2 px-4 cursor-pointer hover:bg-surface-container transition-colors justify-between gap-3 text-left"
                onClick={() => toggleExpanded(qa.id)}
                aria-expanded={isExpanded}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-[12px] font-bold text-secondary shrink-0">Q{idx + 1}</span>
                  <Badge variant={getCategoryVariant(qa.category)}>
                    {qa.category || 'Q'}
                  </Badge>
                  <h3 className="text-[13px] font-bold text-secondary truncate pr-1">
                    {qa.question}
                  </h3>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {qa.difficulty && (
                    <span className="text-[12px] font-bold px-2 py-0.5 bg-surface-container text-on-surface border border-outline-variant rounded">
                      {qa.difficulty}
                    </span>
                  )}
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all ${
                      answered
                        ? 'border-on-surface bg-action text-on-action shadow-sm'
                        : 'border-outline bg-surface-container-lowest'
                    }`}
                    aria-label={evaluated ? 'Evaluated' : answered ? 'Answered' : 'Not answered yet'}
                    title={evaluated ? 'Evaluated' : answered ? 'Answered' : 'Not answered yet'}
                  >
                    {answered && (
                      <span aria-hidden="true" className="material-symbols-outlined text-white text-[12px] font-bold">
                        check
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true"
                    className={`material-symbols-outlined text-on-surface transition-transform duration-300 ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </div>
              </button>

              {/* Accordion Content Panel */}
              {isExpanded && (
                <div className="p-5 bg-surface-container border-t border-outline-variant">
                  <p className="text-[13px] font-bold text-secondary mb-4 leading-relaxed">
                    {qa.question}
                  </p>
                  <hr className="border-t border-outline-variant mb-4" />
                  {evaluations[qa.id] ? (
                    evaluations[qa.id].alreadyEvaluated ? (
                    <>
                      <p className="text-[13px] font-bold text-on-surface mb-2">
                        This question was already evaluated, so it cannot be scored again.
                      </p>
                      <p className="text-[13px] font-semibold text-secondary leading-relaxed max-w-3xl mb-4">
                        Its saved score and feedback are in your interview history. It will not be sent for evaluation again.
                      </p>
                      <div className="rounded-lg border border-outline/50 bg-surface-container-lowest p-4 mb-4">
                        <span className="block text-[12px] font-bold tracking-wider text-on-surface uppercase mb-2">Your answer</span>
                        <p className="text-[13px] font-semibold text-secondary leading-relaxed whitespace-pre-wrap select-text">
                          {evaluations[qa.id].userAnswer || answers[qa.id] || 'Your submitted answer was not stored for this session.'}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => navigate(ROUTES.INTERVIEW_HISTORY)}
                        className="h-10 px-4 text-[13px] font-semibold"
                      >
                        View interview history
                      </Button>
                    </>
                    ) : (
                    <>
                      {evaluations[qa.id].score != null && (
                        <p className="text-[13px] font-bold text-on-surface mb-2">
                          Score: {evaluations[qa.id].score} / 10
                          <span className="text-secondary font-semibold"> (overall match to the model answer)</span>
                        </p>
                      )}
                      {evaluations[qa.id].rubric && (
                        <div className="flex flex-wrap gap-2 mb-3" aria-label="Score breakdown">
                          {[['coverage', 'Coverage'], ['clarity', 'Clarity'], ['depth', 'Depth']].map(([key, label]) => (
                            evaluations[qa.id].rubric[key] != null && (
                              <span key={key} className="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant text-[12px] font-bold text-on-surface">
                                {label}: {evaluations[qa.id].rubric[key]} / 10
                              </span>
                            )
                          ))}
                        </div>
                      )}
                      {evaluations[qa.id].feedback && (
                        <div className="text-[13px] font-semibold text-secondary leading-relaxed max-w-3xl mb-4 select-text">
                          <MarkdownText text={evaluations[qa.id].feedback} />
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-lg border border-outline/50 bg-surface-container-lowest p-4">
                          <span className="block text-[12px] font-bold tracking-wider text-on-surface uppercase mb-2">Your answer</span>
                          <p className="text-[13px] font-semibold text-secondary leading-relaxed whitespace-pre-wrap select-text">
                            {evaluations[qa.id].userAnswer || answers[qa.id] || 'Your submitted answer was not stored for this older session.'}
                          </p>
                        </div>
                        <div className="rounded-lg border border-success/30 bg-success-light/60 p-4">
                          <span className="block text-[12px] font-bold tracking-wider text-success uppercase mb-2">Model answer</span>
                          <div className="text-[13px] font-semibold text-secondary leading-relaxed select-text">
                            <MarkdownText text={evaluations[qa.id].modelAnswer} />
                          </div>
                        </div>
                      </div>
                      <p className="text-[12px] font-semibold text-secondary mt-3">
                        This question is scored once, so the model answer cannot be resubmitted. Use Regenerate for a fresh set to retry.
                      </p>
                    </>
                    )
                  ) : (
                    <>
                      <label className="block text-[12px] font-bold tracking-wider text-on-surface uppercase mb-2" htmlFor={`answer-${qa.id}`}>
                        YOUR ANSWER
                      </label>
                      <VoiceAnswer
                        question={qa.question}
                        disabled={evaluatingAll}
                        onTranscript={(text) => text && setAnswers((prev) => ({
                          ...prev,
                          [qa.id]: prev[qa.id] ? `${prev[qa.id]} ${text}` : text,
                        }))}
                      />
                      <textarea
                        id={`answer-${qa.id}`}
                        value={answers[qa.id] || ''}
                        onChange={(e) => {
                          setAnswers((prev) => ({ ...prev, [qa.id]: e.target.value }));
                          if (highlightId === qa.id && e.target.value.trim()) setHighlightId(null);
                        }}
                        rows={4}
                        maxLength={8000}
                        disabled={evaluatingAll}
                        className="w-full text-[13px] font-semibold text-secondary bg-surface-container-lowest border border-outline-variant rounded-lg p-3 disabled:opacity-60"
                        placeholder="Type your answer. Feedback and the model answer appear after you evaluate the whole test."
                      />
                      {failures[qa.id] && (
                        <p role="alert" className="text-[12px] font-bold text-error mt-2">
                          Evaluation failed for this question: {failures[qa.id]}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Bottom action bar: the only Evaluate button on the page */}
      {!allEvaluated && (
        <div className="sticky bottom-[84px] lg:bottom-4 z-20 mt-6 rounded-xl border border-outline-variant bg-surface-container-lowest shadow-lg p-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-bold text-on-surface" aria-live="polite">
                {evaluatingAll && evalProgress
                  ? `Evaluating ${Math.min(evalProgress.done + 1, evalProgress.total)} of ${evalProgress.total}...`
                  : missing.length > 0
                    ? `Answer all ${qas.length} questions to evaluate (${missing.length} left)`
                    : failedIds.length > 0
                      ? `${failedIds.length} ${failedIds.length === 1 ? 'question' : 'questions'} failed. Retry evaluates only those.`
                      : `All ${qas.length} answered. Ready to evaluate.`}
              </p>
              {missing.length > 0 && !evaluatingAll && (
                <button
                  type="button"
                  onClick={() => jumpToQuestion(missing[0])}
                  className="text-[12px] font-bold text-primary underline underline-offset-2 mt-0.5"
                >
                  Go to first unanswered question
                </button>
              )}
            </div>
            <div className="flex gap-2 shrink-0">
              <Button
                variant="secondary"
                onClick={handleExit}
                disabled={evaluatingAll}
                className="h-11 px-4 text-[13px] font-semibold !text-error !border-error/50 hover:!bg-error/10"
              >
                Exit test
              </Button>
              <Button
                variant="primary"
                onClick={handleEvaluateAll}
                disabled={evaluatingAll || missing.length > 0}
                loading={evaluatingAll}
                className="h-11 px-5 text-[13px] font-semibold"
              >
                {evaluatingAll
                  ? 'Evaluating...'
                  : failedIds.length > 0
                    ? `Retry failed (${failedIds.length})`
                    : 'Evaluate all answers'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirm Dialog */}
      <ConfirmDialog
        open={showExitConfirm}
        title="Exit this test?"
        body={`You have ${typedUnevaluated} answered ${typedUnevaluated === 1 ? 'question' : 'questions'} that ${typedUnevaluated === 1 ? 'has' : 'have'} not been evaluated. Those answers will be lost. The session itself stays in your interview history.`}
        confirmLabel="Exit test"
        cancelLabel="Keep answering"
        danger={true}
        onConfirm={confirmExit}
        onCancel={() => setShowExitConfirm(false)}
      />

      {/* Regeneration Confirm Dialog */}
      <ConfirmDialog
        open={showRegenConfirm}
        title="Regenerate questions?"
        body="The current questions will be replaced."
        confirmLabel="Regenerate"
        danger={true}
        onConfirm={handleRegenerateConfirm}
        onCancel={() => setShowRegenConfirm(false)}
      />
      </div>
    </div>
  );
};

export default InterviewQA;
