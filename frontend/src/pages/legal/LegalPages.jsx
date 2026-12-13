import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';

// Plain-language privacy, terms, and contact pages. These describe
// what the app actually does today: keep them in step with the code
// (storage, AI providers, quotas, export, deletion) when it changes.
const Shell = ({ title, children }) => (
  <div className="min-h-screen bg-background font-sans text-on-surface antialiased">
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <Link to={ROUTES.HOME} className="text-[13px] font-bold text-primary hover:underline">
        Back to home
      </Link>
      <h1 className="mt-4 text-[28px] font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 text-[13px] font-semibold text-secondary">
        Last updated 14 December 2026
      </p>
      <div className="mt-6 space-y-5 text-[14px] leading-relaxed text-secondary [&_h2]:text-[16px] [&_h2]:font-bold [&_h2]:text-on-surface [&_a]:font-bold [&_a]:text-primary [&_a:hover]:underline">
        {children}
      </div>
      <nav aria-label="Legal" className="mt-10 flex flex-wrap gap-4 border-t border-outline-variant pt-5 text-[13px] font-bold">
        <Link to={ROUTES.PRIVACY} className="text-primary hover:underline">Privacy</Link>
        <Link to={ROUTES.TERMS} className="text-primary hover:underline">Terms</Link>
        <Link to={ROUTES.CONTACT} className="text-primary hover:underline">Contact</Link>
      </nav>
    </div>
  </div>
);

export const PrivacyPage = () => (
  <Shell title="Privacy">
    <section>
      <h2>What we store</h2>
      <p>
        Your account name, email address, and a hashed password. The notes and resumes
        you upload, the text extracted from them, and everything the app builds from
        your studying: summaries, topics, quizzes and answers, topic mastery, study
        plans and tasks, chat messages, interview practice, and resume reviews.
      </p>
    </section>
    <section>
      <h2>Where it goes</h2>
      <p>
        Uploaded files are stored with Cloudinary and served through signed links.
        To generate summaries, quizzes, plans, chat answers, interview feedback, and
        resume reviews, relevant excerpts of your material are sent to our AI
        providers (Google Gemini and Groq). Do not upload material you are not
        allowed to share with those services. We do not sell your data or use it
        for advertising.
      </p>
    </section>
    <section>
      <h2>Cookies and browser storage</h2>
      <p>
        A secure httpOnly cookie keeps you signed in. Your browser also stores a
        short-lived access token, your theme choice, and unfinished quiz or chat
        state for your account so a refresh does not lose your place. Signing out
        clears the account-scoped state.
      </p>
    </section>
    <section>
      <h2>Your controls</h2>
      <p>
        In Settings you can download a complete JSON export of your data (profile,
        notes, quizzes, plans, chat, interviews, and resume reviews) and delete your
        account. Deletion removes your account data and uploaded files and cannot be
        undone. Data is kept until you delete it or your account.
      </p>
    </section>
    <section>
      <h2>Limits of this page</h2>
      <p>
        This is a plain-language summary of how the app works, not a substitute for
        legal advice. If anything here does not match what the app does, the app
        behaviour is the bug: tell us through the <Link to={ROUTES.CONTACT}>contact page</Link>.
      </p>
    </section>
  </Shell>
);

export const TermsPage = () => (
  <Shell title="Terms of use">
    <section>
      <h2>The service</h2>
      <p>
        Preparation Mate turns your own study material into summaries, quizzes,
        knowledge-gap tracking, study plans, AI chat, interview practice, and resume
        reviews. Accounts are free to start, with daily limits on AI features
        (uploads, quizzes, chat, plans, interviews, and resume reviews) that reset
        each day. Limits can change to keep the service sustainable, and the app
        tells you when you reach one.
      </p>
    </section>
    <section>
      <h2>AI output is an estimate</h2>
      <p>
        Summaries, quiz questions, scores, readiness numbers, interview feedback, and
        resume (ATS) scores are generated estimates. They can be wrong. They are not
        a guarantee of exam results, interview outcomes, or how any employer system
        will judge a resume. Check important answers against your source material.
      </p>
    </section>
    <section>
      <h2>Your material</h2>
      <p>
        Upload only material you have the right to use and to send to the AI
        providers named in the <Link to={ROUTES.PRIVACY}>privacy page</Link>. You
        keep ownership of your material. Do not use the service to cheat in a live
        exam or interview, to attack or overload the service, or to create accounts
        to dodge daily limits.
      </p>
    </section>
    <section>
      <h2>Availability</h2>
      <p>
        The service is provided as is, without a guarantee of uninterrupted
        availability. Keep your own copies of important notes: use the data export
        in Settings before deleting anything you may want back.
      </p>
    </section>
  </Shell>
);

export const ContactPage = () => (
  <Shell title="Contact">
    <section>
      <h2>Self-service first</h2>
      <p>
        Most account actions are in the app: download all of your data or delete
        your account from Settings, change your name and goal in Profile, and reset
        a forgotten password from the sign-in page.
      </p>
    </section>
    <section>
      <h2>Reaching the operator</h2>
      <p>
        A public support email address has not been published for this deployment
        yet. Until one is listed here, contact the person or organisation that gave
        you access to this app, and include the email address on your account and
        what you were doing when the problem happened. Never send your password or
        a sign-in code: nobody operating this service needs them.
      </p>
    </section>
  </Shell>
);
