import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { FileCheck } from 'lucide-react';
import { formatDate } from '../../utils/formatDate';
import { ROUTES } from '../../constants/routes';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import PageHeader from '../../components/layout/PageHeader';
import { saveSessionState, loadSessionState } from '../../utils/sessionState';
import { getResumeHistory } from '../../api/careerApi';

const ResumeAnalysis = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams();
  const analysis = location.state?.analysis || loadSessionState(`pm_resume_${id}`) || null;

  useEffect(() => {
    if (analysis) saveSessionState(`pm_resume_${id}`, analysis);
  }, [analysis, id]);

  const [history, setHistory] = useState([]);
  useEffect(() => {
    getResumeHistory().then((data) => setHistory(Array.isArray(data) ? data : [])).catch(() => setHistory([]));
  }, []);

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

  const scorePercent = analysis.atsScore || 0;
  
  // Sort missing keywords: High priority first
  const missingKeywordsSorted = [...(analysis.missingKeywords || [])].sort((a, b) => {
    const aPri = (a.priority || '').toLowerCase() === 'high' ? 1 : 0;
    const bPri = (b.priority || '').toLowerCase() === 'high' ? 1 : 0;
    return bPri - aPri;
  });

  return (
    <div className="space-y-6 font-sans antialiased text-on-surface animate-fade-up pm-resume-report">
      <style>{`@media print { body * { visibility: hidden; } .pm-resume-report, .pm-resume-report * { visibility: visible; } .pm-resume-report { position: absolute; inset: 0; } .pm-resume-report .print\\:hidden { display: none !important; } }`}</style>
      <PageHeader
        icon={FileCheck}
        title={analysis.fileName || 'Resume Report'}
        subtitle={`Analyzed ${formatDate(analysis.createdAt || new Date())} · Target: ${analysis.role}`}
        action={
          <div className="flex items-center gap-2 select-none print:hidden">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleDownload}
              className="h-8 text-xs font-semibold flex items-center gap-1 px-3"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">download</span>
              Download Report
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleUploadRevised}
              className="h-8 text-xs shadow-md shadow-primary/10 flex items-center gap-1 px-3.5"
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
          <div className="flex flex-col items-center shrink-0 border-b md:border-b-0 md:border-r border-primary-fixed-dim/40 pb-4 md:pb-0 md:pr-8">
            <div className="flex items-baseline">
              <span className="text-[48px] font-bold text-primary font-data-mono leading-none">
                {scorePercent}
              </span>
              <span className="text-[18px] font-bold text-secondary">/100</span>
            </div>
            <span className="text-[12px] font-bold uppercase tracking-wider text-primary mt-1 whitespace-nowrap">
              ATS Match Score
            </span>
          </div>

          {/* Progress Details */}
          <div className="flex-1 space-y-4 text-left">
            <div className="flex items-center gap-3">
              <Badge
                variant={
                  scorePercent >= 80
                    ? 'success'
                    : scorePercent >= 60
                    ? 'warning'
                    : 'danger'
                }
              >
                {scorePercent >= 80
                  ? 'Strong match'
                  : scorePercent >= 60
                  ? 'Moderate match'
                  : 'Needs work'}
              </Badge>
              <div className="flex-1 h-[6px] bg-primary-fixed rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-1000"
                  style={{ width: `${scorePercent}%`, background: 'linear-gradient(90deg, #0F52BA, #3A7BFF)' }}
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
            <p className="text-xs text-on-primary-fixed-variant font-semibold">
              {analysis.jobDescriptionProvided || analysis.hasJobDescription
                ? 'Scored against the job description you provided, plus format and length checks. It is an estimate, not a guarantee from any employer system.'
                : 'Scored against the target role you entered, plus format and length checks. Add a job description for a closer keyword comparison. It is an estimate, not a guarantee from any employer system.'}
            </p>
          </div>
        </Card>

        {analysis.previous && typeof analysis.previous.atsScore === 'number' && (
          <Card className="!p-5 text-left">
            <h3 className="text-[12px] font-bold text-primary uppercase tracking-wider mb-2">Compared with your previous review</h3>
            <p className="text-xs font-semibold text-on-primary-fixed-variant">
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
            <h3 className="text-[12px] font-bold text-primary uppercase tracking-wider mb-2">What the parser extracted</h3>
            <p className="text-xs font-semibold text-on-primary-fixed-variant">
              {analysis.parsedPreview.pageCount ? `${analysis.parsedPreview.pageCount} page${analysis.parsedPreview.pageCount === 1 ? '' : 's'}, ` : ''}
              {analysis.parsedPreview.extractedChars?.toLocaleString()} characters of text.
              {analysis.parsedPreview.sectionsDetected?.length
                ? ` Sections detected: ${analysis.parsedPreview.sectionsDetected.join(', ')}.`
                : ' No standard section headings detected, which can hurt parsing.'}
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {[['hasEmail', 'Email'], ['hasPhone', 'Phone'], ['hasLinkedIn', 'LinkedIn'], ['hasGitHub', 'GitHub']].map(([key, label]) => (
                <span key={key} className={`px-2.5 py-1 rounded-full border text-[12px] font-bold ${analysis.parsedPreview[key] ? 'bg-emerald-100 text-emerald-700 border-emerald-200' : 'bg-surface-container text-secondary border-outline-variant'}`}>
                  {label}: {analysis.parsedPreview[key] ? 'found' : 'not found'}
                </span>
              ))}
            </div>
            <p className="text-[12px] font-semibold text-on-primary-fixed-variant mt-2">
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
                <span aria-hidden="true" className="material-symbols-outlined text-emerald-600 text-sm font-bold">
                  thumb_up
                </span>
                <h3 className="text-emerald-600 text-[12px] font-bold uppercase tracking-wider">
                  Strengths
                </h3>
              </div>
              <ul className="space-y-3">
                {analysis.strengths && analysis.strengths.length > 0 ? (
                  analysis.strengths.map((str, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-xs font-semibold text-on-primary-fixed-variant leading-relaxed"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-emerald-500 text-[18px] shrink-0 font-fill-1">
                        check_circle
                      </span>
                      <span>{str}</span>
                    </li>
                  ))
                ) : (
                  <p className="text-xs text-secondary font-bold italic">No notable strengths.</p>
                )}
              </ul>
            </div>
          </Card>

          {/* Weaknesses */}
          <Card className="!p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-4 select-none">
                <span aria-hidden="true" className="material-symbols-outlined text-red-500 text-sm font-bold">
                  thumb_down
                </span>
                <h3 className="text-red-500 text-[12px] font-bold uppercase tracking-wider">
                  Weaknesses
                </h3>
              </div>
              <ul className="space-y-3">
                {analysis.weaknesses && analysis.weaknesses.length > 0 ? (
                  analysis.weaknesses.map((weak, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-xs font-semibold text-on-primary-fixed-variant leading-relaxed"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-red-500 text-[18px] shrink-0 font-fill-1">
                        cancel
                      </span>
                      <span>{weak}</span>
                    </li>
                  ))
                ) : (
                  <p className="text-xs text-secondary font-bold italic">No weaknesses flagged.</p>
                )}
              </ul>
            </div>
          </Card>

          {/* Missing Keywords */}
          <Card className="!p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-4 select-none">
                <span aria-hidden="true" className="material-symbols-outlined text-amber-500 text-sm font-bold">
                  label
                </span>
                <h3 className="text-amber-500 text-[12px] font-bold uppercase tracking-wider">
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
                  <p className="text-xs text-secondary font-bold italic">No missing keywords identified.</p>
                )}
              </div>
              {missingKeywordsSorted.length > 0 && (
                <p className="text-[12px] font-semibold text-on-primary-fixed-variant mt-3">
                  Add a keyword only where it is true for you, ideally inside a bullet that shows the work, not as a bare list.
                </p>
              )}
            </div>
          </Card>
        </div>

        {/* Recommendations Card */}
        {analysis.recommendations && analysis.recommendations.length > 0 && (
          <Card className="!p-0 overflow-hidden mb-4 border border-primary-fixed-dim/60 shadow-sm">
            <div className="px-4 py-3 border-b border-primary-fixed-dim/60 bg-primary-fixed/30 select-none">
              <h3 className="text-xs font-bold text-primary uppercase tracking-wider">
                Before / After improvements
              </h3>
            </div>
            <div className="p-4 space-y-4">
              {analysis.recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row items-stretch rounded-lg overflow-hidden border border-primary-fixed-dim/40 bg-surface/90 shadow-sm"
                >
                  <div className="flex-1 p-4 bg-red-50/20 relative border-b sm:border-b-0 sm:border-r border-primary-fixed-dim/30 text-left">
                    <span className="absolute top-2.5 right-2.5 text-[12px] font-bold text-red-500 bg-red-100 px-1 py-0.5 rounded uppercase tracking-wider select-none">
                      Current
                    </span>
                    <p className="text-xs text-red-950 font-semibold italic leading-relaxed pt-3">
                      "{rec.before}"
                    </p>
                  </div>
                  <div className="flex items-center justify-center bg-primary-fixed/20 w-full sm:w-10 py-1 sm:py-0 border-b sm:border-b-0 sm:border-r border-primary-fixed-dim/30">
                    <span aria-hidden="true" className="material-symbols-outlined text-primary text-[18px] select-none">
                      arrow_forward
                    </span>
                  </div>
                  <div className="flex-1 p-4 bg-emerald-50/20 relative text-left">
                    <span className="absolute top-2.5 right-2.5 text-[12px] font-bold text-emerald-700 bg-emerald-100 px-1 py-0.5 rounded uppercase tracking-wider select-none">
                      Suggested
                    </span>
                    <p className="text-xs text-emerald-950 font-bold leading-relaxed pt-3">
                      "{rec.after}"
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {history.length > 1 && (
          <Card className="!p-5 text-left print:hidden">
            <h3 className="text-[12px] font-bold text-primary uppercase tracking-wider mb-3">Your past reviews</h3>
            <ul className="space-y-2">
              {history.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 text-xs font-semibold text-on-primary-fixed-variant">
                  <span>{formatDate(h.createdAt)} · {h.targetRole}</span>
                  <span className="font-bold text-primary">{typeof h.atsScore === 'number' ? `${h.atsScore} / 100` : 'No score'}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
};

export default ResumeAnalysis;
