import React, { useState } from 'react';

// Errors stay until the user dismisses them or a retry succeeds.
// Auto-dismissing used to blank pages that render only this banner,
// and an identical repeat error never reappeared.
const ErrorBanner = ({ message, onRetry, onDismiss }) => {
  const [dismissedMessage, setDismissedMessage] = useState(null);

  // Parent cleared the error: forget the dismissal so an identical
  // repeat error shows again instead of staying hidden.
  if (!message && dismissedMessage !== null) setDismissedMessage(null);

  if (!message || message === dismissedMessage) return null;

  const handleClose = () => {
    setDismissedMessage(message);
    if (onDismiss) onDismiss();
  };

  return (
    <div
      role="alert"
      className="fixed top-4 right-4 z-[9999] flex items-start gap-3 bg-danger-light border border-danger/30 border-l-4 border-l-red-600 rounded-r-lg p-3.5 shadow-xl max-w-[320px] sm:max-w-[400px] select-none animate-slide-in"
    >
      <span className="text-xs font-bold text-danger leading-relaxed flex-1">
        {message}
      </span>
      <div className="flex items-center gap-3 shrink-0">
        {onRetry && (
          <button
            onClick={onRetry}
            className="text-xs font-extrabold text-danger underline hover:text-danger/80 transition-colors"
          >
            Retry
          </button>
        )}
        <button
          onClick={handleClose}
          className="text-xs font-bold text-danger/60 hover:text-danger transition-colors p-1"
          aria-label="Close notification"
        >
          ✕
        </button>
      </div>
    </div>
  );
};

export default ErrorBanner;
