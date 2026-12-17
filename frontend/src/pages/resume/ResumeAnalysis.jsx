import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { FileCheck } from 'lucide-react';
import { formatDate } from '../../utils/formatDate';
import { ROUTES } from '../../constants/routes';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import PageHeader from '../../components/layout/PageHeader';
import MarkdownText from '../../components/ui/MarkdownText';
import { saveSessionState, loadSessionState } from '../../utils/sessionState';
import { getResumeHistory, getResumeReview } from '../../api/careerApi';

const ResumeAnalysis = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams();
  const analysis = location.state?.analysis || loadSessionState(`pm_resume_${id}`) || null;

  useEffect(() => {
    if (analysis) saveSessionState(`pm_resume_${id}`, analysis);
  }, [analysis, id]);

  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  useEffect(() => {
    getResumeHistory()
      .then((data) => setHistory(Array.isArray(data) ? data : []))
      .catch(() => setHistoryError(true));
  }, []);
  const openPastReview = async (reviewId) => {
    if (String(reviewId) === String(id)) return;
    setOpeningId(reviewId);
    try {
      const past = await getResumeReview(reviewId);
      navigate(ROUTES.RESUME_RESULTS.replace(':id', reviewId), { state: { analysis: past } });
    } catch {
      setHistoryError(true);
    } finally {
      setOpeningId(null);
    }
  };

  // Redirect guard if no analysis and nothing restorable after a refresh
  useEffect(() => {
    if (!analysis) {
      navigate(ROUTES.RESUME, { replace: true });
    }
  }, [analysis, navigate]);

  if (!analysis) return null;

  const handleDownload = () => {
    // Print stylesheet below isolates the report card area.
    window.print();
  };

  const handleUploadRevised = () => {
    navigate(ROUTES.RESUME, {
      state: { role: analysis.role }
    });
  };

  // A missing score stays missing. Defaulting to 0 would label the
  // review a total failure the analysis never claimed.
  const scorePercent = typeof analysis.atsScore === 'number' ? analysis.atsScore : null;
  
  // Sort missing keywords: High priority first
  const missingKeywordsSorted = [...(analysis.missingKeywords || [])].sort((a, b) => {
    const aPri = (a.priority || '').toLowerCase() === 'high' ? 1 : 0;
    const bPri = (b.priority || '').toLowerCase() === 'high' ? 1 : 0;
    return bPri - aPri;
  });

  return (
    <div className="space-y-5 font-sans antialiased text-on-surface pm-resume-report">
      <style>{`@media print { body * { visibility: hidden; } .pm-resume-report, .pm-resume-report * { visibility: visible; } .pm-resume-report { position: absolute; inset: 0; } .pm-resume-report .print\\:hidden { display: none !important; } }`}</style>
      <PageHeader
        className="max-w-[760px] mx-auto w-full px-4"
        icon={FileCheck}
        title={analysis.fileName || 'Resume Report'}
        subtitle={`Analyzed ${formatDate(analysis.createdAt || new Date())} · Target: ${analysis.role}`}
        action={
          <div className="flex items-center gap-2 select-none print:hidden">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleDownload}
              className="h-8 text-[13px] font-semibold flex items-center gap-1 px-3"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">print</span>
              Print / save as PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleUploadRevised}
              className="h-8 text-[13px]  flex items-center gap-1 px-3.5"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">upload</span>
              Upload Revised
            </Button>
          </div>
        }
      />

      {/* Content Canvas */}
      <div className="max-w-[760px] mx-auto py-2 flex flex-col gap-4 px-4">

        {/* ATS Score Card */}
        <Card className="flex flex-col md:flex-row items-stretch md:items-center gap-8 !p-6">
          {/* Score Circle */}
          <div className="flex flex-col items-center shrink-0 border-b md:border-b-0 md:border-r border-outline-variant pb-4 md:pb-0 md:pr-8">
            <div className="flex items-baseline">
              <span className="text-[48px] font-bold text-on-surface font-data-mono leading-none">
                {scorePercent === null ? '--' : scorePercent}
              </span>
              {scorePercent !== null && (
                <span className="text-[18px] font-bold text-secondary">/100</span>
              )}
            </div>
            <span className="text-[12px] font-bold  text-on-surface mt-1 whitespace-nowrap">
              ATS Match Score
            </span>
          </div>

          {/* Progress Details */}
          <div className="flex-1 space-y-4 text-left">
            <div className="flex items-center gap-3">
              <Badge
                variant={
                  scorePercent === null
                    ? 'gray'
                    : scorePercent >= 80
                    ? 'success'
                    : scorePercent >= 60
                    ? 'warning'
                    : 'danger'
                }
              >
                {scorePercent === null
                  ? 'No score recorded'
                  : scorePercent >= 80
                  ? 'Strong match'
                  : scorePercent >= 60
                  ? 'Moderate match'
                  : 'Needs work'}
              </Badge>
              <div className="flex-1 h-[6px] bg-surface-container rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-1000"
                  style={{ width: `${scorePercent ?? 0}%`, background: 'rgb(var(--c-primary))' }}
                ></div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 select-none">
              <Badge variant="gray" className="normal-case">
                Keyword Match: {analysis.keywordMatch === null || analysis.keywordMatch === undefined ? 'Unknown' : `${analysis.keywordMatch}%`}
              </Badge>
              <Badge variant={analysis.format && analysis.format !== 'Unknown' ? 'success' : 'gray'} className="normal-case">
                Format: {analysis.format || 'Unknown'}
              </Badge>
              <Badge variant={analysis.length && analysis.length !== 'Unknown' ? 'success' : 'gray'} className="normal-case">
                Length: {analysis.length || 'Unknown'}
              </Badge>
            </div>
            <p className="text-[13px] text-secondary font-semibold">
              {analysis.jobDescriptionProvided || analysis.hasJobDescription
                ? 'Hybrid score: deterministic keyword, gap, and formatting checks blended with AI judgement. It is an estimate, not a guarantee from any employer system.'
                : 'No job description provided: keyword match uses the target role only and carries less weight. Add a job description for a closer comparison. It is an estimate, not a guarantee from any employer system.'}
            </p>
          </div>
        </Card>

        {analysis.scoreBreakdown && (
          <Card className="!p-5 text-left">
            <h3 className="text-[12px] font-bold text-on-surface mb-1">How this score is calculated</h3>
            <p className="text-[13px] font-semibold text-secondary mb-4">
              {analysis.scoreBreakdown.basis === 'job-description'
                ? 'Keyword match, employment history, and formatting are computed directly from your resume text and the job description. AI judgement covers relevance and wording only.'
                : 'No job description was provided, so keyword match is checked against the target role only and carries less weight. Add a job description for a closer comparison.'}
            </p>
            <div className="space-y-3">
              {[
                ['Keyword match', analysis.scoreBreakdown.keyword, analysis.scoreBreakdown.weights?.keyword],
                ['Experience and gaps', analysis.scoreBreakdown.experience, analysis.scoreBreakdown.weights?.experience],
                ['Formatting', analysis.scoreBreakdown.formatting, analysis.scoreBreakdown.weights?.formatting],
                ['AI judgement', analysis.scoreBreakdown.aiJudgement, analysis.scoreBreakdown.weights?.aiJudgement],
              ].map(([label, part, weight]) => (
                <div key={label}>
                  <div className="flex items-center justify-between text-[13px] font-bold">
                    <span>{label} <span className="text-secondary font-semibold">({weight}% of score)</span></span>
                    <span className="text-on-surface">{typeof part?.score === 'number' ? `${part.score} / 100` : 'Unknown'}</span>
                  </div>
                  <div className="mt-1 h-[6px] bg-surface-container rounded-full overflow-hidden" role="progressbar" aria-label={label} aria-valuenow={part?.score ?? 0} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full" style={{ width: `${part?.score ?? 0}%`, background: 'rgb(var(--c-primary))' }} />
                  </div>
                </div>
              ))}
            </div>

            {analysis.scoreBreakdown.keyword?.matchedKeywords?.length > 0 && (
              <div className="mt-4">
                <p className="text-[12px] font-bold text-secondary mb-2">
                  Matched keywords ({analysis.scoreBreakdown.keyword.matchedKeywords.length} of {analysis.scoreBreakdown.keyword.keywordsChecked} checked)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.scoreBreakdown.keyword.matchedKeywords.map((kw) => (
                    <Badge key={kw} variant="success" className="normal-case text-[12px] font-bold">{kw}</Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 text-[13px] font-semibold text-secondary space-y-1">
              {analysis.scoreBreakdown.experience?.datedHistoryFound ? (
                <p>
                  Dated experience found: {Math.floor((analysis.scoreBreakdown.experience.totalMonths || 0) / 12)} years {(analysis.scoreBreakdown.experience.totalMonths || 0) % 12} months across {analysis.scoreBreakdown.experience.rangesFound} role{analysis.scoreBreakdown.experience.rangesFound === 1 ? '' : 's'}.
                </p>
              ) : (
                <p>No dated employment ranges were found in the extracted text, so experience is scored as unknown rather than zero. Add month and year dates to each role.</p>
              )}
              {(analysis.scoreBreakdown.experience?.gaps || []).map((gap, idx) => (
                <p key={idx}>Employment gap: {gap.months} months, {gap.from} to {gap.to}. Be ready to explain it briefly.</p>
              ))}
              {analysis.scoreBreakdown.experience?.datedHistoryFound && !(analysis.scoreBreakdown.experience?.gaps?.length) && (
                <p>No employment gaps longer than three months were found.</p>
              )}
            </div>

            {analysis.scoreBreakdown.formatting?.checks?.length > 0 && (
              <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                {analysis.scoreBreakdown.formatting.checks.map((check) => (
                  <li key={check.label} className="flex items-center gap-2 text-[13px] font-semibold text-secondary">
                    <span aria-hidden="true" className={`material-symbols-outlined text-[16px] ${check.passed ? 'text-success' : 'text-danger'}`}>
                      {check.passed ? 'check_circle' : 'cancel'}
                    </span>
                    {check.label}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {analysis.previous && typeof analysis.previous.atsScore === 'number' && scorePercent !== null && (
          <Card className="!p-5 text-left">
            <h3 className="text-[12px] font-bold text-on-surface  mb-2">Compared with your previous review</h3>
            <p className="text-[13px] font-semibold text-secondary">
              Previous score {analysis.previous.atsScore} / 100 for {analysis.previous.targetRole}
              {analysis.previous.createdAt ? ` on ${formatDate(analysis.previous.createdAt)}` : ''}.
              {' '}This review is {scorePercent - analysis.previous.atsScore === 0
                ? 'the same'
                : `${Math.abs(scorePercent - analysis.previous.atsScore)} points ${scorePercent > analysis.previous.atsScore ? 'higher' : 'lower'}`}.
              {' '}Scores are estimates and can vary between runs, so treat small changes as noise.
            </p>
          </Card>
        )}

        {analysis.parsedPreview && (
          <Card className="!p-5 text-left">
            <h3 className="text-[12px] font-bold text-on-surface  mb-2">What the parser extracted</h3>
            <p className="text-[13px] font-semibold text-secondary">
              {analysis.parsedPreview.pageCount ? `${analysis.parsedPreview.pageCount} page${analysis.parsedPreview.pageCount === 1 ? '' : 's'}, ` : ''}
              {analysis.parsedPreview.extractedChars?.toLocaleString()} characters of text.
              {analysis.parsedPreview.sectionsDetected?.length
                ? ` Sections detected: ${analysis.parsedPreview.sectionsDetected.join(', ')}.`
                : ' No standard section headings detected, which can hurt parsing.'}
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {[['hasEmail', 'Email'], ['hasPhone', 'Phone'], ['hasLinkedIn', 'LinkedIn'], ['hasGitHub', 'GitHub']].map(([key, label]) => (
                <span key={key} className={`px-2.5 py-1 rounded-full border text-[12px] font-bold ${analysis.parsedPreview[key] ? 'bg-success-light text-success border-success/30' : 'bg-surface-container text-secondary border-outline-variant'}`}>
                  {label}: {analysis.parsedPreview[key] ? 'found' : 'not found'}
                </span>
              ))}
            </div>
            <p className="text-[12px] font-semibold text-secondary mt-2">
              Presence only. Contact values are not stored in this preview.
            </p>
          </Card>
        )}

        {/* 3-Column Grid: Strengths, Weaknesses, Keywords */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Strengths */}
          <Card className="!p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-4 select-none">
                <span aria-hidden="true" className="material-symbols-outlined text-success text-sm font-bold">
                  thumb_up
                </span>
                <h3 className="text-success text-[12px] font-bold ">
                  Strengths
                </h3>
              </div>
              <ul className="space-y-3">
                {analysis.strengths && analysis.strengths.length > 0 ? (
                  analysis.strengths.map((str, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-[13px] font-semibold text-secondary leading-relaxed"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-success text-[18px] shrink-0 font-fill-1">
                        check_circle
                      </span>
                      <MarkdownText text={str} className="[&>p]:m-0" />
                    </li>
                  ))
                ) : (
                  <p className="text-[13px] text-secondary font-bold italic">No notable strengths.</p>
                )}
              </ul>
            </div>
          </Card>

          {/* Weaknesses */}
          <Card className="!p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-4 select-none">
                <span aria-hidden="true" className="material-symbols-outlined text-danger text-sm font-bold">
                  thumb_down
                </span>
                <h3 className="text-danger text-[12px] font-bold ">
                  Weaknesses
                </h3>
              </div>
              <ul className="space-y-3">
                {analysis.weaknesses && analysis.weaknesses.length > 0 ? (
                  analysis.weaknesses.map((weak, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-[13px] font-semibold text-secondary leading-relaxed"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-danger text-[18px] shrink-0 font-fill-1">
                        cancel
                      </span>
                      <MarkdownText text={weak} className="[&>p]:m-0" />
                    </li>
                  ))
                ) : (
                  <p className="text-[13px] text-secondary font-bold italic">No weaknesses flagged.</p>
                )}
              </ul>
            </div>
          </Card>

          {/* Missing Keywords */}
          <Card className="!p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-4 select-none">
                <span aria-hidden="true" className="material-symbols-outlined text-warning text-sm font-bold">
                  label
                </span>
                <h3 className="text-warning text-[12px] font-bold ">
                  Missing Keywords
                </h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {missingKeywordsSorted.length > 0 ? (
                  missingKeywordsSorted.map((kw, idx) => {
                    const isHigh = (kw.priority || '').toLowerCase() === 'high';
                    return (
                      <Badge
                        key={idx}
                        variant={isHigh ? 'danger' : 'warning'}
                        className="normal-case text-[12px] font-bold"
                      >
                        {kw.keyword}
                        {kw.placement ? ` · add to ${kw.placement}` : ''}
                      </Badge>
                    );
                  })
                ) : (
                  <p className="text-[13px] text-secondary font-bold italic">No missing keywords identified.</p>
                )}
              </div>
              {missingKeywordsSorted.length > 0 && (
                <p className="text-[12px] font-semibold text-secondary mt-3">
                  Add a keyword only where it is true for you, ideally inside a bullet that shows the work, not as a bare list.
                </p>
              )}
            </div>
          </Card>
        </div>

        {/* Recommendations Card */}
        {analysis.recommendations && analysis.recommendations.length > 0 && (
          <Card className="!p-0 overflow-hidden mb-4 border border-outline-variant shadow-sm">
            <div className="px-4 py-3 border-b border-outline-variant bg-surface-container select-none">
              <h3 className="text-[13px] font-bold text-on-surface ">
                Before / After improvements
              </h3>
            </div>
            <div className="p-4 space-y-4">
              {analysis.recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row items-stretch rounded-lg overflow-hidden border border-outline-variant bg-surface-container-lowest shadow-sm"
                >
                  <div className="flex-1 p-4 bg-danger-light/20 relative border-b sm:border-b-0 sm:border-r border-outline-variant text-left">
                    <span className="absolute top-2.5 right-2.5 text-[12px] font-bold text-danger bg-danger-light px-1 py-0.5 rounded  select-none">
                      Current
                    </span>
                    <p className="text-[13px] text-on-surface font-semibold italic leading-relaxed pt-3">
                     "<MarkdownText text={rec.before} className="[&>p]:inline" />"
                    </p>
                  </div>
                  <div className="flex items-center justify-center bg-surface-container w-full sm:w-10 py-1 sm:py-0 border-b sm:border-b-0 sm:border-r border-outline-variant">
                    <span aria-hidden="true" className="material-symbols-outlined text-on-surface text-[18px] select-none">
                      arrow_forward
                    </span>
                  </div>
                  <div className="flex-1 p-4 bg-success-light/20 relative text-left">
                    <span className="absolute top-2.5 right-2.5 text-[12px] font-bold text-success bg-success-light px-1 py-0.5 rounded  select-none">
                      Suggested
                    </span>
                    <p className="text-[13px] text-on-surface font-bold leading-relaxed pt-3">
                     "<MarkdownText text={rec.after} className="[&>p]:inline" />"
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {(history.length > 0 || historyError) && (
          <Card className="!p-5 text-left print:hidden">
            <h3 className="text-[12px] font-bold text-on-surface  mb-3">Your past reviews</h3>
            {historyError && history.length === 0 ? (
              <p className="text-[13px] font-semibold text-secondary">
                Past reviews could not be loaded. This does not mean you have none.
              </p>
            ) : (
              <ul className="space-y-1">
                {history.map((h) => {
                  const isCurrent = String(h.id) === String(id);
                  return (
                    <li key={h.id}>
                      <button
                        type="button"
                        disabled={isCurrent || openingId === h.id}
                        onClick={() => openPastReview(h.id)}
                        aria-label={isCurrent
                          ? `Current review, ${h.targetRole}`
                          : `Open review from ${formatDate(h.createdAt)} for ${h.targetRole}`}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-[13px] font-semibold text-secondary transition-colors hover:bg-surface-container-low disabled:cursor-default disabled:opacity-70"
                      >
                        <span>{formatDate(h.createdAt)} · {h.targetRole}{isCurrent ? ' · current' : ''}</span>
                        <span className="font-bold text-on-surface">
                          {openingId === h.id ? 'Opening...' : typeof h.atsScore === 'number' ? `${h.atsScore} / 100` : 'No score'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
};

export default ResumeAnalysis;
