import React from 'react';
import { Link } from 'react-router-dom';
import Logo from '../../components/ui/Logo';

// Auth layout: showcase panel left (adapted from the supplied showcase
// package to the project theme: paper, graphite, amber, no blue, no
// navy), floating form card right. One screen, no page scroll.
const FEATURES = [
  ['calendar_month', 'Plan Your', 'Study', 'bg-[#fdeeda] text-[#d97706]'],
  ['trending_up', 'Track', 'Progress', 'bg-[#e7efe4] text-[#5f7161]'],
  ['emoji_events', 'Achieve', 'Your Dreams', 'bg-[#fdf0d5] text-[#b45309]'],
];

const Showcase = () => (
  <section className="relative hidden min-w-0 flex-col lg:flex">
    <div className="flex flex-1 items-center gap-4 xl:gap-8">
      <div className="min-w-0 max-w-[470px]">
        <h1 className="text-[42px] font-extrabold leading-[1.05] tracking-tight xl:text-[52px]">
          Study Smart,
          <span className="relative block text-[#d97706]">
            Achieve More.
            <span aria-hidden="true" className="absolute -bottom-2 left-1 h-2 w-[62%] rounded-[50%] border-t-4 border-[#d97706]" />
          </span>
        </h1>
        <p className="mt-7 text-[16px] leading-relaxed text-secondary">
          <strong className="font-bold text-on-surface">Your personal study companion</strong>
          <br />
          to plan, learn and track your progress.
        </p>
        <div className="mt-9 flex max-w-[440px]">
          {FEATURES.map(([icon, title, subtitle, tone], i) => (
            <div key={subtitle} className={`flex flex-1 flex-col items-center gap-2 text-center ${i > 0 ? 'border-l border-outline-variant' : ''}`}>
              <span aria-hidden="true" className={`flex h-[58px] w-[58px] items-center justify-center rounded-full ${tone}`}>
                <span className="material-symbols-outlined !text-[27px]">{icon}</span>
              </span>
              <span className="text-[13.5px] font-semibold leading-snug">
                {title}<br />{subtitle}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-11 flex max-w-[430px] items-center gap-4 rounded-full border border-[#f0d9b5] bg-[#fdeeda] px-6 py-4">
          <span aria-hidden="true" className="material-symbols-outlined !text-[32px] text-[#d97706]">rocket_launch</span>
          <span>
            <span className="block text-[14.5px] font-extrabold text-on-surface">Start learning smarter</span>
            <span className="block text-[12.5px] text-secondary">Start your journey with Preparation Mate today!</span>
          </span>
        </div>
      </div>
      <div className="hidden min-w-0 flex-1 justify-center min-[1450px]:flex">
        <img
          src="/images/preparation-mate-study-illustration.webp"
          alt=""
          className="w-full max-w-[400px] object-contain mix-blend-multiply dark:mix-blend-normal dark:rounded-2xl"
        />
      </div>
    </div>
  </section>
);

const AuthShell = ({ children }) => (
  <div className="relative h-dvh w-full overflow-hidden bg-background font-sans text-on-surface antialiased">
    <div aria-hidden="true" className="absolute -right-40 -top-56 h-[560px] w-[760px] rounded-full bg-surface-container" />
    <div aria-hidden="true" className="absolute -bottom-64 -left-40 h-[420px] w-[560px] rounded-full bg-surface-container" />
    <Link to="/" aria-label="Preparation Mate home" className="absolute left-5 top-5 z-10 flex items-center gap-2 transition hover:opacity-80 sm:left-8 sm:top-7">
      <Logo size={32} className="text-on-surface" />
      <span className="text-[19px] font-extrabold tracking-tight">Preparation Mate</span>
    </Link>
    <div className="relative grid h-full items-center gap-8 px-5 pt-16 sm:px-8 lg:grid-cols-[1fr_auto] lg:px-14 lg:pt-14 xl:px-20">
      <Showcase />
      <div className="flex max-h-full items-center justify-center overflow-y-auto py-2 lg:justify-end">
        <main className="my-auto w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-[0_18px_44px_rgba(46,46,46,0.12)] sm:p-8">
          {children}
        </main>
      </div>
    </div>
  </div>
);

export default AuthShell;
