import React from 'react';

const Input = ({
  label,
  error,
  helperText,
  id,
  type = 'text',
  className = '',
  ...props
}) => {
  return (
    <div className={`flex flex-col space-y-1.5 w-full ${className}`}>
      {label && (
        <label htmlFor={id} className="text-[13px] font-bold text-primary  block select-none">
          {label}
        </label>
      )}
      <input
        id={id}
        type={type}
        className={`w-full h-10 px-3.5 bg-surface-container-lowest border rounded-lg text-sm font-semibold transition-all duration-200 outline-none
          ${error
            ? 'border-danger focus:border-danger focus:ring-2 focus:ring-danger/20'
            : 'border-primary-fixed-dim focus:border-primary focus:ring-2 focus:ring-primary/20'
          }
          text-on-surface placeholder-[#5B6775]/50 disabled:bg-primary-fixed/20 disabled:text-secondary/50`}
        {...props}
      />
      {error && (
        <p className="text-[13px] font-bold text-danger">
          {error}
        </p>
      )}
      {!error && helperText && (
        <p className="text-[13px] font-semibold text-secondary">
          {helperText}
        </p>
      )}
    </div>
  );
};

export default Input;
