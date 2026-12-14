'use client';

import React from 'react';
import Link from 'next/link';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  IndianRupee,
  Lock,
  UserCheck,
  RefreshCw,
  Zap,
  Award,
  CreditCard,
  Plus,
} from 'lucide-react';
import {
  formatINR,
  formatMaskedPersonName,
  getSelectOptionsForTemplateField,
  type CampaignRecord,
  type TemplateUiThemeId,
} from '@/lib/crosx-logic';
import type { TemplateRecord, TemplateField } from '@/lib/mock-data';
import type { CustomReferralShortLinkConfig } from '@/lib/public-catalog-types';
import { Input, Label } from '@/components/ui/input';
import { MotionActionButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/controls';
import { ThemedSelect } from '@/components/ui/themed-select';
import { CampaignLogoCircle } from '@/components/shared/campaign-logo-circle';
import { CampaignProcessGuide } from '@/components/shared/campaign-process-guide';
import { cn } from '@/lib/utils';

const QUICK_UPI_HANDLES = ['@ybl', '@okaxis', '@okicici', '@paytm', '@okhdfcbank'];

export interface PublicOfferThemedViewProps {
  themeId: Exclude<TemplateUiThemeId, 'aurora_glass'>;
  shortCode: string;
  displayPath?: string;
  resolvedCampaign: CampaignRecord;
  boundTemplate: TemplateRecord | null;
  customReferralConfig: CustomReferralShortLinkConfig | null;
  maskedReferrerDisplayName?: string | null;
  userRewardInr: number;
  friendlyPayableEventName: string;
  upiInput: string;
  setUpiInput: (val: string) => void;
  upiFocused: boolean;
  setUpiFocused: (val: boolean) => void;
  focusedFieldKey: string | null;
  setFocusedFieldKey: React.Dispatch<React.SetStateAction<string | null>>;
  upiError: string | null;
  setUpiError: (val: string | null) => void;
  liveUpiValid: boolean;
  leadFormValues: Record<string, string | boolean>;
  setLeadFormValues: React.Dispatch<
    React.SetStateAction<Record<string, string | boolean>>
  >;
  leadFormErrors: string[];
  isSubmitting: boolean;
  stealthDeepLinkToken: string | null;
  submittedClickId: string | null;
  handleQuickApplyUpiHandle: (handle: string) => void;
  handleSubmitAndRedirect: (e: React.FormEvent) => void;
  executeStealthDeepLinkRedirect: (
    encodedToken: string,
    preferNativeIntent?: boolean
  ) => void;
}

export function PublicOfferThemedView({
  themeId,
  shortCode,
  displayPath,
  resolvedCampaign,
  boundTemplate,
  customReferralConfig,
  maskedReferrerDisplayName,
  userRewardInr,
  friendlyPayableEventName,
  upiInput,
  setUpiInput,
  upiFocused,
  setUpiFocused,
  focusedFieldKey,
  setFocusedFieldKey,
  upiError,
  setUpiError,
  liveUpiValid,
  leadFormValues,
  setLeadFormValues,
  leadFormErrors,
  isSubmitting,
  stealthDeepLinkToken,
  submittedClickId,
  handleQuickApplyUpiHandle,
  handleSubmitAndRedirect,
  executeStealthDeepLinkRedirect,
}: PublicOfferThemedViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const maskedReferrerName =
    maskedReferrerDisplayName ||
    (customReferralConfig
      ? customReferralConfig.maskedReferrerName ||
        formatMaskedPersonName(customReferralConfig.referrerName)
      : null);
  const formattedRewardNumber = formatINR(userRewardInr).replace('₹', '');
  const trackerCampaignHref = `/track/campaign?campaign_id=${encodeURIComponent(
    resolvedCampaign.id
  )}`;
  const trackerReferralHref = `/track/referral?campaign_id=${encodeURIComponent(
    resolvedCampaign.id
  )}`;

  const renderFormSurface = (
    variant: 'editorial' | 'cobalt' | 'obsidian'
  ) => {
    const isDark = variant === 'obsidian';
    const isCobalt = variant === 'cobalt';
    const isEditorial = variant === 'editorial';

    return (
      <AnimatePresence mode="wait">
        {stealthDeepLinkToken ? (
          <motion.div
            key="redirect-confirmation"
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            data-testid="advertiser-redirect-confirmation"
            className={cn(
              'rounded-2xl p-5 sm:p-6 space-y-5',
              isDark
                ? 'border border-emerald-500/35 bg-emerald-950/35 text-white'
                : 'border border-emerald-500/30 bg-emerald-50/80 text-[#111111]'
            )}
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2
                  className={cn(
                    'font-display text-lg font-bold',
                    isDark ? 'text-white' : 'text-[#111111]'
                  )}
                >
                  Redirecting to Offer via Deep-Link...
                </h2>
                <p
                  className={cn(
                    'text-xs leading-relaxed',
                    isDark ? 'text-neutral-300' : 'text-neutral-600'
                  )}
                >
                  Complete{' '}
                  <strong className={isDark ? 'text-white' : 'text-[#111111]'}>
                    {friendlyPayableEventName}
                  </strong>{' '}
                  on the destination page. Once tracked,{' '}
                  <strong
                    className={cn(
                      'font-mono font-bold',
                      isDark ? 'text-emerald-300' : 'text-emerald-700'
                    )}
                  >
                    {formatINR(userRewardInr)}
                  </strong>{' '}
                  will be credited to your UPI ID.
                </p>
              </div>
            </div>

            <div
              className={cn(
                'rounded-xl p-4 space-y-2 font-mono text-xs',
                isDark
                  ? 'border border-white/12 bg-[#11141B]'
                  : 'border border-neutral-200 bg-white'
              )}
            >
              <div
                className={cn(
                  'flex items-center justify-between gap-2',
                  isDark ? 'text-neutral-400' : 'text-neutral-500'
                )}
              >
                <span>Your Payout UPI ID:</span>
                <strong
                  className={cn(
                    'truncate',
                    isDark ? 'text-emerald-300' : 'text-emerald-700'
                  )}
                >
                  {submittedClickId}
                </strong>
              </div>
              <div
                className={cn(
                  'flex items-center justify-between gap-2',
                  isDark ? 'text-neutral-400' : 'text-neutral-500'
                )}
              >
                <span>Payable Event:</span>
                <strong
                  className={
                    isCobalt
                      ? 'text-[#1B5CFF]'
                      : isDark
                        ? 'text-orange-400'
                        : 'text-[#FF4514]'
                  }
                >
                  {friendlyPayableEventName}
                </strong>
              </div>
              {maskedReferrerName && (
                <div
                  className={cn(
                    'flex items-center justify-between gap-2',
                    isDark ? 'text-neutral-400' : 'text-neutral-500'
                  )}
                >
                  <span>Referred by:</span>
                  <strong className={isDark ? 'text-white' : 'text-[#111111]'}>
                    {maskedReferrerName}
                  </strong>
                </div>
              )}
              <div
                className={cn(
                  'pt-2 border-t flex items-center justify-between text-[11px]',
                  isDark
                    ? 'border-white/10 text-neutral-400'
                    : 'border-neutral-100 text-neutral-500'
                )}
              >
                <span>Offer Redirect:</span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-semibold',
                    isDark ? 'text-emerald-300' : 'text-emerald-700'
                  )}
                >
                  <Lock className="h-3 w-3" />
                  Direct Redirect Active
                </span>
              </div>
            </div>

            <MotionActionButton
              type="button"
              motionPreset="default"
              onClick={() =>
                executeStealthDeepLinkRedirect(stealthDeepLinkToken, true)
              }
              className={cn(
                'inline-flex w-full items-center justify-center gap-2.5 rounded-full px-5 py-3.5 text-xs font-bold text-white cursor-pointer transition-colors',
                isDark
                  ? 'crosx-obsidian-pill-cta'
                  : isCobalt
                    ? 'bg-[#0B0D12] hover:bg-[#1B5CFF]'
                    : 'bg-[#0B0B0C] hover:bg-[#FF4514]'
              )}
            >
              <span>Open Offer Page Now</span>
              <ExternalLink className="h-4 w-4" />
            </MotionActionButton>
          </motion.div>
        ) : (
          <motion.form
            key="submission-form"
            onSubmit={handleSubmitAndRedirect}
            className="space-y-5"
          >
            {/* Primary UPI ID Field */}
            <div
              className={cn(
                'rounded-2xl border p-4 sm:p-5 transition-all duration-200 space-y-3',
                isDark
                  ? upiFocused
                    ? 'border-emerald-400/75 bg-[#161A22] shadow-[0_0_0_3px_rgba(74,222,128,0.14)]'
                    : 'border-white/12 bg-[#12151C] hover:border-white/25'
                  : isCobalt
                    ? upiFocused
                      ? 'border-[#1B5CFF] bg-blue-50/35 shadow-[0_0_0_4px_rgba(27,92,255,0.10)]'
                      : 'border-slate-200 bg-slate-50/75 hover:border-slate-300'
                    : upiFocused
                      ? 'border-[#111111] bg-white shadow-[0_0_0_3px_rgba(17,17,17,0.08)]'
                      : 'border-black/10 bg-[#F7F7F8] hover:border-black/20'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor="user-upi-id-input"
                  className={cn(
                    'text-xs font-bold flex items-center gap-1.5',
                    isDark ? 'text-white' : 'text-[#111111]'
                  )}
                >
                  <Zap
                    className={cn(
                      'h-3.5 w-3.5',
                      isDark
                        ? 'text-emerald-400'
                        : isCobalt
                          ? 'text-[#1B5CFF]'
                          : 'text-[#FF4514]'
                    )}
                  />
                  <span>Your UPI ID (For Cashback Payout) *</span>
                </Label>

                {liveUpiValid ? (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 font-mono text-[11px] font-semibold',
                      isDark ? 'text-emerald-400' : 'text-emerald-600'
                    )}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Valid VPA
                  </span>
                ) : (
                  <span
                    className={cn(
                      'text-[11px] font-medium',
                      isDark ? 'text-neutral-400' : 'text-neutral-400'
                    )}
                  >
                    Instant UPI Payout
                  </span>
                )}
              </div>

              <Input
                id="user-upi-id-input"
                data-testid="shortlink-upi-input"
                type="text"
                required
                value={upiInput}
                onFocus={() => setUpiFocused(true)}
                onBlur={() => setUpiFocused(false)}
                onChange={(e) => {
                  setUpiInput(e.target.value);
                  if (upiError) setUpiError(null);
                }}
                placeholder="e.g. yourname@okaxis or 9876543210@ybl"
                className={cn(
                  'h-12 rounded-xl font-mono text-sm font-medium',
                  isDark
                    ? 'bg-[#1A1F29] border-white/15 text-white placeholder:text-neutral-400 focus-visible:ring-emerald-400'
                    : isCobalt
                      ? 'bg-white border-slate-200 text-[#0B0D12] placeholder:text-slate-400 focus-visible:ring-[#1B5CFF]'
                      : 'bg-white border-black/12 text-[#111111] placeholder:text-neutral-400 focus-visible:ring-[#111111]'
                )}
              />

              {/* Quick UPI Handle Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span
                  className={cn(
                    'text-[11px] mr-1',
                    isDark ? 'text-neutral-400' : 'text-neutral-500'
                  )}
                >
                  Quick tap handle:
                </span>
                {QUICK_UPI_HANDLES.map((handle) => (
                  <MotionActionButton
                    key={handle}
                    type="button"
                    motionPreset="subtle"
                    onClick={() => handleQuickApplyUpiHandle(handle)}
                    className={cn(
                      'rounded-lg border px-2 py-0.5 font-mono text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                      isDark
                        ? 'border-white/15 bg-white/[0.06] text-neutral-200 hover:border-emerald-400 hover:text-emerald-300'
                        : isCobalt
                          ? 'border-slate-200 bg-white text-slate-600 hover:border-[#1B5CFF] hover:text-[#1B5CFF]'
                          : 'border-black/12 bg-white text-neutral-700 hover:border-[#111111] hover:text-[#111111]'
                    )}
                  >
                    {handle}
                  </MotionActionButton>
                ))}
              </div>

              {upiError && (
                <div
                  role="alert"
                  className={cn(
                    'flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs',
                    isDark
                      ? 'border-rose-500/40 bg-rose-950/60 text-rose-200'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  )}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
                  <span>{upiError}</span>
                </div>
              )}
            </div>

            {/* Bound Template Intake Fields */}
            {boundTemplate && boundTemplate.fields.length > 0 && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      'text-xs font-bold',
                      isDark ? 'text-white' : 'text-[#111111]'
                    )}
                  >
                    Participant Details ({boundTemplate.name})
                  </span>
                  <span className="font-mono text-[11px] text-neutral-400">
                    {boundTemplate.fields.length} field(s)
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3.5">
                  {boundTemplate.fields.map((field: TemplateField) => {
                    const fieldId = `tpl-field-${field.key}`;
                    const currentVal = leadFormValues[field.key];
                    const isFocused = focusedFieldKey === field.key;

                    if (field.type === 'checkbox') {
                      return (
                        <label
                          key={field.id}
                          htmlFor={fieldId}
                          className={cn(
                            'flex items-start gap-3 rounded-xl border p-3.5 text-xs cursor-pointer transition-colors',
                            isDark
                              ? 'border-white/15 bg-[#12151C] text-neutral-100 hover:bg-[#171B24]'
                              : isCobalt
                                ? 'border-slate-200 bg-slate-50/75 text-[#0B0D12] hover:bg-white'
                                : 'border-black/10 bg-[#F7F7F8] text-[#111111] hover:bg-white'
                          )}
                        >
                          <Checkbox
                            id={fieldId}
                            checked={Boolean(currentVal)}
                            onCheckedChange={(checked) =>
                              setLeadFormValues((prev) => ({
                                ...prev,
                                [field.key]: Boolean(checked),
                              }))
                            }
                          />
                          <span className="leading-relaxed">
                            {field.label || field.placeholder}
                            {field.required && (
                              <span
                                className={cn(
                                  'ml-1',
                                  isDark
                                    ? 'text-emerald-400'
                                    : isCobalt
                                      ? 'text-[#1B5CFF]'
                                      : 'text-[#FF4514]'
                                )}
                              >
                                *
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    }

                    if (field.type === 'select') {
                      const options = getSelectOptionsForTemplateField(field);
                      return (
                        <div key={field.id} className="space-y-1.5">
                          <Label
                            htmlFor={fieldId}
                            className={cn(
                              'text-xs font-semibold',
                              isDark ? 'text-neutral-100' : 'text-[#111111]'
                            )}
                          >
                            {field.label}
                            {field.required && (
                              <span
                                className={cn(
                                  'ml-1',
                                  isDark
                                    ? 'text-emerald-400'
                                    : isCobalt
                                      ? 'text-[#1B5CFF]'
                                      : 'text-[#FF4514]'
                                )}
                              >
                                *
                              </span>
                            )}
                          </Label>
                          <ThemedSelect
                            id={fieldId}
                            value={String(currentVal || '')}
                            onValueChange={(val) =>
                              setLeadFormValues((prev) => ({
                                ...prev,
                                [field.key]: val,
                              }))
                            }
                            options={options}
                            themeVariant={
                              isDark
                                ? 'obsidian'
                                : isCobalt
                                  ? 'cobalt'
                                  : 'coral'
                            }
                          />
                        </div>
                      );
                    }

                    return (
                      <div key={field.id} className="space-y-1.5">
                        <Label
                          htmlFor={fieldId}
                          className={cn(
                            'text-xs font-semibold transition-colors',
                            isDark
                              ? isFocused
                                ? 'text-emerald-300'
                                : 'text-neutral-100'
                              : isCobalt
                                ? isFocused
                                  ? 'text-[#1B5CFF]'
                                  : 'text-[#0B0D12]'
                                : isFocused
                                  ? 'text-[#FF4514]'
                                  : 'text-[#111111]'
                          )}
                        >
                          {field.label}
                          {field.required && (
                            <span
                              className={cn(
                                'ml-1',
                                isDark
                                  ? 'text-emerald-400'
                                  : isCobalt
                                    ? 'text-[#1B5CFF]'
                                    : 'text-[#FF4514]'
                              )}
                            >
                              *
                            </span>
                          )}
                        </Label>
                        <Input
                          id={fieldId}
                          type={
                            field.type === 'number'
                              ? 'number'
                              : field.type === 'email'
                                ? 'email'
                                : field.type === 'phone'
                                  ? 'tel'
                                  : 'text'
                          }
                          required={field.required}
                          value={String(currentVal ?? '')}
                          onFocus={() => setFocusedFieldKey(field.key)}
                          onBlur={() =>
                            setFocusedFieldKey((prev) =>
                              prev === field.key ? null : prev
                            )
                          }
                          onChange={(e) =>
                            setLeadFormValues((prev) => ({
                              ...prev,
                              [field.key]: e.target.value,
                            }))
                          }
                          placeholder={field.placeholder}
                          className={cn(
                            'h-11 rounded-xl text-xs transition-all',
                            isDark
                              ? 'bg-[#1A1F29] border-white/15 text-white placeholder:text-neutral-400 focus:border-emerald-400'
                              : isCobalt
                                ? 'bg-slate-50 focus:bg-white border-slate-200 text-[#0B0D12] placeholder:text-slate-400 focus:border-[#1B5CFF]'
                                : 'bg-[#F7F7F8] focus:bg-white border-black/12 text-[#111111] placeholder:text-neutral-400 focus:border-[#111111]'
                          )}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {leadFormErrors.length > 0 && (
              <div
                role="alert"
                className={cn(
                  'rounded-xl border p-3.5 space-y-1 text-xs',
                  isDark
                    ? 'border-rose-500/40 bg-rose-950/60 text-rose-200'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                )}
              >
                {leadFormErrors.map((err, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                    <span>{err}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Theme-Distinct Primary Submit CTA */}
            <motion.button
              type="submit"
              data-testid="submit-and-redirect-btn"
              disabled={isSubmitting}
              whileHover={{ scale: 1.01, y: -1 }}
              whileTap={{ scale: 0.985 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                'w-full h-13 px-6 font-display font-bold text-sm flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60 transition-all',
                isDark
                  ? 'crosx-obsidian-pill-cta rounded-full text-white'
                  : isCobalt
                    ? 'rounded-full bg-[#0B0D12] hover:bg-[#1B5CFF] text-white shadow-[0_14px_30px_-10px_rgba(11,13,18,0.4)]'
                    : 'rounded-full bg-[#0B0B0C] hover:bg-[#1E1E22] text-white shadow-[0_14px_30px_-10px_rgba(11,11,12,0.35)]'
              )}
            >
              <span className="truncate">
                {isSubmitting ? 'Redirecting Now...' : 'Submit & Proceed'}
              </span>
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                  isDark
                    ? 'bg-emerald-400/20 text-emerald-300'
                    : isEditorial
                      ? 'bg-[#FF4514] text-white'
                      : 'bg-white/15 text-white'
                )}
              >
                {isSubmitting ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : isDark ? (
                  <Plus className="h-4 w-4" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
              </span>
            </motion.button>

            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 text-xs pt-1',
                isDark ? 'text-neutral-400' : 'text-neutral-500'
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck
                  className={cn(
                    'h-3.5 w-3.5',
                    isDark ? 'text-emerald-400' : 'text-emerald-600'
                  )}
                />
                Instant direct deep-link redirect
              </span>
              <Link
                href={trackerCampaignHref}
                className={cn(
                  'font-semibold hover:underline',
                  isDark
                    ? 'text-emerald-300'
                    : isCobalt
                      ? 'text-[#1B5CFF]'
                      : 'text-[#FF4514]'
                )}
              >
                Check UPI Payout Status →
              </Link>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    );
  };

  // ============================================================================
  // THEME 02: EDITORIAL STUDIO (Cool Silver-Gray Frame + Vibrant Coral Spotlight)
  // ============================================================================
  if (themeId === 'editorial_studio') {
    return (
      <div
        data-testid="public-offer-theme-editorial_studio"
        className="crosx-editorial-backdrop min-h-screen text-[#111111] py-3 sm:py-6 lg:py-8 px-2.5 sm:px-6 overflow-x-hidden selection:bg-[#FF4514] selection:text-white"
      >
        <div className="mx-auto w-full max-w-[1220px] rounded-[26px] sm:rounded-[34px] bg-white border border-black/[0.06] shadow-[0_30px_84px_-24px_rgba(17,17,17,0.18)] p-3.5 sm:p-6 lg:p-8 space-y-6">
          {/* 3-Zone Editorial Top Bar */}
          <header className="flex items-center justify-between gap-4 sm:gap-8 pb-1">
            <Link
              href={trackerCampaignHref}
              className="inline-flex items-center gap-2.5 font-display text-base font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
            >
              <span className="flex h-8 w-8 items-center justify-center shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/assets/crosx-logo-transparent.png"
                  alt="CrosX"
                  className="h-8 w-8 object-contain"
                />
              </span>
              <span>CrosX</span>
            </Link>

            <nav
              aria-label="Offer portal navigation"
              className="hidden md:flex items-center gap-6 text-xs font-medium text-neutral-600"
            >
              <span className="whitespace-nowrap shrink-0">Instant UPI Cashback</span>
              <span aria-hidden="true" className="text-neutral-300">·</span>
              <Link
                href={trackerCampaignHref}
                className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
              >
                TrackerX
              </Link>
              <span aria-hidden="true" className="text-neutral-300">·</span>
              <Link
                href={trackerReferralHref}
                className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
              >
                ReferralX
              </Link>
            </nav>

            <Link
              href={trackerCampaignHref}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#111111] px-4 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#111111] hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>Track Payout</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </header>

          {/* Cool Silver Editorial Studio Stage */}
          <main className="crosx-editorial-stage rounded-[22px] sm:rounded-[28px] p-4 sm:p-7 lg:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 items-start">
              {/* Left 6 Columns: Editorial Display Typography + Process Steps */}
              <div className="lg:col-span-6 min-w-0 space-y-6">
                <div className="flex items-center gap-3.5">
                  <CampaignLogoCircle
                    logoDataUrl={resolvedCampaign.logoAsset?.dataUrl}
                    brand={resolvedCampaign.brand}
                    name={resolvedCampaign.name}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#111111] truncate">
                      {resolvedCampaign.category} · Verified Offer
                    </div>
                    <div className="font-mono text-[11px] text-neutral-600">
                      {displayPath || `/l/${shortCode}`}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.06] text-balance">
                    {resolvedCampaign.name}
                  </h1>
                  <div className="h-px w-full bg-black/12" />
                  <p className="text-sm text-neutral-800 leading-relaxed max-w-xl">
                    Enter your UPI ID and complete{' '}
                    <strong className="font-semibold text-[#111111]">
                      {friendlyPayableEventName}
                    </strong>{' '}
                    to unlock{' '}
                    <strong className="font-mono font-bold text-[#FF4514]">
                      {formatINR(userRewardInr)}
                    </strong>{' '}
                    direct bank cashback — fast, automatic, and fee-free.
                  </p>
                  <div className="h-px w-full bg-black/10" />
                </div>

                {customReferralConfig && maskedReferrerName && (
                  <div className="rounded-2xl border border-black/10 bg-white/85 px-4 py-3.5 text-xs space-y-1 shadow-2xs">
                    <div className="flex items-center gap-1.5 font-semibold text-[#111111]">
                      <UserCheck className="h-4 w-4 text-[#FF4514]" />
                      <span>Partner Referral Active</span>
                    </div>
                    <p className="text-[11px] text-neutral-600">
                      Referred by{' '}
                      <strong data-testid="masked-referrer-name">
                        {maskedReferrerName}
                      </strong>
                    </p>
                  </div>
                )}

                <CampaignProcessGuide
                  campaign={resolvedCampaign}
                  userPayoutInr={userRewardInr}
                  heading="How Your Cashback Works"
                  themeVariant="editorial"
                />
              </div>

              {/* Right 6 Columns: Vibrant Coral Spotlight + White Editorial Intake Card */}
              <div className="lg:col-span-6 min-w-0 space-y-5">
                {/* Coral-Orange Spotlight Block echoing Attachment 1 */}
                <div className="crosx-editorial-coral-panel rounded-[26px] p-5 sm:p-6 text-white space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] shadow-xs">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#FF4514]" />
                      Verified INR Payout
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#111111] shadow-xs">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      {friendlyPayableEventName}
                    </span>
                  </div>

                  <div className="crosx-editorial-glass-card rounded-2xl p-4 sm:p-5 text-[#111111] flex items-center justify-between gap-4">
                    <div>
                      <span className="text-[11px] font-semibold text-neutral-600 block">
                        UP TO CASHBACK REWARD
                      </span>
                      <div className="flex items-baseline gap-1 font-display text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-0.5">
                        <IndianRupee className="h-6 w-6 text-[#FF4514] self-center" />
                        <span>{formattedRewardNumber}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] font-semibold text-neutral-600 block">
                        Settlement
                      </span>
                      <span className="font-display text-sm font-extrabold text-[#111111]">
                        Direct UPI
                      </span>
                    </div>
                  </div>
                </div>

                {/* Editorial White Submission Card */}
                <div className="rounded-[24px] bg-white border border-black/[0.08] p-5 sm:p-6 shadow-md space-y-5">
                  <div className="flex items-center justify-between gap-2 border-b border-black/[0.07] pb-3.5">
                    <div>
                      <h2 className="font-display text-lg font-extrabold tracking-tight text-[#111111]">
                        Claim Your Cashback Offer
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        Enter your UPI ID and proceed directly to the offer.
                      </p>
                    </div>
                    <Award className="h-5 w-5 text-[#FF4514] shrink-0" />
                  </div>
                  {renderFormSurface('editorial')}
                </div>
              </div>
            </div>
          </main>

          {/* Editorial Bottom Bar */}
          <footer className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-1 text-xs text-neutral-500 text-center sm:text-left">
            <div className="font-semibold text-[#111111]">
              CrosX · Verified Instant Cashback Platform
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Lock className="h-3.5 w-3.5 text-emerald-600" />
                NPCI VPA Protected
              </span>
              <span aria-hidden="true">·</span>
              <Link href={trackerCampaignHref} className="hover:text-[#111111] whitespace-nowrap">
                TrackerX
              </Link>
              <span aria-hidden="true">·</span>
              <Link href={trackerReferralHref} className="hover:text-[#111111] whitespace-nowrap">
                ReferralX
              </Link>
            </div>
          </footer>
        </div>
      </div>
    );
  }

  // ============================================================================
  // THEME 03: COBALT FINTECH (Asymmetric Split Cobalt Left + Stark White Right)
  // ============================================================================
  if (themeId === 'cobalt_fintech') {
    return (
      <div
        data-testid="public-offer-theme-cobalt_fintech"
        className="crosx-cobalt-backdrop min-h-screen text-[#0B0D12] py-3 sm:py-6 lg:py-8 px-2.5 sm:px-6 flex items-center justify-center overflow-x-hidden selection:bg-[#1B5CFF] selection:text-white"
      >
        <div className="mx-auto w-full max-w-[1220px] rounded-[26px] sm:rounded-[34px] bg-white border border-slate-200/80 shadow-[0_32px_90px_-24px_rgba(14,69,235,0.22)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left 5 Columns: Electric Cobalt Gradient Visual Showcase */}
          <aside className="lg:col-span-5 min-w-0 crosx-cobalt-left-panel p-5 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-6">
              {/* Top-Left Brand Wordmark on Luminous Sky-White Upper Wash */}
              <Link
                href={trackerCampaignHref}
                className="inline-flex items-center gap-2.5 font-display text-base font-extrabold tracking-tight text-[#0B0D12] whitespace-nowrap"
              >
                <span className="flex h-8 w-8 items-center justify-center shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/assets/crosx-logo-transparent.png"
                    alt="CrosX"
                    className="h-8 w-8 object-contain"
                  />
                </span>
                <span>CrosX</span>
              </Link>

              {/* Dark FinTech Cashback Vault Card with Layered Colored Cards */}
              <div className="crosx-cobalt-device-shell rounded-[26px] p-5 text-white space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CampaignLogoCircle
                      logoDataUrl={resolvedCampaign.logoAsset?.dataUrl}
                      brand={resolvedCampaign.brand}
                      name={resolvedCampaign.name}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {resolvedCampaign.name}
                      </div>
                      <div className="font-mono text-[10px] text-blue-200">
                        {displayPath || `/l/${shortCode}`}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300 shrink-0">
                    <CheckCircle2 className="h-3 w-3" />
                    INR
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-blue-200/85">
                    Verified UPI Cashback Payout
                  </div>
                  <div className="flex items-baseline gap-1 font-display text-4xl font-extrabold tracking-tight text-white tabular-nums mt-0.5">
                    <IndianRupee className="h-7 w-7 text-emerald-400 self-center" />
                    <span>{formattedRewardNumber}</span>
                  </div>
                </div>

                {/* Stacked Fintech Cards echoing Attachment 2 */}
                <div className="space-y-2 pt-1">
                  <div className="rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-xs font-semibold text-white flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5" />
                      Payable Event
                    </span>
                    <span className="truncate font-bold">
                      {friendlyPayableEventName}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#FBCFE8] px-3.5 py-2.5 text-xs font-semibold text-[#0B0D12] flex items-center justify-between gap-2">
                    <span>Payout Channel</span>
                    <span className="font-mono font-bold">Instant UPI</span>
                  </div>
                  <div className="rounded-xl bg-[#FBBF24] px-3.5 py-2.5 text-xs font-bold text-[#0B0D12] flex items-center justify-between gap-2">
                    <span>Bank Transfer Fee</span>
                    <span>₹0 · Instant</span>
                  </div>
                </div>
              </div>

              {customReferralConfig && maskedReferrerName && (
                <div className="rounded-2xl border border-white/60 bg-white/90 backdrop-blur-md p-4 text-xs text-[#0B0D12] space-y-1 shadow-xs">
                  <div className="flex items-center gap-1.5 font-bold">
                    <UserCheck className="h-4 w-4 text-[#1B5CFF]" />
                    <span>Partner Referral Active</span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Referred by{' '}
                    <strong data-testid="masked-referrer-name">
                      {maskedReferrerName}
                    </strong>
                  </p>
                </div>
              )}

              <CampaignProcessGuide
                campaign={resolvedCampaign}
                userPayoutInr={userRewardInr}
                heading="How Your Cashback Works"
                themeVariant="cobalt"
              />
            </div>

            <div className="pt-4 border-t border-white/25 flex items-center justify-between text-[11px] text-white/90">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-emerald-300" />
                NPCI VPA Protected
              </span>
              <span>Instant Event Verification</span>
            </div>
          </aside>

          {/* Right 7 Columns: Stark Pure-White Form & Bottom Metric Strip */}
          <main className="lg:col-span-7 min-w-0 bg-white p-5 sm:p-8 lg:p-10 flex flex-col justify-between gap-7">
            <div className="space-y-6">
              {/* Top-Right Clean Nav + Solid Black Pill CTA (echoing Attachment 2) */}
              <header className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500">
                  {resolvedCampaign.category} · Instant UPI Cashback
                </span>
                <div className="flex items-center gap-4">
                  <Link
                    href={trackerReferralHref}
                    className="hidden sm:inline text-xs font-medium text-slate-600 hover:text-[#0B0D12] transition-colors whitespace-nowrap"
                  >
                    ReferralX
                  </Link>
                  <Link
                    href={trackerCampaignHref}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#0B0D12] hover:bg-[#1B5CFF] px-4 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>TrackerX</span>
                  </Link>
                </div>
              </header>

              {/* Bold Stark Black Geometric Display Headline */}
              <div className="space-y-2.5">
                <h1 className="font-display text-3xl sm:text-[42px] font-extrabold tracking-tight text-[#0B0D12] leading-[1.08] text-balance">
                  {resolvedCampaign.name}
                </h1>
                <p className="text-sm text-slate-500 leading-relaxed max-w-xl">
                  Enter your UPI ID below and complete{' '}
                  <strong className="font-semibold text-[#0B0D12]">
                    {friendlyPayableEventName}
                  </strong>{' '}
                  to receive{' '}
                  <strong className="font-mono font-bold text-[#1B5CFF]">
                    {formatINR(userRewardInr)}
                  </strong>{' '}
                  directly in your bank account.
                </p>
              </div>

              {renderFormSurface('cobalt')}
            </div>

            {/* Bottom Hairline-Divided Metric Strip matching Attachment 2 */}
            <div className="grid grid-cols-2 gap-5 border-t border-slate-200 pt-5">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#1B5CFF]" aria-hidden="true" />
                  <span className="text-[11px] font-medium text-slate-500">
                    Guaranteed Reward
                  </span>
                </div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B0D12] tabular-nums">
                  {formatINR(userRewardInr)}
                </div>
                <div className="text-xs text-slate-500">
                  Direct INR UPI payout
                </div>
              </div>

              <div className="border-l border-slate-200 pl-4 sm:pl-5 space-y-1 min-w-0">
                <div className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-400 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-medium text-slate-500">
                    Verified Milestone
                  </span>
                </div>
                <div className="font-display text-base sm:text-2xl font-extrabold tracking-tight text-[#0B0D12] leading-snug break-words">
                  {friendlyPayableEventName}
                </div>
                <div className="text-xs text-slate-500">
                  Auto-verified Event confirmation
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    );
  }

  // ============================================================================
  // THEME 04: OBSIDIAN NEON (Deep Obsidian + Emerald-to-Solar-Orange Aurora Beam)
  // ============================================================================
  return (
    <div
      data-testid="public-offer-theme-obsidian_neon"
      className="crosx-obsidian-canvas min-h-screen text-white flex flex-col justify-between overflow-x-hidden selection:bg-emerald-400 selection:text-black"
    >
      {/* Centered Floating Dark Translucent Pill Header (echoing Attachment 3) */}
      <header className="relative z-20 mx-auto w-full max-w-[1140px] px-3.5 sm:px-6 pt-5 pb-3 flex justify-center">
        <div className="inline-flex max-w-full items-center justify-between gap-3 sm:gap-7 rounded-full border border-white/15 bg-white/[0.06] backdrop-blur-xl px-4 sm:px-6 py-2 shadow-[0_14px_40px_-14px_rgba(0,0,0,0.85)]">
          <Link
            href={trackerCampaignHref}
            className="inline-flex items-center gap-2 font-display text-sm font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span className="flex h-7 w-7 items-center justify-center shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/crosx-logo-light.png"
                alt="CrosX"
                className="h-7 w-7 object-contain"
              />
            </span>
            <span>CrosX</span>
          </Link>

          <nav
            aria-label="Offer portal navigation"
            className="hidden sm:flex items-center gap-5 text-xs font-medium text-neutral-300"
          >
            <Link
              href={trackerCampaignHref}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              TrackerX
            </Link>
            <Link
              href={trackerReferralHref}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              ReferralX
            </Link>
          </nav>

          <Link
            href={trackerCampaignHref}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-emerald-300 text-black px-3.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <span>Track Payout</span>
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto w-full max-w-[1140px] px-4 sm:px-6 pt-5 pb-16 space-y-8">
        {/* Luminous Emerald-to-Solar-Orange Hero Spotlight */}
        <section className="crosx-obsidian-aurora-card rounded-[28px] sm:rounded-[34px] border border-white/15 p-5 sm:p-8 lg:p-10 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.85)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3.5 max-w-2xl">
              <div className="flex items-center gap-3">
                <CampaignLogoCircle
                  logoDataUrl={resolvedCampaign.logoAsset?.dataUrl}
                  brand={resolvedCampaign.brand}
                  name={resolvedCampaign.name}
                  size="lg"
                />
                <div className="text-xs font-medium text-white/90">
                  <span className="font-semibold text-white">
                    {resolvedCampaign.category}
                  </span>{' '}
                  <span aria-hidden="true">·</span>{' '}
                  <span className="font-mono text-emerald-200">
                    {displayPath || `/l/${shortCode}`}
                  </span>
                </div>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08] text-balance">
                {resolvedCampaign.name}
              </h1>

              <p className="text-sm text-white/85 leading-relaxed max-w-xl">
                Submit your UPI ID below and complete{' '}
                <strong className="text-white font-semibold">
                  {friendlyPayableEventName}
                </strong>{' '}
                to claim instant verified bank cashback.
              </p>
            </div>

            {/* Luminous Reward Pill Card */}
            <div className="rounded-2xl border border-white/20 bg-black/45 backdrop-blur-xl p-5 sm:p-6 min-w-[260px] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-3 text-xs text-neutral-300">
                <span>Cashback Reward</span>
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              </div>
              <div className="flex items-baseline gap-1 font-display text-4xl font-extrabold tracking-tight text-white tabular-nums">
                <IndianRupee className="h-7 w-7 text-emerald-400 self-center" />
                <span>{formattedRewardNumber}</span>
              </div>
              <div className="pt-2.5 border-t border-white/10 text-[11px] text-neutral-300 flex items-center justify-between gap-4">
                <span className="shrink-0">Payable Event</span>
                <strong className="text-white text-right">{friendlyPayableEventName}</strong>
              </div>
            </div>
          </div>
        </section>

        {/* 12-Column Obsidian Dark Glass Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 5 Columns: Process Guide & Trust */}
          <div className="lg:col-span-5 min-w-0 crosx-obsidian-surface rounded-[26px] p-5 sm:p-7 space-y-6">
            {customReferralConfig && maskedReferrerName && (
              <div className="rounded-2xl border border-emerald-400/30 bg-emerald-950/35 p-4 space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-200">
                  <UserCheck className="h-4 w-4 text-emerald-400" />
                  <span>Partner Referral Active</span>
                </div>
                <p className="text-[11px] text-neutral-300">
                  Referred by{' '}
                  <strong
                    data-testid="masked-referrer-name"
                    className="text-white"
                  >
                    {maskedReferrerName}
                  </strong>
                </p>
              </div>
            )}

            <CampaignProcessGuide
              campaign={resolvedCampaign}
              userPayoutInr={userRewardInr}
              heading="How Your Cashback Works"
              themeVariant="obsidian"
            />

            <div className="pt-4 border-t border-white/10 flex items-center justify-between text-[11px] text-neutral-400">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-emerald-400" />
                NPCI VPA Protected
              </span>
              <span>Instant Event Verification</span>
            </div>
          </div>

          {/* Right 7 Columns: High-Contrast Obsidian Form */}
          <div className="lg:col-span-7 min-w-0 crosx-obsidian-surface rounded-[26px] p-5 sm:p-7 space-y-6">
            <div className="border-b border-white/10 pb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold tracking-tight text-white">
                  Claim Your Cashback Offer
                </h2>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Fill in your payout UPI ID and required details to proceed
                  instantly.
                </p>
              </div>
              <Award className="h-5 w-5 text-emerald-400 shrink-0" />
            </div>

            {renderFormSurface('obsidian')}
          </div>
        </div>
      </main>

      {/* Quiet Obsidian Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-[1140px] px-4 sm:px-6 py-5 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-400">
        <div>CrosX · Verified Instant Cashback Platform</div>
        <div className="flex items-center gap-4">
          <Link href={trackerCampaignHref} className="hover:text-white transition-colors">
            TrackerX
          </Link>
          <span>·</span>
          <Link href={trackerReferralHref} className="hover:text-white transition-colors">
            ReferralX
          </Link>
        </div>
      </footer>
    </div>
  );
}
