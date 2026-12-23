import React from 'react';
import { Toaster } from 'react-hot-toast';

// Toasts are fired through react-hot-toast directly everywhere; this
// provider only mounts the Toaster. (It used to also publish a
// context value nothing consumed.)

export const ToastProvider = ({ children }) => {
  return (
    <>
      {children}
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: 'rgb(var(--c-surface-container-lowest) / 0.97)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgb(var(--c-outline-variant))',
            color: 'rgb(var(--c-on-surface))',
            fontSize: '12px',
            fontWeight: '700',
            fontFamily: 'Inter, sans-serif',
            borderRadius: '12px',
            padding: '10px 14px',
            boxShadow: '0 10px 30px rgba(46,46,46,0.10)',
          },
          success: {
            iconTheme: {
              primary: '#079455',
              secondary: '#FFFFFF',
            },
          },
          error: {
            iconTheme: {
              primary: '#D92D20',
              secondary: '#FFFFFF',
            },
          },
        }}
      />
    </>
  );
};
