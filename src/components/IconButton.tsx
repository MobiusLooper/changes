import type { ButtonHTMLAttributes, ReactNode } from "react";

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: ReactNode;
  label: string;
  compact?: boolean;
}

export function IconButton({ icon, label, compact = false, className = "", children, ...props }: IconButtonProps) {
  return (
    <button
      {...props}
      className={`icon-button ${compact ? "icon-button--compact" : ""} ${className}`}
      title={label}
      aria-label={label}
    >
      <span className="icon-button__icon" aria-hidden="true">
        {icon}
      </span>
      {children ? <span className="icon-button__label">{children}</span> : null}
    </button>
  );
}
