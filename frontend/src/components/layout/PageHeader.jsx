import React from 'react';
const PageHeader = ({ icon: Icon, title, subtitle, action }) => {
  return (
    <div className="pm-page-header">
      {/* Left: Icon + Text */}
      <div className="flex items-center gap-3">
        {Icon && (
          <div className="hidden sm:flex w-10 h-10 rounded-lg bg-primary-fixed flex items-center justify-center shrink-0">
            <Icon size={16} className="text-primary" />
          </div>
        )}
        <div className="flex flex-col text-left">
          <h1 className="text-[24px] font-bold text-on-surface leading-tight tracking-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[14px] text-secondary mt-1 leading-tight">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {/* Right: Action slot */}
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

export default PageHeader;
