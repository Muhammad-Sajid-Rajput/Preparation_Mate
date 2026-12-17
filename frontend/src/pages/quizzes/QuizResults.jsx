import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { getScoreLabel, getScoreColor, calcStrokeDashoffset } from '../../utils/formatScore';
import { getMasteryLevel } from '../../constants/enums';
import { ROUTES } from '../../constants/routes';
import MasteryBar from '../../components/ui/MasteryBar';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import PageHeader from '../../components/layout/PageHeader';
import MarkdownText from '../../components/ui/MarkdownText';
import { saveSessionState, loadSessionState } from '../../utils/sessionState';
import { getAllNotes } from '../../api/notesApi';
import { cleanTitle } from '../../utils/cleanText';

const QuizResults = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams();
  const restored = !location.state?.results ? loadSessionState(`pm_quiz_results_${id}`) : null;
  const { results, quiz } = location.state?.results ? location.state : (restored || {});

  useEffect(() => {
    if (results && quiz) saveSessionState(`pm_quiz_results_${id}`, { results, quiz });
  }, [results, quiz, id]);

  // Redirect guard if no results (and nothing restorable after a refresh)
  useEffect(() => {
    if (!results || !quiz) {
      navigate(ROUTES.QUIZZES, { replace: true });
    }
  }, [results, quiz, navigate]);

  const [expandedIdx, setExpandedIdx] = useState(null);
  const sourceNoteId = quiz?.noteId || results?.noteId || null;
  const [noteExists, setNoteExists] = useState(() => {
    if (!sourceNoteId) return false;
    if (typeof quiz?.noteExists === 'boolean') return quiz.noteExists;
    if (typeof results?.noteExists === 'boolean') return results.noteExists;
    if (quiz?.noteDeleted || results?.noteDeleted) return false;
    return true;
  });

  // Live check: a restored session can predate the note being deleted.
  useEffect(() => {
    if (!sourceNoteId) return;
    let cancelled = false;
    getAllNotes({ forceFresh: true })
      .then((notes) => {
        if (!cancelled) setNoteExists(notes.some((n) => String(n.id || n._id) === String(sourceNoteId)));
      })
      .catch(() => { /* keep the flag from the payload on a network error */ });
    return () => { cancelled = true; };
  }, [sourceNoteId]);
  const [wrongOnly, setWrongOnly] = useState(false);

  if (!results || !quiz) return null;

  const scorePercent = typeof results.score === 'number' ? results.score : null;
  const correctCount = results.correct || 0;
  const incorrectCount = results.incorrect || 0;
  const skippedCount = results.skipped || 0;
  const totalCount = quiz.questions?.length || correctCount + incorrectCount + skippedCount;
  
  const gradeTitle = scorePercent === null ? 'No score recorded' : getScoreLabel(scorePercent);
  const gradeColor = getScoreColor(scorePercent ?? 0);

  // Circumference for radius 37 is 232.478
  const strokeDashoffset = calcStrokeDashoffset(scorePercent ?? 0, 37);

  const completedAt = results.completedAt || results.submittedAt || results.createdAt || quiz.completedAt || null;
  const formatTimeTaken = (seconds) => {
    if (!seconds) return null;
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  const toggleExpand = (idx) => {
    setExpandedIdx(expandedIdx === idx ? null : idx);
  };

  return (
    <div className="space-y-5 font-sans antialiased text-on-surface">
      <PageHeader
        className="max-w-[760px] mx-auto w-full"
        icon={ClipboardList}
        title={`Quiz Results: ${cleanTitle(quiz.title || quiz.subject || 'Quiz').replace(/: Quiz$/, '')}`}
        subtitle={completedAt ? `Completed ${new Date(completedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` : 'Your submitted answers and topic breakdown'}
      />

      <div className="max-w-[760px] mx-auto text-left">

      {/* Score Card */}
      <Card className="flex flex-col sm:flex-row items-center gap-6 mb-4 !p-5">
        {/* Circular Score Ring */}
        <div className="relative w-[90px] h-[90px] flex items-center justify-center shrink-0">
          <div className="absolute inset-0 rounded-full border-[8px] border-outline-variant"></div>
          <svg className="absolute inset-0 w-full h-full -rotate-90">
            <circle
              cx="45"
              cy="45"
              fill="none"
              r="37"
              stroke={gradeColor}
              strokeDasharray="232.478"
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              strokeWidth="8"
            ></circle>
          </svg>
          <span className="text-2xl font-bold" style={{ color: gradeColor }}>
            {scorePercent === null ? '--' : `${scorePercent}%`}
          </span>
        </div>
        {/* Score Details */}
        <div className="flex-1 text-center sm:text-left">
          <h2 className="text-[20px] font-bold" style={{ color: gradeColor }}>
            {gradeTitle}
          </h2>
          <p className="text-[13px] text-secondary font-semibold mt-1 mb-3">
            {correctCount} of {totalCount} correct{formatTimeTaken(results.timeTaken) ? ` · ${formatTimeTaken(results.timeTaken)}` : ''} · {cleanTitle(quiz.title || quiz.subject || 'Quiz')}
          </p>
          <div className="flex gap-2 justify-center sm:justify-start flex-wrap">
            <span className="px-2.5 py-0.5 bg-success-light text-success border border-success/30 rounded-full text-[12px] font-bold flex items-center gap-1">
              {correctCount} correct
            </span>
            <span className="px-2.5 py-0.5 bg-danger-light text-danger border border-danger/30 rounded-full text-[12px] font-bold flex items-center gap-1">
              {incorrectCount} incorrect
            </span>
            {skippedCount > 0 && (
              <span className="px-2.5 py-0.5 bg-surface-container text-secondary border border-outline/20 rounded-full text-[12px] font-bold flex items-center gap-1">
                {skippedCount} skipped
              </span>
            )}
          </div>
        </div>
      </Card>

      {/* Topic Breakdown Card */}
      {results.topicBreakdown && results.topicBreakdown.length > 0 && (
        <Card className="mb-4 !p-5">
          <h3 className="text-[15px] font-bold text-on-surface mb-4">
            Topic breakdown
          </h3>
          <div className="flex flex-col gap-3">
            {results.topicBreakdown.map((item, index) => {
              const mastery = getMasteryLevel(item.score);
                            return (
                <div key={index} className="space-y-1">
                  <div className="flex justify-between items-center text-[13px] font-semibold">
                    <span className="text-secondary font-bold truncate max-w-[200px]">{item.topic}</span>
                    <span style={{ color: mastery.color }} className="font-bold">
                      {item.total ? `${item.correct ?? Math.round((item.score / 100) * item.total)}/${item.total} · ` : ''}{item.score}%
                    </span>
                  </div>
                  <MasteryBar value={item.score} />
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Next Steps Card: only when the source note still exists */}
      {noteExists && (
      <Card className="mb-4 !p-5">
        <h3 className="text-[15px] font-bold text-on-surface mb-4">
          What to do next
        </h3>
        <p className="text-[13px] text-secondary font-semibold mb-3">
          Each quiz can be submitted once, so this attempt cannot be retaken. Generate a new quiz to practise again.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              navigate(ROUTES.QUIZ_GENERATE, {
                state: { noteId: quiz.noteId, topics: [] }
              })
            }
            className="flex-1 flex items-center justify-center gap-2 text-[13px]"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">replay</span>
            Generate a new quiz
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              navigate(ROUTES.QUIZ_GENERATE, {
                state: {
                  noteId: quiz.noteId,
                  topics: (results.topicBreakdown ?? [])
                    .filter((t) => t.score < 60)
                    .map((t) => t.topic)
                }
              })
            }
            className="flex-1 flex items-center justify-center gap-2 text-[13px]"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">track_changes</span>
            Practice weak topics
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              navigate(ROUTES.PLANNER_CREATE, {
                state: {
                  topic: quiz.subject,
                  weakTopics: (results.topicBreakdown ?? [])
                    .filter((t) => t.score < 60)
                    .map((t) => t.topic)
                }
              })
            }
            className="flex-1 flex items-center justify-center gap-2 text-[13px]"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">calendar_add_on</span>
            Add to study plan
          </Button>
        </div>
      </Card>
      )}

      <div className="mb-4 text-center">
        <button onClick={() => navigate(ROUTES.QUIZZES)} className="pm-back-link">
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_back</span>
          Back to Quizzes
        </button>
      </div>

      {/* Detailed Review Section */}
      {results.questionReview && results.questionReview.length > 0 && (
        <div className="mt-8 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h3 className="text-[15px] font-bold text-on-surface pl-2 border-l-2 border-on-surface">
              Detailed Answers Review
            </h3>
            <div className="flex gap-2">
              <button onClick={() => setWrongOnly((v) => !v)} aria-pressed={wrongOnly}
                className={`px-3 h-9 rounded-lg border text-[13px] font-bold ${wrongOnly ? 'bg-action text-on-action border-on-surface' : 'bg-surface-container-lowest border-outline text-secondary'}`}>
                Wrong or skipped ({results.questionReview.filter((q) => !q.isCorrect).length})
              </button>
              {noteExists && quiz.noteId && (
                <button onClick={() => navigate(`/app/notes/${quiz.noteId}`)}
                  className="px-3 h-9 rounded-lg border border-outline bg-surface-container-lowest text-[13px] font-bold text-secondary">
                  Open source note
                </button>
              )}
            </div>
          </div>
          {wrongOnly && results.questionReview.every((q) => q.isCorrect) && (
            <p className="text-[13px] font-semibold text-success">No wrong or skipped answers in this quiz.</p>
          )}

          {results.questionReview.map((item, idx) => { if (wrongOnly && item.isCorrect) return null;
            const isExpanded = expandedIdx === idx;
            // Lookup original options from quiz object questions list
            const originalQuestion =
              quiz.questions?.find((q) => q.questionText === item.question || q.id === item.id) ||
              {};
            
            const isTF = quiz.quizType === 'true_false' || quiz.quizType === 'true-false';
            let options = originalQuestion.options || [];
            if (options.length === 0 && isTF) {
              options = [
                { id: '0', text: 'True' },
                { id: '1', text: 'False' }
              ];
            } else if (isTF) {
              options = options.slice(0, 2);
            }

            return (
              <Card
                key={idx}
                className="!p-5 space-y-4 text-left"
              >
                <button type="button" aria-expanded={isExpanded} className="flex w-full justify-between items-center text-[13px] text-secondary font-bold" onClick={() => toggleExpand(idx)}>
                  <span className="flex items-center gap-2">
                    <span>Question {idx + 1}</span>
                    {item.isCorrect ? (
                      <Badge variant="success">Correct</Badge>
                    ) : item.userAnswer === '-1' || item.userAnswer === '' || item.userAnswer == null ? (
                      <Badge variant="gray">Skipped</Badge>
                    ) : (
                      <Badge variant="danger">Incorrect</Badge>
                    )}
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-on-surface">
                    {isExpanded ? 'expand_less' : 'expand_more'}
                  </span>
                </button>

                <h4 className="text-sm font-bold text-secondary leading-relaxed">{item.question}</h4>

                {isExpanded && (
                  <>
                    <div className="space-y-2 mt-2">
                      {options.map((opt, oIdx) => {
                        const optId = opt.id !== undefined ? String(opt.id) : String(oIdx);
                        const isCorrectOption = item.correctAnswer === optId;
                        const isUserOption = item.userAnswer === optId;
                        const optionText = typeof opt === 'string' ? opt : opt.text || '';

                        let style = 'border-outline bg-surface-container-lowest text-secondary';
                        if (isCorrectOption) {
                          style = 'border-success bg-success-light text-on-surface font-bold';
                        } else if (isUserOption && !item.isCorrect) {
                          style = 'border-danger bg-danger-light text-on-surface font-bold';
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`p-3 rounded-lg border text-[13px] font-semibold transition-all flex items-center justify-between ${style}`}
                          >
                            <span>{optionText}</span>
                            {isCorrectOption && (
                              <span aria-hidden="true" className="material-symbols-outlined text-success text-[18px] font-fill-1">
                                check_circle
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      onClick={() => navigate(ROUTES.CHAT, { state: { noteId: noteExists ? quiz.noteId : null, noteTitle: noteExists ? (quiz.title || quiz.subject) : null, draft: `Explain this quiz question to me: ${item.question}` } })}
                      className="mt-3 px-3 h-9 rounded-lg bg-action text-on-action text-[13px] font-bold"
                    >
                      Ask AI about this question
                    </button>
                    {item.explanation && (
                      <div className="p-3.5 rounded-lg bg-surface-container border-l-2 border-on-surface flex gap-2 mt-3 text-[13px] font-semibold">
                        <div className="text-secondary leading-relaxed">
                          <span className="font-bold text-on-surface">Explanation: </span>
                          <MarkdownText text={item.explanation} className="inline [&>p]:inline" />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </Card>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
};

export default QuizResults;
