import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';

const PasswordResetSuccess = () => {
  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center font-sans antialiased text-on-surface bg-background p-4">
      <main className="w-full max-w-[400px] flex flex-col items-center select-none">
        {/* Logo */}
        <Link to="/" aria-label="Preparation Mate home" className="w-full flex items-center justify-center gap-2 mb-6 transition hover:opacity-80">
          <span aria-hidden="true" className="material-symbols-outlined text-[32px] font-fill-1 text-on-surface">bolt</span>
          <span className="text-[24px] font-bold tracking-tight text-on-surface">Preparation Mate</span>
        </Link>

        {/* Card */}
        <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm p-6 sm:p-8 flex flex-col items-center text-center relative overflow-hidden">
          
          <div className="w-12 h-12 rounded-full bg-[#DCFCE7] flex items-center justify-center mb-4">
            <span aria-hidden="true" className="material-symbols-outlined text-[#16A34A] text-[24px]">check_circle</span>
          </div>
          
          <h2 className="text-lg font-bold text-on-surface mb-1.5 leading-tight">
            Password changed successfully.
          </h2>
          
          <p className="text-[13px] text-secondary font-semibold mb-6 leading-relaxed max-w-[300px]">
            You can now sign in to your account with your new password.
          </p>

          <Link to={ROUTES.LOGIN} className="w-full">
            <button className="w-full h-[42px] bg-action hover:bg-action/85   text-white font-bold rounded-lg flex items-center justify-center gap-2 transition-all duration-300  text-sm">
              Sign In
              <span aria-hidden="true" className="material-symbols-outlined text-base">login</span>
            </button>
          </Link>
        </div>
      </main>
    </div>
  );
};

export default PasswordResetSuccess;
