import React from 'react';
import { Link } from 'react-router-dom';
import Logo from '../../components/ui/Logo';

// Floating-card auth layout (chosen 2026-12-18): study illustration fills
// the background on desktop, form floats in a white card on the right.
// On mobile the illustration hides and the card fills the screen.
const Illustration = () => (
  <svg viewBox="0 0 430 340" className="w-full max-w-[520px]" aria-hidden="true">
    <rect x="30" y="52" width="210" height="270" rx="14" className="fill-surface-container-lowest stroke-outline-variant" strokeWidth="2" transform="rotate(-5 135 187)" />
    <path d="M62 104h140M62 136h140M62 168h92" className="stroke-outline-variant" strokeWidth="11" strokeLinecap="round" />
    <path d="M150 208l-20 38h16l-8 30 34-44h-18z" fill="#d97706" />
    <rect x="196" y="228" width="128" height="84" rx="14" className="fill-action" />
    <path d="M218 258h84M218 282h52" className="stroke-on-action" strokeWidth="8" strokeLinecap="round" opacity="0.85" />
    <circle cx="318" cy="92" r="36" className="fill-surface-container-lowest stroke-on-surface" strokeWidth="3" />
    <path d="m302 92 11 11 21-23" stroke="#5f7161" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const AuthShell = ({ children }) => (
  <div className="relative min-h-screen w-full overflow-hidden bg-surface-container font-sans text-on-surface antialiased">
    <div aria-hidden="true" className="absolute inset-0 hidden items-center pl-10 pr-[480px] lg:flex xl:pl-20">
      <Illustration />
    </div>
    <div className="relative flex min-h-screen items-center justify-center p-4 sm:p-8 lg:justify-end lg:pr-16 xl:pr-24">
      <main className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-[0_18px_44px_rgba(46,46,46,0.14)] sm:p-9">
        <Link to="/" aria-label="Preparation Mate home" className="mb-7 flex items-center gap-2 transition hover:opacity-80">
          <Logo size={30} className="text-on-surface" />
          <span className="text-[17px] font-extrabold tracking-tight">Preparation Mate</span>
        </Link>
        {children}
      </main>
    </div>
  </div>
);

export default AuthShell;
