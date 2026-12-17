import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const ConfirmDialog = ({
  open,
  title,
  body,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel
}) => {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    document.body.style.overflow = 'hidden';
    cancelRef.current?.focus();
    const handleKey = (e) => {
      if (e.key === 'Escape') { onCancel(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKey);
      previouslyFocused?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return createPortal(
    <div className="app-overlay z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-inverse-surface/40 backdrop-blur-sm transition-opacity"
        onClick={onCancel}
      />

      {/* Modal Container */}
      <div
        ref={dialogRef}
        aria-label={title}
        className="relative bg-surface/90 backdrop-blur-md rounded-2xl shadow-xl w-full max-w-md overflow-hidden transform transition-all border border-outline-variant flex flex-col p-6 font-sans select-none"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
          <h3 className="text-base font-bold text-on-surface">
            {title}
          </h3>
          <button
            onClick={onCancel}
            aria-label="Close dialog"
            className="w-10 h-10 flex items-center justify-center text-secondary/70 hover:text-on-surface transition-colors p-1 rounded-lg hover:bg-surface-container"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="py-4 text-left">
          <p className="text-xs font-semibold text-secondary leading-relaxed">
            {body}
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-outline-variant">
          <button
            ref={cancelRef}
            onClick={onCancel}
            className="min-h-[40px] px-4 border border-outline/80 text-secondary font-bold rounded-lg hover:bg-surface-container transition-all text-xs"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className={`min-h-[40px] px-4 font-bold rounded-lg transition-all active:scale-[0.98] text-xs ${
              danger
                ? 'bg-error text-on-action hover:bg-danger'
                : 'bg-action text-on-action hover:bg-action/85'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ConfirmDialog;
