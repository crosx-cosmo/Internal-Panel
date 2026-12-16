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
    | 'name'
    | 'brand'
    | 'processSteps'
    | 'warningNotice'
    | 'payableEventId'
    | 'conversionEvents'
  > &
    Partial<
      Pick<CampaignRecord, 'payoutAmount' | 'currency' | 'exchangeRateToInr'>
    > | null;
  userPayoutInr?: number | null;
  heading?: string;
  compact?: boolean;
  themeVariant?: 'aurora' | 'editorial' | 'cobalt' | 'obsidian' | 'midnight' | 'violet';
  className?: string;
}

export function CampaignProcessGuide({
  campaign,
  userPayoutInr,
  heading = 'Step-by-Step Process',
  compact = false,
  themeVariant = 'aurora',
  className,
}: CampaignProcessGuideProps) {
  const { steps, warningNotice, hasCustomWarning } =
    resolveCampaignProcessAndWarning(campaign, { userPayoutInr });

  if (steps.length === 0 && !hasCustomWarning) return null;

  const isDark = themeVariant === 'obsidian';
  const isCobalt = themeVariant === 'cobalt';
  const isEditorial = themeVariant === 'editorial';
  const isMidnight = themeVariant === 'midnight';
  const isViolet = themeVariant === 'violet';

  return (
    <div
      data-testid="campaign-process-guide"
      className={cn('space-y-3', className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className={cn(
            'inline-flex items-center gap-2 text-xs font-bold tracking-tight',
            isDark || isViolet
              ? 'text-white'
              : isCobalt
                ? 'text-white'
                : 'text-[#111111]'
          )}
        >
          <ListOrdered
            className={cn(
              'h-3.5 w-3.5',
              isDark
                ? 'text-emerald-400'
                : isViolet
                  ? 'text-[#B7ABFF]'
                  : isMidnight
                    ? 'text-[#2563EB]'
                    : isCobalt
                      ? 'text-white'
                      : isEditorial
                        ? 'text-[#FF4514]'
                        : 'text-[#FF3B00]'
            )}
          />
          <span>{heading}</span>
        </div>
        <span
          className={cn(
            'font-mono text-[11px] font-semibold tabular-nums',
            isDark
              ? 'text-neutral-400'
              : isViolet
                ? 'text-[#B7ABFF]/90'
                : isCobalt
                  ? 'text-white/85'
                  : 'text-neutral-500'
          )}
        >
          {steps.length} {steps.length === 1 ? 'Step' : 'Steps'}
        </span>
      </div>

      <ol
        data-testid="campaign-process-steps-list"
        className={cn('space-y-2', compact && 'space-y-1.5')}
      >
        {steps.map((stepText, idx) => {
          const stepNumber = String(idx + 1).padStart(2, '0');
          const badgeStyle = isDark
            ? idx === 0
              ? 'bg-emerald-500 text-black'
              : idx === steps.length - 1
                ? 'bg-[#FF4D00] text-white'
                : 'bg-white/15 text-white'
            : isViolet
              ? idx === 0
                ? 'bg-[#B7ABFF] text-[#1A133A]'
                : idx === steps.length - 1
                  ? 'bg-white text-[#2D245B]'
                  : 'bg-[#43349A] text-white'
              : isMidnight
                ? idx === 0
                  ? 'bg-[#2563EB] text-white'
                  : idx === steps.length - 1
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#0F172A] text-white'
                : isCobalt
                  ? idx === 0
                    ? 'bg-[#1B5CFF] text-white'
                    : idx === steps.length - 1
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#0B0D12] text-white'
                  : isEditorial
                    ? idx === 0
                      ? 'bg-[#FF4514] text-white'
                      : idx === steps.length - 1
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#111111] text-white'
                    : idx === 0
                      ? 'bg-[#FF3B00] text-white'
                      : idx === steps.length - 1
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#111111] text-white';

          return (
            <li
              key={`proc-step-${idx}`}
              className={cn(
                'flex items-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs',
                isDark
                  ? 'border border-white/12 bg-white/[0.04] text-neutral-200'
                  : isViolet
                    ? 'border border-[#B7ABFF]/20 bg-white/[0.06] text-[#ECEAFF]'
                    : isMidnight
                      ? 'border border-slate-200/90 bg-slate-50/90 text-slate-800'
                      : isCobalt
                        ? 'border border-white/60 bg-white/90 text-neutral-900 shadow-xs backdrop-blur-md'
                        : isEditorial
                          ? 'border border-black/[0.08] bg-white/90 text-neutral-900 shadow-2xs'
                          : 'border border-black/[0.05] bg-white shadow-2xs',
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
              <span
                className={cn(
                  'text-[12px] sm:text-[13px] font-medium leading-relaxed',
                  isDark || isViolet ? 'text-neutral-200' : 'text-neutral-800'
                )}
              >
                {stepText
                  .replace(/\badvertiser\s+offer\s+milestone\b/gi, 'offer event step')
                  .replace(/\badvertiser\b/gi, 'partner')
                  .replace(/\bautomatic\s+attribution\s+confirmation\b/gi, 'automatic event confirmation')
                  .replace(/\bpartner\s+attribution\b/gi, 'event verification')
                  .replace(/\battribution\b/gi, 'event verification')}
              </span>
            </li>
          );
        })}
      </ol>

      {hasCustomWarning && (
        <div
          role="note"
          data-testid="campaign-custom-warning-notice"
          className={cn(
            'rounded-2xl px-4 py-3 text-xs shadow-2xs',
            isDark
              ? 'border border-orange-500/40 bg-orange-950/55 text-orange-100'
              : isViolet
                ? 'border border-[#B7ABFF]/35 bg-[#43349A]/35 text-[#F0EEFF]'
                : isMidnight
                  ? 'border border-[#F3E2B3] bg-[#FEF9EC] text-[#785A18]'
                  : isCobalt
                    ? 'border border-amber-300 bg-amber-50/95 text-amber-950 backdrop-blur-md'
                    : 'border border-amber-300/90 bg-amber-50/95 text-amber-950'
          )}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={cn(
                'h-4 w-4 shrink-0 mt-0.5',
                isDark
                  ? 'text-orange-400'
                  : isViolet
                    ? 'text-[#B7ABFF]'
                    : isMidnight
                      ? 'text-[#B48215]'
                      : 'text-[#D92D10]'
              )}
            />
            <div className="min-w-0 space-y-0.5">
              <div
                className={cn(
                  'text-[11px] font-bold uppercase tracking-wider',
                  isDark
                    ? 'text-orange-300'
                    : isViolet
                      ? 'text-[#B7ABFF]'
                      : isMidnight
                        ? 'text-[#9A6B10]'
                        : 'text-[#B9160A]'
                )}
              >
                Important Warning Notice
              </div>
              <p
                className={cn(
                  'text-xs font-medium leading-relaxed whitespace-pre-line',
                  isDark
                    ? 'text-orange-100/90'
                    : isViolet
                      ? 'text-[#ECEAFF]/90'
                      : isMidnight
                        ? 'text-[#785A18]/90'
                        : 'text-amber-950/90'
                )}
              >
                {warningNotice}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
