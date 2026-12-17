import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { validateEmail, validatePassword } from '../../utils/validators';
import { ROUTES } from '../../constants/routes';
import ErrorBanner from '../../components/ui/ErrorBanner';
import * as authApi from '../../api/authApi';
import { handleApiError } from '../../utils/handleApiError';
import Logo from '../../components/ui/Logo';

// A refresh on the OTP step used to lose the whole registration flow:
// step and email lived only in component state. Persist just the
// pending-verification email (never the password) for this tab
// session so a refresh resumes at the code step. It is cleared on
// successful verification or when the user starts over.
const PENDING_KEY = 'pm_pending_registration';
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const loadPendingRegistration = () => {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.email || typeof parsed.email !== 'string') return null;
    if (!parsed.savedAt || Date.now() - parsed.savedAt > PENDING_MAX_AGE_MS) {
      sessionStorage.removeItem(PENDING_KEY);
      return null;
    }
    return parsed;
  } catch { return null; }
};
const savePendingRegistration = (email) => {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ email, savedAt: Date.now() }));
  } catch { /* storage blocked: refresh resume just will not work */ }
};
const clearPendingRegistration = () => {
  try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
};

const Register = () => {
  const navigate = useNavigate();
  const [pending] = useState(loadPendingRegistration);
  const [step, setStep] = useState(pending ? 3 : 1);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(pending?.email || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmationCode, setConfirmationCode] = useState('');
  // No silent default: the learner picks what they are preparing for.
  const [goal, setGoal] = useState('');

  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const { register, verifyEmail } = useAuth();
  const [resending, setResending] = useState(false);
  const [resendMsg, setResendMsg] = useState('');
  const [emailSent, setEmailSent] = useState(null);

  // Strength meter counts the actual password rules met (0-4 segments).
  const ruleChecks = [
    password.length >= 8,
    /[A-Z]/.test(password) && /[a-z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];
  const strength = ruleChecks.filter(Boolean).length;

  const validateStep1 = () => {
    const errs = {};
    const emailErr = validateEmail(email);

    if (!fullName.trim()) errs.name = 'Full name is required';
    if (emailErr) errs.email = emailErr;
    if (!goal) errs.goal = 'Choose what you are preparing for';

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep2 = () => {
    const errs = {};
    const passErr = validatePassword(password);

    if (passErr) errs.password = passErr;
    if (password !== confirmPassword) {
      errs.confirmPassword = 'Passwords do not match';
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep3 = () => {
    const errs = {};
    if (confirmationCode.trim().length !== 6) {
      errs.code = 'Please enter a valid 6-digit confirmation code';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleStep1Submit = async (e) => {
    e.preventDefault();
    if (validateStep1()) {
      setLoading(true);
      setApiError(null);
      try {
        // check-email only validates the address shape. It never
        // reveals whether an account exists, so there is no
        // duplicate-account branch to handle here.
        await authApi.checkEmail(email);
        setStep(2);
      } catch (err) {
        setApiError(handleApiError(err).message || 'Failed to verify email. Please try again.');
      } finally {
        setLoading(false);
      }
    }
  };

  const handleRegister = async () => {
    setLoading(true);
    setApiError(null);
    const result = await register({
      name: fullName,
      email: email,
      password: password,
      goal,
    });
    setLoading(false);

    if (result.success) {
      // A duplicate email also returns success (201) so registration
      // cannot enumerate accounts: the owner gets sign-in guidance by
      // email instead of a code. The OTP step copy stays honest for
      // both cases, and emailSent says whether any email went out.
      setEmailSent(result.data?.emailSent !== false);
      savePendingRegistration(email.trim().toLowerCase());
      setStep(3); // Advance to OTP step
    } else {
      setApiError(result.message);
    }
  };

  const handleStep2Submit = (e) => {
    e.preventDefault();
    if (validateStep2()) {
      handleRegister();
    }
  };

  const handleStep3Submit = async (e) => {
    e.preventDefault();
    if (validateStep3()) {
      setLoading(true);
      setApiError(null);
      const result = await verifyEmail(email, confirmationCode);
      setLoading(false);
      if (result.success) {
        clearPendingRegistration();
        navigate(result.signedIn ? ROUTES.DASHBOARD : ROUTES.LOGIN, { replace: true });
      } else {
        setApiError(result.message || 'Invalid or expired code. Please try again.');
      }
    }
  };

  const handleResend = async () => {
    setResending(true);
    setResendMsg('');
    try {
      await authApi.resendOtp(email);
      // The backend answer is deliberately generic, so the copy is too.
      setResendMsg('If this email has an unverified account, a new code has been sent.');
      savePendingRegistration(email.trim().toLowerCase());
    } catch {
      setResendMsg('Failed to resend. Please try again.');
    }
    setResending(false);
  };

  const handleStartOver = () => {
    clearPendingRegistration();
    setConfirmationCode('');
    setPassword('');
    setConfirmPassword('');
    setResendMsg('');
    setEmailSent(null);
    setApiError(null);
    setStep(1);
  };

  const handleFieldChange = (setter, field) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setter(val);
    if (fieldErrors[field]) {
      setFieldErrors(prev => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center font-sans antialiased text-on-surface bg-background p-4 sm:p-8">
      {/* BRAND ABOVE THE CARD */}
      <Link to="/" aria-label="Preparation Mate home" className="w-full max-w-md flex items-center justify-center gap-2 mb-6 px-4 sm:px-0 select-none transition hover:opacity-80">
        <Logo size={36} className="text-on-surface" />
        <span className="text-[24px] font-bold tracking-tight text-on-surface">Preparation Mate</span>
      </Link>

      <div className="w-full max-w-md flex bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden relative border border-outline-variant">
        {/* Form */}
        <div className="w-full bg-surface-container-lowest flex flex-col justify-center items-center p-6 sm:p-10 relative">
          {/* Back link - absolutely positioned top-right inside the column */}
          <Link to="/" className="absolute top-6 right-6 inline-flex items-center gap-1.5 text-secondary hover:text-on-surface transition-colors text-[13px] font-bold z-50">
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_back</span>
            Back to home
          </Link>

          <div className="w-full max-w-[380px] flex flex-col">
            {/* Error Banner */}
            <ErrorBanner message={apiError} onDismiss={() => setApiError(null)} />

            {/* Step 1: Name and Email */}
            {step === 1 && (
              <>
                <div className="mb-2 text-center">
                  <span className="px-2 py-0.5 bg-surface-container text-secondary rounded text-[12px] font-bold tracking-wide select-none">
                    Step 1 of 3
                  </span>
                </div>
                <h2 className="text-xl font-bold text-on-surface mb-5 tracking-tight text-center">Personal Details</h2>

                <form className="space-y-3.5" onSubmit={handleStep1Submit}>
                  {/* Full name field */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="fullName">
                      Full name
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      autoComplete="name"
                      autoFocus
                      required
                      placeholder="Your full name"
                      value={fullName}
                      onChange={handleFieldChange(setFullName, 'name')}
                      className={`w-full h-10 px-3 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${fieldErrors.name ? 'border-danger focus:ring-danger/20' : 'border-outline focus:border-on-surface'
                        }`}
                    />
                    {fieldErrors.name && (
                      <p role="alert" className="text-[13px] text-danger font-bold">{fieldErrors.name}</p>
                    )}
                  </div>

                  {/* Email field */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="email">
                      Email address
                    </label>
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      required
                      placeholder="you@example.com"
                      value={email}
                      onChange={handleFieldChange(setEmail, 'email')}
                      className={`w-full h-10 px-3 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${fieldErrors.email ? 'border-danger focus:ring-danger/20' : 'border-outline focus:border-on-surface'
                        }`}
                    />
                    {fieldErrors.email && (
                      <p role="alert" className="text-[13px] text-danger font-bold">{fieldErrors.email}</p>
                    )}
                  </div>

                  <fieldset className="space-y-1.5">
                    <legend className="text-sm font-semibold text-on-surface select-none">
                      What are you preparing for?
                    </legend>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {[
                        ['exam', 'An exam'],
                        ['interview', 'Interviews'],
                        ['both', 'Exam and interviews'],
                        ['learning', 'General learning'],
                      ].map(([value, label]) => (
                        <label
                          key={value}
                          className={`flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold transition-colors ${
                            goal === value
                              ? 'border-on-surface bg-surface-container text-on-surface'
                              : 'border-outline text-on-surface hover:border-on-surface'
                          }`}
                        >
                          <input
                            type="radio"
                            name="goal"
                            value={value}
                            checked={goal === value}
                            onChange={() => {
                              setGoal(value);
                              setFieldErrors((prev) => {
                                const next = { ...prev };
                                delete next.goal;
                                return next;
                              });
                            }}
                            className="accent-primary"
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                    {fieldErrors.goal && (
                      <p role="alert" className="text-[13px] text-danger font-bold">{fieldErrors.goal}</p>
                    )}
                    <p className="text-[12px] text-secondary font-medium">
                      You can change this later in your profile.
                    </p>
                  </fieldset>

                  <button
                    type="submit"
                    className="w-full h-[42px] bg-action hover:bg-action/85   text-on-action font-bold rounded-lg flex items-center justify-center gap-2 transition-all duration-300  mt-6 text-sm"
                  >
                    Continue
                  </button>
                </form>

                <p className="text-center text-[13px] text-secondary font-semibold mt-6 select-none">
                  Already have an account?{' '}
                  <Link to="/login" className="font-bold text-primary hover:underline">
                    Sign in
                  </Link>
                </p>
              </>
            )}

            {/* Step 2: Passwords */}
            {step === 2 && (
              <>
                <div className="mb-2 text-center">
                  <span className="px-2 py-0.5 bg-surface-container text-secondary rounded text-[12px] font-bold tracking-wide select-none">
                    Step 2 of 3
                  </span>
                </div>
                <h2 className="text-xl font-bold text-on-surface mb-5 tracking-tight text-center">Secure your account</h2>

                <form className="space-y-3.5" onSubmit={handleStep2Submit}>
                  {/* Password field */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="password">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="password"
                        autoComplete="new-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        placeholder="••••••••"
                        value={password}
                        onChange={handleFieldChange(setPassword, 'password')}
                        className={`w-full h-10 px-3 pr-10 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${fieldErrors.password ? 'border-danger focus:ring-danger/20' : 'border-outline focus:border-on-surface'
                          }`}
                      />
                      <button
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-on-surface transition-colors flex items-center justify-center"
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword(!showPassword)}
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                          {showPassword ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>

                    {/* Strength Meter */}
                    <div className="pt-1.5 text-left">
                      <div className="flex gap-1 h-[4px] mb-1">
                        <div
                          className={`flex-1 rounded-full transition-colors duration-300 ${strength >= 1
                            ? strength === 1
                              ? 'bg-error'
                              : strength === 2
                                ? 'bg-warning'
                                : 'bg-action'
                            : 'bg-surface-container-high/35'
                            }`}
                        ></div>
                        <div
                          className={`flex-1 rounded-full transition-colors duration-300 ${strength >= 2
                            ? strength === 2
                              ? 'bg-warning'
                              : 'bg-action'
                            : 'bg-surface-container-high/35'
                            }`}
                        ></div>
                        <div
                          className={`flex-1 rounded-full transition-colors duration-300 ${strength >= 3 ? 'bg-action' : 'bg-surface-container-high/35'
                            }`}
                        ></div>
                        <div
                          className={`flex-1 rounded-full transition-colors duration-300 ${strength >= 4 ? 'bg-action' : 'bg-surface-container-high/35'
                            }`}
                        ></div>
                      </div>
                      <span className="text-[12px] text-secondary font-semibold">8+ characters with uppercase, lowercase, a number, and a special character</span>
                    </div>
                    {fieldErrors.password && (
                      <p role="alert" className="text-[13px] text-danger font-bold">{fieldErrors.password}</p>
                    )}
                  </div>

                  {/* Confirm Password field */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="confirmPassword">
                      Confirm password
                    </label>
                    <input
                      id="confirmPassword"
                      autoComplete="new-password"
                      type="password"
                      required
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={handleFieldChange(setConfirmPassword, 'confirmPassword')}
                      className={`w-full h-10 px-3 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${fieldErrors.confirmPassword ? 'border-danger focus:ring-danger/20' : 'border-outline focus:border-on-surface'
                        }`}
                    />
                    {fieldErrors.confirmPassword && (
                      <p role="alert" className="text-[13px] text-danger font-bold">{fieldErrors.confirmPassword}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 mt-6">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="w-[90px] h-[42px] border border-outline/80 text-secondary font-bold rounded-lg hover:bg-surface-container transition-all text-sm"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 h-[42px] bg-action hover:bg-action/85   text-on-action font-bold rounded-lg flex items-center justify-center transition-all duration-300  disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                    >
                      {loading ? 'Creating...' : 'Create Account'}
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Step 3: Confirmation Code */}
            {step === 3 && (
              <>
                <div className="mb-2 text-center">
                  <span className="px-2 py-0.5 bg-surface-container text-secondary rounded text-[12px] font-bold tracking-wide select-none">
                    Step 3 of 3
                  </span>
                </div>
                <h2 className="text-xl font-bold text-on-surface mb-2 tracking-tight text-center">Check your email</h2>
                <p className="text-[13px] text-secondary font-semibold mb-5 leading-relaxed">
                  {emailSent === false ? (
                    <>We could not send an email to <span className="font-bold text-on-surface">{email}</span> just now. Use Resend below to try again, or sign in if you already have an account.</>
                  ) : (
                    <>If a new account can be created for <span className="font-bold text-on-surface">{email}</span>, a 6-digit confirmation code is on its way. If you already have an account, check your inbox for sign-in guidance instead of a code.</>
                  )}
                </p>

                <form className="space-y-4" onSubmit={handleStep3Submit}>
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="confirmationCode">
                      Confirmation Code
                    </label>
                    <input
                      id="confirmationCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      autoFocus
                      placeholder="123456"
                      value={confirmationCode}
                      onPaste={(e) => {
                        const pasted = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
                        if (pasted) { e.preventDefault(); setConfirmationCode(pasted); }
                      }}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setConfirmationCode(digits);
                        if (fieldErrors.code) setFieldErrors((prev) => { const next = { ...prev }; delete next.code; return next; });
                        if (digits.length === 6 && !loading) {
                          // Auto-submit once the full code is in.
                          setTimeout(() => e.target.form?.requestSubmit(), 0);
                        }
                      }}
                      className={`w-full h-11 text-center tracking-[0.5em] text-lg bg-surface-container-lowest border rounded-lg px-3 outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 font-bold ${fieldErrors.code ? 'border-danger focus:ring-danger/20' : 'border-outline focus:border-on-surface'
                        }`}
                    />
                    {fieldErrors.code && (
                      <p className="text-[13px] text-danger font-bold text-center">{fieldErrors.code}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-[42px] bg-action hover:bg-action/85   text-on-action font-bold rounded-lg flex items-center justify-center transition-all duration-300  text-sm mt-4 disabled:opacity-50"
                  >
                    {loading ? 'Verifying...' : 'Verify and continue'}
                  </button>
                </form>

                <p className="text-center text-[13px] text-secondary font-semibold mt-6 select-none">
                  Didn't receive a code?{' '}
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={resending}
                    className="font-bold text-primary hover:underline disabled:opacity-50"
                  >
                    {resending ? 'Sending...' : 'Resend'}
                  </button>
                </p>
                {resendMsg && (
                  <p className="text-center text-[13px] mt-2 text-success font-bold">{resendMsg}</p>
                )}
                <p className="text-center text-[13px] text-secondary font-semibold mt-4 select-none">
                  Already have an account?{' '}
                  <Link to="/login" className="font-bold text-primary hover:underline">Sign in</Link>
                  {' '}or{' '}
                  <Link to={ROUTES.FORGOT_PASSWORD} className="font-bold text-primary hover:underline">reset your password</Link>
                </p>
                <p className="text-center text-[13px] text-secondary font-semibold mt-2 select-none">
                  <button type="button" onClick={handleStartOver} className="font-bold text-primary hover:underline">
                    Use a different email
                  </button>
                </p>
              </>
            )}

          </div>
        </div>
      </div>
    </div>
  );
};

export default Register;
