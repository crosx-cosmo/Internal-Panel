import React from 'react';
import { cn } from '@/lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'info' | 'success' | 'warning' | 'danger' | 'neutral';
}

export function Badge({
  className,
  variant = 'default',
  children,
  ...props
}: BadgeProps) {
  const variantClasses: Record<NonNullable<BadgeProps['variant']>, string> = {
    default:
      'border-neutral-200/80 bg-neutral-100 text-neutral-700 dark:border-neutral-800 dark:bg-neutral-800/80 dark:text-neutral-300',
    info:
      'border-[#F97316]/20 bg-[#FFF4ED] text-[#C2410C] dark:border-[#F97316]/30 dark:bg-[#F97316]/15 dark:text-[#FB923C]',
    success:
      'border-emerald-500/20 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400',
    warning:
      'border-[#FB923C]/25 bg-[#FFF3E6] text-[#D95B16] dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-400',
    danger:
      'border-rose-500/20 bg-rose-50 text-[#E11D48] dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400',
    neutral:
      'border-neutral-200/70 bg-[#F8F6F3] text-neutral-600 dark:border-neutral-800 dark:bg-[#171210] dark:text-neutral-400',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-3 py-1 text-xs sm:text-[13px] font-semibold tracking-tight',
        variantClasses[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}
