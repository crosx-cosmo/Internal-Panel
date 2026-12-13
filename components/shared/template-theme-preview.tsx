'use client';

import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  IndianRupee,
  ShieldCheck,
  Sparkles,
  Zap,
  Plus,
  CreditCard,
  Layers,
} from 'lucide-react';
import type { TemplateField } from '@/lib/mock-data';
import {
  getSelectOptionsForTemplateField,
  resolveTemplateUiTheme,
} from '@/lib/crosx-logic';
import { Input, Label } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/controls';
import { ThemedSelect } from '@/components/ui/themed-select';
import { cn } from '@/lib/utils';

export interface TemplateThemePreviewProps {
  templateName: string;
  templateType: string;
  fields: TemplateField[];
  previewUpi: string;
  onPreviewUpiChange?: (value: string) => void;
  fieldValues?: Record<string, string | boolean>;
  onFieldValueChange?: (key: string, value: string | boolean) => void;
  onSimulateSubmit?: () => void;
  payoutLabel?: string;
  offerTag?: string;
  submitLabel?: string;
  viewport?: 'desktop' | 'tablet' | 'mobile';
}

export function TemplateThemePreview({
  templateName,
  templateType,
  fields,
  previewUpi,
  onPreviewUpiChange,
  fieldValues,
  onFieldValueChange,
  onSimulateSubmit,
  payoutLabel = '500',
  offerTag = '/AngelOne/Campaign',
  submitLabel = 'Submit & Proceed',
  viewport = 'desktop',
}: TemplateThemePreviewProps) {
  const theme = resolveTemplateUiTheme(templateType);
  const displayTitle = templateName.trim() || 'Instant UPI Cashback Offer';
  const isCompact = viewport === 'mobile';

  const renderFieldInputs = (variant: 'aurora' | 'editorial' | 'cobalt' | 'obsidian') => {
    const isDark = variant === 'obsidian';

    return (
      <div className="space-y-3">
        {fields.map((f) => {
          const val = fieldValues ? fieldValues[f.key] : undefined;
          const selectOpts =
            f.type === 'select' ? getSelectOptionsForTemplateField(f) : [];

          if (f.type === 'checkbox') {
            return (
              <div
                key={f.id}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl p-2.5 border transition-colors',
                  isDark
                    ? 'border-white/15 bg-[#171B22] text-white'
                    : variant === 'cobalt'
                      ? 'border-slate-200 bg-slate-50/90 text-[#0B0D12]'
                      : variant === 'editorial'
                        ? 'border-black/10 bg-white/90 text-[#111111]'
                        : 'border-neutral-200/80 bg-[#FAF9F6] text-[#111111]'
                )}
              >
                <Checkbox
                  id={`prev-theme-${theme.id}-${f.id}`}
                  checked={fieldValues ? Boolean(val) : true}
                  onCheckedChange={(checked) =>
                    onFieldValueChange?.(f.key, Boolean(checked))
                  }
                />
                <Label
                  htmlFor={`prev-theme-${theme.id}-${f.id}`}
                  className={cn(
                    'text-xs font-medium cursor-pointer',
                    isDark ? 'text-neutral-100' : 'text-[#111111]'
                  )}
                >
                  {f.label}{' '}
                  {f.required && (
                    <span
                      className={cn(
                        isDark
                          ? 'text-emerald-400'
                          : variant === 'cobalt'
                            ? 'text-[#1B5CFF]'
                            : 'text-[#FF3B00]'
                      )}
                    >
                      *
                    </span>
                  )}
                </Label>
              </div>
            );
          }

          if (f.type === 'select') {
            return (
              <div key={f.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor={`prev-theme-${theme.id}-${f.id}`}
                    className={cn(
                      'text-xs font-semibold',
                      isDark ? 'text-neutral-100' : 'text-[#111111]'
                    )}
                  >
                    {f.label}{' '}
                    {f.required && (
                      <span
                        className={cn(
                          isDark
                            ? 'text-emerald-400'
                            : variant === 'cobalt'
                              ? 'text-[#1B5CFF]'
                              : 'text-[#FF3B00]'
                        )}
                      >
                        *
                      </span>
                    )}
                  </Label>
                  <span
                    className={cn(
                      'font-mono text-[10px]',
                      isDark ? 'text-neutral-400' : 'text-neutral-400'
                    )}
                  >
                    {f.key}
                  </span>
                </div>
                <ThemedSelect
                  id={`prev-theme-${theme.id}-${f.id}`}
                  ariaLabel={f.label}
                  size="sm"
                  searchable={false}
                  value={
                    typeof val === 'string'
                      ? val
                      : (selectOpts[0]?.value ?? '')
                  }
                  onValueChange={(next) => onFieldValueChange?.(f.key, next)}
                  options={selectOpts}
                />
              </div>
            );
          }

          return (
            <div key={f.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor={`prev-theme-${theme.id}-${f.id}`}
                  className={cn(
                    'text-xs font-semibold',
                    isDark ? 'text-neutral-100' : 'text-[#111111]'
                  )}
                >
                  {f.label}{' '}
                  {f.required && (
                    <span
                      className={cn(
                        isDark
                          ? 'text-emerald-400'
                          : variant === 'cobalt'
                            ? 'text-[#1B5CFF]'
                            : 'text-[#FF3B00]'
                      )}
                    >
                      *
                    </span>
                  )}
                </Label>
                <span className="font-mono text-[10px] text-neutral-400">
                  {f.key}
                </span>
              </div>
              <Input
                id={`prev-theme-${theme.id}-${f.id}`}
                type={
                  f.type === 'number'
                    ? 'number'
                    : f.type === 'email'
                      ? 'email'
                      : f.type === 'phone'
                        ? 'tel'
                        : 'text'
                }
                placeholder={f.placeholder}
                value={
                  fieldValues
                    ? typeof val === 'string'
                      ? val
                      : ''
                    : undefined
                }
                defaultValue={fieldValues ? undefined : ''}
                onChange={(e) => onFieldValueChange?.(f.key, e.target.value)}
                className={cn(
                  'h-9 text-xs',
                  isDark
                    ? 'rounded-xl bg-[#181C24] border-white/15 text-white placeholder:text-neutral-400 focus-visible:ring-emerald-400'
                    : variant === 'cobalt'
                      ? 'rounded-xl bg-slate-50 border-slate-200 text-[#0B0D12] placeholder:text-slate-400 focus-visible:ring-[#1B5CFF]'
                      : variant === 'editorial'
                        ? 'rounded-xl bg-white border-black/12 text-[#111111] placeholder:text-neutral-400 focus-visible:ring-[#111111]'
                        : 'rounded-lg bg-[#FAF9F6] border-neutral-200 text-[#111111]'
                )}
              />
            </div>
          );
        })}
      </div>
    );
  };

  // ==========================================================================
  // THEME 02: EDITORIAL STUDIO (Cool Silver Studio + Coral-Orange Spotlight)
  // ==========================================================================
  if (theme.id === 'editorial_studio') {
    return (
      <div
        data-testid="template-preview-editorial_studio"
        className="crosx-editorial-backdrop rounded-2xl p-2.5 sm:p-3.5 border border-black/[0.08] text-[#111111]"
      >
        <div className="rounded-[20px] bg-white p-3 sm:p-4 shadow-md border border-black/[0.05] space-y-3">
          {/* Studio Top Navigation Bar */}
          <div className="flex items-center justify-between gap-2 pb-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-tight text-[#111111]">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#111111] text-white">
                <Sparkles className="h-2.5 w-2.5" />
              </span>
              <span>CrosX Studio</span>
            </div>
            <span className="rounded-full border border-black/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#111111]">
              Track Payout
            </span>
          </div>

          {/* Cool Silver-Gray Editorial Stage */}
          <div className="crosx-editorial-stage rounded-2xl p-3.5 sm:p-4 space-y-4">
            <div className={cn('grid gap-3.5 items-stretch', isCompact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-12')}>
              {/* Left Editorial Typographic Column */}
              <div className={cn('flex flex-col justify-between space-y-3', !isCompact && 'sm:col-span-6')}>
                <div className="space-y-2">
                  <div className="text-[10px] font-semibold text-neutral-700 flex items-center gap-1.5">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#111111] text-white text-[9px] font-bold">
                      ✓
                    </span>
                    <span>Verified Cashback · {offerTag}</span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight leading-[1.06] text-[#111111] text-balance">
                    {displayTitle}
                  </h3>
                  <div className="h-px w-full bg-black/12" />
                  <p className="text-[11px] text-neutral-700 leading-relaxed">
                    Submit your UPI ID below to claim instant cashback upon milestone confirmation.
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-black/10 pt-2 text-[10px] font-semibold text-neutral-700">
                  <span>NPCI Protected</span>
                  <span className="font-mono text-[#111111]">Click ID = UPI</span>
                </div>
              </div>

              {/* Right Vibrant Coral-Orange Spotlight Panel */}
              <div className={cn('crosx-editorial-coral-panel rounded-2xl p-3.5 text-white flex flex-col justify-between gap-3', !isCompact && 'sm:col-span-6')}>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-[#111111] shadow-xs">
                    <CheckCircle2 className="h-3 w-3 text-[#FF4514]" />
                    <span>Instant UPI Credit</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-[#111111] shadow-xs ml-1">
                    <ShieldCheck className="h-3 w-3 text-[#1B5CFF]" />
                    <span>Zero Fee</span>
                  </div>
                </div>

                <div className="crosx-editorial-glass-card rounded-xl p-3 text-[#111111]">
                  <span className="text-[10px] font-semibold text-neutral-600 block">
                    CASHBACK REWARD
                  </span>
                  <div className="flex items-baseline gap-0.5 font-display text-2xl font-extrabold tracking-tight tabular-nums">
                    <IndianRupee className="h-4 w-4 text-[#FF4514] self-center" />
                    <span>{payoutLabel}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Clean Editorial Intake Surface */}
            <div className="rounded-xl bg-white/95 p-3.5 border border-black/[0.08] space-y-3 shadow-xs">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold text-[#111111] flex items-center gap-1">
                  <Zap className="h-3 w-3 text-[#FF4514]" />
                  <span>Your UPI ID (For Cashback Payout) *</span>
                </Label>
                <Input
                  value={previewUpi}
                  onChange={(e) => onPreviewUpiChange?.(e.target.value)}
                  className="h-9 rounded-xl bg-[#F7F7F8] border-black/12 font-mono text-xs text-[#111111]"
                />
              </div>

              {fields.length > 0 && renderFieldInputs('editorial')}

              <motion.button
                type="button"
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                onClick={onSimulateSubmit}
                className="w-full h-10 rounded-full bg-[#0B0B0C] hover:bg-[#1E1E22] px-4 text-white font-display font-bold text-xs flex items-center justify-between cursor-pointer transition-colors"
              >
                <span>{submitLabel}</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FF4514] text-white">
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </motion.button>
            </div>
          </div>

          {/* Studio Footer Bar */}
          <div className="flex items-center justify-between px-1 text-[10px] font-semibold text-neutral-500">
            <span>Editorial Studio</span>
            <span>Verified INR Payouts</span>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // THEME 03: COBALT FINTECH (Asymmetric Electric Cobalt + Stark Pure White)
  // ==========================================================================
  if (theme.id === 'cobalt_fintech') {
    return (
      <div
        data-testid="template-preview-cobalt_fintech"
        className="crosx-cobalt-backdrop rounded-2xl p-2.5 sm:p-3.5 border border-blue-200/70 text-[#0B0D12]"
      >
        <div
          className={cn(
            'rounded-[22px] bg-white shadow-lg border border-slate-200/80 overflow-hidden grid',
            isCompact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-12'
          )}
        >
          {/* Left Asymmetric Electric Cobalt Visual Panel */}
          <div
            className={cn(
              'crosx-cobalt-left-panel p-4 flex flex-col justify-between gap-4 text-white',
              !isCompact && 'sm:col-span-5'
            )}
          >
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-tight text-[#0B0D12]">
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#0B0D12] text-white">
                <Layers className="h-3 w-3" />
              </span>
              <span>CrosX Pay</span>
            </div>

            {/* Layered Dark FinTech Reward Card Stack */}
            <div className="crosx-cobalt-device-shell rounded-2xl p-3 space-y-2.5 text-white">
              <div className="flex items-center justify-between text-[10px] text-blue-200">
                <span className="font-semibold">Cashback Vault</span>
                <span className="inline-flex items-center gap-1 text-emerald-400 font-mono font-bold">
                  <CheckCircle2 className="h-3 w-3" />
                  LIVE
                </span>
              </div>
              <div className="font-display text-xl font-extrabold tabular-nums flex items-center gap-0.5">
                <IndianRupee className="h-4 w-4 text-emerald-400" />
                <span>{payoutLabel}</span>
              </div>
              {/* Stacked Vibrant Card Strips echoing Attachment 2 */}
              <div className="space-y-1.5 pt-1">
                <div className="rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-[10px] font-semibold flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <CreditCard className="h-3 w-3" />
                    Direct UPI Rail
                  </span>
                  <span className="font-mono">INR</span>
                </div>
                <div className="rounded-lg bg-[#F59E0B] text-[#0B0D12] px-2.5 py-1.5 text-[10px] font-bold flex items-center justify-between">
                  <span>Auto-Verified S2S</span>
                  <span>100%</span>
                </div>
              </div>
            </div>

            <div className="text-[10px] font-mono text-white/90">
              {offerTag}
            </div>
          </div>

          {/* Right Stark Pure-White Form Panel */}
          <div className={cn('p-4 bg-white flex flex-col justify-between gap-3.5', !isCompact && 'sm:col-span-7')}>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-slate-500">
                  Instant Cashback Portal
                </span>
                <span className="rounded-full bg-[#0B0D12] px-2.5 py-0.5 text-[10px] font-semibold text-white">
                  Track Payout
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-lg font-extrabold tracking-tight text-[#0B0D12] leading-tight">
                  {displayTitle}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Enter your UPI ID to unlock direct bank cashback.
                </p>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold text-[#0B0D12] flex items-center gap-1">
                  <Zap className="h-3 w-3 text-[#1B5CFF]" />
                  <span>Your UPI ID (For Cashback Payout) *</span>
                </Label>
                <Input
                  value={previewUpi}
                  onChange={(e) => onPreviewUpiChange?.(e.target.value)}
                  className="h-9 rounded-xl bg-slate-50 border-slate-200 font-mono text-xs text-[#0B0D12]"
                />
              </div>

              {fields.length > 0 && renderFieldInputs('cobalt')}

              <motion.button
                type="button"
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                onClick={onSimulateSubmit}
                className="w-full h-10 rounded-full bg-[#0B0D12] hover:bg-[#1B5CFF] px-4 text-white font-display font-bold text-xs flex items-center justify-between cursor-pointer transition-colors"
              >
                <span>{submitLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </motion.button>
            </div>

            {/* Bottom Hairline-Divided Metric Strip (matching Attachment 2) */}
            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-2.5">
              <div>
                <div className="font-display text-sm font-extrabold text-[#0B0D12] tabular-nums">
                  ₹{payoutLabel}
                </div>
                <div className="text-[10px] text-slate-500">Cashback Payout</div>
              </div>
              <div className="border-l border-slate-200 pl-3">
                <div className="font-display text-sm font-extrabold text-[#0B0D12]">
                  Instant
                </div>
                <div className="text-[10px] text-slate-500">UPI Settlement</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // THEME 04: OBSIDIAN NEON (Deep Obsidian + Emerald-to-Solar-Orange Aurora)
  // ==========================================================================
  if (theme.id === 'obsidian_neon') {
    return (
      <div
        data-testid="template-preview-obsidian_neon"
        className="crosx-obsidian-canvas rounded-2xl p-3.5 sm:p-4 border border-white/12 text-white space-y-3.5"
      >
        {/* Centered Floating Dark Pill Nav (echoing Attachment 3) */}
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-3 rounded-full border border-white/15 bg-white/[0.06] backdrop-blur-md px-3.5 py-1 text-[10px] font-medium text-neutral-200">
            <span>Offer</span>
            <span className="flex h-4 w-4 items-center justify-center rounded-md bg-white text-black font-bold text-[9px]">
              X
            </span>
            <span>Track Payout</span>
          </div>
        </div>

        {/* Emerald-to-Solar-Orange Aurora Reward Banner */}
        <div className="crosx-obsidian-aurora-card rounded-2xl p-4 border border-white/12 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[10px] font-mono text-emerald-200/90 block">
              {offerTag} · Instant UPI
            </span>
            <h3 className="font-display text-lg font-extrabold tracking-tight text-white truncate">
              {displayTitle}
            </h3>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[10px] text-white/80 block">Reward</span>
            <span className="font-display text-xl font-extrabold text-white tabular-nums inline-flex items-center">
              <IndianRupee className="h-4 w-4 text-emerald-300" />
              {payoutLabel}
            </span>
          </div>
        </div>

        {/* Dark Obsidian Form Card */}
        <div className="crosx-obsidian-surface rounded-2xl p-3.5 space-y-3">
          <div className="space-y-1">
            <Label className="text-[11px] font-bold text-white flex items-center gap-1">
              <Zap className="h-3 w-3 text-emerald-400" />
              <span>Your UPI ID (For Cashback Payout) *</span>
            </Label>
            <Input
              value={previewUpi}
              onChange={(e) => onPreviewUpiChange?.(e.target.value)}
              className="h-9 rounded-xl bg-[#181C24] border-white/15 font-mono text-xs text-white placeholder:text-neutral-400 focus-visible:ring-emerald-400"
            />
          </div>

          {fields.length > 0 && renderFieldInputs('obsidian')}

          <motion.button
            type="button"
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.985 }}
            onClick={onSimulateSubmit}
            className="crosx-obsidian-pill-cta w-full h-10 rounded-full px-4 text-white font-display font-bold text-xs flex items-center justify-between cursor-pointer transition-all"
          >
            <span>{submitLabel}</span>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300">
              <Plus className="h-3.5 w-3.5" />
            </span>
          </motion.button>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // THEME 01: AURORA GLASS (Existing Signature Sunset-Aura Frosted Bento UI)
  // ==========================================================================
  return (
    <div
      data-testid="template-preview-aurora_glass"
      className="izanagi-aurora-canvas rounded-2xl p-4 sm:p-5 border border-black/[0.06] space-y-4 text-[#111111]"
    >
      <div className="text-center space-y-1.5 pt-1">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.07] bg-white/85 px-3 py-0.5 text-[10px] font-semibold text-neutral-700">
          <span>{theme.label} · {offerTag}</span>
          <ArrowRight className="h-2.5 w-2.5 text-[#FF3B00]" />
        </div>
        <h3 className="font-display text-lg font-extrabold tracking-tight text-[#111111]">
          {displayTitle}
        </h3>
      </div>

      <div className="izanagi-floating-frame rounded-2xl p-2">
        <div className="rounded-xl bg-white p-4 space-y-4 border border-black/[0.04]">
          <div className="flex items-center justify-between rounded-xl border border-[#FF3B00]/15 bg-[#FFF9F5] px-3.5 py-2.5">
            <div>
              <span className="text-[10px] font-semibold text-neutral-500 block">
                Your UPI Cashback Reward
              </span>
              <span className="font-display text-lg font-extrabold text-[#111111] inline-flex items-center gap-0.5 tabular-nums">
                <IndianRupee className="h-4 w-4 text-[#FF3B00]" />
                {payoutLabel}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-emerald-600">
              <ShieldCheck className="h-3.5 w-3.5" />
              Click ID = UPI
            </span>
          </div>

          <motion.div
            whileHover={{ y: -1 }}
            transition={{ duration: 0.14 }}
            className="rounded-xl border border-neutral-200 bg-[#FAF9F6] p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <Label className="text-[11px] font-bold text-[#111111] flex items-center gap-1">
                <Zap className="h-3 w-3 text-[#FF3B00]" />
                <span>Your UPI ID (For Cashback Payout) *</span>
              </Label>
            </div>
            <Input
              value={previewUpi}
              onChange={(e) => onPreviewUpiChange?.(e.target.value)}
              className="h-9 rounded-lg bg-white border-neutral-200 font-mono text-xs text-[#111111]"
            />
          </motion.div>

          {fields.length > 0 && renderFieldInputs('aurora')}

          <motion.button
            type="button"
            whileHover={{ scale: 1.015, y: -1 }}
            whileTap={{ scale: 0.985 }}
            transition={{ duration: 0.15 }}
            onClick={onSimulateSubmit}
            className="izanagi-primary-btn w-full h-10 rounded-xl px-4 text-white font-display font-bold text-xs flex items-center justify-between cursor-pointer"
          >
            <span>{submitLabel}</span>
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/20">
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </motion.button>
        </div>
      </div>
    </div>
  );
}
