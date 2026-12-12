import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import * as userApi from '../../api/userApi';

// First-run guidance keyed on real data: ticks come from actual notes,
// quizzes, and plan existence. Retires itself when all steps are done.
const FirstRunChecklist = ({ user, notesCount, quizCount, hasPlan, onGoalSaved }) => {
  const navigate = useNavigate();
  const userKey = user?.id || user?._id || 'me';
  const [goalChosen, setGoalChosen] = useState(
    () => localStorage.getItem(`pm_goal_chosen_${userKey}`) === '1'
  );
  const [savingGoal, setSavingGoal] = useState(false);

  const steps = [
    {
      done: typeof notesCount === 'number' && notesCount > 0,
      title: 'Upload a note',
      detail: 'A PDF of your course material. It gets summarized and indexed for quizzes and chat.',
      action: 'Upload note',
      to: '/app/notes',
    },
    {
      done: typeof quizCount === 'number' && quizCount > 0,
      title: 'Take a quiz from it',
      detail: 'Your answers show which topics are weak. No answers, no invented gaps.',
      action: 'Generate quiz',
      to: '/app/quizzes/generate',
    },
    {
      done: Boolean(hasPlan),
      title: 'Make a study plan',
      detail: 'Set your exam date and daily hours. Weak topics can be added to the plan.',
      action: 'Create plan',
      to: '/app/planner/create',
    },
  ];

  if (steps.every((s) => s.done) && goalChosen) return null;
  if (notesCount === '--' || quizCount === '--') return null;

  const chooseGoal = async (goalPreference) => {
    setSavingGoal(true);
    try {
      const updated = await userApi.updateMe({ goalPreference });
      localStorage.setItem(`pm_goal_chosen_${userKey}`, '1');
      setGoalChosen(true);
      onGoalSaved?.(updated);
    } catch {
      toast.error('Could not save your goal. Please try again.');
    } finally {
      setSavingGoal(false);
    }
  };

  const nextStep = steps.find((s) => !s.done);

  return (
    <section aria-label="Getting started" className="premium-card text-left animate-fade-up">
      <h2 className="text-[16px] font-bold text-on-primary-fixed">Get started in 3 steps</h2>
      <p className="text-[13px] text-on-primary-fixed-variant mt-1">
        This checklist ticks itself from your real activity and disappears when you are set up.
      </p>

      {!goalChosen && (
        <div className="mt-4">
          <p className="text-[13px] font-bold text-on-primary-fixed">What are you preparing for?</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {[
              ['exam', 'An exam'],
              ['interview', 'Interviews'],
              ['both', 'Both'],
            ].map(([value, label]) => (
              <button
                key={value}
                disabled={savingGoal}
                onClick={() => chooseGoal(value)}
                className="px-4 h-10 rounded-lg border border-primary-fixed-dim bg-white/70 text-[13px] font-bold text-on-primary-fixed-variant hover:border-primary hover:text-primary transition-all disabled:opacity-50"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <ol className="mt-4 space-y-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${
                step.done ? 'bg-emerald-500 text-white' : 'bg-primary-fixed text-primary border border-primary-fixed-dim'
              }`}
            >
              {step.done ? '✓' : i + 1}
            </span>
            <div className="flex-1 min-w-0">
              <p className={`text-[14px] font-bold ${step.done ? 'text-on-primary-fixed-variant line-through' : 'text-on-primary-fixed'}`}>
                {step.title}
              </p>
              <p className="text-[12px] text-on-primary-fixed-variant font-medium">{step.detail}</p>
            </div>
            {!step.done && step === nextStep && (
              <button
                onClick={() => navigate(step.to)}
                className="px-4 h-10 shrink-0 bg-primary text-white rounded-lg text-[13px] font-bold hover:bg-[#0d47a1] transition-all"
              >
                {step.action}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
};

export default FirstRunChecklist;
