import React from 'react';

// Preparation Mate logo: open book with amber bolt (chosen 2026-12-18).
// Book outline uses currentColor so it adapts to light and dark mode.
const Logo = ({ size = 24, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    className={className}
    role="img"
    aria-label="Preparation Mate logo"
  >
    <path
      d="M32 16c-5-4-12-5-20-4v38c8-1 15 0 20 4 5-4 12-5 20-4V12c-8-1-15 0-20 4z"
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      strokeLinejoin="round"
    />
    <path d="M35 20 27 34h6l-3 10 9-15h-6z" fill="#d97706" />
  </svg>
);

export default Logo;
