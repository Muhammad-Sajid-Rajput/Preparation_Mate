import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic } from 'lucide-react';
import { setupInterview } from '../../api/careerApi';
import { operationErrorMessage } from '../../utils/handleApiError';
import { EXPERIENCE_LEVEL, EXPERIENCE_LEVEL_LABEL } from '../../constants/enums';
import { ROUTES } from '../../constants/routes';
import ErrorBanner from '../../components/ui/ErrorBanner';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import PageHeader from '../../components/layout/PageHeader';

const InterviewSetup = () => {
  const navigate = useNavigate();

  const [role, setRole] = useState('');
  const [level, setLevel] = useState(EXPERIENCE_LEVEL.MID);
  const [specialization, setSpecialization] = useState('');
  const [count, setCount] = useState(10);
  const [jobDescription, setJobDescription] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);

  // Dots progress animation state
  const [dotsCount, setDotsCount] = useState(0);

  useEffect(() => {
    let intervalId;
    if (generating) {
      intervalId = setInterval(() => {
        setDotsCount((prev) => (prev + 1) % 11);
      }, 400);
    } else {
      setDotsCount(0);
    }
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [generating]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!role.trim()) {
      setError('Please enter a target role');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const session = await setupInterview({
        role,
        experienceLevel: level,
        specialization,
        count,
        jobDescription: jobDescription.trim() || undefined
      });
      navigate(ROUTES.INTERVIEW_QA.replace(':id', session.id), {
        state: { session }
      });
    } catch (err) {
      setError(operationErrorMessage(err,
        'Question generation took longer than expected and may still finish on the server. Check Interview History before generating another set, so you do not spend quota twice.'));
      setGenerating(false);
    }
  };

  return (
    <div className="w-full max-w-[640px] mx-auto py-2 text-left  -mt-4 font-sans">
      {/* Page Header */}
      <PageHeader
        icon={Mic}
        title="Interview Preparation"
        subtitle="Practice for your target role"
      />

      {error && !generating && (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      )}

      {/* Setup Card */}
      <Card className="!p-7">
        {generating ? (
          <div className="p-12 flex flex-col items-center justify-center text-center space-y-5 min-h-[350px]">
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mb-2 animate-bounce">
              <span aria-hidden="true" className="material-symbols-outlined text-primary animate-spin !text-[28px]">
                autorenew
              </span>
            </div>
            <div>
              <p className="text-sm font-bold text-secondary">
                Generating {count} interview questions...
              </p>
              <p className="text-[13px] text-secondary font-bold mt-1.5">
                Tailored for {role} · {EXPERIENCE_LEVEL_LABEL[level] || level} level
              </p>
              <p className="text-[13px] text-secondary font-semibold mt-1.5">
                Usually under a minute, but it can take up to 5 minutes if the AI provider is slow. Keep this page open and do not start another set meanwhile.
              </p>
            </div>
            {/* Progress dots animation */}
            <div className="flex gap-2 justify-center text-[22px]  text-primary tracking-widest font-mono">
              {Array.from({ length: 10 }).map((_, i) => (
                <span key={i} className={`transition-all duration-300 ${i < dotsCount ? 'opacity-100 scale-125' : 'opacity-25 scale-100'}`}>
                  ●
                </span>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerate} className="space-y-5">
            {/* Field 1: Role Selection */}
            <div className="space-y-2">
              <label className="block text-[13px] font-bold text-primary ">Target Role</label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                maxLength={200}
                required
                className="w-full h-10 px-4 bg-surface-container-lowest border border-primary-fixed-dim rounded-lg focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-[13px] font-bold transition-all"
                placeholder="e.g. Nurse, Sales Executive, Civil Engineer, Teacher"
              />
              <p className="text-secondary text-[12px] font-bold">
                Any field works. Type the exact role you are interviewing for.
              </p>
            </div>

            {/* Field 2: Experience Level */}
            <div>
              <label className="block text-[13px] font-bold text-primary  mb-2.5">Experience level</label>
              <div className="grid grid-cols-3 gap-3 ">
                {Object.values(EXPERIENCE_LEVEL).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLevel(lvl)}
                    className={`h-10 rounded-lg text-[13px] font-bold transition-all duration-200  ${
                      level === lvl
                        ? 'bg-primary text-white  '
                        : 'border border-primary-fixed-dim bg-primary-fixed/20 text-secondary hover:bg-primary-fixed/40 '
                    }`}
                  >
                    {EXPERIENCE_LEVEL_LABEL[lvl] || lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Field 3: Focus areas */}
            <div>
              <label className="block text-[13px] font-bold text-primary  mb-2">Focus areas (optional)</label>
              <input
                type="text"
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
                className="w-full h-10 px-4 bg-surface-container-lowest border border-primary-fixed-dim rounded-lg focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-[13px] font-bold transition-all"
                placeholder="e.g. patient care, sales targets, site supervision, lesson planning"
              />
              <p className="text-secondary text-[12px] font-bold mt-2 flex items-center gap-1">
                <span aria-hidden="true" className="material-symbols-outlined text-[14px]">info</span>
                Helps tailor questions to the skills and topics this role needs
              </p>
            </div>

            <div>
              <label className="block text-[13px] font-bold text-primary  mb-2" htmlFor="interview-jd">
                Job description (optional)
              </label>
              <textarea
                id="interview-jd"
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                rows={4}
                maxLength={10000}
                className="w-full px-4 py-3 bg-surface-container-lowest border border-primary-fixed-dim rounded-lg focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-[13px] font-semibold transition-all"
                placeholder="Paste the job description and questions will be tailored to it."
              />
            </div>

            {/* Field 4: Number of Questions */}
            <div>
              <label className="block text-[13px] font-bold text-primary  mb-2.5">Number of questions</label>
              <div className="grid grid-cols-3 gap-3 ">
                {[5, 10, 15].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCount(c)}
                    className={`h-10 rounded-lg text-[13px] font-bold transition-all duration-200  ${
                      count === c
                        ? 'bg-primary text-white  '
                        : 'border border-primary-fixed-dim bg-primary-fixed/20 text-secondary hover:bg-primary-fixed/40 '
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-outline-variant pt-3"></div>

            {/* Generate Button */}
            <Button
              type="submit"
              variant="primary"
              disabled={generating}
              className="w-full h-11 text-sm"
            >
              Generate Questions
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_forward</span>
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
};

export default InterviewSetup;
