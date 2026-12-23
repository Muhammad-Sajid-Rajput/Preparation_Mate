import React from 'react';

// Shared page header: icon tile + title + subtitle, optional action.
// The tile is solid primary with a white icon so it stays clearly
// visible on the tinted page background in both light and dark mode.
const PageHeader = ({ icon: Icon, title, subtitle, action, className = '' }) => {
  return (
    <div className={`pm-page-header ${className}`}>
      <div className="flex w-full max-w-full items-center gap-3 min-w-0 flex-1">
        {Icon && (
          <div className="flex w-11 h-11 rounded-xl bg-accent text-white shadow-sm items-center justify-center shrink-0" aria-hidden="true">
            <Icon size={20} strokeWidth={2.2} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col text-left">
          <h1 title={typeof title === 'string' ? title : undefined} className="max-w-full truncate text-[24px] font-bold text-on-surface leading-tight tracking-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[14px] text-secondary mt-1 leading-tight">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="w-full shrink-0 sm:w-auto">{action}</div>}
    </div>
  );
};

export default PageHeader;
