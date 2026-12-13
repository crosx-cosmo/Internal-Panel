import React from 'react';
import { cn } from '@/lib/utils';

interface CrosXLogoProps {
  className?: string;
  compact?: boolean;
  onDarkHero?: boolean;
  showPlatformSubtitle?: boolean;
}

export function CrosXLogo({
  className,
  compact = false,
  onDarkHero = false,
  showPlatformSubtitle = false,
}: CrosXLogoProps) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-2.5 select-none shrink-0',
        className
      )}
    >
      <div className="relative flex h-9.5 w-9.5 items-center justify-center shrink-0">
        {onDarkHero ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src="/assets/crosx-logo-light.png"
            alt="CrosX Campaign Platform Logo"
            className="h-9 w-9 object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
          />
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/crosx-logo-transparent.png"
              alt="CrosX Campaign Platform Logo"
              className="h-9 w-9 object-contain dark:hidden"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/crosx-logo-light.png"
              alt="CrosX Campaign Platform Logo"
              className="hidden h-9 w-9 object-contain dark:block"
            />
          </>
        )}
      </div>
      {!compact && (
        <div className="flex flex-col leading-none text-left">
          <span
            className={cn(
              'text-[17px] font-bold tracking-tight whitespace-nowrap',
              onDarkHero ? 'text-white' : 'text-[#111111] dark:text-white'
            )}
          >
            CrosX
          </span>
          {showPlatformSubtitle && (
            <span
              className={cn(
                'mt-0.5 text-[10px] font-medium tracking-wide whitespace-nowrap',
                onDarkHero ? 'text-white/75' : 'text-neutral-500 dark:text-neutral-400'
              )}
            >
              Campaign Platform
            </span>
          )}
        </div>
      )}
    </div>
  );
}
