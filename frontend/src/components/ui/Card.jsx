import React from 'react';

// Static by default. Pass onClick to get a real button with keyboard
// support and the hover lift; static cards no longer lift.
const Card = ({ children, className = '', onClick, ...props }) => {
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`premium-card pm-interactive text-left w-full ${className}`} {...props}>
        {children}
      </button>
    );
  }
  return (
    <div className={`premium-card ${className}`} {...props}>
      {children}
    </div>
  );
};

export default Card;
