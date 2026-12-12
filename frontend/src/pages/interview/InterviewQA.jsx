import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Mic } from 'lucide-react';
import toast from 'react-hot-toast';
import { setupInterview, evaluateAnswer } from '../../api/careerApi';
import { handleApiError } from '../../utils/handleApiError';
import { formatDate } from '../../utils/formatDate';
import { ROUTES } from '../../constants/routes';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import PageHeader from '../../components/layout/PageHeader';
import VoiceAnswer from '../../components/interview/VoiceAnswer';
import { saveSessionState, loadSessionState } from '../../utils/sessionState';

const InterviewQA = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams();
  const restored = !location.state?.session ? loadSessionState(`pm_interview_${id}`) : null;
  const session = location.state?.session || restored?.session || null;

  // Guard: if no session and nothing restorable, back to setup
  useEffect(() => {
    if (!session) {
      navigate(ROUTES.INTERVIEW, { replace: true });
    }
  }, [session, navigate]);

  const [reviewed, setReviewed] = useState(() => restored?.reviewed ||
    Object.fromEntries((session?.qas || []).filter(q => q.reviewed).map(q => [q.id, true])));
  const [answers, setAnswers] = useState(restored?.answers || {});
  const [evaluations, setEvaluations] = useState(() => restored?.evaluations ||
    Object.fromEntries((session?.qas || []).filter(q => q.reviewed).map(q => [q.id,
      { score: q.score, feedback: q.feedback, modelAnswer: q.modelAnswer, rubric: q.rubric, userAnswer: q.userAnswer }])));

  useEffect(() => {
    if (session) saveSessionState(`pm_interview_${id}`, { session, reviewed, answers, evaluations });
  }, [session, reviewed, answers, evaluations, id]);
  const [evaluating, setEvaluating] = useState({});
  const [expanded, setExpanded] = useState({});
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);

  if (!session) return null;

  const qas = session.qas || [];
  const reviewedCount = Object.values(reviewed).filter(Boolean).length;
  const progressPercent = qas.length > 0 ? Math.round((reviewedCount / qas.length) * 100) : 0;

  const handleEvaluate = async (qa) => {
    const answerText = (answers[qa.id] || '').trim();
    if (!answerText) { toast.error('Write your answer first.'); return; }
    setEvaluating((prev) => ({ ...prev, [qa.id]: true }));
    try {
      const result = await evaluateAnswer({ sessionId: session.id, questionId: qa.id, answerText });
      result.userAnswer = result.userAnswer || answerText;
      setEvaluations((prev) => ({ ...prev, [qa.id]: result }));
      setReviewed((prev) => ({ ...prev, [qa.id]: true }));
    } catch (err) {
      toast.error(handleApiError(err).message || 'Evaluation failed. Please try again.');
    } finally {
      setEvaluating((prev) => ({ ...prev, [qa.id]: false }));
    }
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
    } catch {
      toast.error('Could not regenerate questions. Please try again.');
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
    <div className="space-y-6 font-sans antialiased text-on-surface animate-fade-up">
      <PageHeader
        icon={Mic}
        title={`${session.role} · ${session.experienceLevel}`}
        subtitle={`${qas.length} questions generated · ${formatDate(session.createdAt || new Date())}`}
        action={
          <div className="flex gap-2 select-none">
            <Button
              variant="secondary"
              onClick={() => setShowRegenConfirm(true)}
              disabled={isRegenerating}
              className="h-9 px-4 flex items-center gap-1.5 text-xs font-semibold"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-base">refresh</span>
              Regenerate
            </Button>
          </div>
        }
      />

      <div className="w-full max-w-4xl mx-auto px-4">

      {/* Progress Tracker */}
      <div className="flex items-center gap-4 mb-6 select-none">
        <span className="text-xs font-bold text-primary uppercase tracking-wider whitespace-nowrap">
          {reviewedCount} of {qas.length} reviewed
        </span>
        <div className="w-[300px] h-[6px] bg-primary-fixed rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 rounded-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          ></div>
        </div>
      </div>

      {/* Question Accordion List */}
      <section className="flex flex-col gap-3">
        {qas.map((qa, idx) => {
          const isExpanded = !!expanded[qa.id];
          const isReviewed = !!reviewed[qa.id];

          return (
            <article
              key={qa.id || idx}
              className="premium-card !p-0 border border-primary-fixed-dim/60 shadow-sm overflow-hidden bg-surface/90 hover:border-primary/30 transition-all duration-200"
            >
              {/* Accordion Trigger Header */}
              <div
                className="flex items-center min-h-[56px] py-2 px-4 cursor-pointer hover:bg-primary-fixed/20 transition-colors justify-between gap-3 select-none"
                onClick={() => toggleExpanded(qa.id)}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Badge variant={getCategoryVariant(qa.category)}>
                    {qa.category || 'Q'}
                  </Badge>
                  <h3 className="text-xs font-bold text-on-primary-fixed-variant truncate pr-1">
                    {qa.question}
                  </h3>
                </div>
                
                <div className="flex items-center gap-3 shrink-0">
                  {qa.difficulty && (
                    <span className="text-[12px] font-bold px-2 py-0.5 bg-primary-fixed/40 text-primary border border-primary-fixed-dim/30 rounded">
                      {qa.difficulty}
                    </span>
                  )}
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all ${
                      isReviewed
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-primary-fixed-dim bg-surface-container-lowest hover:border-primary hover:bg-primary-fixed/30'
                    }`}
                  >
                    {isReviewed && (
                      <span aria-hidden="true" className="material-symbols-outlined text-white text-[12px] font-bold">
                        check
                      </span>
                    )}
                  </div>
                  <span aria-hidden="true"
                    className={`material-symbols-outlined text-primary transition-transform duration-300 ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </div>
              </div>

              {/* Accordion Content Panel */}
              {isExpanded && (
                <div className="p-5 bg-primary-fixed/20 border-t border-primary-fixed-dim/40 animate-fade-up">
                  <p className="text-xs font-bold text-on-primary-fixed-variant mb-4 leading-relaxed">
                    {qa.question}
                  </p>
                  <hr className="border-t border-primary-fixed-dim/40 mb-4" />
                  {evaluations[qa.id] ? (
                    <>
                      {evaluations[qa.id].score != null && (
                        <p className="text-xs font-bold text-primary mb-2">
                          Score: {evaluations[qa.id].score} / 10
                          <span className="text-on-primary-fixed-variant font-semibold"> (overall match to the model answer)</span>
                        </p>
                      )}
                      {evaluations[qa.id].rubric && (
                        <div className="flex flex-wrap gap-2 mb-3" aria-label="Score breakdown">
                          {[['coverage', 'Coverage'], ['clarity', 'Clarity'], ['depth', 'Depth']].map(([key, label]) => (
                            evaluations[qa.id].rubric[key] != null && (
                              <span key={key} className="px-2.5 py-1 rounded-full bg-primary-fixed/60 border border-primary-fixed-dim/40 text-[12px] font-bold text-primary">
                                {label}: {evaluations[qa.id].rubric[key]} / 10
                              </span>
                            )
                          ))}
                        </div>
                      )}
                      {evaluations[qa.id].feedback && (
                        <p className="text-xs font-semibold text-on-primary-fixed-variant leading-relaxed max-w-3xl whitespace-pre-wrap mb-4 select-text">
                          {evaluations[qa.id].feedback}
                        </p>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-lg border border-primary-fixed-dim/50 bg-surface/90 p-4">
                          <span className="block text-[12px] font-bold tracking-wider text-primary uppercase mb-2">Your answer</span>
                          <p className="text-xs font-semibold text-on-primary-fixed-variant leading-relaxed whitespace-pre-wrap select-text">
                            {evaluations[qa.id].userAnswer || answers[qa.id] || 'Your submitted answer was not stored for this older session.'}
                          </p>
                        </div>
                        <div className="rounded-lg border border-emerald-300 bg-emerald-50/60 p-4">
                          <span className="block text-[12px] font-bold tracking-wider text-emerald-700 uppercase mb-2">Model answer</span>
                          <p className="text-xs font-semibold text-on-primary-fixed-variant leading-relaxed whitespace-pre-wrap select-text">
                            {evaluations[qa.id].modelAnswer}
                          </p>
                        </div>
                      </div>
                      <p className="text-[12px] font-semibold text-on-primary-fixed-variant mt-3">
                        This question is scored once, so the model answer cannot be resubmitted. Use Regenerate for a fresh set to retry.
                      </p>
                    </>
                  ) : (
                    <>
                      <label className="block text-[12px] font-bold tracking-wider text-primary uppercase mb-2" htmlFor={`answer-${qa.id}`}>
                        YOUR ANSWER
                      </label>
                      <VoiceAnswer
                        question={qa.question}
                        onTranscript={(text) => text && setAnswers((prev) => ({
                          ...prev,
                          [qa.id]: prev[qa.id] ? `${prev[qa.id]} ${text}` : text,
                        }))}
                      />
                      <textarea
                        id={`answer-${qa.id}`}
                        value={answers[qa.id] || ''}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [qa.id]: e.target.value }))}
                        rows={4}
                        maxLength={8000}
                        className="w-full text-xs font-semibold text-on-primary-fixed-variant bg-surface/90 border border-primary-fixed-dim/60 rounded-lg p-3 mb-3"
                        placeholder="Type your answer, then get AI feedback and see the model answer."
                      />
                      <Button
                        variant="primary"
                        onClick={() => handleEvaluate(qa)}
                        disabled={!!evaluating[qa.id]}
                        className="h-9 px-4 text-xs font-semibold"
                      >
                        {evaluating[qa.id] ? 'Evaluating...' : 'Evaluate my answer'}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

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
