'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Check,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getCurrentLocalTodayIsoDate,
  getCurrentMonthLastDayIsoDate,
} from '@/lib/crosx-logic';

export interface ThemedDatePickerProps {
  id?: string;
  value: string;
  onChange: (nextIsoDate: string) => void;
  minDate?: string;
  maxDate?: string;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const SHORT_MONTH_NAMES = [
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
] as const;

function parseIsoDateParts(iso: string): {
  year: number;
  month: number; // 0-indexed
  day: number;
} | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const [yStr, mStr, dStr] = iso.trim().split('-');
  const year = Number(yStr);
  const month = Number(mStr) - 1;
  const day = Number(dStr);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 0 ||
    month > 11 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  return { year, month, day };
}

function formatPartsToIso(year: number, month0: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatHumanDateLabel(iso: string): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return 'Select Date';
  const dayPadded = String(parts.day).padStart(2, '0');
  const monShort = SHORT_MONTH_NAMES[parts.month] || '';
  return `${dayPadded} ${monShort} ${parts.year}`;
}

export function ThemedDatePicker({
  id,
  value,
  onChange,
  minDate,
  maxDate,
  placeholder = 'Select date',
  disabled = false,
  className,
}: ThemedDatePickerProps) {
  const prefersReducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const todayIso = useMemo(() => getCurrentLocalTodayIsoDate(), []);
  const currentMonthEndIso = useMemo(() => getCurrentMonthLastDayIsoDate(), []);

  const parsedValue = useMemo(() => parseIsoDateParts(value), [value]);
  const parsedToday = useMemo(() => parseIsoDateParts(todayIso), [todayIso]);

  const [viewYear, setViewYear] = useState<number>(
    () => parsedValue?.year ?? parsedToday?.year ?? new Date().getFullYear()
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => parsedValue?.month ?? parsedToday?.month ?? new Date().getMonth()
  );

  // Sync calendar month view when external value changes
  useEffect(() => {
    const p = parseIsoDateParts(value);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
    }
  }, [value]);

  // Close popover on outside click or Escape key
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (evt: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(evt.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const calendarDays = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInCurrentMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: {
      iso: string;
      dayNumber: number;
      inCurrentMonth: boolean;
      isToday: boolean;
      isSelected: boolean;
      isDisabled: boolean;
    }[] = [];

    // Leading days from previous month
    const prevMonthYear = viewMonth === 0 ? viewYear - 1 : viewYear;
    const prevMonthIdx = viewMonth === 0 ? 11 : viewMonth - 1;
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const iso = formatPartsToIso(prevMonthYear, prevMonthIdx, d);
      const isDisabled =
        (Boolean(minDate) && iso < minDate!) ||
        (Boolean(maxDate) && iso > maxDate!);
      cells.push({
        iso,
        dayNumber: d,
        inCurrentMonth: false,
        isToday: iso === todayIso,
        isSelected: iso === value,
        isDisabled,
      });
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const iso = formatPartsToIso(viewYear, viewMonth, d);
      const isDisabled =
        (Boolean(minDate) && iso < minDate!) ||
        (Boolean(maxDate) && iso > maxDate!);
      cells.push({
        iso,
        dayNumber: d,
        inCurrentMonth: true,
        isToday: iso === todayIso,
        isSelected: iso === value,
        isDisabled,
      });
    }

    // Trailing days for next month to fill 42 cells (6 rows)
    const nextMonthYear = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextMonthIdx = viewMonth === 11 ? 0 : viewMonth + 1;
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const iso = formatPartsToIso(nextMonthYear, nextMonthIdx, d);
      const isDisabled =
        (Boolean(minDate) && iso < minDate!) ||
        (Boolean(maxDate) && iso > maxDate!);
      cells.push({
        iso,
        dayNumber: d,
        inCurrentMonth: false,
        isToday: iso === todayIso,
        isSelected: iso === value,
        isDisabled,
      });
    }

    return cells;
  }, [viewYear, viewMonth, value, todayIso, minDate, maxDate]);

  const viewedMonthLastDayIso = useMemo(() => {
    const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
    return formatPartsToIso(viewYear, viewMonth, lastDay);
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectIso = (iso: string) => {
    if (minDate && iso < minDate) return;
    if (maxDate && iso > maxDate) return;
    onChange(iso);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      {/* Trigger Button */}
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={cn(
          'group flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-all duration-150 cursor-pointer',
          open
            ? 'border-[#E03609] bg-white ring-2 ring-[#E03609]/20 dark:border-[#E03609] dark:bg-[#0F1623]'
            : 'border-slate-200 bg-white hover:border-[#E03609]/60 dark:border-slate-800 dark:bg-[#0F1623] dark:hover:border-[#E03609]/60',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-[#E03609] dark:text-[#FB7A24]" />
          {parsedValue ? (
            <span className="font-semibold text-slate-900 dark:text-white truncate">
              {formatHumanDateLabel(value)}
            </span>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {parsedValue && (
            <span className="rounded bg-[#FFF3EC] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#D92D10] dark:bg-[#E03609]/15 dark:text-[#FB7A24]">
              {value}
            </span>
          )}
        </div>
      </button>

      {/* Theme-Based Animated Calendar Popover */}
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Theme calendar date picker"
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 6, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 4, scale: 0.98 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.16,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="absolute left-0 z-50 mt-2 w-[296px] sm:w-[312px] rounded-2xl border border-slate-200/90 bg-white/98 p-3.5 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22)] backdrop-blur-xl dark:border-slate-800 dark:bg-[#0F1623]/98"
          >
            {/* Quick Theme Presets Bar */}
            <div className="mb-3 flex items-center justify-between gap-1.5 border-b border-slate-100 pb-2.5 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => handleSelectIso(todayIso)}
                className={cn(
                  'inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                  value === todayIso
                    ? 'border-[#E03609] bg-[#FFF3EC] text-[#D92D10] dark:bg-[#E03609]/20 dark:text-[#FB7A24]'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-[#E03609]/50 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-300'
                )}
              >
                <Sparkles className="h-3 w-3 text-[#E03609]" />
                <span>Today ({todayIso.slice(8, 10)})</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectIso(viewedMonthLastDayIso)}
                className={cn(
                  'inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                  value === viewedMonthLastDayIso || value === currentMonthEndIso
                    ? 'border-[#E03609] bg-[#FFF3EC] text-[#D92D10] dark:bg-[#E03609]/20 dark:text-[#FB7A24]'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-[#E03609]/50 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-300'
                )}
              >
                <Check className="h-3 w-3 text-[#E03609]" />
                <span>Month End ({viewedMonthLastDayIso.slice(8, 10)})</span>
              </button>
            </div>

            {/* Month & Year Navigation Header */}
            <div className="mb-2.5 flex items-center justify-between px-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={handlePrevMonth}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-[#E03609] hover:text-[#E03609] dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-300 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>

              <div className="font-display text-xs font-bold tracking-tight text-slate-900 dark:text-white">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </div>

              <button
                type="button"
                aria-label="Next month"
                onClick={handleNextMonth}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-[#E03609] hover:text-[#E03609] dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-300 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Weekday Header Row */}
            <div className="mb-1 grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="py-1 font-mono text-[10px] font-semibold uppercase text-slate-400 dark:text-slate-500"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* 42-Day Calendar Matrix */}
            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell) => (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={cell.isDisabled}
                  onClick={() => handleSelectIso(cell.iso)}
                  className={cn(
                    'relative flex h-8 w-full items-center justify-center rounded-lg font-mono text-xs transition-all duration-120 cursor-pointer',
                    cell.isSelected
                      ? 'bg-gradient-to-br from-[#FF4D12] to-[#E02800] font-bold text-white shadow-[0_4px_12px_-2px_rgba(224,54,9,0.45)]'
                      : cell.isToday
                        ? 'border border-[#E03609]/60 bg-[#FFF3EC]/70 font-bold text-[#D92D10] dark:bg-[#E03609]/15 dark:text-[#FB7A24]'
                        : cell.inCurrentMonth
                          ? 'text-slate-700 hover:bg-[#FFF3EC] hover:text-[#D92D10] dark:text-slate-200 dark:hover:bg-slate-800'
                          : 'text-slate-300 hover:bg-slate-100 dark:text-slate-600 dark:hover:bg-slate-800/50',
                    cell.isDisabled &&
                      'opacity-30 cursor-not-allowed hover:bg-transparent'
                  )}
                >
                  <span>{cell.dayNumber}</span>
                </button>
              ))}
            </div>

            {/* Footer Status Bar */}
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-400 dark:border-slate-800/80">
              <span>Selected: {value || 'None'}</span>
              <span className="font-mono text-[#D92D10] dark:text-[#FB7A24]">
                Today: {todayIso}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
