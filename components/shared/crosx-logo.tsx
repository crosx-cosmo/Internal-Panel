import React from 'react';
import { cn } from '@/lib/utils';

interface CrosXLogoProps {
  className?: string;
  compact?: boolean;
  onDarkHero?: boolean;
}

export function CrosXLogo({
  className,
  compact = false,
  onDarkHero = false,
}: CrosXLogoProps) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-2.5 select-none shrink-0',
        className
      )}
    >
      <div
        className={cn(
          'relative flex h-9 w-9 items-center justify-center rounded-xl transition-transform duration-200',
          onDarkHero
            ? 'bg-white/14 text-white ring-1 ring-white/25 backdrop-blur-md'
            : 'bg-gradient-to-br from-[#9E0B09] via-[#D92D10] to-[#F9631E] text-white shadow-sm'
        )}
      >
        {/* Sharp geometric apex monogram matching the reference design */}
        <svg
          viewBox="0 0 28 28"
          fill="none"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path
            d="M14 4L4.5 23.5H9.6L14 13.8L18.4 23.5H23.5L14 4Z"
            fill="currentColor"
          />
          <path
            d="M11.4 19.2L14 13.8L16.6 19.2H11.4Z"
            fill="currentColor"
            fillOpacity="0.35"
          />
        </svg>
      </div>
      {!compact && (
        <span
          className={cn(
            'text-[17px] font-semibold tracking-tight whitespace-nowrap',
            onDarkHero ? 'text-white' : 'text-[#111111] dark:text-white'
          )}
        >
          CrosX
        </span>
      )}
    </div>
  );
}
