import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../constants/routes';
import Button from '../components/ui/Button';

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12 font-sans antialiased text-on-surface">
      <div className="max-w-md w-full text-center premium-card space-y-6 !p-8">

        {/* Copy */}
        <div className="space-y-3">
          <p className="text-6xl font-bold text-primary select-none leading-none tracking-tight">404</p>
          <h1 className="text-xl font-bold text-on-surface tracking-tight">Page Not Found</h1>
          <p className="text-secondary text-[13px] font-semibold leading-relaxed max-w-xs mx-auto">
            The page you're looking for doesn't exist or has been moved.
            Let's get you back on track.
          </p>
        </div>

        {/* Actions */}
        <div className="flex gap-3 justify-center select-none">
          <Button
            onClick={() => navigate(-1)}
            variant="secondary"
            className="flex items-center gap-2 h-10 px-5 text-[13px] font-bold"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_back</span>
            Go Back
          </Button>
          <Button
            onClick={() => navigate(ROUTES.HOME)}
            variant="primary"
            className="flex items-center gap-2 h-10 px-5 text-[13px] font-bold shadow-md shadow-primary/15"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">home</span>
            Go Home
          </Button>
        </div>

        {/* Quick nav links */}
        <div className="pt-5 border-t border-outline-variant select-none">
          <p className="text-[12px] font-bold  text-secondary mb-3">Or go directly to</p>
          <div className="flex gap-4 justify-center flex-wrap">
            {[
              { label: 'Dashboard', path: ROUTES.DASHBOARD },
              { label: 'Notes', path: ROUTES.NOTES },
              { label: 'Quizzes', path: ROUTES.QUIZZES },
              { label: 'AI Assistant', path: ROUTES.CHAT },
            ].map(({ label, path }) => (
              <button
                key={path}
                onClick={() => navigate(path)}
                className="text-[13px] font-bold text-primary hover:underline transition-all"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
};

export default NotFound;
