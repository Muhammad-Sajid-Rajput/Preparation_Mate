import React, { useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { getTheme, setTheme } from '../../utils/theme';

/* Scroll reveal that never hides content when motion is reduced or
   IntersectionObserver is unavailable. */
const Reveal = ({ children, className = '', delay = 0 }) => {
  const ref = useRef(null);
  const [visible, setVisible] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window),
  );
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return undefined;
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } }),
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`${className} transition-all duration-700 ease-out ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}
    >
      {children}
    </div>
  );
};

const Icon = ({ name, className = 'text-[22px]' }) => (
  <span aria-hidden="true" className={`material-symbols-outlined ${className}`}>{name}</span>
);

const SectionHeading = ({ eyebrow, title, sub }) => (
  <Reveal className="mx-auto mb-12 max-w-2xl text-center">
    <span className="mb-3 inline-block rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[12px] font-extrabold uppercase tracking-widest text-primary">
      {eyebrow}
    </span>
    <h2 className="text-[28px] font-extrabold leading-tight tracking-tight text-on-surface sm:text-[36px]">{title}</h2>
    {sub && <p className="mt-3 text-sm font-medium leading-relaxed text-secondary sm:text-base">{sub}</p>}
  </Reveal>
);

const Bar = ({ label, detail, pct, tone }) => (
  <div>
    <div className="mb-1 flex items-center justify-between text-[12px] font-bold">
      <span className="text-on-surface">{label}</span>
      <span className={tone}>{detail}</span>
    </div>
    <div className="h-1.5 overflow-hidden rounded-full bg-surface-container">
      <div className={`h-full rounded-full ${tone === 'text-danger' ? 'bg-danger' : tone === 'text-warning' ? 'bg-warning' : 'bg-success'}`} style={{ width: `${pct}%` }} />
    </div>
  </div>
);

/* Rich product preview built in JSX. Every number is labelled example data. */
const ProductPreview = () => (
  <div className="relative mx-auto w-full max-w-5xl">
    <div aria-hidden="true" className="absolute -inset-6 rounded-[2rem] bg-gradient-to-r from-primary/25 via-primary-container/20 to-success/20 blur-2xl" />
    <div className="relative overflow-hidden rounded-2xl border border-outline-variant bg-surface/95 shadow-[0_40px_100px_rgba(15,82,186,0.22)] backdrop-blur">
      <div className="flex h-11 items-center justify-between border-b border-outline-variant bg-surface-container-low px-4">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-3 w-3 rounded-full bg-danger/70" />
          <span className="h-3 w-3 rounded-full bg-warning/80" />
          <span className="h-3 w-3 rounded-full bg-success/80" />
        </div>
        <div className="hidden items-center gap-2 rounded-md border border-outline-variant bg-surface px-4 py-1 font-mono text-[12px] font-semibold text-secondary sm:flex">
          <Icon name="lock" className="text-[14px]" /> preparation-mate.app/dashboard
        </div>
        <span className="rounded-full bg-warning-light px-2.5 py-0.5 text-[12px] font-extrabold uppercase tracking-wide text-warning">
          Example data
        </span>
      </div>

      <div className="grid grid-cols-1 text-left md:grid-cols-12">
        {/* Mini sidebar */}
        <div className="hidden flex-col gap-1 bg-gradient-to-b from-[#000926] to-[#0F52BA] p-4 text-white md:col-span-3 md:flex" aria-hidden="true">
          <div className="mb-4 flex items-center gap-2">
            <Icon name="bolt" className="text-[20px]" />
            <span className="text-sm font-extrabold tracking-tight">Preparation Mate</span>
          </div>
          {[['dashboard', 'Dashboard', true], ['description', 'My Notes'], ['quiz', 'Quizzes'], ['psychology', 'Knowledge Gaps'], ['calendar_today', 'Study Planner'], ['smart_toy', 'AI Assistant']].map(([icon, label, active]) => (
            <span key={label} className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-bold ${active ? 'bg-white/20 shadow-inner' : 'text-white/75'}`}>
              <Icon name={icon} className="text-[18px]" /> {label}
            </span>
          ))}
          <div className="mt-auto rounded-xl bg-white/10 p-3">
            <p className="flex items-center gap-1.5 text-[13px] font-extrabold">
              <Icon name="local_fire_department" className="text-[18px] text-warning" /> 6 day streak
            </p>
            <p className="mt-1 text-[12px] font-medium text-white/70">From real study activity days only.</p>
          </div>
        </div>

        {/* Main preview column */}
        <div className="space-y-4 bg-gradient-to-br from-surface-container-low to-surface p-4 sm:p-5 md:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface p-4 shadow-sm">
            <div>
              <p className="text-[12px] font-extrabold uppercase tracking-widest text-primary">Today&apos;s mission</p>
              <p className="mt-0.5 text-base font-extrabold text-on-surface">Review the cardiac cycle, then a 10 question quiz</p>
              <p className="text-[12px] font-semibold text-secondary">Exam in 10 days · 2 of 5 tasks done today</p>
            </div>
            <span className="rounded-lg bg-primary px-4 py-2 text-[13px] font-extrabold text-white shadow-lg shadow-primary/25">Start</span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-outline-variant bg-surface p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wide text-on-surface">
                  <Icon name="quiz" className="text-[18px] text-primary" /> Quiz in progress
                </h3>
                <span className="text-[12px] font-bold text-secondary">7 of 10 answered</span>
              </div>
              <p className="text-sm font-bold leading-relaxed text-on-surface">Which chamber pumps oxygenated blood to the body?</p>
              <div className="mt-3 space-y-2 text-[13px] font-semibold">
                <p className="rounded-lg border-2 border-primary bg-primary/10 px-3 py-2 text-on-surface">A · Right atrium</p>
                <p className="rounded-lg border border-outline-variant px-3 py-2 text-secondary">B · Left ventricle</p>
                <p className="rounded-lg border border-outline-variant px-3 py-2 text-secondary">C · Right ventricle</p>
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-[12px] font-semibold text-secondary">
                <Icon name="visibility_off" className="text-[16px]" /> Answers stay hidden until you submit.
              </p>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-outline-variant bg-surface p-4 shadow-sm">
                <h3 className="mb-3 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wide text-on-surface">
                  <Icon name="psychology" className="text-[18px] text-primary" /> Knowledge gaps
                </h3>
                <div className="space-y-3">
                  <Bar label="Human anatomy" detail="3/10 · 30%" pct={30} tone="text-danger" />
                  <Bar label="Contract law" detail="5/12 · 42%" pct={42} tone="text-warning" />
                  <Bar label="Financial ratios" detail="9/10 · 90%" pct={90} tone="text-success" />
                </div>
              </div>
              <div className="rounded-xl border border-outline-variant bg-surface p-4 shadow-sm">
                <h3 className="mb-2 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wide text-on-surface">
                  <Icon name="replay" className="text-[18px] text-primary" /> Review today
                </h3>
                <p className="text-[13px] font-semibold text-secondary">
                  Human anatomy is due: last attempted 4 days ago, scored 3/10.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-outline-variant bg-surface p-4 shadow-sm">
              <h3 className="mb-2 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wide text-on-surface">
                <Icon name="smart_toy" className="text-[18px] text-primary" /> Ask your notes
              </h3>
              <p className="text-[13px] font-medium leading-relaxed text-secondary">
                The left ventricle pumps oxygenated blood into the aorta, which carries it to the rest of the body.
                <span className="ml-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[12px] font-extrabold text-primary">[1]</span>
              </p>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] font-bold text-primary">
                <Icon name="description" className="text-[15px]" /> [1] Anatomy notes, Cardiac cycle section
              </p>
            </div>
            <div className="rounded-xl border border-outline-variant bg-surface p-4 shadow-sm">
              <h3 className="mb-3 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wide text-on-surface">
                <Icon name="calendar_today" className="text-[18px] text-primary" /> Planner
              </h3>
              <ul className="space-y-2 text-[13px] font-semibold">
                <li className="flex items-center gap-2 text-secondary">
                  <Icon name="check_circle" className="text-[18px] text-success" />
                  <span className="line-through">Heart chambers diagram</span>
                </li>
                <li className="flex items-center gap-2 text-on-surface">
                  <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded border-2 border-outline" />
                  Practice 10 MCQ questions
                </li>
                <li className="flex items-center gap-2 text-on-surface">
                  <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded border-2 border-outline" />
                  Revise weak topics from gaps
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>

    {/* Floating proof cards, desktop only */}
    <div aria-hidden="true" className="absolute -left-8 top-24 hidden rotate-[-4deg] rounded-2xl border border-outline-variant bg-surface/95 p-3.5 shadow-xl backdrop-blur lg:block">
      <p className="flex items-center gap-2 text-[13px] font-extrabold text-on-surface">
        <Icon name="record_voice_over" className="text-[20px] text-primary" /> Voice interview
      </p>
      <p className="mt-0.5 text-[12px] font-semibold text-secondary">Speak your answer, edit the transcript.</p>
    </div>
    <div aria-hidden="true" className="absolute -right-8 bottom-20 hidden rotate-[3deg] rounded-2xl border border-outline-variant bg-surface/95 p-3.5 shadow-xl backdrop-blur lg:block">
      <p className="flex items-center gap-2 text-[13px] font-extrabold text-on-surface">
        <Icon name="dark_mode" className="text-[20px] text-primary" /> Dark mode, mobile ready
      </p>
      <p className="mt-0.5 text-[12px] font-semibold text-secondary">Mobile friendly, easy on late night eyes.</p>
    </div>
  </div>
);

const bento = [
  {
    icon: 'upload_file', title: 'Notes become quizzes', span: 'lg:col-span-4',
    desc: 'Upload a PDF and get a summary, extracted topics, and quizzes generated from your own material. Topic chips jump straight into a focused quiz.',
    visual: (
      <div className="mt-5 flex flex-wrap gap-2" aria-hidden="true">
        {['Cardiac cycle', 'Contract law', 'Financial ratios', 'World history'].map((t) => (
          <span key={t} className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[12px] font-bold text-primary">{t}</span>
        ))}
      </div>
    ),
  },
  {
    icon: 'psychology', title: 'Knowledge gaps with evidence', span: 'lg:col-span-2',
    desc: 'Every mastery score shows the answers behind it, like 3/10, never a bare percentage.',
    visual: <div className="mt-5" aria-hidden="true"><Bar label="Weakest topic" detail="3/10 · 30%" pct={30} tone="text-danger" /></div>,
  },
  {
    icon: 'replay', title: 'Spaced review queue', span: 'lg:col-span-2',
    desc: 'Weak and stale topics come back when they are due, with the reason shown next to each one.',
  },
  {
    icon: 'smart_toy', title: 'AI chat with sources', span: 'lg:col-span-2',
    desc: 'Ask questions over your notes. Answers carry numbered sources naming the note and excerpt they came from.',
  },
  {
    icon: 'calendar_today', title: 'Planner around your exam', span: 'lg:col-span-2',
    desc: 'A day by day plan from your exam date and daily hours. Overdue tasks can move to today in one tap.',
  },
  {
    icon: 'record_voice_over', title: 'Interview practice, by voice', span: 'lg:col-span-3',
    desc: 'Mock interviews by role, level, or pasted job description. Speak your answer, edit the transcript, then compare it side by side with the model answer and rubric.',
  },
  {
    icon: 'description', title: 'Resume review you can act on', span: 'lg:col-span-3',
    desc: 'See what the parser extracted, which keywords are missing and where to add them, and how your score changes between uploads.',
  },
];

const steps = [
  { icon: 'upload_file', title: 'Upload your notes', desc: 'Drop in study PDFs from any subject. Preparation Mate summarizes them and extracts the topics worth studying.' },
  { icon: 'quiz', title: 'Test yourself honestly', desc: 'Take quizzes with answers hidden until submit. Keyboard shortcuts, flags, and review before you finish.' },
  { icon: 'trending_up', title: 'Fix what is actually weak', desc: 'Gaps, review queue, and planner all point at the same thing: your next best study session.' },
];

const loop = [
  ['Upload', 'upload_file'], ['Quiz', 'quiz'], ['Find gaps', 'psychology'], ['Review when due', 'replay'], ['Plan tomorrow', 'calendar_today'],
];

const honesty = [
  { icon: 'visibility_off', title: 'Answers hidden until submit', desc: 'Quiz and interview answers are never sent to your browser before you finish. No peeking, no inflated scores.' },
  { icon: 'format_quote', title: 'Citations, not confidence', desc: 'Chat answers name the note excerpt they came from. If your notes do not cover it, the app says so.' },
  { icon: 'percent', title: 'Every number shows its evidence', desc: 'Mastery shows correct over total. Scores explain what they are based on. Estimates are labelled as estimates.' },
  { icon: 'block', title: 'No fake progress', desc: 'No staged loading checkmarks, no invented streaks, no testimonials we made up. Activity counts only when you actually study.' },
];

const faqs = [
  { q: 'What do I upload?', a: 'PDF notes, slides, or study material from any subject or field. The app extracts text, builds a summary and topic list, and uses that material for quizzes and chat answers.' },
  { q: 'Are the quiz answers really hidden?', a: 'Yes. Correct answers and explanations stay on the server until you submit. Interview model answers are also withheld until your answer is evaluated.' },
  { q: 'How does the review queue decide what is due?', a: 'From your real mastery and last attempt on each topic. Each item shows why it is due, for example a low score from several days ago.' },
  { q: 'Can I practice interviews by speaking?', a: 'Yes, in browsers with speech recognition support. You see and can edit the transcript before submitting, and scoring is on content, not accent. Typing always works too.' },
  { q: 'Does it work on my phone?', a: 'Yes. The layout is mobile friendly with a bottom tab bar, and an offline shell keeps the already loaded app available without a connection. Dark mode is built in for late night study.' },
  { q: 'Is it free?', a: 'Yes, accounts are free to start. AI features have daily limits (uploads, quizzes, chat messages, plans, interviews, and resume reviews) that reset each day, and the app tells you when you reach one. There is no paid tier to unlock more today.' },
  { q: 'What happens after my exam date passes?', a: 'Your plan becomes a read only summary instead of showing negative days and recovery warnings. You can start a fresh plan whenever you are ready.' },
];

const Landing = () => {
  const { authStatus } = useContext(AuthContext) || {};
  // Only a server-verified session (or an offline-kept session the app
  // itself still admits) earns Open dashboard. While verifying, show a
  // neutral placeholder so the wrong button never flashes.
  const authVerifying = !authStatus || authStatus === 'verifying';
  const isAuthenticated = authStatus === 'authenticated' || authStatus === 'unverified';
  const [theme, setThemeState] = useState(() => getTheme());
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onTheme = (e) => setThemeState(e.detail);
    window.addEventListener('pm:theme', onTheme);
    return () => window.removeEventListener('pm:theme', onTheme);
  }, []);

  const primaryCta = authVerifying
    ? null
    : isAuthenticated
      ? { to: '/app/dashboard', label: 'Open dashboard' }
      : { to: '/register', label: 'Get started free' };

  const navLinks = [
    ['Features', '#features'], ['How it works', '#how-it-works'], ['Study loop', '#study-loop'],
    ['Career', '#career'], ['Honesty', '#honesty'], ['FAQ', '#faq'],
  ];

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-background font-sans text-on-surface antialiased">
      {/* Ambient background */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-primary/15 blur-[130px]" />
        <div className="absolute right-[-180px] top-[900px] h-[420px] w-[420px] rounded-full bg-success/10 blur-[120px]" />
        <div className="absolute left-[-180px] top-[2100px] h-[420px] w-[420px] rounded-full bg-primary-container/10 blur-[120px]" />
        <div
          className="absolute inset-x-0 top-0 h-[820px] opacity-[0.5]"
          style={{
            backgroundImage: 'linear-gradient(rgb(var(--c-primary) / 0.05) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--c-primary) / 0.05) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'linear-gradient(to bottom, black, transparent)',
            WebkitMaskImage: 'linear-gradient(to bottom, black, transparent)',
          }}
        />
      </div>

      {/* NAV */}
      <header className="fixed inset-x-0 top-0 z-50 border-b border-outline-variant/70 bg-surface/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5" aria-label="Preparation Mate home">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#000926] to-primary text-white shadow-lg shadow-primary/30">
              <Icon name="bolt" className="text-[20px]" />
            </span>
            <span className="text-[16px] font-extrabold tracking-tight">Preparation Mate</span>
          </Link>
          <nav className="hidden items-center gap-7 text-[13px] font-bold text-secondary lg:flex" aria-label="Landing">
            {navLinks.map(([label, href]) => (
              <a key={href} href={href} className="transition-colors hover:text-primary">{label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={theme === 'dark'}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-outline-variant bg-surface text-secondary transition hover:border-primary/50 hover:text-primary"
            >
              <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-[20px]" />
            </button>
            {authVerifying ? (
              <span aria-hidden="true" className="h-10 w-[132px] animate-pulse rounded-lg bg-surface-container" />
            ) : isAuthenticated ? (
              <Link to="/app/dashboard" className="rounded-lg bg-primary px-4 py-2.5 text-[13px] font-extrabold text-white shadow-lg shadow-primary/25 transition hover:-translate-y-0.5">
                Open dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="hidden px-3 py-2.5 text-[13px] font-extrabold text-secondary transition hover:text-primary sm:block">
                  Sign in
                </Link>
                <Link to="/register" className="rounded-lg bg-primary px-4 py-2.5 text-[13px] font-extrabold text-white shadow-lg shadow-primary/25 transition hover:-translate-y-0.5">
                  Get started
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-outline-variant bg-surface text-secondary lg:hidden"
            >
              <Icon name={menuOpen ? 'close' : 'menu'} className="text-[20px]" />
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="border-t border-outline-variant bg-surface/95 px-4 py-3 backdrop-blur-xl lg:hidden" aria-label="Landing mobile">
            <div className="grid grid-cols-2 gap-1">
              {navLinks.map(([label, href]) => (
                <a key={href} href={href} onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-bold text-secondary transition hover:bg-surface-container-low hover:text-primary">
                  {label}
                </a>
              ))}
              {authVerifying ? (
                <span aria-hidden="true" className="h-10 animate-pulse rounded-lg bg-surface-container" />
              ) : isAuthenticated ? (
                <Link to="/app/dashboard" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-bold text-secondary transition hover:bg-surface-container-low hover:text-primary">
                  Open dashboard
                </Link>
              ) : (
                <Link to="/login" className="rounded-lg px-3 py-2.5 text-sm font-bold text-secondary transition hover:bg-surface-container-low hover:text-primary">
                  Sign in
                </Link>
              )}
            </div>
          </nav>
        )}
      </header>

      <main className="relative">
        {/* HERO */}
        <section className="mx-auto max-w-7xl px-4 pb-20 pt-32 text-center sm:px-6 sm:pt-40 lg:px-8">
          <Reveal>
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-surface/80 px-4 py-1.5 text-[12px] font-extrabold uppercase tracking-widest text-primary shadow-sm backdrop-blur">
              <Icon name="auto_awesome" className="text-[16px]" />
              Quizzes, gaps, and review from your own notes
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h1 className="mx-auto mt-7 max-w-4xl text-[40px] font-extrabold leading-[1.05] tracking-tight sm:text-[64px]">
              Stop rereading notes.
              <span className="block bg-gradient-to-r from-primary via-primary-container to-success bg-clip-text text-transparent">
                Start fixing what you actually get wrong.
              </span>
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mx-auto mt-6 max-w-2xl text-base font-medium leading-relaxed text-secondary sm:text-lg">
              Preparation Mate turns your PDFs into quizzes, finds your weak topics from real answers,
              brings them back for review when they are due, and plans your study day by day. Any subject, any level: school, university, medicine, law, business, engineering, arts, or professional exams.
            </p>
          </Reveal>
          <Reveal delay={240}>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              {primaryCta ? (
                <Link
                  to={primaryCta.to}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-8 py-3.5 text-sm font-extrabold text-white shadow-xl shadow-primary/30 transition hover:-translate-y-0.5 hover:shadow-2xl hover:shadow-primary/35 active:scale-[0.98] sm:w-auto"
                >
                  {primaryCta.label} <Icon name="arrow_forward" className="text-[18px]" />
                </Link>
              ) : (
                <span aria-hidden="true" className="h-[50px] w-full animate-pulse rounded-xl bg-surface-container sm:w-[196px]" />
              )}
              <a
                href="#how-it-works"
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-outline-variant bg-surface/85 px-8 py-3.5 text-sm font-extrabold text-on-surface shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-primary/50 hover:text-primary sm:w-auto"
              >
                <Icon name="play_circle" className="text-[18px] text-primary" /> See how it works
              </a>
            </div>
            <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px] font-bold text-secondary">
              {[
                ['visibility_off', 'Answers hidden until submit'],
                ['format_quote', 'Chat answers cite your notes'],
                ['percent', 'Scores show their evidence'],
              ].map(([icon, label]) => (
                <li key={label} className="flex items-center gap-1.5">
                  <Icon name={icon} className="text-[17px] text-success" /> {label}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={320} className="mt-16">
            <ProductPreview />
          </Reveal>
        </section>

        {/* FEATURE BENTO */}
        <section id="features" className="scroll-mt-24 px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeading
              eyebrow="Features"
              title="One study system, not five disconnected tools"
              sub="Notes, quizzes, gaps, review, planner, interview, and resume all feed the same picture of what you know."
            />
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
              {bento.map((f, i) => (
                <Reveal key={f.title} delay={(i % 3) * 80} className={f.span}>
                  <article className="group h-full rounded-3xl border border-outline-variant bg-surface/90 p-7 shadow-[0_14px_45px_rgba(15,82,186,0.06)] backdrop-blur transition duration-300 hover:-translate-y-1.5 hover:border-primary/40 hover:shadow-[0_24px_60px_rgba(15,82,186,0.14)]">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary transition duration-300 group-hover:bg-primary group-hover:text-white group-hover:shadow-lg group-hover:shadow-primary/30">
                      <Icon name={f.icon} className="text-[24px]" />
                    </div>
                    <h3 className="mt-5 text-lg font-extrabold tracking-tight text-on-surface">{f.title}</h3>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-secondary">{f.desc}</p>
                    {f.visual}
                  </article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section id="how-it-works" className="scroll-mt-24 border-y border-outline-variant/70 bg-surface-container-low/70 px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeading eyebrow="How it works" title="From PDF to plan in three steps" />
            <div className="relative grid grid-cols-1 gap-6 md:grid-cols-3">
              <div aria-hidden="true" className="absolute left-[16%] right-[16%] top-10 hidden border-t-2 border-dashed border-primary/30 md:block" />
              {steps.map((s, i) => (
                <Reveal key={s.title} delay={i * 100}>
                  <article className="relative h-full rounded-3xl border border-outline-variant bg-surface p-8 text-center shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-primary/10">
                    <div className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-primary/15 to-success/15 text-primary">
                      <Icon name={s.icon} className="text-[36px]" />
                      <span className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-[13px] font-extrabold text-white shadow-lg shadow-primary/40">
                        {i + 1}
                      </span>
                    </div>
                    <h3 className="mt-6 text-lg font-extrabold tracking-tight text-on-surface">{s.title}</h3>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-secondary">{s.desc}</p>
                  </article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* STUDY LOOP */}
        <section id="study-loop" className="scroll-mt-24 px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2">
            <Reveal>
              <span className="mb-3 inline-block rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[12px] font-extrabold uppercase tracking-widest text-primary">
                The study loop
              </span>
              <h2 className="text-[28px] font-extrabold leading-tight tracking-tight sm:text-[36px]">
                Every session makes the next one smarter
              </h2>
              <p className="mt-4 text-base font-medium leading-relaxed text-secondary">
                A quiz is not the end of studying here. Your answers update topic mastery, weak topics
                enter the review queue with a due reason, and the planner reshapes tomorrow around what
                still needs work. Cmd+K finds any note instantly, and your streak counts only days you
                genuinely studied.
              </p>
              <ul className="mt-6 space-y-3 text-sm font-bold text-on-surface">
                {[
                  'Upload one note and the dashboard points to your next step',
                  'Dashboard opens on today: mission, review queue, streak',
                  'Overdue planner tasks move to today in one tap',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Icon name="check_circle" className="mt-0.5 text-[19px] text-success" /> {item}
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal delay={120}>
              <div className="rounded-3xl border border-outline-variant bg-surface/90 p-6 shadow-[0_24px_70px_rgba(15,82,186,0.12)] backdrop-blur sm:p-8">
                <div className="flex flex-wrap items-center justify-center gap-2" aria-label="Study loop: upload, quiz, find gaps, review when due, plan tomorrow">
                  {loop.map(([label, icon], i) => (
                    <React.Fragment key={label}>
                      <span className="flex items-center gap-2 rounded-2xl border border-primary/25 bg-primary/10 px-3.5 py-2.5 text-[13px] font-extrabold text-primary">
                        <Icon name={icon} className="text-[18px]" /> {label}
                      </span>
                      {i < loop.length - 1 && <Icon name="arrow_forward" className="text-[18px] text-secondary" />}
                    </React.Fragment>
                  ))}
                </div>
                <div className="mt-7 space-y-4">
                  <Bar label="Human anatomy" detail="3/10 · due today" pct={30} tone="text-danger" />
                  <Bar label="Contract law" detail="5/12 · due in 2 days" pct={42} tone="text-warning" />
                  <Bar label="Financial ratios" detail="9/10 · on track" pct={90} tone="text-success" />
                </div>
                <p className="mt-5 rounded-xl bg-surface-container-low px-4 py-3 text-[13px] font-semibold leading-relaxed text-secondary">
                  Example data. In the app, these bars come from your own quiz answers, with the counts always visible.
                </p>
              </div>
            </Reveal>
          </div>
        </section>

        {/* CAREER */}
        <section id="career" className="scroll-mt-24 border-y border-outline-variant/70 bg-gradient-to-b from-surface-container-low/80 to-surface px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeading
              eyebrow="Career"
              title="Exam preparation today, interview preparation tomorrow"
              sub="The same honest feedback loop, pointed at your next job."
            />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Reveal>
                <article className="h-full overflow-hidden rounded-3xl border border-outline-variant bg-surface shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-primary/10">
                  <div className="bg-gradient-to-r from-[#000926] to-primary p-7 text-white">
                    <Icon name="record_voice_over" className="text-[32px]" />
                    <h3 className="mt-3 text-xl font-extrabold tracking-tight">Mock interviews that feel real</h3>
                    <p className="mt-1.5 text-sm font-medium leading-relaxed text-white/80">
                      Pick any role in any field and a level, or paste a job description. Answer by voice or text.
                    </p>
                  </div>
                  <ul className="space-y-3.5 p-7 text-sm font-bold text-on-surface">
                    {[
                      'Model answer hidden until your answer is evaluated',
                      'Your answer and the model, side by side, with a rubric',
                      'History with scores so improvement is visible',
                    ].map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Icon name="check_circle" className="mt-0.5 text-[19px] text-success" /> {item}
                      </li>
                    ))}
                  </ul>
                </article>
              </Reveal>
              <Reveal delay={120}>
                <article className="h-full overflow-hidden rounded-3xl border border-outline-variant bg-surface shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-primary/10">
                  <div className="bg-gradient-to-r from-primary to-success p-7 text-white">
                    <Icon name="description" className="text-[32px]" />
                    <h3 className="mt-3 text-xl font-extrabold tracking-tight">Resume review with a paper trail</h3>
                    <p className="mt-1.5 text-sm font-medium leading-relaxed text-white/85">
                      ATS style scoring that shows its work instead of asking for blind trust.
                    </p>
                  </div>
                  <ul className="space-y-3.5 p-7 text-sm font-bold text-on-surface">
                    {[
                      'Parse preview: see exactly what was extracted',
                      'Missing keywords with guidance on where to add them',
                      'Score delta between uploads, so fixes prove themselves',
                    ].map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Icon name="check_circle" className="mt-0.5 text-[19px] text-success" /> {item}
                      </li>
                    ))}
                  </ul>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* HONESTY */}
        <section id="honesty" className="scroll-mt-24 px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <SectionHeading
              eyebrow="Built honestly"
              title="No fake scores. No invented progress."
              sub="Study apps love big numbers. We would rather show you a true 3/10 than a comforting 78 percent from nowhere."
            />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {honesty.map((h, i) => (
                <Reveal key={h.title} delay={i * 80}>
                  <article className="group h-full rounded-3xl border border-outline-variant bg-surface/90 p-7 shadow-sm backdrop-blur transition duration-300 hover:-translate-y-1.5 hover:border-success/50 hover:shadow-xl hover:shadow-success/10">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-success/10 text-success transition duration-300 group-hover:bg-success group-hover:text-white">
                      <Icon name={h.icon} className="text-[24px]" />
                    </div>
                    <h3 className="mt-5 text-base font-extrabold tracking-tight text-on-surface">{h.title}</h3>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-secondary">{h.desc}</p>
                  </article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-24 border-t border-outline-variant/70 bg-surface-container-low/60 px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="FAQ" title="Questions learners actually ask" />
            <div className="space-y-3">
              {faqs.map((f, i) => (
                <Reveal key={f.q} delay={i * 50}>
                  <details className="group rounded-2xl border border-outline-variant bg-surface shadow-sm transition hover:border-primary/40">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5 text-[15px] font-extrabold text-on-surface [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <Icon name="expand_more" className="shrink-0 text-[22px] text-primary transition-transform duration-300 group-open:rotate-180" />
                    </summary>
                    <p className="px-6 pb-6 text-sm font-medium leading-relaxed text-secondary">{f.a}</p>
                  </details>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="px-4 pb-24 pt-4 sm:px-6 lg:px-8">
          <Reveal className="mx-auto max-w-7xl">
            <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#000926] via-primary to-primary-container px-6 py-16 text-center text-white shadow-[0_40px_100px_rgba(15,82,186,0.35)] sm:px-12">
              <div aria-hidden="true" className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
              <div aria-hidden="true" className="absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-success/25 blur-3xl" />
              <div className="relative">
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 shadow-inner backdrop-blur">
                  <Icon name="bolt" className="text-[30px]" />
                </span>
                <h2 className="mx-auto mt-6 max-w-2xl text-[30px] font-extrabold leading-tight tracking-tight sm:text-[40px]">
                  Your next study session can start with your weakest topic.
                </h2>
                <p className="mx-auto mt-4 max-w-xl text-base font-medium leading-relaxed text-white/85">
                  Upload one PDF, take one honest quiz, and see exactly what to fix first.
                </p>
                {primaryCta ? (
                  <Link
                    to={primaryCta.to}
                    className="mt-9 inline-flex items-center gap-2 rounded-xl bg-white px-8 py-3.5 text-sm font-extrabold text-primary shadow-2xl transition hover:-translate-y-0.5 active:scale-[0.98]"
                  >
                    {primaryCta.label} <Icon name="arrow_forward" className="text-[18px]" />
                  </Link>
                ) : (
                  <span aria-hidden="true" className="mt-9 inline-block h-[50px] w-[196px] animate-pulse rounded-xl bg-white/25" />
                )}
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="relative border-t border-outline-variant bg-surface">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-4 lg:px-8">
          <div className="md:col-span-2">
            <Link to="/" aria-label="Preparation Mate home" className="inline-flex items-center gap-2.5 rounded-lg transition hover:opacity-80">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#000926] to-primary text-white">
                <Icon name="bolt" className="text-[20px]" />
              </span>
              <span className="text-[16px] font-extrabold tracking-tight text-on-surface">Preparation Mate</span>
            </Link>
            <p className="mt-4 max-w-sm text-sm font-medium leading-relaxed text-secondary">
              Quizzes, knowledge gaps, spaced review, and a study planner, all built from your own notes
              and your real answers.
            </p>
          </div>
          <nav aria-label="Product">
            <h3 className="text-[13px] font-extrabold uppercase tracking-widest text-on-surface">Product</h3>
            <ul className="mt-4 space-y-2.5 text-sm font-bold text-secondary">
              {navLinks.slice(0, 4).map(([label, href]) => (
                <li key={href}><a href={href} className="transition hover:text-primary">{label}</a></li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Account">
            <h3 className="text-[13px] font-extrabold uppercase tracking-widest text-on-surface">Account</h3>
            <ul className="mt-4 space-y-2.5 text-sm font-bold text-secondary">
              <li><a href="#honesty" className="transition hover:text-primary">Built honestly</a></li>
              <li><a href="#faq" className="transition hover:text-primary">FAQ</a></li>
              <li><Link to="/privacy" className="transition hover:text-primary">Privacy</Link></li>
              <li><Link to="/terms" className="transition hover:text-primary">Terms</Link></li>
              <li><Link to="/contact" className="transition hover:text-primary">Contact</Link></li>
              {authVerifying ? (
                <li aria-hidden="true"><span className="block h-5 w-28 animate-pulse rounded bg-surface-container" /></li>
              ) : isAuthenticated ? (
                <li><Link to="/app/dashboard" className="transition hover:text-primary">Open dashboard</Link></li>
              ) : (
                <>
                  <li><Link to="/login" className="transition hover:text-primary">Sign in</Link></li>
                  <li><Link to="/register" className="transition hover:text-primary">Get started</Link></li>
                </>
              )}
            </ul>
          </nav>
        </div>
        <div className="border-t border-outline-variant">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-[13px] font-semibold text-secondary sm:flex-row sm:px-6 lg:px-8">
            <span>&copy; {new Date().getFullYear()} Preparation Mate. All rights reserved.</span>
            <span>Dark mode ready · Works on mobile · Free with daily AI limits</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
