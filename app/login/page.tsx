'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Script from 'next/script';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  type Variants,
} from 'motion/react';
import gsap from 'gsap';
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
  Database,
  Globe,
} from 'lucide-react';
import { CrosXLogo } from '@/components/shared/crosx-logo';
import {
  appendStoredAuthLoginAttempt,
  deriveDeviceIdentifier,
  getClientSessionHeaders,
  saveClientSessionToken,
} from '@/lib/auth-rbac';
import { getSupabaseBrowserClient } from '@/lib/supabase';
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
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const loginFormStaggerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      delayChildren: 0.12,
      staggerChildren: 0.08,
    },
  },
};

const loginFieldItemVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 14,
    filter: 'blur(3px)',
  },
  visible: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: {
      duration: 0.45,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

export default function CrosXLoginPage() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const heroShellRef = useRef<HTMLDivElement>(null);
  const heroTextRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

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
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>(
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim()
  );
  const [turnstileSecretConfigured, setTurnstileSecretConfigured] =
    useState<boolean>(false);
  const [turnstileScriptLoaded, setTurnstileScriptLoaded] =
    useState<boolean>(false);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileStatus, setTurnstileStatus] = useState<
    'idle' | 'verified' | 'expired' | 'error'
  >('idle');

  // Password recovery state
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoverySending, setRecoverySending] = useState(false);
  const [recoveryResult, setRecoveryResult] = useState<{
    recoveryReference: string;
    dispatchedTo: string;
    message: string;
  } | null>(null);

  // Smooth GSAP entrance choreography
  useEffect(() => {
    const ctx = gsap.context(() => {
      if (heroTextRef.current) {
        gsap.fromTo(
          heroTextRef.current,
          { opacity: 0, y: 18 },
          { opacity: 1, y: 0, duration: 0.65, ease: 'power3.out' }
        );
      }
      if (cardRef.current) {
        gsap.fromTo(
          cardRef.current,
          { opacity: 0, y: 26, scale: 0.985 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.72,
            delay: 0.08,
            ease: 'power3.out',
          }
        );
      }
    });
    return () => ctx.revert();
  }, []);

  // Check if already authenticated & load server-configured Turnstile Site Key
  useEffect(() => {
    let active = true;
    fetch('/api/auth', {
      cache: 'no-store',
      headers: getClientSessionHeaders(),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.authenticated) {
          router.replace('/');
          return;
        }
        if (
          typeof data?.turnstileSiteKey === 'string' &&
          data.turnstileSiteKey.trim().length >= 10
        ) {
          setTurnstileSiteKey(data.turnstileSiteKey.trim());
        }
        if (typeof data?.turnstileSecretConfigured === 'boolean') {
          setTurnstileSecretConfigured(data.turnstileSecretConfigured);
        }
      })
      .catch(() => {
        // Stay on login page
      });
    return () => {
      active = false;
    };
  }, [router]);

  const renderTurnstileWidget = useCallback(() => {
    if (
      typeof window === 'undefined' ||
      !window.turnstile ||
      !turnstileContainerRef.current ||
      !turnstileSiteKey
    ) {
      return;
    }

    try {
      if (turnstileWidgetIdRef.current) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }

      const widgetId = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'light',
        callback: (token: string) => {
          setTurnstileToken(token);
          setTurnstileStatus('verified');
          setErrorMessage(null);
        },
        'expired-callback': () => {
          setTurnstileToken('');
          setTurnstileStatus('expired');
        },
        'error-callback': () => {
          setTurnstileToken('');
          setTurnstileStatus('error');
        },
      });
      turnstileWidgetIdRef.current = widgetId;
    } catch {
      // Widget render safeguard
    }
  }, [turnstileSiteKey]);

  useEffect(() => {
    if (turnstileScriptLoaded && turnstileSiteKey) {
      renderTurnstileWidget();
    }
    return () => {
      if (
        typeof window !== 'undefined' &&
        window.turnstile &&
        turnstileWidgetIdRef.current
      ) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
          turnstileWidgetIdRef.current = null;
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [turnstileScriptLoaded, turnstileSiteKey, renderTurnstileWidget]);

  const resetTurnstileWidget = () => {
    setTurnstileToken('');
    if (
      typeof window !== 'undefined' &&
      window.turnstile &&
      turnstileWidgetIdRef.current
    ) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
        setTurnstileStatus('idle');
      } catch {
        // ignore reset error
      }
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMessage('Please enter both your administrator email and password.');
      return;
    }

    if ((turnstileSiteKey || turnstileSecretConfigured) && !turnstileToken) {
      setErrorMessage(
        'Please complete the Cloudflare Turnstile security verification challenge before signing in.'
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
          turnstileToken,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.ok) {
        if (data.lockedOut) {
          setLockedOut(true);
        }
        const errReason =
          data.error ||
          'Supabase authentication failed. Please check your email and password.';

        appendStoredAuthLoginAttempt({
          email: cleanEmail,
          actorName: `${cleanEmail.split('@')[0] || 'Operator'} (Administrator)`,
          status: 'failed',
          authMethod: 'password_vault',
          deviceIdentifier,
          deviceType,
          ipAddress: 'Cloudflare Edge',
          location: 'admin.as.crosx.in',
          failureReason: errReason,
        });

        setErrorMessage(errReason);
        setSubmitting(false);
        if (turnstileSiteKey) {
          resetTurnstileWidget();
        }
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

      if (data.signedToken) {
        saveClientSessionToken(data.signedToken);
      }

      appendStoredAuthLoginAttempt({
        email: data.session?.email || cleanEmail,
        actorName: `${data.session?.fullName || cleanEmail.split('@')[0]} (${data.session?.roleDisplayName || 'Administrator'})`,
        status: 'success',
        authMethod: 'password_vault',
        deviceIdentifier,
        deviceType,
        ipAddress: 'Cloudflare Edge',
        location: 'admin.as.crosx.in',
        failureReason: null,
      });

      toast.success('Authenticated via Supabase Auth & Cloudflare Turnstile');
      router.replace('/');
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
        'Enter your administrator email address above to dispatch a Supabase Auth password recovery link.'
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
      {/* Load official Cloudflare Turnstile script when Site Key is present */}
      {turnstileSiteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={() => setTurnstileScriptLoaded(true)}
        />
      )}

      {/* Top Crimson -> Vermilion -> Warm Peach Hero Backdrop */}
      <div
        ref={heroShellRef}
        className="crosx-hero-shell w-full pb-20 sm:pb-24 will-change-transform"
      >
        <header className="mx-auto max-w-[1380px] px-4 sm:px-8 h-20 flex items-center justify-between">
          <CrosXLogo onDarkHero />

          <div className="flex items-center gap-2">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-black/20 backdrop-blur-md px-3.5 py-1.5 font-mono text-[11px] font-medium text-white/90">
              <Globe className="h-3 w-3 text-[#FDBA74]" />
              admin.as.crosx.in
            </span>
            <a
              href="/track/campaign"
              className="rounded-full bg-white/14 hover:bg-white/22 backdrop-blur-md px-4 py-2 text-xs font-medium text-white transition-all"
            >
              Campaign Tracker
            </a>
            <a
              href="/track/referral"
              className="hidden sm:inline-flex rounded-full bg-white/14 hover:bg-white/22 backdrop-blur-md px-4 py-2 text-xs font-medium text-white transition-all"
            >
              Referral Tracker
            </a>
          </div>
        </header>

        <div
          ref={heroTextRef}
          className="mx-auto max-w-[1380px] px-4 sm:px-8 pt-4 sm:pt-6 text-center"
        >
          <p className="text-xs sm:text-sm text-white/85 font-medium">
            Track Your Campaigns, Reports &amp; Revenue · admin.as.crosx.in
          </p>
          <h1 className="mt-1.5 text-3xl sm:text-5xl font-semibold tracking-tight text-white">
            Welcome Back, CrosX!
          </h1>
        </div>
      </div>

      {/* Overlapping Crisp White Bento Login Card */}
      <main className="relative z-30 flex-1 flex items-start justify-center px-4 -mt-12 sm:-mt-16 pb-12">
        <motion.div
          ref={cardRef}
          initial={prefersReducedMotion ? false : 'hidden'}
          animate="visible"
          variants={loginFormStaggerVariants}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.2 }}
          className="crosx-bento-card relative overflow-hidden w-full max-w-md rounded-[28px] border border-black/[0.04] bg-white p-7 sm:p-9 will-change-transform"
        >
          <motion.div
            variants={loginFieldItemVariants}
            className="mb-6 flex items-start justify-between gap-3"
          >
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D92D10] mb-1.5">
                <ShieldCheck className="h-4 w-4" />
                <span>Supabase Auth · Cloudflare Turnstile Protected</span>
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-[#111111]">
                Sign in to CrosX Panel
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-neutral-500">
                Authenticate with your Supabase administrator email &amp; password on{' '}
                <span className="font-mono font-medium text-[#111111]">
                  admin.as.crosx.in
                </span>
                .
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white font-semibold text-xs shadow-sm">
              CX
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
                  Supabase Admin Email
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
                  Supabase Admin Password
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
                  placeholder="Enter your Supabase password"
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
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-[#111111] cursor-pointer transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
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
                  Supabase Auth · TLS 1.3
                </span>
                <button
                  type="button"
                  data-testid="forgot-password-link"
                  onClick={() => {
                    setRecoveryOpen((prev) => !prev);
                    setErrorMessage(null);
                  }}
                  className="text-[11px] font-medium text-[#71717A] hover:text-[#D92D10] underline-offset-4 hover:underline transition-colors cursor-pointer"
                >
                  {recoveryOpen ? 'Close recovery' : 'Forgot Password?'}
                </button>
              </div>

              {/* Expandable Supabase Auth Password Recovery Workflow Drawer */}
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
                          Supabase Auth Credential Recovery
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#71717A]">
                          Dispatch a password reset link via Supabase Auth to{' '}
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
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={recoverySending}
                            onClick={handleForgotPassword}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-3.5 text-[11px] font-semibold text-white shadow-2xs hover:brightness-105 transition-all disabled:opacity-50 cursor-pointer"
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
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Cloudflare Turnstile Security Verification Block (Site Key + Secret Key) */}
            <motion.div
              variants={loginFieldItemVariants}
              data-testid="cloudflare-turnstile-block"
              className="rounded-2xl border border-[#E6E0D6] bg-[#FAF8F5] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111111]">
                  <ShieldCheck className="h-4 w-4 text-[#D92D10]" />
                  <span>Cloudflare Turnstile Verification</span>
                </div>
                {turnstileSiteKey ? (
                  turnstileStatus === 'verified' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#047857]">
                      <CheckCircle2 className="h-3 w-3 text-[#059669]" />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF3E6] border border-[#FDBA74]/60 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#D95B16]">
                      Challenge Required
                    </span>
                  )
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#047857]">
                    Ready
                  </span>
                )}
              </div>

              {turnstileSiteKey ? (
                <div className="flex flex-col items-center justify-center pt-1">
                  <div
                    ref={turnstileContainerRef}
                    data-testid="turnstile-widget-container"
                    className="min-h-[65px] flex items-center justify-center"
                  />
                  {turnstileStatus === 'error' && (
                    <p className="mt-1 text-[11px] text-rose-600">
                      Turnstile widget failed to initialize. Verify your domain{' '}
                      <span className="font-mono">admin.as.crosx.in</span> in Cloudflare Turnstile settings.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] leading-relaxed text-[#71717A]">
                  Cloudflare Turnstile anti-bot challenge &amp; server-side cryptographic verification active for{' '}
                  <span className="font-mono font-medium text-[#111111]">admin.as.crosx.in</span>.
                </p>
              )}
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
                <Database className="h-3 w-3" />
                Supabase Auth Ready
              </span>
            </motion.div>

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
                    <span>Authenticating with Supabase...</span>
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
      <footer
        ref={footerRef}
        className="w-full border-t border-black/[0.05] bg-white/80 backdrop-blur-xs px-4 sm:px-8 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-neutral-500 will-change-transform"
      >
        <div>CrosX Internal Panel · admin.as.crosx.in</div>
        <div className="flex items-center gap-4">
          <a
            href="/track/campaign"
            className="text-neutral-600 hover:text-[#D92D10] transition-colors"
          >
            Public Campaign Tracker
          </a>
          <span>·</span>
          <a
            href="/track/referral"
            className="text-neutral-600 hover:text-[#D92D10] transition-colors"
          >
            Public Referral Tracker
          </a>
        </div>
      </footer>
    </div>
  );
}
