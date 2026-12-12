'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import gsap from 'gsap';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  ZAxis,
  ReferenceLine,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from 'recharts';
import {
  Megaphone,
  IndianRupee,
  Repeat,
  ArrowUpRight,
  FileSpreadsheet,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Upload,
  Layers,
  Activity,
  ShieldCheck,
  ShieldAlert,
  Fingerprint,
  KeyRound,
  Laptop,
  Smartphone,
  Clock,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  getRecentAuthActivityLogs,
  type AuthLoginAttemptRecord,
} from '@/lib/auth-rbac';
import {
  calculateDashboardKPIs,
  buildMonthlySubmissionConversionSeries,
  buildMonthlyCategoryRevenueScatter,
  convertToINR,
  formatINR,
  formatCompactINR,
  formatCompactNumber,
  type SupportedCurrency,
} from '@/lib/crosx-logic';
import { MotionActionButton } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

function formatAuthTimestamp(iso: string): {
  formattedDate: string;
  formattedTime: string;
} {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { formattedDate: iso, formattedTime: 'UTC' };
  }
  const yyyy = parsed.getUTCFullYear();
  const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getUTCDate()).padStart(2, '0');
  const hh = String(parsed.getUTCHours()).padStart(2, '0');
  const min = String(parsed.getUTCMinutes()).padStart(2, '0');
  const ss = String(parsed.getUTCSeconds()).padStart(2, '0');
  return {
    formattedDate: `${yyyy}-${mm}-${dd}`,
    formattedTime: `${hh}:${min}:${ss} UTC`,
  };
}

function splitFormattedMetric(raw: string): { main: string; suffix: string } {
  const dotIdx = raw.lastIndexOf('.');
  if (dotIdx !== -1) {
    return {
      main: raw.slice(0, dotIdx),
      suffix: raw.slice(dotIdx),
    };
  }
  return {
    main: raw,
    suffix: '.00',
  };
}

interface SubmissionConversionPoint {
  id: string;
  month: string;
  submissions: number;
  conversions: number;
  cvrPct: string;
  isHighlighted: boolean;
  periodTitle: string;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const SCATTER_SERIES_COLORS = [
  '#EA4310', // CrosX Vermilion
  '#2563EB', // Crisp Cobalt
  '#10B981', // Signal Emerald
  '#F59E0B', // Luminous Amber
];

interface RevenueScatterPoint {
  monthIndex: number;
  month: string;
  revenueInr: number;
  conversions: number;
  bubbleSize: number;
  verticalName: string;
  color: string;
}

export function DashboardView() {
  const {
    campaigns,
    submissions,
    conversions,
    settings,
    authActivityLogs,
    setActiveSection,
  } = useCrosXStore();
  const prefersReducedMotion = useReducedMotion();
  const dashboardContainerRef = useRef<HTMLDivElement>(null);

  const [periodMode, setPeriodMode] = useState<'Year' | 'Quarter' | 'Month'>(
    'Year'
  );
  const [overviewSeriesFilter, setOverviewSeriesFilter] = useState<
    'both' | 'submissions' | 'conversions'
  >('both');
  const [activeClusterMonth, setActiveClusterMonth] = useState<string | null>(
    null
  );
  const [activeScatterIndex, setActiveScatterIndex] = useState<number | null>(
    null
  );
  const [authLogFilter, setAuthLogFilter] = useState<
    'all' | 'success' | 'failed'
  >('all');
  const [authLogPage, setAuthLogPage] = useState<number>(1);
  const AUTH_LOG_PAGE_SIZE = 5;

  const allFilteredAuthAttempts = useMemo(
    () => getRecentAuthActivityLogs(authActivityLogs, authLogFilter, 500),
    [authActivityLogs, authLogFilter]
  );

  const authLogTotalPages = Math.max(
    1,
    Math.ceil(allFilteredAuthAttempts.length / AUTH_LOG_PAGE_SIZE)
  );
  const safeAuthLogPage = Math.min(authLogPage, authLogTotalPages);

  const recentAuthAttempts = useMemo(() => {
    const start = (safeAuthLogPage - 1) * AUTH_LOG_PAGE_SIZE;
    return allFilteredAuthAttempts.slice(start, start + AUTH_LOG_PAGE_SIZE);
  }, [allFilteredAuthAttempts, safeAuthLogPage]);

  const authSummaryCounts = useMemo(() => {
    const totalSuccess = authActivityLogs.filter(
      (a) => a.status === 'success'
    ).length;
    const totalFailed = authActivityLogs.filter(
      (a) => a.status === 'failed'
    ).length;
    return {
      totalCount: authActivityLogs.length,
      totalSuccess,
      totalFailed,
    };
  }, [authActivityLogs]);

  // Instant synchronous memoized KPI calculation (zero artificial delay)
  const kpis = useMemo(
    () =>
      calculateDashboardKPIs(campaigns, settings.exchangeRates, {
        submissions,
        conversions,
      }),
    [campaigns, submissions, conversions, settings.exchangeRates]
  );

  // Build real Submission & Conversion telemetry points strictly from DB records (zero placeholder counts)
  const submissionConversionData = useMemo<SubmissionConversionPoint[]>(() => {
    const rawSeries =
      periodMode === 'Month'
        ? buildMonthlySubmissionConversionSeries(submissions, conversions, 'Weekly')
        : buildMonthlySubmissionConversionSeries(submissions, conversions, 'Monthly');

    const scopedSeries =
      periodMode === 'Quarter'
        ? (() => {
            // Pick the quarter containing the latest real activity, or current quarter
            let lastActiveIdx = -1;
            for (let i = rawSeries.length - 1; i >= 0; i--) {
              if (rawSeries[i].submissions > 0 || rawSeries[i].conversions > 0) {
                lastActiveIdx = i;
                break;
              }
            }
            const refMonth =
              lastActiveIdx >= 0 ? lastActiveIdx : new Date().getMonth();
            const qStart = Math.floor(refMonth / 3) * 3;
            return rawSeries.slice(qStart, qStart + 3);
          })()
        : rawSeries;

    const resolvedSelectedMonth = (() => {
      if (
        activeClusterMonth &&
        scopedSeries.some((pt) => pt.month === activeClusterMonth)
      ) {
        return activeClusterMonth;
      }
      for (let i = scopedSeries.length - 1; i >= 0; i--) {
        if (scopedSeries[i].submissions > 0 || scopedSeries[i].conversions > 0) {
          return scopedSeries[i].month;
        }
      }
      return scopedSeries[scopedSeries.length - 1]?.month ?? MONTHS[0];
    })();

    return scopedSeries.map((pt) => {
      const cvr =
        pt.submissions > 0
          ? ((pt.conversions / pt.submissions) * 100).toFixed(1)
          : '0.0';
      return {
        id: pt.month,
        month: pt.month,
        submissions: pt.submissions,
        conversions: pt.conversions,
        cvrPct: `${cvr}%`,
        isHighlighted: pt.month === resolvedSelectedMonth,
        periodTitle: `${pt.month} Real Telemetry`,
      };
    });
  }, [submissions, conversions, periodMode, activeClusterMonth]);

  const highlightedOverviewPoint = useMemo(() => {
    return (
      submissionConversionData.find((p) => p.isHighlighted) ??
      submissionConversionData[0] ?? {
        id: 'empty',
        month: MONTHS[new Date().getMonth()],
        submissions: 0,
        conversions: 0,
        cvrPct: '0.0%',
        isHighlighted: true,
        periodTitle: 'Real Telemetry',
      }
    );
  }, [submissionConversionData]);

  // Live approved-conversion category analytics (reconciles immediately on reject/delete)
  const categoryAnalytics = useMemo(() => {
    const campById = new Map(campaigns.map((c) => [c.id, c]));
    const map = new Map<
      string,
      {
        category: string;
        revenueInr: number;
        conversions: number;
      }
    >();

    for (const c of campaigns) {
      const cat = c.category || 'General';
      if (!map.has(cat)) {
        map.set(cat, { category: cat, revenueInr: 0, conversions: 0 });
      }
    }

    for (const conv of conversions) {
      if ((conv.status || '').toLowerCase() !== 'approved') continue;
      const camp = campById.get(conv.campaignId);
      const cat = camp?.category || 'General';
      const currency = (conv.sourceCurrency || camp?.currency || 'INR') as SupportedCurrency;
      const rateOverride =
        currency === 'INR'
          ? 1
          : conv.exchangeRateToInr && conv.exchangeRateToInr > 0
            ? conv.exchangeRateToInr
            : settings.exchangeRates[currency];
      const effectiveRates = rateOverride
        ? { ...settings.exchangeRates, [currency]: rateOverride }
        : settings.exchangeRates;
      const revInr = convertToINR(Number(conv.revenue) || 0, currency, effectiveRates).amountInInr;
      const existing = map.get(cat) ?? {
        category: cat,
        revenueInr: 0,
        conversions: 0,
      };
      existing.revenueInr += revInr;
      existing.conversions += 1;
      map.set(cat, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.revenueInr - a.revenueInr);
  }, [campaigns, conversions, settings.exchangeRates]);

  // Live Recharts Scatter Series strictly from real approved conversion timestamps & INR revenue
  const revenueScatterSeries = useMemo(() => {
    const realSeries = buildMonthlyCategoryRevenueScatter(
      campaigns,
      conversions,
      settings.exchangeRates,
      SCATTER_SERIES_COLORS
    );
    if (realSeries.length === 0) return [];

    const approvedConvs = conversions.filter(
      (c) => (c.status || '').toLowerCase() === 'approved'
    );
    const campById = new Map(campaigns.map((c) => [c.id, c]));
    const convTimestamps = approvedConvs
      .map((c) => Date.parse(c.timestamp || ''))
      .filter((ms) => Number.isFinite(ms));
    const targetYear =
      convTimestamps.length > 0
        ? new Date(Math.max(...convTimestamps)).getFullYear()
        : new Date().getFullYear();

    const monthlyConvCountByCategory = new Map<string, number[]>();
    for (const conv of approvedConvs) {
      const cat = campById.get(conv.campaignId)?.category || 'General';
      if (!monthlyConvCountByCategory.has(cat)) {
        monthlyConvCountByCategory.set(cat, Array(12).fill(0));
      }
      const ms = Date.parse(conv.timestamp || '');
      if (Number.isFinite(ms)) {
        const d = new Date(ms);
        if (d.getFullYear() === targetYear) {
          monthlyConvCountByCategory.get(cat)![d.getMonth()] += 1;
        }
      }
    }

    const totalRev = realSeries.reduce((acc, s) => acc + s.totalRevenueInr, 0);

    return realSeries.map((series, sIdx) => {
      const xOffset = (sIdx - (realSeries.length - 1) / 2) * 0.14;
      const monthlyConvs = monthlyConvCountByCategory.get(series.category) || Array(12).fill(0);
      const totalConvs = monthlyConvs.reduce((acc, n) => acc + n, 0);

      const points: RevenueScatterPoint[] = series.points
        .map((pt) => {
          const mConv = monthlyConvs[pt.monthIndex] || 0;
          return {
            monthIndex: Number((pt.monthIndex + xOffset).toFixed(2)),
            month: pt.month,
            revenueInr: pt.value,
            conversions: mConv,
            bubbleSize:
              pt.value > 0 || mConv > 0
                ? Math.max(85, Math.min(380, 90 + mConv * 24))
                : 0,
            verticalName: series.category,
            color: series.color,
          };
        })
        .filter((pt) => pt.revenueInr > 0 || pt.conversions > 0);

      return {
        key: `scatter_${sIdx}`,
        name: series.category,
        value: Math.round(series.totalRevenueInr),
        sharePct:
          totalRev > 0 ? Math.round((series.totalRevenueInr / totalRev) * 100) : 0,
        color: series.color,
        conversions: totalConvs,
        points,
      };
    });
  }, [campaigns, conversions, settings.exchangeRates]);

  const scatterMeanRevenue = useMemo(() => {
    const allValues = revenueScatterSeries.flatMap((s) =>
      s.points.map((p) => p.revenueInr)
    );
    if (allValues.length === 0) return 0;
    return Math.round(
      allValues.reduce((acc, v) => acc + v, 0) / allValues.length
    );
  }, [revenueScatterSeries]);

  // Snappy GSAP Staggered Bento Card Entrance
  useEffect(() => {
    if (prefersReducedMotion || !dashboardContainerRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.crosx-bento-item',
        { opacity: 0, y: 14 },
        {
          opacity: 1,
          y: 0,
          duration: 0.4,
          stagger: 0.04,
          ease: 'power3.out',
        }
      );
    }, dashboardContainerRef);
    return () => ctx.revert();
  }, [prefersReducedMotion]);

  const revenueParts = splitFormattedMetric(formatINR(kpis.totalRevenue));
  const epcParts = splitFormattedMetric(formatINR(kpis.epc));

  const cyclePeriodMode = () => {
    setPeriodMode((prev) =>
      prev === 'Year' ? 'Quarter' : prev === 'Quarter' ? 'Month' : 'Year'
    );
  };

  return (
    <div ref={dashboardContainerRef} className="space-y-6">
      {/* SECTION 1: SIX PRIMARY CROSX KPI CARDS ON TOP (Total Submission, Total Conversion, Total Campaign, Active Campaign, Average EPC, Total Revenue) */}
      <div
        data-testid="dashboard-kpi-grid"
        className="grid grid-cols-1 gap-4 sm:gap-5 sm:grid-cols-2 lg:grid-cols-3"
      >
        {/* 1. Total Submission */}
        <motion.div
          whileHover={{ y: -3, scale: 1.006 }}
          transition={{ duration: 0.18 }}
          data-testid="kpi-card-total-submission"
          onClick={() => setActiveSection('reports-submission')}
          className="crosx-bento-item crosx-bento-card rounded-[26px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-[17px] font-semibold text-[#18181B] dark:text-neutral-100">
              Total Submission
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFF3EB] text-[#EA4310] dark:bg-[#EA4310]/15">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums leading-none flex items-baseline gap-2">
              <span className="text-[#111111] dark:text-white">
                {formatCompactNumber(kpis.totalSubmissions)}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium text-base">
                records
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 text-sm tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#D92D10]">
                <ArrowUpRight className="h-4 w-4" />
                <span>15-day window</span>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                Unique intake records
              </span>
            </div>
          </div>
        </motion.div>

        {/* 2. Total Conversion */}
        <motion.div
          whileHover={{ y: -3, scale: 1.006 }}
          transition={{ duration: 0.18 }}
          data-testid="kpi-card-total-conversion"
          onClick={() => setActiveSection('reports-conversion')}
          className="crosx-bento-item crosx-bento-card rounded-[26px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-[17px] font-semibold text-[#18181B] dark:text-neutral-100">
              Total Conversion
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ECFDF5] text-[#10B981] dark:bg-[#10B981]/15">
              <Repeat className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums leading-none flex items-baseline gap-2">
              <span className="text-[#111111] dark:text-white">
                {formatCompactNumber(kpis.totalConversions)}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium text-base">
                verified
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 text-sm tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#10B981]">
                <ArrowUpRight className="h-4 w-4" />
                <span>{kpis.conversionRate}% CVR</span>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                Confirmed conversions
              </span>
            </div>
          </div>
        </motion.div>

        {/* 3. Total Campaign */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -4, scale: 1.01 }}
          whileTap={{ scale: 0.995 }}
          transition={{ duration: 0.28, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          data-testid="kpi-card-total-campaign"
          onClick={() => setActiveSection('campaign-all')}
          className="crosx-bento-item crosx-bento-card rounded-[26px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-[17px] font-semibold text-[#18181B] dark:text-neutral-100">
              Total Campaign
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F3F1] text-[#18181B] dark:bg-neutral-800 dark:text-neutral-200">
              <Megaphone className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums leading-none flex items-baseline gap-2">
              <span className="text-[#111111] dark:text-white">
                {kpis.totalCampaigns}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium text-base">
                offers
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 text-sm tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#D92D10]">
                <ArrowUpRight className="h-4 w-4" />
                <span>{categoryAnalytics.length} verticals</span>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                {kpis.totalCampaigns - kpis.activeCampaigns} paused / ended
              </span>
            </div>
          </div>
        </motion.div>

        {/* 4. Active Campaign */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -4, scale: 1.01 }}
          whileTap={{ scale: 0.995 }}
          transition={{ duration: 0.28, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          data-testid="kpi-card-active-campaign"
          onClick={() => setActiveSection('campaign-all')}
          className="crosx-bento-item crosx-bento-card rounded-[26px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-[17px] font-semibold text-[#18181B] dark:text-neutral-100">
              Active Campaign
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ECFDF5] text-[#10B981] dark:bg-[#10B981]/15">
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums leading-none">
              <span className="text-[#111111] dark:text-white">
                {kpis.activeCampaigns}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium text-2xl">
                /{kpis.totalCampaigns}
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 text-sm tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#10B981]">
                <ArrowUpRight className="h-4 w-4" />
                <span>
                  {kpis.totalCampaigns > 0
                    ? `${Math.round((kpis.activeCampaigns / kpis.totalCampaigns) * 100)}% live`
                    : '0% live'}
                </span>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                Live schedule verified
              </span>
            </div>
          </div>
        </motion.div>

        {/* 5. Average EPC */}
        <motion.div
          whileHover={{ y: -3, scale: 1.006 }}
          transition={{ duration: 0.18 }}
          data-testid="kpi-card-average-epc"
          onClick={() => setActiveSection('campaign-all')}
          className="crosx-bento-item crosx-bento-card rounded-[26px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-[17px] font-semibold text-[#18181B] dark:text-neutral-100">
              Average EPC
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFF3EB] text-[#EA4310] dark:bg-[#EA4310]/15">
              <Layers className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums leading-none">
              <span className="text-[#111111] dark:text-white">
                {epcParts.main}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium">
                {epcParts.suffix}
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 text-sm tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#D92D10]">
                <ArrowUpRight className="h-4 w-4" />
                <span>{kpis.conversionRate}% CVR</span>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                Revenue per submission (INR)
              </span>
            </div>
          </div>
        </motion.div>

        {/* 6. Total Revenue */}
        <motion.div
          whileHover={{ y: -3, scale: 1.006 }}
          transition={{ duration: 0.18 }}
          data-testid="kpi-card-total-revenue"
          onClick={() => setActiveSection('earning-revenue')}
          className="crosx-bento-item crosx-bento-card rounded-[26px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-[17px] font-semibold text-[#18181B] dark:text-neutral-100">
              Total Revenue
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFE4E0] text-[#D92D10] dark:bg-[#D92D10]/15">
              <IndianRupee className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums leading-none">
              <span className="text-[#111111] dark:text-white">
                {revenueParts.main}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium">
                {revenueParts.suffix}
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2 text-sm tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-[#E11D48]">
                <ArrowUpRight className="h-4 w-4" />
                <span>Net {kpis.netMargin}%</span>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                Settled {formatCompactINR(kpis.totalPayment)}
              </span>
            </div>
          </div>
        </motion.div>
      </div>

      {/* SECTION 2: OVERVIEW SECTION PLACED DIRECTLY UNDER ALL THE CARDS — DEFINED BY SUBMISSION & CONVERSION */}
      <motion.div
        whileHover={{ y: -2 }}
        transition={{ duration: 0.2 }}
        data-testid="dashboard-overview-section"
        className="crosx-bento-item crosx-bento-card rounded-[28px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-8 flex flex-col justify-between"
      >
        {/* Card Header: Overview defined by Submission & Conversion */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-xl font-bold text-[#111111] dark:text-white">
                Overview
              </h2>
              <span
                data-testid="overview-submission-conversion-badge"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3EB] border border-[#EA4310]/20 px-3.5 py-1 text-xs sm:text-[13px] font-semibold text-[#D92D10] dark:bg-[#EA4310]/15 dark:text-[#FB923C]"
              >
                <span>Submission &amp; Conversion</span>
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              Comparative monthly intake submissions vs verified conversion telemetry across active campaigns
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Interactive Series Toggle Pills: Both / Submission / Conversion */}
            <div className="inline-flex items-center rounded-full bg-[#F4F3F1] dark:bg-neutral-800/90 p-1 border border-black/[0.04] dark:border-white/10">
              {(
                [
                  { id: 'both', label: 'Submission & Conversion' },
                  { id: 'submissions', label: 'Submission' },
                  { id: 'conversions', label: 'Conversion' },
                ] as const
              ).map((tab) => (
                <MotionActionButton
                  key={tab.id}
                  type="button"
                  motionPreset="subtle"
                  onClick={() => setOverviewSeriesFilter(tab.id)}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer',
                    overviewSeriesFilter === tab.id
                      ? 'bg-[#111111] text-white shadow-xs dark:bg-white dark:text-[#111111]'
                      : 'text-neutral-600 hover:text-[#111111] dark:text-neutral-300 dark:hover:text-white'
                  )}
                >
                  {tab.label}
                </MotionActionButton>
              ))}
            </div>

            <MotionActionButton
              type="button"
              motionPreset="subtle"
              onClick={cyclePeriodMode}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#F4F3F1] hover:bg-[#EAE8E4] dark:bg-neutral-800 px-4 text-sm font-semibold text-[#18181B] dark:text-neutral-200 transition-colors cursor-pointer"
            >
              <span>{periodMode}</span>
              <ChevronDown className="h-4 w-4 text-neutral-500" />
            </MotionActionButton>

            <MotionActionButton
              type="button"
              motionPreset="icon"
              aria-label="Export submission and conversion overview report"
              onClick={() => {
                toast.success(
                  'Exported Submission & Conversion Overview telemetry'
                );
                setActiveSection('reports-conversion');
              }}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F3F1] hover:bg-[#EAE8E4] dark:bg-neutral-800 text-[#18181B] dark:text-neutral-200 transition-colors cursor-pointer"
            >
              <Upload className="h-4 w-4" />
            </MotionActionButton>
          </div>
        </div>

        {/* Dual Summary Metric Strip for Submission & Conversion */}
        <div className="mt-5 mb-6 grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-2xl bg-[#FAF8F5] dark:bg-neutral-900/70 p-4 sm:p-5 border border-black/[0.04] dark:border-white/[0.06]">
          <div className="flex items-center gap-3.5">
            <span className="h-3.5 w-3.5 rounded-full bg-[#EA4310] shrink-0 ring-4 ring-[#EA4310]/15" />
            <div>
              <div className="text-xs sm:text-[13px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Total Submission
              </div>
              <div className="mt-0.5 text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white tabular-nums">
                {kpis.totalSubmissions.toLocaleString('en-IN')}{' '}
                <span className="text-sm font-medium text-neutral-500">
                  submissions
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5">
            <span className="h-3.5 w-3.5 rounded-full bg-[#111111] dark:bg-white shrink-0 ring-4 ring-black/10 dark:ring-white/15" />
            <div>
              <div className="text-xs sm:text-[13px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Total Conversion
              </div>
              <div className="mt-0.5 text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white tabular-nums">
                {kpis.totalConversions.toLocaleString('en-IN')}{' '}
                <span className="text-sm font-medium text-neutral-500">
                  conversions
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3">
            <div className="text-left sm:text-right">
              <div className="text-xs sm:text-[13px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Conversion Efficiency
              </div>
              <div className="mt-0.5 inline-flex items-center gap-1.5 text-xl sm:text-2xl font-bold text-[#10B981] tabular-nums">
                <ArrowUpRight className="h-5 w-5" />
                <span>{kpis.conversionRate}% CVR</span>
              </div>
            </div>
          </div>
        </div>

        {/* Dual-Series Submission & Conversion Bar Chart + Signature Floating Dark Callout Tooltip */}
        <div className="relative h-72 sm:h-80 w-full pt-12">
          {/* Floating Obsidian Callout Bubble for Highlighted Month Submission & Conversion */}
          <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 -top-1 z-20">
            <div className="relative rounded-[20px] bg-[#111111] px-5 py-3 text-white shadow-[0_18px_36px_-8px_rgba(0,0,0,0.45)] border border-white/10">
              <div className="flex items-center gap-4 text-sm sm:text-base font-bold tabular-nums">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#EA4310]" />
                  <span>
                    {highlightedOverviewPoint.submissions.toLocaleString('en-IN')}{' '}
                    Sub
                  </span>
                </span>
                <span className="text-white/30">·</span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  <span>
                    {highlightedOverviewPoint.conversions.toLocaleString('en-IN')}{' '}
                    Conv
                  </span>
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#111111] tabular-nums">
                  <ArrowUpRight className="h-3 w-3" />
                  {highlightedOverviewPoint.cvrPct} CVR
                </span>
              </div>
              <div className="mt-1 text-xs font-medium text-neutral-300 text-center">
                {highlightedOverviewPoint.periodTitle} (Click any month bar to inspect)
              </div>
              {/* Downward Pointer Triangle */}
              <div className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 h-3 w-3 rotate-45 bg-[#111111]" />
            </div>
          </div>

          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={submissionConversionData}
              margin={{ top: 20, right: 10, left: 0, bottom: 4 }}
              barGap={6}
              barCategoryGap="24%"
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(0,0,0,0.06)"
              />
              <XAxis
                dataKey="month"
                axisLine={false}
                tickLine={false}
                tick={({ x, y, payload }) => {
                  const isSelected = payload.value === highlightedOverviewPoint.month;
                  return (
                    <text
                      x={x}
                      y={Number(y) + 16}
                      textAnchor="middle"
                      fill={isSelected ? '#D92D10' : '#52525B'}
                      fontSize={13}
                      fontWeight={isSelected ? 700 : 600}
                    >
                      {payload.value}
                    </text>
                  );
                }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fill: '#71717A', fontWeight: 600 }}
                width={44}
                tickFormatter={(v) => {
                  const n = Number(v);
                  if (n === 0) return '0';
                  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
                  return String(n);
                }}
              />
              <RechartsTooltip
                cursor={{ fill: 'rgba(234,67,16,0.05)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const row = payload[0].payload as SubmissionConversionPoint;
                  return (
                    <div className="rounded-2xl bg-[#111111] px-4 py-3 text-sm text-white shadow-xl border border-white/10">
                      <div className="font-bold text-white mb-1.5">
                        {row.periodTitle}
                      </div>
                      <div className="space-y-1 tabular-nums">
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-2 text-neutral-300">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#EA4310]" />
                            <span>Submissions:</span>
                          </span>
                          <span className="font-bold text-white">
                            {row.submissions.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-2 text-neutral-300">
                            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                            <span>Conversions:</span>
                          </span>
                          <span className="font-bold text-emerald-400">
                            {row.conversions.toLocaleString('en-IN')} ({row.cvrPct})
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />

              {(overviewSeriesFilter === 'both' ||
                overviewSeriesFilter === 'submissions') && (
                <Bar
                  dataKey="submissions"
                  name="Submission"
                  isAnimationActive={false}
                  radius={[6, 6, 4, 4]}
                  onClick={(_, index) => {
                    const m = submissionConversionData[index]?.month;
                    if (m) setActiveClusterMonth(m);
                  }}
                >
                  {submissionConversionData.map((entry) => (
                    <Cell
                      key={`sub-${entry.id}`}
                      cursor="pointer"
                      fill={entry.isHighlighted ? '#D92D10' : '#FB923C'}
                    />
                  ))}
                </Bar>
              )}

              {(overviewSeriesFilter === 'both' ||
                overviewSeriesFilter === 'conversions') && (
                <Bar
                  dataKey="conversions"
                  name="Conversion"
                  isAnimationActive={false}
                  radius={[6, 6, 4, 4]}
                  onClick={(_, index) => {
                    const m = submissionConversionData[index]?.month;
                    if (m) setActiveClusterMonth(m);
                  }}
                >
                  {submissionConversionData.map((entry) => (
                    <Cell
                      key={`conv-${entry.id}`}
                      cursor="pointer"
                      fill={entry.isHighlighted ? '#111111' : '#52525B'}
                    />
                  ))}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </motion.div>

      {/* SECTION 3: REVENUE PERFORMANCE (Full-Width Recharts Multi-Vertical Scatter Graphics Chart) */}
      <motion.div
        whileHover={{ y: -2 }}
        transition={{ duration: 0.2 }}
        data-testid="dashboard-revenue-performance"
        className="crosx-bento-item crosx-bento-card rounded-[28px] border border-black/[0.04] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-8 flex flex-col justify-between"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-lg sm:text-xl font-bold text-[#18181B] dark:text-neutral-100">
                Revenue Performance
              </h3>
              <span
                data-testid="revenue-scatter-graph-badge"
                className="inline-flex items-center gap-1 rounded-full bg-[#FFF3EB] px-3.5 py-1 text-xs sm:text-[13px] font-semibold text-[#D92D10] dark:bg-[#EA4310]/15 dark:text-[#FB923C]"
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Scatter Graphics</span>
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
              Multi-vertical INR revenue &amp; conversion velocity scatter matrix across Jan–Dec
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
              <span className="text-[#111111] dark:text-white">
                {revenueParts.main}
              </span>
              <span className="text-[#71717A] dark:text-neutral-400 font-medium">
                {revenueParts.suffix}
              </span>
            </div>
            <MotionActionButton
              type="button"
              motionPreset="subtle"
              onClick={() => setActiveSection('earning-revenue')}
              className="rounded-full bg-[#F4F3F1] hover:bg-[#EAE8E4] dark:bg-neutral-800 dark:hover:bg-neutral-700 px-4 py-2 text-xs sm:text-[13px] font-semibold text-[#18181B] dark:text-neutral-100 transition-colors cursor-pointer"
            >
              View All
            </MotionActionButton>
          </div>
        </div>

        {/* Recharts Multi-Vertical Scatter Graphics Chart */}
        <div
          data-testid="revenue-performance-scatter-graph"
          className="relative my-5 h-68 sm:h-76 w-full"
        >
          {revenueScatterSeries.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/[0.12] bg-[#FAFAFA] dark:bg-[#1C1613] px-6 text-center">
              <p className="text-sm font-semibold text-[#18181B] dark:text-neutral-100">
                No campaign revenue scatter points yet
              </p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 max-w-sm">
                Launch a live campaign or record conversions to plot monthly vertical scatter clusters here.
              </p>
              <MotionActionButton
                type="button"
                motionPreset="default"
                onClick={() => setActiveSection('campaign-create')}
                className="mt-4 rounded-xl bg-[#EA4310] hover:bg-[#D13A0C] px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Create Campaign
              </MotionActionButton>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart
                margin={{ top: 16, right: 18, left: 6, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="4 4"
                  stroke="#A1A1AA"
                  strokeOpacity={0.25}
                />
                <XAxis
                  type="number"
                  dataKey="monthIndex"
                  name="Month"
                  domain={[-0.45, 11.45]}
                  ticks={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]}
                  tickFormatter={(v: number) => MONTHS[Math.round(v)] ?? ''}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#71717A', fontWeight: 600 }}
                />
                <YAxis
                  type="number"
                  dataKey="revenueInr"
                  name="Revenue"
                  axisLine={false}
                  tickLine={false}
                  width={62}
                  tickFormatter={(v: number) => formatCompactINR(v)}
                  tick={{ fontSize: 11, fill: '#71717A', fontWeight: 600 }}
                />
                <ZAxis
                  type="number"
                  dataKey="bubbleSize"
                  range={[75, 380]}
                  name="Velocity"
                />
                {scatterMeanRevenue > 0 && (
                  <ReferenceLine
                    y={scatterMeanRevenue}
                    stroke="#EA4310"
                    strokeDasharray="5 5"
                    strokeOpacity={0.45}
                  />
                )}
                <RechartsTooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#EA4310', strokeOpacity: 0.5 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const pt = payload[0]?.payload as RevenueScatterPoint | undefined;
                    if (!pt) return null;
                    return (
                      <div className="rounded-2xl bg-[#111111] px-4 py-3 text-xs sm:text-[13px] text-white shadow-xl border border-white/15">
                        <div className="flex items-center gap-2 font-bold text-white mb-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: pt.color }}
                          />
                          <span>{pt.verticalName}</span>
                          <span className="text-neutral-400 font-normal">· {pt.month}</span>
                        </div>
                        <div className="space-y-1 tabular-nums">
                          <div className="flex items-center justify-between gap-5">
                            <span className="text-neutral-300">Monthly Revenue</span>
                            <span className="font-mono font-bold text-white">
                              {formatINR(pt.revenueInr)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-5">
                            <span className="text-neutral-300">Verified Conversions</span>
                            <span className="font-mono font-bold text-emerald-400">
                              {formatCompactNumber(pt.conversions)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                {revenueScatterSeries.map((series, idx) => {
                  const isDimmed =
                    activeScatterIndex !== null && activeScatterIndex !== idx;
                  return (
                    <Scatter
                      key={series.key}
                      name={series.name}
                      data={series.points}
                      fill={series.color}
                      isAnimationActive={false}
                      fillOpacity={isDimmed ? 0.2 : 0.88}
                      stroke={series.color}
                      strokeWidth={activeScatterIndex === idx ? 2.5 : 1.4}
                    />
                  );
                })}
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Interactive Scatter Vertical Breakdown Legend */}
        {revenueScatterSeries.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            {revenueScatterSeries.map((series, idx) => {
              const isSelected = activeScatterIndex === idx;
              return (
                <MotionActionButton
                  key={series.name}
                  type="button"
                  motionPreset="subtle"
                  onMouseEnter={() => setActiveScatterIndex(idx)}
                  onMouseLeave={() => setActiveScatterIndex(null)}
                  onClick={() =>
                    setActiveScatterIndex((prev) => (prev === idx ? null : idx))
                  }
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-left text-sm transition-colors cursor-pointer border',
                    isSelected
                      ? 'border-[#EA4310]/40 bg-[#FFF6F0] dark:bg-[#241B17] shadow-2xs'
                      : 'border-black/[0.04] bg-[#FAFAFA] hover:bg-[#F3F2EF] dark:border-white/[0.08] dark:bg-[#1C1613] dark:hover:bg-[#241C18]'
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 dark:ring-black/40"
                      style={{ backgroundColor: series.color }}
                    />
                    <span className="truncate font-semibold text-[#18181B] dark:text-neutral-100">
                      {series.name}
                    </span>
                  </span>
                  <span className="font-mono text-xs sm:text-[13px] font-bold text-[#52525B] dark:text-neutral-300 tabular-nums shrink-0">
                    {series.sharePct}%
                  </span>
                </MotionActionButton>
              );
            })}
          </div>
        )}
      </motion.div>

      {/* SECTION 4: AUTHENTICATION ACTIVITY LOG MODULE (Last 5 Successful & Failed Login Attempts with Timestamps & Device Identifiers) */}
      <motion.div
        whileHover={{ y: -2 }}
        transition={{ duration: 0.2 }}
        data-testid="dashboard-auth-activity-log"
        className="crosx-bento-item crosx-bento-card rounded-[28px] border border-black/[0.05] bg-white dark:bg-[#16110F] dark:border-white/[0.08] p-6 sm:p-8"
      >
        {/* Header Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-5 border-b border-black/[0.05] dark:border-white/[0.07]">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-lg sm:text-xl font-bold text-[#111111] dark:text-white">
                Authentication Activity Log
              </h3>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3EB] border border-[#EA4310]/20 px-3.5 py-1 text-xs sm:text-[13px] font-semibold text-[#D92D10] dark:bg-[#EA4310]/15 dark:text-[#FB923C] tabular-nums">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{allFilteredAuthAttempts.length} Account Actions</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>{authSummaryCounts.totalSuccess} Succeeded</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 border border-rose-500/20 px-3 py-1 text-xs font-semibold text-[#E11D48] dark:bg-rose-500/15 dark:text-rose-400 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
                <span>{authSummaryCounts.totalFailed} Failed</span>
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              Real-time administrator sign-in and account security audit trail with timestamps and hardware/browser device identifiers
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Status Filter Pills */}
            <div
              role="tablist"
              aria-label="Filter authentication activity log"
              className="inline-flex items-center rounded-full bg-[#F4F3F1] dark:bg-neutral-800/90 p-1 border border-black/[0.04] dark:border-white/10"
            >
              {(
                [
                  { id: 'all', label: 'All Events' },
                  { id: 'success', label: 'Successful' },
                  { id: 'failed', label: 'Failed' },
                ] as const
              ).map((tab) => (
                <MotionActionButton
                  key={tab.id}
                  type="button"
                  motionPreset="subtle"
                  role="tab"
                  aria-selected={authLogFilter === tab.id}
                  data-testid={`auth-log-filter-${tab.id}`}
                  onClick={() => {
                    setAuthLogFilter(tab.id);
                    setAuthLogPage(1);
                  }}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer',
                    authLogFilter === tab.id
                      ? 'bg-[#111111] text-white shadow-xs dark:bg-white dark:text-[#111111]'
                      : 'text-neutral-600 hover:text-[#111111] dark:text-neutral-300 dark:hover:text-white'
                  )}
                >
                  {tab.label}
                </MotionActionButton>
              ))}
            </div>

            <span className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#ECFDF5] border border-emerald-500/25 px-3.5 text-xs sm:text-[13px] font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>CrosX Auth Shield Live</span>
            </span>
          </div>
        </div>

        {/* Last 5 Login Attempts List */}
        <div
          data-testid="auth-activity-log-list"
          className="mt-5 space-y-3"
        >
          {recentAuthAttempts.length === 0 ? (
            <div className="rounded-2xl border border-black/[0.04] bg-[#FAFAFA] dark:bg-neutral-900/60 dark:border-white/[0.05] px-5 py-8 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F3F1] dark:bg-neutral-800 text-neutral-500 mb-2">
                <ShieldCheck className="h-5 w-5 text-[#10B981]" />
              </div>
              <div className="text-sm font-semibold text-[#111111] dark:text-white">
                No Authentication Events Recorded Yet
              </div>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Real sign-in events on{' '}
                <span className="font-mono font-medium text-[#111111] dark:text-white">
                  crosmo.crosx.in
                </span>{' '}
                will appear here automatically.
              </p>
            </div>
          ) : null}
          {recentAuthAttempts.map((attempt: AuthLoginAttemptRecord) => {
            const isSuccess = attempt.status === 'success';
            const { formattedDate, formattedTime } = formatAuthTimestamp(
              attempt.timestamp
            );
            const DeviceIcon =
              attempt.deviceType === 'Hardware Key'
                ? Fingerprint
                : attempt.deviceType === 'Mobile'
                  ? Smartphone
                  : Laptop;
            const methodLabel =
              attempt.authMethod === 'fido2_passkey'
                ? 'FIDO2 Passkey'
                : attempt.authMethod === 'totp_mfa'
                  ? 'TOTP 2FA'
                  : 'Password Vault';

            return (
              <motion.div
                key={attempt.id}
                whileHover={{ scale: 1.003 }}
                data-testid="auth-activity-log-item"
                data-auth-status={attempt.status}
                className={cn(
                  'flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 rounded-2xl px-5 py-4 transition-colors border',
                  isSuccess
                    ? 'bg-[#FAFAFA] hover:bg-[#F4F2EE] border-black/[0.04] dark:bg-neutral-900/70 dark:hover:bg-neutral-800/80 dark:border-white/[0.05]'
                    : 'bg-[#FFF9F8] hover:bg-[#FFF2F0] border-rose-200/70 dark:bg-rose-950/20 dark:hover:bg-rose-950/30 dark:border-rose-500/20'
                )}
              >
                {/* Left: Status Icon + Operator Email / Name + Failure Reason */}
                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                  <div
                    className={cn(
                      'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                      isSuccess
                        ? 'bg-[#ECFDF5] text-[#10B981] dark:bg-[#10B981]/15'
                        : 'bg-[#FFE4E0] text-[#D92D10] dark:bg-[#D92D10]/20'
                    )}
                  >
                    {isSuccess ? (
                      <CheckCircle2 className="h-5 w-5" />
                    ) : (
                      <ShieldAlert className="h-5 w-5" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm sm:text-[15px] font-bold text-[#111111] dark:text-white truncate">
                        {attempt.email}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold',
                          isSuccess
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'bg-rose-50 text-[#D92D10] border border-rose-500/20 dark:bg-rose-500/20 dark:text-rose-300'
                        )}
                      >
                        {isSuccess ? 'Succeeded' : 'Failed'}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F3F1] dark:bg-neutral-800 px-2.5 py-0.5 text-xs font-semibold text-[#52525B] dark:text-neutral-300">
                        <KeyRound className="h-3 w-3 text-[#EA4310]" />
                        <span>{methodLabel}</span>
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs sm:text-[13px] text-neutral-500 dark:text-neutral-400">
                      <span className="font-medium text-[#27272A] dark:text-neutral-300">
                        {attempt.actorName}
                      </span>
                      <span>·</span>
                      <span className="font-mono">{attempt.id}</span>
                      {attempt.failureReason && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-[#D92D10] dark:text-rose-400">
                            {attempt.failureReason}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Device Identifier Badge + IP/Location + Timestamp */}
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-3 sm:gap-4 shrink-0">
                  {/* Device Identifier Pill */}
                  <div
                    data-testid="auth-attempt-device-identifier"
                    className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-[#171210] border border-black/[0.06] dark:border-white/10 px-3.5 py-2 shadow-2xs"
                  >
                    <DeviceIcon className="h-4 w-4 text-[#EA4310] shrink-0" />
                    <div className="text-left">
                      <div className="font-mono text-xs sm:text-[13px] font-semibold text-[#111111] dark:text-neutral-100">
                        {attempt.deviceIdentifier}
                      </div>
                      <div className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                        IP {attempt.ipAddress} · {attempt.location}
                      </div>
                    </div>
                  </div>

                  {/* Timestamp Pill */}
                  <div
                    data-testid="auth-attempt-timestamp"
                    className="inline-flex items-center gap-2 rounded-xl bg-[#F4F3F1] dark:bg-neutral-800/90 px-3.5 py-2 text-right tabular-nums"
                  >
                    <Clock className="h-4 w-4 text-neutral-500 shrink-0" />
                    <div>
                      <div className="font-mono text-xs sm:text-[13px] font-bold text-[#111111] dark:text-white">
                        {formattedDate}
                      </div>
                      <div className="font-mono text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                        {formattedTime}
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Account Actions Pagination */}
        {allFilteredAuthAttempts.length > 0 && (
          <div
            data-testid="dashboard-account-actions-pagination"
            className="mt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]"
          >
            <p className="text-xs sm:text-[13px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums">
              Showing{' '}
              <span className="font-semibold text-[#111111] dark:text-white">
                {(safeAuthLogPage - 1) * AUTH_LOG_PAGE_SIZE + 1}
              </span>
              –
              <span className="font-semibold text-[#111111] dark:text-white">
                {Math.min(
                  safeAuthLogPage * AUTH_LOG_PAGE_SIZE,
                  allFilteredAuthAttempts.length
                )}
              </span>{' '}
              of{' '}
              <span className="font-semibold text-[#111111] dark:text-white">
                {allFilteredAuthAttempts.length}
              </span>{' '}
              events
            </p>
            <div className="flex items-center gap-2">
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                disabled={safeAuthLogPage <= 1}
                onClick={() => setAuthLogPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F4F3F1] disabled:opacity-40 disabled:cursor-not-allowed dark:border-white/10 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </MotionActionButton>
              <span className="px-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums">
                Page {safeAuthLogPage} / {authLogTotalPages}
              </span>
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                disabled={safeAuthLogPage >= authLogTotalPages}
                onClick={() =>
                  setAuthLogPage((p) => Math.min(authLogTotalPages, p + 1))
                }
                className="inline-flex h-8 items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F4F3F1] disabled:opacity-40 disabled:cursor-not-allowed dark:border-white/10 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </MotionActionButton>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
