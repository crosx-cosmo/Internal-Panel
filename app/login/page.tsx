'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  type Variants,
} from 'motion/react';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Globe,
} from 'lucide-react';
import { CrosXLogo } from '@/components/shared/crosx-logo';
import { MotionActionButton } from '@/components/ui/button';
import {
  appendStoredAuthLoginAttempt,
  deriveDeviceIdentifier,
  getClientSessionHeaders,
  parsePasswordRecoveryUrlParams,
  saveClientSessionToken,
} from '@/lib/auth-rbac';
import {
  TURNSTILE_TEMPORARILY_DISABLED,
  getSupabaseBrowserClient,
  resolveTurnstileSiteKey,
} from '@/lib/supabase';
import { toast } from 'sonner';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
          'timeout-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const loginFormStaggerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      delayChildren: 0.04,
      staggerChildren: 0.045,
    },
  },
};

const loginFieldItemVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 8,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.24,
      ease: [0.22, 1, 0.36, 1],
    },
  },
};

export default function CrosXLoginPage() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(
    null
  );
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockedOut, setLockedOut] = useState(false);

  // Cloudflare Turnstile state
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>(() =>
    resolveTurnstileSiteKey()
  );
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileStatus, setTurnstileStatus] = useState<
    'idle' | 'loading' | 'ready' | 'verified' | 'error'
  >('idle');
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  // Password recovery state
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoverySending, setRecoverySending] = useState(false);
  const [recoveryResult, setRecoveryResult] = useState<{
    recoveryReference: string;
    dispatchedTo: string;
    message: string;
  } | null>(null);

  // Forward Supabase recovery callbacks sent to /login directly to /reset-password
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    const parsed = parsePasswordRecoveryUrlParams(search, hash);
    if (parsed.hasRecoveryCredentials || parsed.mode === 'error') {
      window.location.replace(`/reset-password${search}${hash}`);
      return;
    }
  }, []);

  // Check if already authenticated & hydrate runtime Turnstile Site Key
  useEffect(() => {
    let active = true;
    fetch('/api/auth', {
      cache: 'no-store',
      headers: getClientSessionHeaders(),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active || !data) return;
        if (!res.ok && typeof data?.error === 'string' && data.error) {
          setErrorMessage(data.error);
          return;
        }
        if (
          !TURNSTILE_TEMPORARILY_DISABLED &&
          typeof data?.turnstileSiteKey === 'string' &&
          data.turnstileSiteKey.trim().length >= 10
        ) {
          setTurnstileSiteKey(data.turnstileSiteKey.trim());
        }
        if (data?.authenticated) {
          router.replace('/admin');
        }
      })
      .catch(() => {
        // Stay on login page
      });
    return () => {
      active = false;
    };
  }, [router]);

  // Mount Cloudflare Turnstile widget when site key is configured
  useEffect(() => {
    if (!turnstileSiteKey || typeof window === 'undefined') return;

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
          // ignore cleanup error
        }
        turnstileWidgetIdRef.current = null;
      }
      try {
        const widgetId = window.turnstile.render(turnstileContainerRef.current, {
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
          'timeout-callback': () => {
            if (!cancelled) {
              setTurnstileToken('');
              setTurnstileStatus('error');
            }
          },
        });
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
  }, [turnstileSiteKey]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMessage('Please enter both your administrator email and password.');
      return;
    }

    if (turnstileSiteKey && !turnstileToken) {
      setErrorMessage(
        'Please complete the security verification before signing in.'
      );
      return;
    }

    setSubmitting(true);

    const ua =
      typeof navigator !== 'undefined'
        ? navigator.userAgent
        : 'Enterprise Browser';
    const { deviceIdentifier, deviceType } = deriveDeviceIdentifier(
      ua,
      'password_vault'
    );

    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'login',
          email: cleanEmail,
          password,
          rememberMe,
          turnstileToken: turnstileToken || undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.ok) {
        if (data.lockedOut) {
          setLockedOut(true);
        }
        if (turnstileWidgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.reset(turnstileWidgetIdRef.current);
          } catch {
            // ignore
          }
          setTurnstileToken('');
          setTurnstileStatus('ready');
        }
        const errReason =
          data.error ||
          'Authentication failed. Please check your email and password.';

        appendStoredAuthLoginAttempt(
          data?.authAttempt && typeof data.authAttempt === 'object'
            ? data.authAttempt
            : {
                email: cleanEmail,
                actorName: `${cleanEmail.split('@')[0] || 'Operator'} (Administrator)`,
                status: 'failed',
                authMethod: 'password_vault',
                deviceIdentifier,
                deviceType,
                ipAddress: 'CrosX Edge',
                location: 'crosmo.crosx.in',
                failureReason: errReason,
              }
        );

        setErrorMessage(errReason);
        setSubmitting(false);
        return;
      }

      // Sync browser-side Supabase Auth session when configured
      try {
        const supabaseBrowser = getSupabaseBrowserClient();
        if (supabaseBrowser) {
          await supabaseBrowser.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });
        }
      } catch {
        // Server session cookie is authoritative
      }

      // Session is persisted solely in the httpOnly, secure, sameSite=strict cookie

      appendStoredAuthLoginAttempt(
        data?.authAttempt && typeof data.authAttempt === 'object'
          ? data.authAttempt
          : {
              email: data.session?.email || cleanEmail,
              actorName: `${data.session?.fullName || cleanEmail.split('@')[0]} (${data.session?.roleDisplayName || 'Administrator'})`,
              status: 'success',
              authMethod: 'password_vault',
              deviceIdentifier,
              deviceType,
              ipAddress: 'CrosX Edge',
              location: 'crosmo.crosx.in',
              failureReason: null,
            }
      );

      if (typeof data.sessionToken === 'string' && data.sessionToken) {
        saveClientSessionToken(data.sessionToken);
      }

      toast.success('Authenticated successfully');
      router.replace('/admin');
    } catch {
      setErrorMessage(
        'Network error communicating with authentication server.'
      );
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMessage(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage(
        'Enter your administrator email address above to dispatch a password recovery link.'
      );
      return;
    }

    setRecoverySending(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'forgot_password',
          email: cleanEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMessage(
          data.error ||
            'Could not dispatch recovery request. Please verify email.'
        );
      } else {
        setRecoveryResult({
          recoveryReference: data.recoveryReference,
          dispatchedTo: data.dispatchedTo,
          message: data.message,
        });
        toast.success(
          `Recovery token ${data.recoveryReference} dispatched to ${data.dispatchedTo}`
        );
      }
    } catch {
      setErrorMessage('Network error contacting recovery endpoint.');
    } finally {
      setRecoverySending(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#F5F1EC] text-[#111111] flex flex-col justify-between selection:bg-[#E03609] selection:text-white overflow-hidden">

      {/* Top Crimson -> Vermilion -> Warm Peach Hero Backdrop */}
      <div className="crosx-hero-shell w-full pb-20 sm:pb-24">
        <header className="mx-auto max-w-[1380px] px-4 sm:px-8 h-18 sm:h-20 flex items-center justify-between gap-3">
          <CrosXLogo onDarkHero />

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 sm:px-3.5 py-1.5 font-mono text-[11px] font-medium text-white/90">
              <Globe className="h-3 w-3 text-[#FDBA74]" />
              crosmo.crosx.in
            </span>
          </div>
        </header>

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-[1380px] px-4 sm:px-8 pt-4 sm:pt-6 text-center"
        >
          <p className="text-xs sm:text-sm text-white/85 font-medium">
            India&apos;s One Of The Best Trusted Campaign Platforms · crosmo.crosx.in
          </p>
          <h1 className="mt-1.5 text-3xl sm:text-5xl font-semibold tracking-tight text-white">
            Welcome Back, CrosX!
          </h1>
        </motion.div>
      </div>

      {/* Overlapping Crisp White Bento Login Card */}
      <main className="relative z-30 flex-1 flex items-start justify-center px-3.5 sm:px-4 -mt-12 sm:-mt-16 pb-12">
        <motion.div
          initial={prefersReducedMotion ? false : 'hidden'}
          animate="visible"
          variants={loginFormStaggerVariants}
          className="crosx-bento-card relative overflow-hidden w-full max-w-md rounded-[24px] sm:rounded-[28px] border border-black/[0.04] bg-white p-5 sm:p-9"
        >
          <motion.div
            variants={loginFieldItemVariants}
            className="mb-6 flex items-start justify-between gap-3"
          >
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D92D10] mb-1.5">
                <ShieldCheck className="h-4 w-4" />
                <span>CrosX Security · Enterprise Session Protected</span>
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-[#111111]">
                Sign in to CrosX Platform
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-neutral-500">
                Authenticate with your administrator email &amp; password on{' '}
                <span className="font-mono font-medium text-[#111111]">
                  crosmo.crosx.in
                </span>
                .
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/crosx-logo-transparent.png"
                alt="CrosX Campaign Platform"
                className="h-11 w-11 object-contain"
              />
            </div>
          </motion.div>

          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              role="alert"
              className={`mb-5 rounded-2xl border p-3.5 text-xs flex items-start gap-2.5 ${
                lockedOut
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {lockedOut ? 'Security Lockout Active' : 'Authentication Failed'}
                </div>
                <div className="text-[11px] leading-relaxed">
                  {errorMessage}
                </div>
              </div>
            </motion.div>
          )}

          <form onSubmit={handleSignIn} className="space-y-4" noValidate>
            {/* Email Field */}
            <motion.div variants={loginFieldItemVariants} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-email"
                  className={`block text-xs font-medium transition-colors duration-200 ${
                    focusedField === 'email'
                      ? 'text-[#D92D10]'
                      : 'text-[#27272A]'
                  }`}
                >
                  Administrator Email
                </label>
                {focusedField === 'email' && (
                  <motion.span
                    initial={{ opacity: 0, x: 4 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 4 }}
                    className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-[#D92D10]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#E03609] animate-pulse" />
                    Active field
                  </motion.span>
                )}
              </div>
              <div
                data-testid="email-input-shell"
                data-focused={focusedField === 'email' ? 'true' : 'false'}
                className={`relative overflow-hidden rounded-2xl border transition-all duration-300 ${
                  focusedField === 'email'
                    ? 'border-[#E03609] bg-white shadow-[0_0_0_3.5px_rgba(224,54,9,0.13),0_10px_24px_-6px_rgba(217,45,16,0.22)]'
                    : 'border-[#E6E0D6] bg-[#FAF8F5] hover:border-[#D6CEC2]'
                }`}
              >
                <Mail
                  className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 transition-all duration-200 ${
                    focusedField === 'email'
                      ? 'text-[#E03609] scale-105'
                      : 'text-neutral-400'
                  }`}
                />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  placeholder="admin@as.crosx.in"
                  value={email}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() =>
                    setFocusedField((prev) => (prev === 'email' ? null : prev))
                  }
                  onChange={(e) => setEmail(e.target.value)}
                  className="flex h-11 w-full bg-transparent pl-10 pr-3.5 py-2 font-mono text-xs text-[#111111] placeholder:text-neutral-400 focus:outline-none"
                />
                <motion.span
                  data-testid="email-focus-underline"
                  initial={false}
                  animate={{
                    scaleX: focusedField === 'email' ? 1 : 0,
                    opacity: focusedField === 'email' ? 1 : 0,
                  }}
                  transition={{
                    duration: 0.32,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="pointer-events-none absolute inset-x-3 bottom-0 h-[2.5px] origin-center rounded-full bg-gradient-to-r from-[#B9160A] via-[#EA4310] to-[#FB7A24] shadow-[0_0_10px_rgba(234,67,16,0.65)]"
                />
              </div>
            </motion.div>

            {/* Password Field */}
            <motion.div variants={loginFieldItemVariants} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className={`block text-xs font-medium transition-colors duration-200 ${
                    focusedField === 'password'
                      ? 'text-[#D92D10]'
                      : 'text-[#27272A]'
                  }`}
                >
                  Administrator Password
                </label>
                {focusedField === 'password' && (
                  <motion.span
                    initial={{ opacity: 0, x: 4 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 4 }}
                    className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-[#D92D10]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#E03609] animate-pulse" />
                    Active field
                  </motion.span>
                )}
              </div>
              <div
                data-testid="password-input-shell"
                data-focused={focusedField === 'password' ? 'true' : 'false'}
                className={`relative overflow-hidden rounded-2xl border transition-all duration-300 ${
                  focusedField === 'password'
                    ? 'border-[#E03609] bg-white shadow-[0_0_0_3.5px_rgba(224,54,9,0.13),0_10px_24px_-6px_rgba(217,45,16,0.22)]'
                    : 'border-[#E6E0D6] bg-[#FAF8F5] hover:border-[#D6CEC2]'
                }`}
              >
                <Lock
                  className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 transition-all duration-200 ${
                    focusedField === 'password'
                      ? 'text-[#E03609] scale-105'
                      : 'text-neutral-400'
                  }`}
                />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder="Enter your administrator password"
                  value={password}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() =>
                    setFocusedField((prev) =>
                      prev === 'password' ? null : prev
                    )
                  }
                  onChange={(e) => setPassword(e.target.value)}
                  className="flex h-11 w-full bg-transparent pl-10 pr-10 py-2 font-mono text-xs text-[#111111] placeholder:text-neutral-400 focus:outline-none"
                />
                <MotionActionButton
                  type="button"
                  motionPreset="icon"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-[#111111] cursor-pointer transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </MotionActionButton>
                <motion.span
                  data-testid="password-focus-underline"
                  initial={false}
                  animate={{
                    scaleX: focusedField === 'password' ? 1 : 0,
                    opacity: focusedField === 'password' ? 1 : 0,
                  }}
                  transition={{
                    duration: 0.32,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="pointer-events-none absolute inset-x-3 bottom-0 h-[2.5px] origin-center rounded-full bg-gradient-to-r from-[#B9160A] via-[#EA4310] to-[#FB7A24] shadow-[0_0_10px_rgba(234,67,16,0.65)]"
                />
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[11px] text-[#9CA3AF]">
                  CrosX Auth · TLS 1.3
                </span>
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  data-testid="forgot-password-link"
                  onClick={() => {
                    setRecoveryOpen((prev) => !prev);
                    setErrorMessage(null);
                  }}
                  className="text-[11px] font-medium text-[#71717A] hover:text-[#D92D10] underline-offset-4 hover:underline transition-colors cursor-pointer"
                >
                  {recoveryOpen ? 'Close recovery' : 'Forgot Password?'}
                </MotionActionButton>
              </div>

              {/* Expandable Password Recovery Workflow Drawer */}
              <AnimatePresence>
                {recoveryOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, y: -4 }}
                    animate={{ opacity: 1, height: 'auto', y: 0 }}
                    exit={{ opacity: 0, height: 0, y: -4 }}
                    transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                    data-testid="forgot-password-recovery-panel"
                    className="overflow-hidden"
                  >
                    <div className="mt-2 rounded-[20px] border border-[#E6E0D6] bg-[#FAF8F5] p-3.5 space-y-2.5">
                      <div>
                        <div className="text-xs font-semibold text-[#111111]">
                          CrosX Credential Recovery
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#71717A]">
                          Dispatch a password reset link to{' '}
                          <span className="font-mono font-medium text-[#111111]">
                            {email.trim() || 'your administrator email'}
                          </span>
                          .
                        </p>
                      </div>

                      {recoveryResult ? (
                        <div className="rounded-2xl border border-[#A7F3D0]/80 bg-[#ECFDF5] p-3 text-[11px] text-[#065F46] space-y-1.5">
                          <div className="flex items-center justify-between font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
                              <span>Recovery Dispatched</span>
                            </span>
                            <span className="font-mono text-[10px] rounded-full bg-white px-2 py-0.5 text-[#059669] border border-[#A7F3D0]">
                              {recoveryResult.recoveryReference}
                            </span>
                          </div>
                          <p className="leading-relaxed text-[#047857]">
                            {recoveryResult.message}
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <MotionActionButton
                            type="button"
                            motionPreset="default"
                            disabled={recoverySending}
                            onClick={handleForgotPassword}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-3.5 text-[11px] font-semibold text-white shadow-2xs hover:brightness-105 transition-[filter,opacity] disabled:opacity-50 cursor-pointer"
                          >
                            {recoverySending ? (
                              <>
                                <RefreshCw className="h-3 w-3 animate-spin" />
                                <span>Dispatching...</span>
                              </>
                            ) : (
                              <>
                                <span>Send Recovery Link</span>
                                <ArrowRight className="h-3 w-3" />
                              </>
                            )}
                          </MotionActionButton>
                          <Link
                            href={
                              email.trim()
                                ? `/reset-password?email=${encodeURIComponent(email.trim())}`
                                : '/reset-password'
                            }
                            data-testid="open-reset-password-page-link"
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E6E0D6] bg-white px-3 text-[11px] font-medium text-[#27272A] hover:border-[#D92D10] hover:text-[#D92D10] transition-colors"
                          >
                            <span>Reset Page</span>
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Remember Session & Database Status */}
            <motion.div
              variants={loginFieldItemVariants}
              className="flex items-center justify-between pt-1"
            >
              <label
                htmlFor="login-remember"
                className="inline-flex items-center gap-2 text-xs text-neutral-600 cursor-pointer select-none"
              >
                <input
                  id="login-remember"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-neutral-300 bg-white text-[#E03609] focus:ring-[#E03609]"
                />
                <span>Remember session (7 days)</span>
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981]">
                <ShieldCheck className="h-3 w-3" />
                CrosX Auth Ready
              </span>
            </motion.div>

            {/* Security Anti-Bot Verification */}
            {turnstileSiteKey && (
              <motion.div
                variants={loginFieldItemVariants}
                className="rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] p-3 space-y-2"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#27272A]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#D92D10]" />
                    <span>Security Verification</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[10px] font-medium ${
                        turnstileStatus === 'verified'
                          ? 'text-emerald-600'
                          : turnstileStatus === 'error'
                            ? 'text-rose-600'
                            : 'text-neutral-500'
                      }`}
                    >
                      {turnstileStatus === 'verified'
                        ? 'Verified'
                        : turnstileStatus === 'error'
                          ? 'Retry Required'
                          : 'Verifying...'}
                    </span>
                    {turnstileStatus === 'error' && (
                      <button
                        type="button"
                        onClick={() => {
                          setTurnstileToken('');
                          setTurnstileStatus('ready');
                          try {
                            if (turnstileWidgetIdRef.current && window.turnstile) {
                              window.turnstile.reset(turnstileWidgetIdRef.current);
                            }
                          } catch {
                            // ignore reset error
                          }
                        }}
                        className="text-[10px] font-semibold text-[#D92D10] hover:underline cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
                <div
                  ref={turnstileContainerRef}
                  data-testid="turnstile-widget-container"
                  className="min-h-[65px] flex items-center justify-center"
                />
              </motion.div>
            )}

            {/* Primary Submit Button */}
            <motion.div variants={loginFieldItemVariants} className="pt-1">
              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={submitting}
                className="inline-flex w-full h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-6px_rgba(217,45,16,0.48)] hover:brightness-105 transition-all disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Dashboard</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </motion.button>
            </motion.div>
          </form>
        </motion.div>
      </main>

      {/* Clean Warm Footer */}
      <footer className="w-full border-t border-black/[0.05] bg-white px-4 sm:px-8 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-neutral-500">
        <div>CrosX Campaign Platform · crosmo.crosx.in</div>
        <div className="text-neutral-500">
          Authorized Personnel Only
        </div>
      </footer>
    </div>
  );
}
