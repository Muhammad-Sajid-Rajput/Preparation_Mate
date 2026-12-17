import React from 'react';

const StatCard = ({ title, value, trend = 'none', trendLabel, icon, accentColor, className, onClick }) => {
  const isUp = trend === 'up';

  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={onClick ? `${title}: ${value}. Open.` : undefined}
      className={`premium-card flex flex-col justify-between overflow-hidden relative !pt-[14px] !pb-3 !px-4 text-left w-full ${onClick ? 'cursor-pointer hover:border-on-surface transition-all' : ''} ${className || ''}`}
    >

      <div className="flex items-center justify-between mb-1 select-none">
        <span className="text-[13px] text-secondary font-semibold leading-tight min-h-[34px] flex items-start">
          {title}
        </span>
        {icon && (
          <span aria-hidden="true" className="material-symbols-outlined !text-[18px]" style={{ color: accentColor || 'rgb(var(--c-on-surface))' }}>
            {typeof icon === 'string' ? icon : null}
          </span>
        )}
      </div>

      <div className="flex items-baseline justify-between mt-0.5">
        <span className="text-[24px] font-bold tabular-nums tracking-tight text-on-surface leading-none">
          {value}
        </span>
        {trend !== 'none' && (
          <div className={`flex items-center text-xs font-bold px-1.5 py-0.5 rounded ${isUp
              ? 'text-success bg-success-light/40 border border-success/10'
              : 'text-warning bg-warning-light/40 border border-warning/10'
            }`}>
            <span aria-hidden="true" className="material-symbols-outlined !text-[14px] mr-0.5">
              {isUp ? 'arrow_upward' : 'arrow_downward'}
            </span>
            <span className="font-data-mono">{trendLabel}</span>
          </div>
        )}
      </div>
    </Wrapper>
  );
};

export default StatCard;
