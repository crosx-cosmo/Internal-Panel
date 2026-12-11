'use client';

import React, { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';

export interface CampaignLogoCircleProps {
  logoDataUrl?: string | null;
  brand?: string | null;
  name?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<
  NonNullable<CampaignLogoCircleProps['size']>,
  { outer: string; text: string }
> = {
  xs: { outer: 'h-7 w-7', text: 'text-[10px]' },
  sm: { outer: 'h-10 w-10', text: 'text-xs' },
  md: { outer: 'h-12 w-12', text: 'text-sm' },
  lg: { outer: 'h-16 w-16', text: 'text-base' },
  xl: { outer: 'h-20 w-20 sm:h-24 sm:w-24', text: 'text-xl sm:text-2xl' },
};

function getInitials(brand?: string | null, name?: string | null): string {
  const source = (brand || name || 'CX').trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || 'CX';
}

export function CampaignLogoCircle({
  logoDataUrl,
  brand,
  name,
  size = 'lg',
  className,
}: CampaignLogoCircleProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoDataUrl]);

  const cleanSrc =
    typeof logoDataUrl === 'string' && logoDataUrl.trim().length > 0
      ? logoDataUrl.trim()
      : null;
  const showImage = Boolean(cleanSrc) && !imgFailed;
  const sizing = SIZE_CLASSES[size];
  const label = brand || name || 'Campaign Logo';

  return (
    <div
      data-testid="campaign-logo-circle"
      title={label}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden border-2 border-white bg-white ring-2 ring-[#FF3B00]/20 shadow-[0_10px_26px_-8px_rgba(255,59,0,0.28)] select-none',
        sizing.outer,
        className
      )}
    >
      {showImage && cleanSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cleanSrc}
          alt={`${label} logo`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-center"
        />
      ) : (
        <span
          aria-label={`${label} emblem`}
          className={cn(
            'flex h-full w-full items-center justify-center bg-gradient-to-br from-[#FF4D12] via-[#FF3B00] to-[#C81D00] font-display font-extrabold tracking-tight text-white',
            sizing.text
          )}
        >
          {getInitials(brand, name)}
        </span>
      )}
    </div>
  );
}
