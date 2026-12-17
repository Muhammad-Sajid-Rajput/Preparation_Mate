import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, ArrowRight, Flag } from 'lucide-react';
import * as quizzesApi from '../../api/quizzesApi';
import { ROUTES } from '../../constants/routes';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useAuth } from '../../hooks/useAuth';
import { saveSessionState, loadSessionState, clearSessionState } from '../../utils/sessionState';

const normalizeQuestion = (raw, index) => ({
  ...raw,
  id: raw?.id || raw?._id ? String(raw.id || raw._id) : String(index),
  questionText: raw?.questionText || raw?.text || '',
  options: (raw?.options || []).map((opt, idx) => (
    typeof opt === 'string'
      ? { id: String(idx), text: opt }
      : { id: opt.id !== undefined && opt.id !== null ? String(opt.id) : String(idx), text: opt.text || '' }
  )),
});

const QuizTaking = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams();
  // Always load the saved attempt for this quiz ID, even when the quiz
  // also arrives via router state (Resume used to pass the quiz that
  // way, which skipped the restore, restarted blank, and then the
  // save effect below overwrote the saved answers with the blank
  // state). Saved progress only applies to the same quiz.
  const saved = loadSessionState(`pm_quiz_taking_${id}`);
  const restored = saved?.quiz && String(saved.quiz.id || saved.quiz._id || id) === String(id)
    ? saved
    : null;
  const quiz = location.state?.quiz || restored?.quiz || null;
  const { refreshUser } = useAuth();

  const [currentIndex, setCurrentIndex] = useState(() => {
    const total = quiz?.questions?.length || 0;
    const savedIndex = Number.isInteger(restored?.currentIndex) ? restored.currentIndex : 0;
    return total > 0 ? Math.min(Math.max(savedIndex, 0), total - 1) : 0;
  });
  const [answers, setAnswers] = useState(restored?.answers || {});
  const [flagged, setFlagged] = useState(restored?.flagged || {});
  const [startedAt] = useState(restored?.startedAt || Date.now());
  const [elapsed, setElapsed] = useState(() => Math.floor((Date.now() - (restored?.startedAt || Date.now())) / 1000));
  const [submitting, setSubmitting] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    if (!quiz) navigate('/app/quizzes', { replace: true });
  }, [quiz, navigate]);

  useEffect(() => {
    if (quiz) saveSessionState(`pm_quiz_taking_${id}`, { quiz, answers, flagged, currentIndex, startedAt });
  }, [quiz, answers, flagged, currentIndex, startedAt, id]);

  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  const questions = useMemo(
    () => (quiz?.questions || []).map((q, i) => normalizeQuestion(q, i)),
    [quiz]
  );
  const totalQuestions = questions.length;
  const currentQuestion = questions[currentIndex] || null;
  const answeredCount = questions.filter((q) => answers[q.id] !== undefined).length;
  const progress = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
  const flaggedCount = questions.filter((q) => flagged[q.id]).length;

  const goTo = useCallback((index) => {
    setReviewing(false);
    setCurrentIndex(Math.min(Math.max(index, 0), Math.max(totalQuestions - 1, 0)));
  }, [totalQuestions]);

  const handleNext = useCallback(() => {
    if (currentIndex < totalQuestions - 1) goTo(currentIndex + 1);
    else setReviewing(true);
  }, [currentIndex, totalQuestions, goTo]);

  const handlePrev = useCallback(() => goTo(currentIndex - 1), [currentIndex, goTo]);

  const selectOption = useCallback((optionId) => {
    if (!currentQuestion) return;
    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: optionId }));
  }, [currentQuestion]);

  const toggleFlag = useCallback(() => {
    if (!currentQuestion) return;
    setFlagged((prev) => ({ ...prev, [currentQuestion.id]: !prev[currentQuestion.id] }));
  }, [currentQuestion]);

  // Keyboard: A-D or 1-4 select, arrows move, F flags, Enter next/review.
  useEffect(() => {
    const onKey = (e) => {
      if (submitting || showExitConfirm) return;
      if (e.target?.closest?.('input, textarea, select')) return;
      const key = e.key.toLowerCase();
      if (reviewing) {
        if (key === 'escape') setReviewing(false);
        return;
      }
      if (!currentQuestion) return;
      const letterIndex = ['a', 'b', 'c', 'd', 'e'].indexOf(key);
      const numberIndex = ['1', '2', '3', '4', '5'].indexOf(key);
      const optionIndex = letterIndex >= 0 ? letterIndex : numberIndex;
      if (optionIndex >= 0 && currentQuestion.options[optionIndex]) {
        selectOption(currentQuestion.options[optionIndex].id);
      } else if (key === 'arrowright' || key === 'enter') {
        e.preventDefault();
        handleNext();
      } else if (key === 'arrowleft') {
        handlePrev();
      } else if (key === 'f') {
        toggleFlag();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentQuestion, handleNext, handlePrev, selectOption, toggleFlag, submitting, showExitConfirm, reviewing]);

  if (!quiz) return null;

  const formatElapsed = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const results = await quizzesApi.submitQuiz(quiz.id, answers);
      clearSessionState(`pm_quiz_taking_${id}`);
      refreshUser().catch(() => {});
      navigate(ROUTES.QUIZ_RESULTS.replace(':id', quiz.id), { state: { results, quiz } });
    } catch (err) {
      if (err?.response?.status === 409) {
        clearSessionState(`pm_quiz_taking_${id}`);
        toast.error('This quiz was already submitted and cannot be submitted again. Generate a new quiz to practise.');
        navigate(ROUTES.QUIZZES, { replace: true });
      } else {
        toast.error('Could not save results. Please try again.');
        setSubmitting(false);
      }
    }
  };

  const paletteButton = (q, i) => {
    const answered = answers[q.id] !== undefined;
    const isFlagged = Boolean(flagged[q.id]);
    const isCurrent = i === currentIndex && !reviewing;
    return (
      <button
        key={q.id}
        onClick={() => goTo(i)}
        aria-label={`Question ${i + 1}${answered ? ', answered' : ', not answered'}${isFlagged ? ', flagged' : ''}`}
        aria-current={isCurrent ? 'true' : undefined}
        className={`relative w-10 h-10 rounded-lg border text-[13px] font-bold transition-all ${
          isCurrent
            ? 'bg-action text-on-action border-on-surface'
            : answered
              ? 'bg-surface-container text-on-surface border-on-surface'
              : 'bg-surface-container-lowest text-secondary border-outline hover:border-on-surface'
        }`}
      >
        {i + 1}
        {isFlagged && <span aria-hidden="true" className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-warning border border-white" />}
      </button>
    );
  };

  return (
    <div className="bg-background w-full py-1 px-4 flex flex-col justify-start">
      <div className="mx-auto w-full max-w-[780px] text-left">
        <div className="bg-surface-container-lowest border border-outline rounded-xl overflow-hidden flex flex-col">
          <div className="bg-surface-container-lowest px-6 py-3 border-b border-outline flex items-center justify-between gap-3 flex-wrap">
            <div className="flex flex-col justify-center text-left min-w-0">
              <span className="text-[15px] font-bold text-on-surface truncate max-w-[400px]">
                {quiz.title || quiz.subject || 'Quiz'}
              </span>
              <span className="text-[12px] text-secondary mt-0.5">
                {reviewing ? 'Review before submitting' : `Question ${currentIndex + 1} of ${totalQuestions}`}
                {' · '}{answeredCount} of {totalQuestions} answered
                {flaggedCount > 0 ? ` · ${flaggedCount} flagged` : ''}
                {' · '}{formatElapsed(elapsed)}
              </span>
            </div>
            <button
              onClick={() => setShowExitConfirm(true)}
              className="bg-surface-container-lowest border border-outline text-secondary rounded-[8px] px-[14px] py-[6px] text-[12px] font-medium transition-colors hover:border-error hover:text-error"
            >
              Exit Quiz
            </button>
          </div>

          <div className="w-full h-[4px] bg-surface-container flex" role="progressbar" aria-valuenow={answeredCount} aria-valuemin={0} aria-valuemax={totalQuestions} aria-label="Questions answered">
            <div className="h-full bg-action rounded-r-[2px] transition-all duration-300 ease-out" style={{ width: `${progress}%` }} />
          </div>

          {/* Question palette */}
          <div className="px-5 pt-4 flex flex-wrap gap-2" aria-label="Question palette">
            {questions.map(paletteButton)}
          </div>
          <p className="hidden px-5 pt-2 text-[12px] sm:block text-secondary font-medium">
            Keys: A to D or 1 to 4 to answer, arrow keys to move, F to flag. You can skip a question and come back.
          </p>

          {reviewing ? (
            <div className="px-5 py-5">
              <h2 className="text-[16px] font-semibold text-on-surface">Ready to submit?</h2>
              <p className="text-[13px] text-secondary font-medium mt-1">
                {answeredCount} of {totalQuestions} answered.
                {totalQuestions - answeredCount > 0
                  ? ` ${totalQuestions - answeredCount} unanswered will count as skipped.`
                  : ' Every question is answered.'}
                {flaggedCount > 0 ? ` ${flaggedCount} flagged for review.` : ''}
                {' '}Each quiz can be submitted once.
              </p>
              <ul className="mt-4 space-y-2">
                {questions.map((q, i) => (
                  <li key={q.id}>
                    <button onClick={() => goTo(i)} className="w-full text-left flex items-center gap-3 p-3 rounded-lg border border-outline hover:border-on-surface transition-all">
                      <span className={`w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${answers[q.id] !== undefined ? 'bg-surface-container text-on-surface' : 'bg-warning-light text-warning'}`}>
                        {i + 1}
                      </span>
                      <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-on-surface">{q.questionText}</span>
                      <span className="text-[12px] font-bold text-secondary shrink-0">
                        {answers[q.id] !== undefined ? 'Answered' : 'Skipped'}{flagged[q.id] ? ' · Flagged' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : currentQuestion && (
            <div className="bg-surface-container-lowest">
              <div className="px-5 pt-6 pb-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="inline-block bg-surface-container text-on-surface border border-outline rounded-[6px] px-2.5 py-[3px] text-[12px] font-medium">
                    {currentQuestion.topic || 'General Topic'}
                  </span>
                  <button
                    onClick={toggleFlag}
                    aria-pressed={Boolean(flagged[currentQuestion.id])}
                    className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border text-[12px] font-bold transition-all ${
                      flagged[currentQuestion.id]
                        ? 'bg-warning-light border-warning text-warning'
                        : 'bg-surface-container-lowest border-outline text-secondary hover:border-warning hover:text-warning'
                    }`}
                  >
                    <Flag size={14} /> {flagged[currentQuestion.id] ? 'Flagged' : 'Flag for review'}
                  </button>
                </div>
                <h2 className="mt-2.5 text-[18px] font-semibold text-on-surface leading-relaxed select-text">
                  {currentQuestion.questionText}
                </h2>
              </div>

              <div className="px-5 pb-6 flex flex-col gap-2.5" role="radiogroup" aria-label="Answer options">
                {currentQuestion.options.map((option, idx) => {
                  const userSelected = answers[currentQuestion.id] === option.id;
                  const letter = String.fromCharCode(65 + idx);
                  return (
                    <button
                      key={option.id}
                      role="radio"
                      aria-checked={userSelected}
                      onClick={() => selectOption(option.id)}
                      disabled={submitting}
                      className={`w-full text-left flex items-center gap-3 p-3 px-4 border rounded-lg transition-all duration-150 active:scale-[0.99] cursor-pointer min-h-[44px] ${
                        userSelected ? 'bg-surface-container border-on-surface' : 'bg-background border-outline hover:bg-surface-container'
                      }`}
                    >
                      <span className={`w-[24px] h-[24px] rounded-full flex items-center justify-center text-[12px] font-semibold flex-shrink-0 ${userSelected ? 'bg-action text-on-action' : 'bg-surface-container text-secondary'}`}>
                        {letter}
                      </span>
                      <span className="text-[15px] leading-relaxed text-on-surface select-text">{option.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <footer className="border-t border-outline px-6 py-4 flex items-center justify-between bg-surface-container-lowest gap-3 flex-wrap">
            <button
              onClick={reviewing ? () => setReviewing(false) : handlePrev}
              disabled={(!reviewing && currentIndex === 0) || submitting}
              className="bg-transparent border-none flex items-center gap-1.5 text-[14px] font-semibold text-secondary transition-colors hover:text-on-surface disabled:opacity-35 disabled:pointer-events-none cursor-pointer min-h-[44px]"
            >
              <ArrowLeft size={16} /> {reviewing ? 'Back to questions' : 'Previous'}
            </button>

            <div className="flex items-center gap-2">
              {!reviewing && currentQuestion && answers[currentQuestion.id] === undefined && (
                <button onClick={handleNext} disabled={submitting} className="px-4 py-2.5 text-[14px] font-semibold text-secondary hover:text-on-surface min-h-[44px]">
                  Skip
                </button>
              )}
              {reviewing ? (
                <button
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="bg-action text-on-action rounded-[8px] px-6 py-2.5 text-[14px] font-semibold flex items-center gap-1.5 transition-colors hover:bg-action/85 disabled:opacity-50 cursor-pointer min-h-[44px]"
                >
                  {submitting ? 'Submitting...' : 'Submit Quiz'} <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  onClick={handleNext}
                  disabled={submitting}
                  className="bg-action text-on-action rounded-[8px] px-6 py-2.5 text-[14px] font-semibold flex items-center gap-1.5 transition-colors hover:bg-action/85 disabled:opacity-50 cursor-pointer min-h-[44px]"
                >
                  {currentIndex === totalQuestions - 1 ? 'Review answers' : 'Next'} <ArrowRight size={16} />
                </button>
              )}
            </div>
          </footer>
        </div>
      </div>

      <ConfirmDialog
        open={showExitConfirm}
        title="Exit quiz?"
        body="Your answers so far are saved in this browser tab session. You can resume this quiz from Quiz History."
        confirmLabel="Exit"
        danger={true}
        onConfirm={() => navigate('/app/quizzes')}
        onCancel={() => setShowExitConfirm(false)}
      />
    </div>
  );
};

export default QuizTaking;
