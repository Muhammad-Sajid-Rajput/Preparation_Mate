import React from 'react';
import Button from './Button';

const EmptyState = ({
  icon: Icon,
  heading,
  description,
  actionLabel,
  onAction,
  className = ''
}) => {
  return (
    <div className={`flex flex-col items-center justify-center text-center p-8 border border-dashed border-outline-variant rounded-xl bg-surface-container-lowest ${className}`}>
      {Icon && (
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-surface-container text-on-surface mb-4 border border-outline-variant">
          <Icon size={28} />
        </div>
      )}
      <h3 className="text-base font-bold text-on-surface mb-1">
        {heading}
      </h3>
      <p className="text-[13px] text-secondary font-bold max-w-sm mb-6 leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <Button onClick={onAction} variant="primary">
          {actionLabel}
        </Button>
      )}
    </div>
  );
};

export default EmptyState;
