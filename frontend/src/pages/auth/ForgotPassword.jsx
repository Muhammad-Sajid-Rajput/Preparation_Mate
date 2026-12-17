import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { forgotPassword } from '../../api/authApi';
import { validateEmail } from '../../utils/validators';
import ErrorBanner from '../../components/ui/ErrorBanner';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const emailErr = validateEmail(email);
    if (emailErr) { setError(emailErr); return; }
    setLoading(true);
    setError(null);
    try {
      await forgotPassword(email);
    } catch {
      // Always show success: security best practice (prevents email enumeration)
    } finally {
      setLoading(false);
      setSubmitted(true);
    }
  };

  const handleEmailChange = (val) => {
    setEmail(val);
    if (error) setError(null);
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center font-sans antialiased text-on-surface bg-background p-4">
      <main className="w-full max-w-[400px] flex flex-col items-center select-none">
        {/* Logo */}
        <Link to="/" aria-label="Preparation Mate home" className="w-full flex items-center justify-center gap-2 mb-6 transition hover:opacity-80">
          <span aria-hidden="true" className="material-symbols-outlined text-[32px] font-fill-1 text-on-surface">bolt</span>
          <span className="text-[24px] font-bold tracking-tight text-on-surface">Preparation Mate</span>
        </Link>

        {/* Card */}
        <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm p-6 sm:p-8 flex flex-col items-center relative overflow-hidden text-left">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />

          {!submitted ? (
            <>
              {/* Icon */}
              <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center mb-4">
                <span aria-hidden="true" className="material-symbols-outlined text-on-surface text-[24px]">lock_reset</span>
              </div>

              {/* Heading */}
              <div className="text-center mb-6 w-full">
                <h2 className="text-lg font-bold text-on-surface mb-1 leading-tight">Forgot your password?</h2>
                <p className="text-[13px] text-secondary font-semibold">Enter your email and we'll send you a reset link.</p>
              </div>

              {/* Form */}
              <form className="w-full space-y-4" onSubmit={handleSubmit}>
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-on-surface block" htmlFor="email">
                    Email address
                  </label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    className={`w-full h-10 px-3 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${
                      error ? 'border-danger focus:ring-danger/20' : 'border-outline focus:border-on-surface'
                    }`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-[42px] bg-action hover:bg-action/85   text-white font-bold rounded-lg flex items-center justify-center gap-2 transition-all duration-300  disabled:opacity-50 text-sm mt-2"
                >
                  {loading ? 'Sending...' : 'Send reset link'}
                  {!loading && <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_forward</span>}
                </button>
              </form>
            </>
          ) : (
            <>
              {/* Success Icon */}
              <div className="w-12 h-12 rounded-full bg-[#DCFCE7] flex items-center justify-center mb-4">
                <span aria-hidden="true" className="material-symbols-outlined text-[#16A34A] text-[24px]">mark_email_read</span>
              </div>

              <h2 className="text-lg font-bold text-on-surface text-center mb-1 leading-tight">Check your inbox</h2>
              <p className="text-[13px] text-secondary text-center font-semibold max-w-[300px] mb-6 leading-relaxed">
                If an account exists for this email, a password reset link has been sent.
              </p>

              <button
                onClick={() => { setSubmitted(false); setEmail(''); }}
                className="text-[13px] font-bold text-primary hover:underline"
              >
                Use a different email
              </button>
            </>
          )}

          {/* Back to login */}
          <Link
            className="mt-6 flex items-center gap-1.5 text-secondary hover:text-on-surface transition-colors text-[13px] font-bold self-center"
            to="/login"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_back</span>
            Back to login
          </Link>
        </div>
      </main>
    </div>
  );
};

export default ForgotPassword;
