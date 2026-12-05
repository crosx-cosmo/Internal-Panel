import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'glass';
}

export function Skeleton({
  className,
  variant = 'default',
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        variant === 'glass' ? 'crosx-glass-skeleton' : 'crosx-skeleton',
        'rounded-full',
        className
      )}
      {...props}
    />
  );
}

/**
 * Full-page CrosX Bento Dashboard Skeleton for initial workspace authentication & hydration
 */
export function CrosXWorkspaceSkeleton() {
  return (
    <div
      data-testid="crosx-workspace-skeleton"
      className="min-h-screen w-full bg-[#F5F1EC] dark:bg-[#0D0908] text-[#111111] dark:text-neutral-100 select-none"
    >
      {/* Top Crimson -> Vermilion -> Warm Peach Hero Shell Skeleton */}
      <div className="crosx-hero-shell w-full pb-20 sm:pb-24">
        {/* Top Bar Skeleton */}
        <header className="mx-auto max-w-[1400px] px-4 sm:px-8 pt-4 sm:pt-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton variant="glass" className="h-10 w-10 rounded-full" />
            <Skeleton variant="glass" className="h-9 w-28 rounded-full" />
          </div>

          <div className="hidden lg:flex items-center gap-2 rounded-full bg-black/15 p-1.5 border border-white/10">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton
                key={i}
                variant="glass"
                className={cn(
                  'h-8 rounded-full',
                  i === 0 ? 'w-24 bg-white/25' : 'w-20'
                )}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Skeleton
              variant="glass"
              className="hidden sm:block h-10 w-28 rounded-full"
            />
            <Skeleton variant="glass" className="h-10 w-10 rounded-full" />
            <Skeleton variant="glass" className="h-10 w-10 rounded-full" />
            <Skeleton variant="glass" className="h-10 w-10 rounded-full" />
          </div>
        </header>

        {/* Clean Hero Welcome & Slogan Skeleton */}
        <div className="mx-auto max-w-[1400px] px-4 sm:px-8 pt-6 sm:pt-8 pb-2">
          <div className="max-w-2xl space-y-3">
            <Skeleton variant="glass" className="h-4 w-72 rounded-full" />
            <Skeleton
              variant="glass"
              className="h-11 sm:h-14 w-80 sm:w-[420px] rounded-2xl"
            />
          </div>
        </div>
      </div>

      {/* Overlapping Bento Content Skeleton */}
      <main className="mx-auto max-w-[1400px] w-full px-4 sm:px-8 -mt-12 sm:-mt-14 pb-16 relative z-10">
        <CrosXDashboardBentoSkeleton />
      </main>
    </div>
  );
}

/**
 * Dashboard Bento Grid Skeleton (6 Top KPI Cards + Overview Bar Chart + Recent Transactions & Revenue Performance Pie)
 */
export function CrosXDashboardBentoSkeleton() {
  return (
    <div
      data-testid="crosx-dashboard-bento-skeleton"
      className="space-y-5 select-none"
    >
      {/* 6 Primary CrosX KPI Cards Skeleton on Top */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="crosx-bento-card rounded-[26px] border border-black/[0.04] bg-white dark:bg-[#16110F] dark:border-white/[0.07] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-8 w-8 rounded-full" />
            </div>
            <Skeleton className="h-9 w-40 rounded-xl" />
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-28" />
            </div>
          </div>
        ))}
      </div>

      {/* Full-Width Overview Chart Card Skeleton Under Cards */}
      <div className="crosx-bento-card rounded-[28px] border border-black/[0.04] bg-white dark:bg-[#16110F] dark:border-white/[0.07] p-6 sm:p-7 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-24" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-9 rounded-full" />
          </div>
        </div>

        <div className="mt-3 mb-5">
          <Skeleton className="h-10 w-64 rounded-2xl" />
        </div>

        {/* 36 Vertical Fine Bars Skeleton */}
        <div className="relative h-56 w-full flex items-end justify-between gap-1.5 pt-8 px-2">
          <div className="absolute left-1/2 -translate-x-1/2 top-0 z-10">
            <Skeleton className="h-14 w-48 rounded-[20px]" />
          </div>
          {Array.from({ length: 36 }).map((_, idx) => {
            const heights = [42, 58, 36, 68, 52, 75, 48, 84, 62, 70, 44, 64];
            const h = heights[idx % heights.length];
            return (
              <Skeleton
                key={idx}
                style={{ height: `${h}%` }}
                className="flex-1 rounded-full"
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Inner Operational Module Bento Table & Filter Skeleton
 */
export function CrosXModuleBentoSkeleton() {
  return (
    <div
      data-testid="crosx-module-bento-skeleton"
      className="space-y-4 select-none"
    >
      {/* Header Row Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48 rounded-xl" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-36 rounded-full" />
      </div>

      {/* Filter Toolbar Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-black/[0.04] bg-white/90 p-3.5 dark:border-white/10 dark:bg-[#171210]">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-64 rounded-full" />
          <Skeleton className="h-9 w-36 rounded-full" />
          <Skeleton className="h-9 w-36 rounded-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-9 w-28 rounded-full" />
        </div>
      </div>

      {/* Table Bento Surface Skeleton */}
      <div className="crosx-bento-card overflow-hidden rounded-[26px] border border-black/[0.04] bg-white dark:border-white/10 dark:bg-[#171210]">
        <div className="grid grid-cols-6 gap-4 border-b border-[#EDE8E0] bg-[#FAF7F2] px-5 py-3.5 dark:border-neutral-800 dark:bg-neutral-900/60">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-3.5 w-24" />
          ))}
        </div>
        <div className="divide-y divide-[#F1ECE4] dark:divide-neutral-800/70">
          {Array.from({ length: 6 }).map((_, rIdx) => (
            <div
              key={rIdx}
              className="grid grid-cols-6 gap-4 px-5 py-4 items-center"
            >
              <div className="flex items-center gap-3 col-span-2">
                <Skeleton className="h-8 w-8 rounded-full shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-36" />
                  <Skeleton className="h-2.5 w-24" />
                </div>
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-4 w-24 justify-self-end" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
