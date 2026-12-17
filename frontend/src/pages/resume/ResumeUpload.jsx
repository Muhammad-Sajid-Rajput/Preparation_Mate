import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FileCheck } from 'lucide-react';
import * as careerApi from '../../api/careerApi';
import { operationErrorMessage } from '../../utils/handleApiError';
import { validateFile } from '../../utils/validators';
import { ROUTES } from '../../constants/routes';
import ErrorBanner from '../../components/ui/ErrorBanner';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import PageHeader from '../../components/layout/PageHeader';

const ResumeUpload = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [file, setFile] = useState(null);
  const [targetRole, setTargetRole] = useState(location.state?.role || '');
  const [jobDescription, setJobDescription] = useState('');
  const [showJD, setShowJD] = useState(false);
  
  const [uploadState, setUploadState] = useState('idle');
  // idle | uploading | processing | success | error
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (uploadState !== 'processing') return;
    const started = Date.now();
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(interval);
  }, [uploadState]);

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0]);
    }
  };

  const handleFileSelect = (selectedFile) => {
    const err = validateFile(selectedFile, 'resume');
    if (err) {
      setError(err);
      return;
    }
    setFile(selectedFile);
    setError(null);
  };

  const handleRemove = () => {
    setFile(null);
    setError(null);
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please upload your resume');
      return;
    }
    if (!targetRole.trim()) {
      setError('Please enter a target role');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('role', targetRole);
    if (jobDescription.trim()) {
      formData.append('jobDescription', jobDescription);
    }

    setUploadState('uploading');
    setError(null);

    try {
      const result = await careerApi.analyzeResume(formData, (pct) => {
        setProgress(pct);
        if (pct === 100) {
          setUploadState('processing');
        }
      });
      setUploadState('success');
      setTimeout(() => {
        navigate(ROUTES.RESUME_RESULTS.replace(':id', result.id), {
          state: { analysis: result }
        });
      }, 1000);
    } catch (err) {
      setUploadState('error');
      setError(operationErrorMessage(err,
        'Resume analysis took longer than expected and may still finish on the server. Wait a few minutes before analyzing again, so you do not spend quota twice on the same resume.'));
    }
  };

  return (
    <div className="w-full max-w-[640px] mx-auto text-left select-none font-sans">
      {/* Page Header */}
      <PageHeader
        icon={FileCheck}
        title="Resume Review"
        subtitle="ATS score and improvement suggestions"
        className="!mb-3"
      />

      {error && uploadState !== 'uploading' && uploadState !== 'processing' && (
        <div className="mt-4">
          <ErrorBanner message={error} />
        </div>
      )}

      {/* Upload Card */}
      <Card className="!p-5 shadow-sm">
        {uploadState === 'idle' || uploadState === 'error' ? (
          <form onSubmit={handleAnalyze} className="space-y-4">
            {/* Section 1: Upload */}
            <section className="space-y-2">
              <label className="block text-[13px] font-bold text-on-surface ">
                Upload your resume
              </label>
              {!file ? (
                <button
                  type="button"
                  aria-label="Choose a PDF resume to upload, or drop one here"
                  onClick={() => document.getElementById('resume-file-input').click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); const dropped = e.dataTransfer.files?.[0]; if (dropped) handleFileSelect(dropped); }}
                  className="w-full h-[124px] border-2 border-dashed rounded-lg bg-surface-container border-outline-variant flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-surface-container hover:border-on-surface transition-all"
                >
                  <input
                    id="resume-file-input"
                    type="file"
                    accept=".pdf"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <span aria-hidden="true" className="material-symbols-outlined text-[28px] text-secondary">
                    cloud_upload
                  </span>
                  <div className="text-[13px] font-bold text-secondary">
                    <span>Drop your PDF resume here or <span className="text-primary font-bold underline">Browse</span></span>
                  </div>
                  <p className="text-[12px] text-secondary font-semibold">Max 5 MB · PDF only</p>
                </button>
              ) : (
                <div className="w-full p-4 rounded-lg border border-outline bg-surface-container-lowest backdrop-blur-sm flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="material-symbols-outlined text-danger !text-[24px] font-fill-1 animate-pulse">
                      picture_as_pdf
                    </span>
                    <div className="text-left">
                      <p className="text-[13px] font-bold text-secondary truncate max-w-[280px]">
                        {file.name}
                      </p>
                      <p className="text-[12px] text-secondary font-semibold">
                        {(file.size / (1024 * 1024)).toFixed(1)} MB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemove}
                    className="text-primary text-[13px] font-bold hover:underline"
                  >
                    Remove
                  </button>
                </div>
              )}
            </section>

            {/* Section 2: Target Role */}
            <section className="space-y-2">
              <label className="block text-[13px] font-bold text-on-surface ">
                Target role <span className="text-danger font-bold">*</span>
              </label>
              <input
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="w-full h-10 px-3 bg-surface-container-lowest border border-outline rounded-lg text-[13px] font-bold focus:border-on-surface focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                placeholder="e.g. Nurse, Sales Executive, Civil Engineer, Teacher"
                required
              />
              <p className="text-[12px] text-secondary font-semibold">
                Any field works. Add seniority or industry if you know them, for example Senior Nurse in a hospital.
              </p>
            </section>

            {/* Section 3: Job Description */}
            <section className="space-y-2">
              <button
                type="button"
                onClick={() => setShowJD(!showJD)}
                className="flex items-center text-primary font-bold text-[13px] hover:underline"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px] mr-1">
                  {showJD ? 'remove' : 'add'}
                </span>
                Paste a job description (recommended)
              </button>
              {showJD && (
                <div className="pt-1 space-y-2">
                  <textarea
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    className="w-full h-[90px] border border-outline bg-surface-container-lowest rounded-lg p-3 text-[13px] font-bold focus:border-on-surface focus:ring-2 focus:ring-primary/20 outline-none resize-none transition-all"
                    placeholder="Paste the full job posting here..."
                  ></textarea>
                  <p className="text-[12px] text-secondary font-semibold">
                    Using a JD improves ATS keyword matching accuracy.
                  </p>
                </div>
              )}
            </section>

            {/* CTA Button */}
            <div className="pt-3 border-t border-outline-variant">
              <Button
                type="submit"
                variant="primary"
                disabled={!file}
                className="w-full flex items-center justify-center gap-1.5  text-[13px] h-10"
              >
                Analyze Resume
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </Button>
            </div>
          </form>
        ) : (
          /* UPLOADING & PROCESSING VIEW */
          <div className="space-y-5 py-4">
            {uploadState === 'uploading' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center text-[13px] font-bold text-secondary select-none">
                  <span>Uploading {file?.name}...</span>
                  <span className="font-semibold font-data-mono">{progress}%</span>
                </div>
                <div className="w-full h-2 bg-surface-container rounded-full overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{ width: `${progress}%`, background: 'rgb(var(--c-primary))' }}
                  />
                </div>
              </div>
            )}

            {uploadState === 'processing' && (
              <div className="space-y-5 text-left select-none">
                <div className="flex items-center gap-3">
                  <div className="w-4 h-4 border-2 border-outline border-t-primary rounded-full animate-spin"></div>
                  <span className="text-[13px] font-bold text-secondary">
                    Analyzing your resume...
                  </span>
                </div>
                <p className="text-[13px] text-secondary font-semibold">The server is reading your resume and scoring it against the target role. Usually under a minute, but it can take up to 6 minutes if the AI provider is slow. {elapsed}s elapsed. Keep this tab open and do not start another analysis meanwhile.</p>
              </div>
            )}

            {uploadState === 'success' && (
              <div className="py-6 flex flex-col items-center justify-center text-center select-none">
                <span aria-hidden="true" className="material-symbols-outlined text-success text-[40px] font-fill-1 mb-2 animate-bounce">
                  check_circle
                </span>
                <p className="text-sm font-bold text-secondary">Analysis Complete!</p>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};

export default ResumeUpload;
