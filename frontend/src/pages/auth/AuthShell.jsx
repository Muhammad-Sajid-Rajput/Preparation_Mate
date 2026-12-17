import React from 'react';
import { Link } from 'react-router-dom';
import Logo from '../../components/ui/Logo';

// Floating-card auth layout (chosen 2026-12-18): brand top-left, study
// illustration with real mini content on the left, form card floating
// right. One screen, no page scroll on desktop or mobile.
const Illustration = () => (
  <svg viewBox="0 0 460 380" className="w-full max-w-[540px]" aria-hidden="true">
    {/* Note card with real content */}
    <g transform="rotate(-4 140 190)">
      <rect x="34" y="56" width="216" height="272" rx="14" className="fill-surface-container-lowest stroke-outline-variant" strokeWidth="2" />
      <text x="58" y="96" fontSize="17" fontWeight="800" className="fill-on-surface">Your notes</text>
      <rect x="58" y="110" width="104" height="22" rx="11" className="fill-surface-container" />
      <text x="70" y="125" fontSize="12" fontWeight="700" className="fill-on-surface-variant">AI summary ready</text>
      <text x="58" y="162" fontSize="13" className="fill-on-surface-variant">Key topics extracted</text>
      <text x="58" y="186" fontSize="13" className="fill-on-surface-variant">Weak areas identified</text>
      <text x="58" y="210" fontSize="13" className="fill-on-surface-variant">Review scheduled</text>
      <path d="M128 240l-18 34h14l-7 27 31-40h-16z" fill="#d97706" />
      <text x="162" y="272" fontSize="14" fontWeight="800" className="fill-on-surface">Quiz ready</text>
      <text x="162" y="292" fontSize="12" className="fill-secondary">10 questions</text>
    </g>
    {/* Mastery card */}
    <rect x="262" y="252" width="188" height="108" rx="14" className="fill-action" />
    <text x="284" y="286" fontSize="14" fontWeight="800" className="fill-on-action">Knowledge gaps</text>
    <text x="284" y="308" fontSize="12" className="fill-on-action" opacity="0.8">Weakest topic first</text>
    <rect x="284" y="322" width="144" height="8" rx="4" className="fill-on-action" opacity="0.25" />
    <rect x="284" y="322" width="96" height="8" rx="4" fill="#d97706" />
    {/* Correct badge */}
    <circle cx="356" cy="104" r="42" className="fill-surface-container-lowest stroke-on-surface" strokeWidth="3" />
    <path d="m337 104 13 13 25-27" stroke="#5f7161" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <text x="356" y="172" textAnchor="middle" fontSize="13" fontWeight="800" className="fill-on-surface">Correct</text>
  </svg>
);

const AuthShell = ({ children }) => (
  <div className="relative h-dvh w-full overflow-hidden bg-surface-container font-sans text-on-surface antialiased">
    {/* Brand top-left */}
    <Link to="/" aria-label="Preparation Mate home" className="absolute left-5 top-5 z-10 flex items-center gap-2 transition hover:opacity-80 sm:left-8 sm:top-7">
      <Logo size={32} className="text-on-surface" />
      <span className="text-[19px] font-extrabold tracking-tight">Preparation Mate</span>
    </Link>
    <div aria-hidden="true" className="absolute inset-0 hidden items-center pl-10 pt-16 pr-[500px] lg:flex xl:pl-20">
      <Illustration />
    </div>
    <div className="relative flex h-full items-center justify-center overflow-y-auto p-4 pt-20 sm:p-6 sm:pt-20 lg:justify-end lg:pr-14 lg:pt-6 xl:pr-20">
      <main className="my-auto w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-[0_18px_44px_rgba(46,46,46,0.14)] sm:p-8">
        {children}
      </main>
    </div>
  </div>
);

export default AuthShell;
