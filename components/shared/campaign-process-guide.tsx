'use client';

import React from 'react';
import { AlertTriangle, ListOrdered } from 'lucide-react';
import {
  resolveCampaignProcessAndWarning,
  type CampaignRecord,
} from '@/lib/crosx-logic';
import { cn } from '@/lib/utils';

interface CampaignProcessGuideProps {
  campaign?: Pick<
    CampaignRecord,
    'name' | 'brand' | 'processSteps' | 'warningNotice' | 'payableEventId' | 'conversionEvents'
  > | null;
  heading?: string;
  compact?: boolean;
  className?: string;
}

export function CampaignProcessGuide({
  campaign,
  heading = 'Step-by-Step Process',
  compact = false,
  className,
}: CampaignProcessGuideProps) {
  const { steps, warningNotice, hasCustomWarning } =
    resolveCampaignProcessAndWarning(campaign);

  if (steps.length === 0 && !hasCustomWarning) return null;

  return (
    <div
      data-testid="campaign-process-guide"
      className={cn('space-y-3', className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs font-bold tracking-tight text-[#111111]">
          <ListOrdered className="h-3.5 w-3.5 text-[#FF3B00]" />
          <span>{heading}</span>
        </div>
        <span className="font-mono text-[11px] font-semibold text-neutral-500 tabular-nums">
          {steps.length} {steps.length === 1 ? 'Step' : 'Steps'}
        </span>
      </div>

      <ol
        data-testid="campaign-process-steps-list"
        className={cn('space-y-2', compact && 'space-y-1.5')}
      >
        {steps.map((stepText, idx) => {
          const stepNumber = String(idx + 1).padStart(2, '0');
          const badgeStyle =
            idx === 0
              ? 'bg-[#FF3B00] text-white'
              : idx === steps.length - 1
                ? 'bg-emerald-600 text-white'
                : 'bg-[#111111] text-white';
          return (
            <li
              key={`proc-step-${idx}`}
              className={cn(
                'flex items-start gap-2.5 rounded-2xl border border-black/[0.05] bg-white px-3.5 py-2.5 text-xs shadow-2xs',
                compact && 'px-3 py-2'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold mt-0.5 tabular-nums',
                  badgeStyle
                )}
              >
                {stepNumber}
              </span>
              <span className="text-[12px] sm:text-[13px] font-medium text-neutral-800 leading-relaxed">
                {stepText}
              </span>
            </li>
          );
        })}
      </ol>

      {hasCustomWarning && (
        <div
          role="note"
          data-testid="campaign-custom-warning-notice"
          className="rounded-2xl border border-amber-300/90 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-2xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#D92D10] mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#B9160A]">
                Important Warning Notice
              </div>
              <p className="text-xs font-medium text-amber-950/90 leading-relaxed whitespace-pre-line">
                {warningNotice}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
