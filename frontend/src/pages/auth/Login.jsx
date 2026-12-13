import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { validateEmail } from '../../utils/validators';
import { safeReturnPath } from '../../utils/authSession';
import { ROUTES } from '../../constants/routes';
import ErrorBanner from '../../components/ui/ErrorBanner';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState(null);
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Return destination: router state from ProtectedRoute, or the
  // ?from= parameter a forced logout (session expiry) redirects with.
  // Only validated in-app paths are honoured.
  const from = safeReturnPath(location.state?.from)
    || safeReturnPath(new URLSearchParams(location.search).get('from'))
    || ROUTES.DASHBOARD;

  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const validate = () => {
    const errs = {};
    const emailErr = validateEmail(email);
    const passErr = !password ? 'Password is required' : null;
    if (emailErr) errs.email = emailErr;
    if (passErr) errs.password = passErr;
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleEmailChange = (val) => {
    setEmail(val);
    if (errors.email) {
      setErrors(prev => {
        const next = { ...prev };
        delete next.email;
        return next;
      });
    }
  };

  const handlePasswordChange = (val) => {
    setPassword(val);
    if (errors.password) {
      setErrors(prev => {
        const next = { ...prev };
        delete next.password;
        return next;
      });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setLoading(true);
    setApiError(null);
    const result = await login(email, password);
    setLoading(false);
    if (result.success) {
      navigate(from, { replace: true });
    } else {
      setApiError(result.message);
    }
  };

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center font-sans antialiased text-on-surface bg-background p-4 sm:p-8">
      {/* BRAND ABOVE THE CARD */}
      <Link to="/" aria-label="Preparation Mate home" className="w-full max-w-md flex items-center justify-center gap-2 mb-6 px-4 sm:px-0 select-none transition hover:opacity-80">
        <span aria-hidden="true" className="material-symbols-outlined text-[32px] font-fill-1 text-primary">bolt</span>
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
            {/* H2 */}
            <h2 className="text-xl font-bold text-on-surface mb-5 tracking-tight text-center">Sign in to your account</h2>

            {/* Error Banner */}
            <ErrorBanner message={apiError} onDismiss={() => setApiError(null)} />

            {/* Form */}
            <form className="space-y-4" onSubmit={handleSubmit}>
              {/* Email field */}
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="email">
                  Email Address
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
                  className={`w-full h-10 px-3 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${errors.email ? 'border-red-500 focus:ring-red-500/20' : 'border-primary-fixed-dim focus:border-primary'
                    }`}
                />
                {errors.email && (
                  <p className="text-[13px] text-red-500 font-bold">{errors.email}</p>
                )}
              </div>

              {/* Password field */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-sm font-semibold text-on-surface block select-none" htmlFor="password">
                    Password
                  </label>
                  <Link to="/forgot-password" className="text-[13px] font-bold text-primary hover:underline">
                    Forgot?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="password"
                    autoComplete="current-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => handlePasswordChange(e.target.value)}
                    className={`w-full h-10 px-3 pr-10 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 focus:ring-2 focus:ring-primary/20 outline-none ${errors.password ? 'border-red-500 focus:ring-red-500/20' : 'border-primary-fixed-dim focus:border-primary'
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
                {errors.password && (
                  <p className="text-[13px] text-red-500 font-bold">{errors.password}</p>
                )}
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-[42px] bg-primary hover:bg-primary/90   text-white font-bold rounded-lg flex items-center justify-center gap-2 transition-all duration-300  mt-6 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>

            {/* Footer Text */}
            <p className="text-center text-[13px] text-secondary font-semibold mt-6 select-none">
              Don't have an account?{' '}
              <Link to="/register" className="font-bold text-primary hover:underline">
                Create one
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
