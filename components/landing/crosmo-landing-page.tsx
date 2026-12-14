'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Lock,
  Menu,
  X,
} from 'lucide-react';
import growth3dImg from '@/public/assets/landing/crosmo-growth-3d.jpg';
import agencyHeroImg from '@/public/assets/landing/crosmo-agency-hero.jpg';
import campaignCraftImg from '@/public/assets/landing/crosmo-campaign-craft.jpg';
import { cn } from '@/lib/utils';

type VerticalKey = 'bfsi' | 'apps' | 'd2c';
type AudienceMode = 'partners' | 'brands';

const VERTICAL_SHOWCASE: Record<
  VerticalKey,
  {
    label: string;
    monthlyAcquisitions: string;
    partnerPayouts: string;
    approvalRate: string;
    avgCpa: string;
    channels: Array<{ name: string; sharePct: number; highlight?: boolean }>;
    ringPct: number;
  }
> = {
  bfsi: {
    label: 'BFSI & Fintech',
    monthlyAcquisitions: '42,850',
    partnerPayouts: '₹1.84 Cr',
    approvalRate: '95.4%',
    avgCpa: '₹430',
    channels: [
      { name: 'Affiliate Publishers', sharePct: 92, highlight: true },
      { name: 'Paid Social & Search', sharePct: 78 },
      { name: 'Creator Communities', sharePct: 68, highlight: true },
      { name: 'Comparison Portals', sharePct: 61 },
      { name: 'In-App Discovery', sharePct: 54 },
    ],
    ringPct: 88,
  },
  apps: {
    label: 'Consumer Apps',
    monthlyAcquisitions: '1,18,400',
    partnerPayouts: '₹96.2 L',
    approvalRate: '93.8%',
    avgCpa: '₹82',
    channels: [
      { name: 'Performance Affiliates', sharePct: 89, highlight: true },
      { name: 'YouTube & Reels', sharePct: 84, highlight: true },
      { name: 'Telegram & WhatsApp', sharePct: 76 },
      { name: 'Native & OEM Ads', sharePct: 64 },
      { name: 'Referral Loops', sharePct: 58 },
    ],
    ringPct: 82,
  },
  d2c: {
    label: 'E-Commerce & D2C',
    monthlyAcquisitions: '64,120',
    partnerPayouts: '₹1.22 Cr',
    approvalRate: '96.2%',
    avgCpa: '₹190',
    channels: [
      { name: 'Content & Deal Sites', sharePct: 94, highlight: true },
      { name: 'Cashback Partners', sharePct: 82 },
      { name: 'Meta Performance Ads', sharePct: 79, highlight: true },
      { name: 'Influencer Affiliates', sharePct: 71 },
      { name: 'Retargeting Feeds', sharePct: 52 },
    ],
    ringPct: 91,
  },
};

const AUDIENCE_CONTENT: Record<
  AudienceMode,
  {
    headline: string;
    lead: string;
    steps: Array<{ num: string; title: string; detail: string }>;
  }
> = {
  partners: {
    headline: 'Built for affiliate publishers, media buyers, and creator networks across India.',
    lead: 'Plug directly into high-converting Indian brand campaigns with real-time conversion tracking, zero middlemen cuts, and dependable payouts.',
    steps: [
      {
        num: '01',
        title: 'Direct Exclusive Campaigns',
        detail:
          'Access top-paying BFSI, fintech, consumer app, and D2C offers curated directly with brand growth teams — never recycled broker links.',
      },
      {
        num: '02',
        title: 'Live Tracking & Instant Postbacks',
        detail:
          'Monitor every click, submission, and approved conversion in real time with clean PartnerX links, S2S postbacks, and signed webhooks.',
      },
      {
        num: '03',
        title: 'Fast, Transparent Settlements',
        detail:
          'Reconcile every rupee with 1:1 event clarity and receive scheduled UPI, IMPS, or corporate bank payouts on time, every cycle.',
      },
    ],
  },
  brands: {
    headline: 'Full-funnel customer acquisition for ambitious Indian & global brands.',
    lead: 'Crosmo × CrosX combines vetted affiliate distribution with precision performance media buying so you pay only for verified customer outcomes.',
    steps: [
      {
        num: '01',
        title: 'Vetted High-Intent Traffic Only',
        detail:
          'Scale across 500+ pre-screened Indian publishers, finance creators, and paid media teams matched strictly to your target audience.',
      },
      {
        num: '02',
        title: 'Clean Fraud-Screened Attribution',
        detail:
          'Server-to-server validation, IP allowlisting, and 1:1 deduplication ensure every billed conversion matches your internal CRM records.',
      },
      {
        num: '03',
        title: 'Dedicated Growth Strategists',
        detail:
          'Launch faster with hands-on campaign optimization, creative consultation, and agile daily cap scaling backed by our Mumbai & pan-India team.',
      },
    ],
  },
};

export function CrosmoLandingPage() {
  const prefersReducedMotion = useReducedMotion();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [vertical, setVertical] = useState<VerticalKey>('bfsi');
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('partners');

  const activeVertical = useMemo(() => VERTICAL_SHOWCASE[vertical], [vertical]);
  const activeAudience = AUDIENCE_CONTENT[audienceMode];

  const gaugeRadius = 46;
  const gaugeCircumference = Math.PI * gaugeRadius;
  const gaugeOffset =
    gaugeCircumference * (1 - activeVertical.ringPct / 100);

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#111111] selection:bg-[#E03609] selection:text-white">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 bg-white/92 backdrop-blur-md border-b border-black/[0.06]">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-8 px-5 sm:px-8">
          {/* Zone 1: Single clean wordmark */}
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E03609] rounded-lg"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/crosx-logo-transparent.png"
              alt="Crosmo × CrosX"
              className="h-8 w-8 object-contain"
              referrerPolicy="no-referrer"
            />
            <span className="font-display text-[18px] font-bold tracking-tight text-[#111111] whitespace-nowrap shrink-0">
              Crosmo × CrosX
            </span>
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-8 text-[14px] font-medium text-[#4A4744]"
          >
            <a
              href="#about"
              className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
            >
              About
            </a>
            <a
              href="#services"
              className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
            >
              Services
            </a>
            <a
              href="#partners"
              className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
            >
              Partners
            </a>
            <a
              href="#onboard"
              className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
            >
              Onboarding
            </a>
          </nav>

          {/* Zone 3: 1 primary CTA linking to crosx.in + mobile menu button */}
          <div className="flex items-center gap-3 shrink-0">
            <a
              href="https://crosx.in"
              className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-full bg-[#111111] px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-[#E03609] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E03609] focus-visible:ring-offset-2"
            >
              <span>Contact Us</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-black/[0.08] bg-white text-[#111111] md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile navigation dropdown */}
        {mobileMenuOpen && (
          <div className="border-b border-black/[0.08] bg-white px-5 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-[15px] font-medium text-[#111111]">
              <a
                href="#about"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5"
              >
                About
              </a>
              <a
                href="#services"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5"
              >
                Services
              </a>
              <a
                href="#partners"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5"
              >
                Partners
              </a>
              <a
                href="#onboard"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5"
              >
                Onboarding
              </a>
              <a
                href="https://crosx.in"
                className="mt-2 inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-[#111111] px-5 text-sm font-semibold text-white"
              >
                <span>Contact Us</span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            </div>
          </div>
        )}
      </header>

      <main id="top">
        {/* SECTION 1: Vibrant Crimson-Vermilion Agency Hero + Interactive Live Campaign Preview */}
        <section className="mx-auto max-w-[1340px] px-4 sm:px-7 pt-5 sm:pt-7 pb-16 sm:pb-24">
          <div className="relative overflow-hidden rounded-[30px] sm:rounded-[40px] bg-gradient-to-br from-[#8C0D05] via-[#D92D0C] to-[#F4631E] text-white shadow-[0_30px_90px_-30px_rgba(217,45,16,0.45)]">
            {/* Subtle luminous agency light accents */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-[#FF9A4D]/25 blur-[110px]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 inset-x-0 h-56 bg-gradient-to-t from-[#380502]/55 to-transparent"
            />

            <div className="relative z-10 px-5 sm:px-10 lg:px-14 pt-12 sm:pt-16 lg:pt-20 pb-0">
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="mx-auto max-w-4xl text-center"
              >
                <p className="text-[13px] sm:text-[14px] font-medium tracking-wide text-white/90">
                  India&apos;s One Of The Most Trusted Affiliate &amp; Digital Marketing Partner Platforms
                </p>

                <h1 className="mt-4 font-display text-[clamp(2.5rem,5vw,4.4rem)] font-bold leading-[1.03] tracking-[-0.035em] text-white [text-wrap:balance]">
                  Where India&apos;s Top Brands &amp; Affiliate Partners Scale Together.
                </h1>

                <p className="mx-auto mt-5 max-w-2xl text-[15px] sm:text-[17px] leading-[1.62] text-white/88">
                  Crosmo and CrosX combine full-spectrum digital marketing strategy
                  with high-intent affiliate distribution, real-time tracking, and
                  dependable partner payouts across India.
                </p>

                <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
                  <a
                    href="https://crosx.in"
                    className="inline-flex h-12 sm:h-13 items-center justify-center gap-2 rounded-full bg-white px-7 text-[14px] font-bold text-[#111111] shadow-[0_14px_34px_rgba(0,0,0,0.22)] hover:bg-[#FFF5EE] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Partner With Us</span>
                    <ArrowUpRight className="h-4 w-4 text-[#D92D0C]" />
                  </a>
                  <a
                    href="#services"
                    className="inline-flex h-12 items-center justify-center gap-1.5 px-4 text-[14px] font-semibold text-white/92 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Explore Agency Capabilities</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] sm:text-[13px] text-white/78">
                  <span>500+ Vetted Affiliate Partners</span>
                  <span aria-hidden="true">·</span>
                  <span>140+ Direct Brand Campaigns</span>
                  <span aria-hidden="true">·</span>
                  <span>Real-Time S2S Attribution</span>
                </div>
              </motion.div>

              {/* Floating Crisp White Interactive Campaign Showcase Frame (Outcrowd Ref #3) */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.45,
                  delay: 0.08,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="mx-auto mt-10 sm:mt-14 max-w-[1060px] rounded-t-[26px] border-x border-t border-white/25 bg-[#121110] p-2.5 sm:p-3.5 pb-0 shadow-[0_-24px_80px_rgba(32,6,2,0.4)]"
              >
                <div className="rounded-t-[18px] bg-[#FAF9F7] text-[#111111] p-5 sm:p-7">
                  {/* Showcase Header + Interactive Vertical Tabs */}
                  <div className="flex flex-col gap-4 border-b border-black/[0.06] pb-5 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="text-[12px] font-medium text-[#6B6662]">
                        Crosmo × CrosX Growth Intelligence
                      </p>
                      <h2 className="mt-0.5 font-display text-lg sm:text-xl font-bold tracking-tight text-[#111111]">
                        Campaign Acquisition &amp; Partner Payout Overview
                      </h2>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Campaign vertical preview"
                      className="inline-flex flex-wrap items-center gap-1 self-start rounded-xl bg-black/[0.05] p-1"
                    >
                      {(Object.keys(VERTICAL_SHOWCASE) as VerticalKey[]).map(
                        (key) => (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={vertical === key}
                            onClick={() => setVertical(key)}
                            className={cn(
                              'rounded-lg px-3.5 py-1.5 text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                              vertical === key
                                ? 'bg-white text-[#111111] shadow-xs'
                                : 'text-[#57534E] hover:text-[#111111]'
                            )}
                          >
                            {VERTICAL_SHOWCASE[key].label}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* 3-Card Clean Agency Performance Grid */}
                  <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
                    {/* Card 1: Vibrant Agency Payout Highlight */}
                    <div className="lg:col-span-4 rounded-2xl bg-gradient-to-br from-[#161312] via-[#31120B] to-[#C2270B] p-5 text-white flex flex-col justify-between min-h-[218px]">
                      <div className="flex items-center justify-between text-[12px] text-white/75">
                        <span>Monthly Partner Payouts</span>
                        <span className="font-mono">{activeVertical.label}</span>
                      </div>
                      <div className="my-4">
                        <p className="font-display text-[32px] font-bold tracking-tight tabular-nums">
                          {activeVertical.partnerPayouts}
                        </p>
                        <p className="mt-1 text-[12px] text-white/80">
                          {activeVertical.monthlyAcquisitions} verified acquisitions / mo
                        </p>
                      </div>
                      <div className="flex items-center justify-between border-t border-white/15 pt-3 text-[12px]">
                        <span className="text-white/75">Average Verified CPA</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {activeVertical.avgCpa}
                        </span>
                      </div>
                    </div>

                    {/* Card 2: Channel Performance Mix */}
                    <div className="lg:col-span-5 rounded-2xl border border-black/[0.06] bg-white p-5 flex flex-col justify-between min-h-[218px]">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[12px] font-medium text-[#6B6662]">
                          Acquisition Channel Mix
                        </p>
                        <span className="font-mono text-[12px] font-semibold text-[#111111] tabular-nums">
                          {activeVertical.approvalRate} approval
                        </span>
                      </div>

                      <div className="mt-4 space-y-3">
                        {activeVertical.channels.map((ch) => (
                          <div key={ch.name} className="space-y-1">
                            <div className="flex items-center justify-between text-[12px]">
                              <span className="font-medium text-[#292524]">
                                {ch.name}
                              </span>
                              <span className="font-mono text-[#6B6662] tabular-nums">
                                {ch.sharePct}%
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
                              <div
                                style={{ width: `${ch.sharePct}%` }}
                                className={cn(
                                  'h-full rounded-full transition-all duration-500',
                                  ch.highlight
                                    ? 'bg-gradient-to-r from-[#D92D0C] to-[#F97316]'
                                    : 'bg-[#111111]/75'
                                )}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Card 3: Settlement Velocity Ring (Ref #3 Signature) */}
                    <div className="lg:col-span-3 rounded-2xl border border-black/[0.06] bg-white p-5 flex flex-col justify-between min-h-[218px]">
                      <p className="text-[12px] font-medium text-[#6B6662]">
                        Conversion Quality Score
                      </p>

                      <div className="relative mx-auto my-2 flex w-full max-w-[162px] flex-col items-center">
                        <svg
                          viewBox="0 0 120 68"
                          className="w-full overflow-visible"
                          aria-hidden="true"
                        >
                          <path
                            d="M 14 58 A 46 46 0 0 1 106 58"
                            fill="none"
                            stroke="rgba(17,17,17,0.08)"
                            strokeWidth="10"
                            strokeLinecap="round"
                          />
                          <path
                            d="M 14 58 A 46 46 0 0 1 106 58"
                            fill="none"
                            stroke="#E03609"
                            strokeWidth="10"
                            strokeLinecap="round"
                            strokeDasharray={gaugeCircumference}
                            strokeDashoffset={gaugeOffset}
                            className="transition-all duration-500"
                          />
                        </svg>
                        <div className="-mt-7 text-center">
                          <p className="font-display text-2xl font-bold text-[#111111] tabular-nums">
                            {activeVertical.approvalRate}
                          </p>
                          <p className="text-[11px] text-[#6B6662]">
                            Verified advertiser match
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-black/[0.06] pt-2.5 text-[11px] text-[#6B6662]">
                        <span>Settlement SLA</span>
                        <span className="font-mono font-semibold text-[#111111]">
                          T+1 UPI / IMPS
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Finyon-Inspired Vibrant 3D Growth Split Section */}
        <section id="about" className="py-16 lg:py-24 bg-white">
          <div className="mx-auto max-w-[1220px] px-5 sm:px-8">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-16 items-center">
              {/* Left: Vibrant Crisp White 3D Fintech & Growth Render (Ref #2 Finyon Vibe) */}
              <div className="lg:col-span-6">
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[30px] border border-black/[0.06] bg-white">
                  <Image
                    src={growth3dImg}
                    alt="Modern 3D smartphone displaying vibrant vermilion and cobalt digital marketing performance charts surrounded by upward growth icons"
                    fill
                    sizes="(max-width: 1024px) 100vw, 580px"
                    referrerPolicy="no-referrer"
                    className="object-cover object-center"
                  />
                </div>
              </div>

              {/* Right: Crisp Swiss Editorial Narrative + Hairline-Divided Agency Impact Numbers */}
              <div className="lg:col-span-6">
                <p className="text-[13px] font-semibold tracking-wide text-[#E03609]">
                  Crosmo × CrosX Strategic Alliance
                </p>
                <h2 className="mt-3 font-display text-[clamp(2rem,3.4vw,3.1rem)] font-bold leading-[1.06] tracking-[-0.03em] text-[#111111] [text-wrap:balance]">
                  Affiliate &amp; digital marketing made simple, fast, and verifiable.
                </h2>
                <p className="mt-5 text-[15px] sm:text-[16px] leading-[1.7] text-[#524E4A] max-w-[54ch]">
                  Crosmo brings creative campaign strategy and pan-India publisher
                  relationships; CrosX powers the proprietary attribution engine,
                  live conversion tracking, and automated payout infrastructure.
                  Together, we help brands acquire real customers at scale while
                  giving affiliate partners industry-leading commissions.
                </p>

                {/* Finyon-Style Bold Metrics Separated by Hairline Vertical Rules */}
                <div className="mt-10 grid grid-cols-3 gap-6 border-t border-black/[0.08] pt-8">
                  <div>
                    <p className="font-display text-[30px] sm:text-[38px] font-bold tracking-tight text-[#111111] tabular-nums">
                      500+
                    </p>
                    <p className="mt-1 text-[13px] leading-snug text-[#6B6662]">
                      Trusted affiliate &amp; media partners
                    </p>
                  </div>
                  <div className="border-l border-black/[0.08] pl-5">
                    <p className="font-display text-[30px] sm:text-[38px] font-bold tracking-tight text-[#111111] tabular-nums">
                      140+
                    </p>
                    <p className="mt-1 text-[13px] leading-snug text-[#6B6662]">
                      Active brand campaigns across India
                    </p>
                  </div>
                  <div className="border-l border-black/[0.08] pl-5">
                    <p className="font-display text-[30px] sm:text-[38px] font-bold tracking-tight text-[#111111] tabular-nums">
                      99.9%
                    </p>
                    <p className="mt-1 text-[13px] leading-snug text-[#6B6662]">
                      Real-time postback tracking uptime
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: Full-Spectrum Digital & Affiliate Marketing Services (Asymmetric Bento) */}
        <section
          id="services"
          className="bg-[#F7F6F3] border-y border-black/[0.06] py-20 lg:py-28"
        >
          <div className="mx-auto max-w-[1220px] px-5 sm:px-8">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-[13px] font-semibold tracking-wide text-[#E03609]">
                  What We Deliver
                </p>
                <h2 className="mt-2.5 font-display text-[clamp(1.9rem,3.2vw,2.8rem)] font-bold leading-[1.08] tracking-[-0.025em] text-[#111111] [text-wrap:balance]">
                  Full-stack digital growth backed by proprietary affiliate technology.
                </h2>
              </div>
              <p className="max-w-sm text-[14px] leading-relaxed text-[#57534E]">
                Every campaign is engineered for measurable customer acquisition —
                from creative launch to verified final settlement.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* 01. Wide Featured Agency Studio Card */}
              <article className="lg:col-span-7 overflow-hidden rounded-[26px] border border-black/[0.07] bg-white">
                <div className="relative h-64 sm:h-72 w-full bg-[#ECEAE5]">
                  <Image
                    src={agencyHeroImg}
                    alt="Crosmo and CrosX digital marketing strategists collaborating in a sunlit Mumbai agency studio"
                    fill
                    sizes="(max-width: 1024px) 100vw, 700px"
                    referrerPolicy="no-referrer"
                    className="object-cover object-center"
                  />
                </div>
                <div className="p-6 sm:p-8">
                  <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#111111]">
                    01. Performance Affiliate Marketing
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-[1.68] text-[#524E4A]">
                    High-velocity CPA, CPL, and CPI distribution across India&apos;s
                    top finance creators, cashback communities, comparison sites,
                    and vetted publisher networks — managed directly by our partner desk.
                  </p>
                </div>
              </article>

              {/* 02. Paid Media & Performance Buying */}
              <article className="lg:col-span-5 flex flex-col justify-between rounded-[26px] border border-black/[0.07] bg-white p-6 sm:p-8">
                <div>
                  <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#111111]">
                    02. Paid Media &amp; Growth Buying
                  </h3>
                  <p className="mt-3 text-[15px] leading-[1.68] text-[#524E4A]">
                    Data-driven acquisition across Meta, Google Search, YouTube,
                    and native placements optimized around downstream verified
                    conversions instead of vanity clicks.
                  </p>
                </div>
                <div className="mt-8 border-t border-black/[0.07] pt-5 space-y-2.5 text-[13px] text-[#57534E]">
                  <div className="flex items-center justify-between">
                    <span>Core Channels</span>
                    <span className="font-semibold text-[#111111]">
                      Meta · Google · Native · YouTube
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Optimization Goal</span>
                    <span className="font-semibold text-[#111111]">
                      Verified ROAS &amp; Net CPA
                    </span>
                  </div>
                </div>
              </article>

              {/* 03. Real-Time Attribution & Postback Tech */}
              <article className="lg:col-span-5 flex flex-col justify-between rounded-[26px] border border-black/[0.07] bg-[#141211] p-6 sm:p-8 text-white">
                <div>
                  <p className="text-[12px] font-semibold text-[#FB923C]">
                    Powered by CrosX Infrastructure
                  </p>
                  <h3 className="mt-2 font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
                    03. Live S2S Postbacks &amp; Partner Portals
                  </h3>
                  <p className="mt-3 text-[15px] leading-[1.68] text-white/78">
                    In-house server-to-server postbacks, signed real-time webhooks,
                    branded PartnerX link generators, and live TrackerX dashboards —
                    so partners see every conversion the second it happens.
                  </p>
                </div>
                <div className="mt-8 border-t border-white/14 pt-5 text-[13px] text-white/80">
                  Zero third-party cookie dependency · Instant webhook delivery
                </div>
              </article>

              {/* 04. Creative Strategy & Brand Scaling */}
              <article className="lg:col-span-7 overflow-hidden rounded-[26px] border border-black/[0.07] bg-white grid grid-cols-1 sm:grid-cols-12">
                <div className="sm:col-span-5 relative min-h-[220px] bg-[#ECEAE5]">
                  <Image
                    src={campaignCraftImg}
                    alt="Digital marketing director reviewing upward campaign growth analytics on an ultrawide studio monitor"
                    fill
                    sizes="(max-width: 640px) 100vw, 320px"
                    referrerPolicy="no-referrer"
                    className="object-cover object-center"
                  />
                </div>
                <div className="sm:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#111111]">
                      04. Dedicated Account Strategy &amp; Fast Settlements
                    </h3>
                    <p className="mt-2.5 text-[15px] leading-[1.68] text-[#524E4A]">
                      Every approved partner works with a dedicated growth manager
                      who aligns private offer caps, creative angles, and smooth
                      T+1 UPI or bank settlements without reconciliation delays.
                    </p>
                  </div>
                  <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-[#57534E]">
                    <span>1:1 Fraud Protection</span>
                    <span aria-hidden="true">·</span>
                    <span>Dedicated Partner Desk</span>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* SECTION 4: Interactive Dual-Perspective Ecosystem (Partners vs Brands) */}
        <section id="partners" className="bg-white py-20 lg:py-28">
          <div className="mx-auto max-w-[1220px] px-5 sm:px-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-[13px] font-semibold tracking-wide text-[#E03609]">
                  Why Leading Teams Choose Us
                </p>
                <h2 className="mt-2.5 font-display text-[clamp(1.85rem,3.1vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.025em] text-[#111111] [text-wrap:balance]">
                  {activeAudience.headline}
                </h2>
              </div>

              {/* Clean Segmented Switcher */}
              <div
                role="tablist"
                aria-label="Audience perspective"
                className="inline-flex items-center gap-1 rounded-xl bg-[#F3F1ED] p-1 self-start shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={audienceMode === 'partners'}
                  onClick={() => setAudienceMode('partners')}
                  className={cn(
                    'rounded-lg px-4 py-2 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    audienceMode === 'partners'
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#57534E] hover:text-[#111111]'
                  )}
                >
                  For Affiliate Partners
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={audienceMode === 'brands'}
                  onClick={() => setAudienceMode('brands')}
                  className={cn(
                    'rounded-lg px-4 py-2 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    audienceMode === 'brands'
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#57534E] hover:text-[#111111]'
                  )}
                >
                  For Brands &amp; Advertisers
                </button>
              </div>
            </div>

            <p className="mt-4 max-w-2xl text-[15px] sm:text-[16px] leading-[1.68] text-[#524E4A]">
              {activeAudience.lead}
            </p>

            {/* Hairline-Separated 3-Column Editorial Pillars (Zero Card Clutter) */}
            <div className="mt-12 grid grid-cols-1 gap-8 border-t border-black/[0.08] pt-10 md:grid-cols-3 md:gap-10">
              {activeAudience.steps.map((step) => (
                <div key={step.num} className="space-y-3">
                  <span className="font-mono text-[13px] font-bold text-[#E03609]">
                    {step.num}.
                  </span>
                  <h3 className="font-display text-xl font-bold tracking-tight text-[#111111]">
                    {step.title}
                  </h3>
                  <p className="text-[15px] leading-[1.68] text-[#524E4A]">
                    {step.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 5: Partner Onboarding Finale — Clean Contact Us CTA Redirecting to https://crosx.in */}
        <section
          id="onboard"
          className="bg-[#FAF9F7] border-t border-black/[0.06] py-16 lg:py-24"
        >
          <div className="mx-auto max-w-[1220px] px-5 sm:px-8">
            <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-[#8C0D05] via-[#D62B0C] to-[#F3621E] px-6 py-14 sm:px-12 sm:py-20 text-center text-white shadow-[0_24px_70px_-24px_rgba(214,43,12,0.45)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-20 right-1/4 h-72 w-72 rounded-full bg-[#FFB26B]/25 blur-[90px]"
              />
              <div className="relative z-10 mx-auto max-w-2xl">
                <p className="text-[13px] font-medium tracking-wide text-white/88">
                  Partner Onboarding · Crosmo × CrosX
                </p>
                <h2 className="mt-3 font-display text-[clamp(2rem,4vw,3.35rem)] font-bold leading-[1.06] tracking-[-0.03em] text-white [text-wrap:balance]">
                  Ready to onboard with Crosmo × CrosX?
                </h2>
                <p className="mx-auto mt-4 max-w-xl text-[15px] sm:text-[17px] leading-[1.62] text-white/88">
                  Connect directly with our official partnership &amp; growth team
                  on CrosX to unlock direct campaigns, private payout tiers, and
                  real-time tracking access.
                </p>

                <div className="mt-9 flex flex-col items-center justify-center gap-4">
                  <a
                    href="https://crosx.in"
                    className="inline-flex h-13 items-center justify-center gap-2 rounded-full bg-white px-9 text-[15px] font-bold text-[#111111] shadow-[0_14px_36px_rgba(0,0,0,0.22)] hover:bg-[#FFF5EE] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Contact Us</span>
                    <ArrowUpRight className="h-4.5 w-4.5 text-[#D62B0C]" />
                  </a>

                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px] text-white/82">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5" />
                      Affiliate Publishers &amp; Media Buyers
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5" />
                      Direct Brand Partnerships
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>crosx.in</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Luxury Agency Footer */}
      <footer className="border-t border-black/[0.08] bg-white py-10">
        <div className="mx-auto flex max-w-[1220px] flex-col gap-6 px-5 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="font-display text-[17px] font-bold tracking-tight text-[#111111]">
              Crosmo × CrosX
            </p>
            <p className="mt-1 text-[13px] text-[#6B6662]">
              India&apos;s Trusted Affiliate &amp; Digital Marketing Partner Platform · crosmo.crosx.in
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] font-medium text-[#57534E]">
            <a href="#about" className="hover:text-[#111111] transition-colors">
              About
            </a>
            <a href="#services" className="hover:text-[#111111] transition-colors">
              Services
            </a>
            <a href="#partners" className="hover:text-[#111111] transition-colors">
              Partners
            </a>
            <a
              href="https://crosx.in"
              className="hover:text-[#E03609] transition-colors font-semibold text-[#111111]"
            >
              Contact Us
            </a>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-[#57534E] hover:text-[#111111] transition-colors"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Admin Login</span>
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
