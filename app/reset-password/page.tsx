'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { CrosXLogo } from '@/components/shared/crosx-logo';
import { MotionActionButton } from '@/components/ui/button';
import {
  evaluatePasswordStrengthChecklist,
  getClientSessionHeaders,
  parsePasswordRecoveryUrlParams,
} from '@/lib/auth-rbac';
import {
  TURNSTILE_TEMPORARILY_DISABLED,
  getSupabaseBrowserClient,
  resolveTurnstileSiteKey,
} from '@/lib/supabase';
import { toast } from 'sonner';

const cardStaggerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      delayChildren: 0.08,
      staggerChildren: 0.06,
    },
  },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] },
  },
};

type ResetPageMode = 'request' | 'set_password' | 'success';

interface RecoveryCredentials {
  accessToken: string;
  refreshToken: string;
  tokenHash: string;
  pkceCode: string;
}

export default function ResetPasswordPage() {
  const prefersReducedMotion = useReducedMotion();

  const [mode, setMode] = useState<ResetPageMode>('request');
  const [initializingLink, setInitializingLink] = useState(true);
  const [credentials, setCredentials] = useState<RecoveryCredentials>({
    accessToken: '',
    refreshToken: '',
    tokenHash: '',
    pkceCode: '',
  });

  // Request reset link state
  const [email, setEmail] = useState('');
  const [requestSending, setRequestSending] = useState(false);
  const [requestResult, setRequestResult] = useState<{
    recoveryReference: string;
    dispatchedTo: string;
    message: string;
    expiresInMinutes: number;
  } | null>(null);

  // Set new password state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [resetEmailConfirmed, setResetEmailConfirmed] = useState('');
  const [revokedSessionsCount, setRevokedSessionsCount] = useState(0);

  // Shared error state
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Optional Turnstile token for request form
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>(() =>
    resolveTurnstileSiteKey()
  );
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileStatus, setTurnstileStatus] = useState<
    'idle' | 'loading' | 'ready' | 'verified' | 'error'
  >('idle');
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  const strength = useMemo(
    () => evaluatePasswordStrengthChecklist(newPassword, confirmPassword),
    [newPassword, confirmPassword]
  );

  // Hydrate Turnstile site key from runtime config
  useEffect(() => {
    let active = true;
    fetch('/api/auth', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (
          !TURNSTILE_TEMPORARILY_DISABLED &&
          typeof data?.turnstileSiteKey === 'string' &&
          data.turnstileSiteKey.trim().length >= 10
        ) {
          setTurnstileSiteKey(data.turnstileSiteKey.trim());
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  // Parse Supabase recovery callback parameters on mount and scrub tokens from URL bar
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;

    const initRecoveryState = async () => {
      const search = window.location.search || '';
      const hash = window.location.hash || '';
      const searchParams = new URLSearchParams(search.replace(/^\?/, ''));
      const prefilledEmail = (searchParams.get('email') || '').trim();
      if (prefilledEmail) {
        setEmail(prefilledEmail);
      }

      const parsed = parsePasswordRecoveryUrlParams(search, hash);

      if (parsed.mode === 'error') {
        if (!active) return;
        setErrorMessage(
          parsed.errorDescription ||
            'This password reset link is invalid or has expired. Please request a fresh recovery email below.'
        );
        setMode('request');
        setInitializingLink(false);
        try {
          window.history.replaceState(null, '', '/reset-password');
        } catch {
          // ignore
        }
        return;
      }

      if (parsed.hasRecoveryCredentials) {
        let nextCreds: RecoveryCredentials = {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          tokenHash: parsed.tokenHash,
          pkceCode: parsed.pkceCode,
        };

        // If PKCE code was returned by Supabase, attempt browser session exchange first
        if (parsed.mode === 'pkce_code' && parsed.pkceCode) {
          try {
            const supabaseBrowser = getSupabaseBrowserClient();
            if (supabaseBrowser) {
              const { data } = await supabaseBrowser.auth.exchangeCodeForSession(
                parsed.pkceCode
              );
              if (data?.session?.access_token) {
                nextCreds = {
                  accessToken: data.session.access_token,
                  refreshToken: data.session.refresh_token || '',
                  tokenHash: '',
                  pkceCode: '',
                };
              }
            }
          } catch {
            // Fall back to server-side PKCE verification
          }
        }

        if (!active) return;
        setCredentials(nextCreds);
        setMode('set_password');
        setInitializingLink(false);

        // Immediately scrub sensitive tokens from browser URL bar & history
        try {
          window.history.replaceState(null, '', '/reset-password');
        } catch {
          // ignore
        }
        return;
      }

      // Check if Supabase browser client already established a PASSWORD_RECOVERY session
      try {
        const supabaseBrowser = getSupabaseBrowserClient();
        if (supabaseBrowser) {
          const {
            data: { subscription },
          } = supabaseBrowser.auth.onAuthStateChange((event, session) => {
            if (
              active &&
              event === 'PASSWORD_RECOVERY' &&
              session?.access_token
            ) {
              setCredentials({
                accessToken: session.access_token,
                refreshToken: session.refresh_token || '',
                tokenHash: '',
                pkceCode: '',
              });
              setMode('set_password');
            }
          });
          setTimeout(() => {
            subscription.unsubscribe();
          }, 4000);
        }
      } catch {
        // Non-fatal
      }

      if (active) {
        setInitializingLink(false);
      }
    };

    const handleHashChange = () => {
      void initRecoveryState();
    };

    window.addEventListener('hashchange', handleHashChange);
    void initRecoveryState();

    return () => {
      active = false;
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  // Render Cloudflare Turnstile on request mode when site key is configured
  useEffect(() => {
    if (
      mode !== 'request' ||
      requestResult ||
      !turnstileSiteKey ||
      typeof window === 'undefined'
    ) {
      return;
    }

    let cancelled = false;
    setTurnstileStatus('loading');

    const renderWidget = () => {
      if (cancelled || !turnstileContainerRef.current || !window.turnstile) {
        return;
      }
      if (turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore
        }
        turnstileWidgetIdRef.current = null;
      }
      try {
        const widgetId = window.turnstile.render(
          turnstileContainerRef.current,
          {
            sitekey: turnstileSiteKey,
            theme: 'light',
            size: 'flexible',
            callback: (token: string) => {
              if (!cancelled) {
                setTurnstileToken(token);
                setTurnstileStatus('verified');
              }
            },
            'expired-callback': () => {
              if (!cancelled) {
                setTurnstileToken('');
                setTurnstileStatus('ready');
              }
            },
            'error-callback': () => {
              if (!cancelled) {
                setTurnstileToken('');
                setTurnstileStatus('error');
              }
            },
          }
        );
        turnstileWidgetIdRef.current = widgetId;
        setTurnstileStatus('ready');
      } catch {
        setTurnstileStatus('error');
      }
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[data-crosx-turnstile="1"]'
      );
      if (existingScript) {
        existingScript.addEventListener('load', renderWidget, { once: true });
      } else {
        const script = document.createElement('script');
        script.src =
          'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.crosxTurnstile = '1';
        script.onload = renderWidget;
        script.onerror = () => {
          if (!cancelled) setTurnstileStatus('error');
        };
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (turnstileWidgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [mode, requestResult, turnstileSiteKey]);

  const handleRequestResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage(
        'Please enter a valid administrator email address (e.g. admin@as.crosx.in).'
      );
      return;
    }

    setRequestSending(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'forgot_password',
          email: cleanEmail,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setErrorMessage(
          data?.error || 'Could not dispatch password reset email.'
        );
        if (turnstileWidgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.reset(turnstileWidgetIdRef.current);
          } catch {
            // ignore
          }
          setTurnstileToken('');
        }
        return;
      }

      setRequestResult({
        recoveryReference: data.recoveryReference,
        dispatchedTo: data.dispatchedTo,
        message: data.message,
        expiresInMinutes: data.expiresInMinutes || 60,
      });
      toast.success(`Password reset link sent (${data.recoveryReference})`);
    } catch {
      setErrorMessage(
        'Network error communicating with authentication server.'
      );
    } finally {
      setRequestSending(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!strength.valid) {
      setErrorMessage(strength.errors[0] || 'Please choose a stronger password.');
      return;
    }

    if (!strength.passwordsMatch) {
      setErrorMessage('New password and confirmation password do not match.');
      return;
    }

    setUpdatingPassword(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'reset_password',
          accessToken: credentials.accessToken || undefined,
          refreshToken: credentials.refreshToken || undefined,
          tokenHash: credentials.tokenHash || undefined,
          pkceCode: credentials.pkceCode || undefined,
          newPassword,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setErrorMessage(
          data?.error || 'Failed to update password. Please request a fresh link.'
        );
        if (data?.expiredLink) {
          setCredentials({
            accessToken: '',
            refreshToken: '',
            tokenHash: '',
            pkceCode: '',
          });
          setMode('request');
        }
        return;
      }

      // Sign out any temporary browser recovery session cleanly
      try {
        const supabaseBrowser = getSupabaseBrowserClient();
        if (supabaseBrowser) {
          await supabaseBrowser.auth.signOut();
        }
      } catch {
        // Non-fatal
      }

      setResetEmailConfirmed(data.email || '');
      setRevokedSessionsCount(Number(data.revokedSessions || 0));
      setNewPassword('');
      setConfirmPassword('');
      setMode('success');
      toast.success('Password updated successfully!');
    } catch {
      setErrorMessage(
        'Network error communicating with authentication server.'
      );
    } finally {
      setUpdatingPassword(false);
    }
  };

  const strengthBarColors = [
    'bg-neutral-200',
    'bg-rose-500',
    'bg-amber-500',
    'bg-amber-400',
    'bg-emerald-500',
    'bg-emerald-600',
  ];

  return (
    <div className="relative min-h-screen w-full bg-[#F5F1EC] text-[#111111] flex flex-col justify-between selection:bg-[#E03609] selection:text-white overflow-hidden">
      {/* Top Crimson -> Vermilion -> Warm Peach Hero Backdrop */}
      <div className="crosx-hero-shell w-full pb-20 sm:pb-24">
        <header className="mx-auto max-w-[1380px] px-4 sm:px-8 h-20 flex items-center justify-between">
          <CrosXLogo onDarkHero />

          <div className="flex items-center gap-2">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-black/20 backdrop-blur-md px-3.5 py-1.5 font-mono text-[11px] font-medium text-white/90">
              <Globe className="h-3 w-3 text-[#FDBA74]" />
              crosmo.crosx.in
            </span>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/14 hover:bg-white/22 backdrop-blur-md px-4 py-2 text-xs font-medium text-white transition-all"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </header>

        <div className="mx-auto max-w-[1380px] px-4 sm:px-8 pt-4 sm:pt-6 text-center">
          <p className="text-xs sm:text-sm text-white/85 font-medium">
            CrosX Credential Recovery · crosmo.crosx.in
          </p>
          <h1 className="mt-1.5 text-3xl sm:text-5xl font-semibold tracking-tight text-white">
            {mode === 'set_password'
              ? 'Set New Admin Password'
              : mode === 'success'
                ? 'Password Reset Complete'
                : 'Reset Your Password'}
          </h1>
        </div>
      </div>

      {/* Overlapping Crisp White Bento Card */}
      <main className="relative z-30 flex-1 flex items-start justify-center px-4 -mt-12 sm:-mt-16 pb-12">
        <motion.div
          initial={prefersReducedMotion ? false : 'hidden'}
          animate="visible"
          variants={cardStaggerVariants}
          className="crosx-bento-card relative overflow-hidden w-full max-w-md rounded-[28px] border border-black/[0.04] bg-white p-7 sm:p-9"
        >
          {/* Card Header */}
          <motion.div
            variants={itemVariants}
            className="mb-6 flex items-start justify-between gap-3"
          >
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D92D10] mb-1.5">
                <KeyRound className="h-4 w-4" />
                <span>
                  {mode === 'set_password'
                    ? 'Verified Recovery Link · Step 2 of 2'
                    : mode === 'success'
                      ? 'CrosX Account Synced'
                      : 'CrosX Account Recovery · Step 1 of 2'}
                </span>
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-[#111111]">
                {mode === 'set_password'
                  ? 'Create a New Password'
                  : mode === 'success'
                    ? 'You’re Ready to Sign In'
                    : 'Forgot Administrator Password?'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-neutral-500">
                {mode === 'set_password'
                  ? 'Choose a strong enterprise password. All prior sessions will be revoked automatically upon update.'
                  : mode === 'success'
                    ? 'Your administrator credentials have been updated across CrosX.'
                    : 'Enter your registered administrator email to receive a verified one-time password recovery link.'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white font-semibold text-xs shadow-sm">
              CX
            </div>
          </motion.div>

          {/* Error Banner */}
          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              role="alert"
              data-testid="reset-password-error"
              className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex items-start gap-2.5"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <div className="space-y-0.5">
                <div className="font-semibold">Action Required</div>
                <div className="text-[11px] leading-relaxed">{errorMessage}</div>
              </div>
            </motion.div>
          )}

          {/* Loading state while checking callback link */}
          {initializingLink ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-xs text-neutral-500">
              <RefreshCw className="h-5 w-5 animate-spin text-[#D92D10]" />
              <span>Checking recovery link...</span>
            </div>
          ) : mode === 'request' ? (
            /* MODE 1: REQUEST RECOVERY LINK */
            requestResult ? (
              <motion.div
                variants={itemVariants}
                data-testid="reset-request-success"
                className="space-y-4"
              >
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 space-y-2.5 text-xs text-emerald-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>Recovery Link Dispatched</span>
                    </span>
                    <span className="font-mono text-[10px] rounded-full bg-white px-2.5 py-0.5 text-emerald-700 border border-emerald-200">
                      {requestResult.recoveryReference}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-emerald-800">
                    {requestResult.message}
                  </p>
                  <div className="rounded-xl bg-white/80 border border-emerald-200/70 px-3 py-2 text-[11px] text-emerald-900">
                    <span className="font-semibold">Inbox check:</span> Open the
                    recovery email sent to{' '}
                    <span className="font-mono font-medium">
                      {requestResult.dispatchedTo}
                    </span>{' '}
                    (valid for {requestResult.expiresInMinutes} minutes). Also
                    check Spam/Promotions if it takes over 60 seconds.
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 pt-1">
                  <Link
                    href="/login"
                    className="inline-flex w-full h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-6px_rgba(217,45,16,0.48)] hover:brightness-105 transition-all"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Return to Sign In</span>
                  </Link>
                  <MotionActionButton
                    type="button"
                    motionPreset="default"
                    onClick={() => {
                      setRequestResult(null);
                      setErrorMessage(null);
                    }}
                    className="inline-flex w-full h-10 items-center justify-center gap-1.5 rounded-full border border-[#E6E0D6] bg-[#FAF8F5] px-4 text-xs font-medium text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Send to a Different Email</span>
                  </MotionActionButton>
                </div>
              </motion.div>
            ) : (
              <form
                onSubmit={handleRequestResetLink}
                className="space-y-4"
                noValidate
              >
                <motion.div variants={itemVariants} className="space-y-1.5">
                  <label
                    htmlFor="reset-email"
                    className="block text-xs font-medium text-[#27272A]"
                  >
                    Administrator Email Address
                  </label>
                  <div className="relative overflow-hidden rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] focus-within:border-[#E03609] focus-within:bg-white focus-within:shadow-[0_0_0_3.5px_rgba(224,54,9,0.13)] transition-all">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                    <input
                      id="reset-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="admin@as.crosx.in"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="flex h-11 w-full bg-transparent pl-10 pr-3.5 py-2 font-mono text-xs text-[#111111] placeholder:text-neutral-400 focus:outline-none"
                    />
                  </div>
                </motion.div>

                {turnstileSiteKey && (
                  <motion.div
                    variants={itemVariants}
                    className="rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#27272A]">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#D92D10]" />
                        <span>Security Verification</span>
                      </span>
                      <span
                        className={`font-mono text-[10px] font-medium ${
                          turnstileStatus === 'verified'
                            ? 'text-emerald-600'
                            : turnstileStatus === 'error'
                              ? 'text-amber-600'
                              : 'text-neutral-500'
                        }`}
                      >
                        {turnstileStatus === 'verified'
                          ? 'Verified'
                          : turnstileStatus === 'error'
                            ? 'Optional in Preview'
                            : 'Verifying...'}
                      </span>
                    </div>
                    <div
                      ref={turnstileContainerRef}
                      className="min-h-[65px] flex items-center justify-center"
                    />
                  </motion.div>
                )}

                <motion.div variants={itemVariants} className="pt-1 space-y-2.5">
                  <MotionActionButton
                    type="submit"
                    motionPreset="default"
                    disabled={requestSending}
                    data-testid="send-reset-link-btn"
                    className="inline-flex w-full h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-6px_rgba(217,45,16,0.48)] hover:brightness-105 transition-[filter,box-shadow,opacity] disabled:opacity-50 cursor-pointer"
                  >
                    {requestSending ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        <span>Dispatching Recovery Email...</span>
                      </>
                    ) : (
                      <>
                        <span>Send Password Reset Link</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </MotionActionButton>

                  <div className="text-center pt-1">
                    <Link
                      href="/login"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-[#D92D10] transition-colors"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Remembered your password? Back to Sign In</span>
                    </Link>
                  </div>
                </motion.div>
              </form>
            )
          ) : mode === 'set_password' ? (
            /* MODE 2: SET NEW PASSWORD AFTER CLICKING RECOVERY EMAIL LINK */
            <form
              onSubmit={handleCompletePasswordReset}
              className="space-y-4"
              data-testid="set-new-password-form"
              noValidate
            >
              {/* New Password */}
              <motion.div variants={itemVariants} className="space-y-1.5">
                <label
                  htmlFor="new-password"
                  className="block text-xs font-medium text-[#27272A]"
                >
                  New Administrator Password
                </label>
                <div className="relative overflow-hidden rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] focus-within:border-[#E03609] focus-within:bg-white focus-within:shadow-[0_0_0_3.5px_rgba(224,54,9,0.13)] transition-all">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                  <input
                    id="new-password"
                    name="newPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    placeholder="Minimum 10 chars (Aa1!)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="flex h-11 w-full bg-transparent pl-10 pr-10 py-2 font-mono text-xs text-[#111111] placeholder:text-neutral-400 focus:outline-none"
                  />
                  <MotionActionButton
                    type="button"
                    motionPreset="icon"
                    aria-label={
                      showNewPassword ? 'Hide new password' : 'Show new password'
                    }
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-[#111111] cursor-pointer transition-colors"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </MotionActionButton>
                </div>
              </motion.div>

              {/* Live Enterprise Password Strength Checklist */}
              <motion.div
                variants={itemVariants}
                className="rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#27272A]">
                    Password Strength Policy
                  </span>
                  <span
                    data-testid="password-strength-label"
                    className={`font-mono text-[10px] font-semibold ${
                      strength.valid
                        ? 'text-emerald-600'
                        : strength.passedCount >= 3
                          ? 'text-amber-600'
                          : 'text-neutral-500'
                    }`}
                  >
                    {strength.label} ({strength.passedCount}/5)
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((segment) => (
                    <div
                      key={segment}
                      className={`h-1.5 rounded-full transition-colors ${
                        segment <= strength.passedCount
                          ? strengthBarColors[strength.passedCount]
                          : 'bg-neutral-200'
                      }`}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                  {[
                    { ok: strength.minLength, label: '10+ characters' },
                    { ok: strength.hasUppercase, label: 'Uppercase (A-Z)' },
                    { ok: strength.hasLowercase, label: 'Lowercase (a-z)' },
                    { ok: strength.hasDigit, label: 'Number (0-9)' },
                    { ok: strength.hasSpecial, label: 'Special (!@#$)' },
                  ].map((rule) => (
                    <div
                      key={rule.label}
                      className={`inline-flex items-center gap-1.5 ${
                        rule.ok ? 'text-emerald-700 font-medium' : 'text-neutral-500'
                      }`}
                    >
                      <span
                        className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-full ${
                          rule.ok
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-neutral-200 text-neutral-400'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" />
                      </span>
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Confirm New Password */}
              <motion.div variants={itemVariants} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="confirm-password"
                    className="block text-xs font-medium text-[#27272A]"
                  >
                    Confirm New Password
                  </label>
                  {confirmPassword.length > 0 && (
                    <span
                      className={`font-mono text-[10px] font-semibold ${
                        strength.passwordsMatch
                          ? 'text-emerald-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {strength.passwordsMatch ? 'Passwords match' : 'Mismatch'}
                    </span>
                  )}
                </div>
                <div className="relative overflow-hidden rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] focus-within:border-[#E03609] focus-within:bg-white focus-within:shadow-[0_0_0_3.5px_rgba(224,54,9,0.13)] transition-all">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                  <input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    placeholder="Re-enter your new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="flex h-11 w-full bg-transparent pl-10 pr-10 py-2 font-mono text-xs text-[#111111] placeholder:text-neutral-400 focus:outline-none"
                  />
                  <MotionActionButton
                    type="button"
                    motionPreset="icon"
                    aria-label={
                      showConfirmPassword
                        ? 'Hide confirmation password'
                        : 'Show confirmation password'
                    }
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-[#111111] cursor-pointer transition-colors"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </MotionActionButton>
                </div>
              </motion.div>

              <motion.div variants={itemVariants} className="pt-1 space-y-2.5">
                <MotionActionButton
                  type="submit"
                  motionPreset="default"
                  disabled={updatingPassword}
                  data-testid="confirm-reset-password-btn"
                  className="inline-flex w-full h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-6px_rgba(217,45,16,0.48)] hover:brightness-105 transition-[filter,box-shadow,opacity] disabled:opacity-50 cursor-pointer"
                >
                  {updatingPassword ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Updating Password...</span>
                    </>
                  ) : (
                    <>
                      <span>Update Password &amp; Sign In</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  )}
                </MotionActionButton>
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  onClick={() => {
                    setCredentials({
                      accessToken: '',
                      refreshToken: '',
                      tokenHash: '',
                      pkceCode: '',
                    });
                    setErrorMessage(null);
                    setMode('request');
                  }}
                  className="w-full text-center text-[11px] font-medium text-neutral-500 hover:text-[#D92D10] transition-colors cursor-pointer"
                >
                  Need a fresh link? Request another recovery email
                </MotionActionButton>
              </motion.div>
            </form>
          ) : (
            /* MODE 3: PASSWORD RESET COMPLETE */
            <motion.div
              variants={itemVariants}
              data-testid="reset-password-complete"
              className="space-y-4"
            >
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Password Updated Successfully</span>
                </div>
                <p className="text-[11px] leading-relaxed text-emerald-800">
                  {resetEmailConfirmed ? (
                    <>
                      Account{' '}
                      <span className="font-mono font-semibold">
                        {resetEmailConfirmed}
                      </span>{' '}
                      now uses your new enterprise password.
                    </>
                  ) : (
                    'Your administrator account now uses your new enterprise password.'
                  )}{' '}
                  {revokedSessionsCount > 0
                    ? `${revokedSessionsCount} prior active session(s) were automatically revoked for security.`
                    : 'All prior sessions were cleared for your security.'}
                </p>
              </div>

              <Link
                href="/login"
                className="inline-flex w-full h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-6px_rgba(217,45,16,0.48)] hover:brightness-105 transition-all"
              >
                <span>Sign In with New Password</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </motion.div>
          )}
        </motion.div>
      </main>

      {/* Clean Warm Footer */}
      <footer className="w-full border-t border-black/[0.05] bg-white px-4 sm:px-8 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-neutral-500">
        <div>CrosX Campaign Platform · crosmo.crosx.in</div>
        <div className="flex items-center gap-4">
          <Link
            href="/login"
            className="text-neutral-600 hover:text-[#D92D10] transition-colors"
          >
            Admin Sign In
          </Link>
        </div>
      </footer>
    </div>
  );
}
