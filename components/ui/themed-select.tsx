'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronDown, Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ThemedSelectVariant = 'crosx' | 'coral' | 'cobalt' | 'obsidian';

export interface SelectOption {
  label: string;
  value: string;
  description?: string;
  badge?: string;
}

export interface ThemedSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  prefixLabel?: string;
  prefixIcon?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'default';
  themeVariant?: ThemedSelectVariant;
  className?: string;
  triggerClassName?: string;
}

const THEME_TOKENS: Record<
  ThemedSelectVariant,
  {
    trigger: string;
    triggerOpen: string;
    prefixIcon: string;
    prefixLabel: string;
    selectedText: string;
    placeholderText: string;
    triggerBadge: string;
    chevron: string;
    chevronOpen: string;
    content: string;
    searchBox: string;
    searchIcon: string;
    searchInput: string;
    optionSelected: string;
    optionFocused: string;
    optionIdle: string;
    optionBadgeSelected: string;
    optionBadgeIdle: string;
    optionDescription: string;
    checkCircle: string;
    emptyText: string;
  }
> = {
  crosx: {
    trigger:
      'rounded-full border-black/[0.08] bg-[#FAF8F5] text-[#111111] hover:border-[#D92D10]/40 hover:bg-white focus-visible:ring-[#E03609]/30 focus-visible:border-[#E03609] dark:border-white/[0.12] dark:bg-[#1B1512] dark:text-[#F8FAFC] dark:hover:border-[#FB7A24]/55 dark:hover:bg-[#241C18]',
    triggerOpen:
      'border-[#E03609]/65 bg-white ring-2 ring-[#E03609]/18 dark:border-[#FB7A24]/75 dark:bg-[#241C18] dark:ring-[#FB7A24]/25',
    prefixIcon: 'text-[#D95B16] dark:text-[#FB7A24]',
    prefixLabel: 'text-[#52525B] dark:text-neutral-400',
    selectedText: 'text-[#111111] dark:text-neutral-100',
    placeholderText: 'text-[#71717A] dark:text-neutral-400',
    triggerBadge:
      'bg-[#FFF3E6] text-[#D95B16] dark:bg-[#E03609]/22 dark:text-[#FB7A24]',
    chevron:
      'text-[#52525B] group-hover:text-[#111111] dark:text-neutral-400 dark:group-hover:text-white',
    chevronOpen: 'rotate-180 text-[#E03609] dark:text-[#FB7A24]',
    content:
      'border-black/[0.06] bg-white/98 text-[#111111] shadow-[0_24px_50px_-12px_rgba(36,10,4,0.22)] dark:border-white/[0.09] dark:bg-[#171210]/98 dark:text-neutral-100 dark:shadow-[0_24px_50px_-12px_rgba(0,0,0,0.65)]',
    searchBox:
      'bg-[#F6F3EE] border-black/[0.05] dark:bg-[#221A16] dark:border-white/[0.08]',
    searchIcon: 'text-[#D95B16] dark:text-[#FB7A24]',
    searchInput:
      'text-[#111111] placeholder:text-[#71717A] dark:text-neutral-100 dark:placeholder:text-neutral-500',
    optionSelected:
      'bg-gradient-to-r from-[#FFF1E8] to-[#FFF8F3] font-semibold text-[#B9160A] border border-[#F2541B]/28 dark:from-[#E03609]/25 dark:to-[#E03609]/10 dark:text-[#FB7A24] dark:border-[#FB7A24]/30',
    optionFocused:
      'bg-[#F6F2EC] text-[#111111] border border-transparent dark:bg-[#261E19] dark:text-white',
    optionIdle:
      'text-[#27272A] border border-transparent hover:bg-[#F6F2EC] dark:text-neutral-200 dark:hover:bg-[#261E19]',
    optionBadgeSelected: 'bg-[#E03609] text-white',
    optionBadgeIdle:
      'bg-[#F2EDE7] text-[#3F3F46] dark:bg-neutral-800 dark:text-neutral-300',
    optionDescription: 'text-[#52525B] dark:text-neutral-400',
    checkCircle:
      'bg-gradient-to-br from-[#B9160A] to-[#F2541B] text-white shadow-2xs',
    emptyText: 'text-[#71717A] dark:text-neutral-400',
  },
  coral: {
    trigger:
      'rounded-2xl border-black/[0.1] bg-[#FAFAF8] text-[#111111] hover:border-[#FF4514]/45 hover:bg-white focus-visible:ring-[#FF4514]/25 focus-visible:border-[#FF4514]',
    triggerOpen: 'border-[#FF4514]/70 bg-white ring-2 ring-[#FF4514]/15',
    prefixIcon: 'text-[#FF4514]',
    prefixLabel: 'text-neutral-500',
    selectedText: 'text-[#111111]',
    placeholderText: 'text-neutral-400',
    triggerBadge: 'bg-[#FFF0EA] text-[#FF4514]',
    chevron: 'text-neutral-500 group-hover:text-[#111111]',
    chevronOpen: 'rotate-180 text-[#FF4514]',
    content:
      'border-black/[0.08] bg-white/98 text-[#111111] shadow-[0_24px_50px_-12px_rgba(255,69,20,0.18)]',
    searchBox: 'bg-[#F8F5F2] border-black/[0.06]',
    searchIcon: 'text-[#FF4514]',
    searchInput: 'text-[#111111] placeholder:text-neutral-400',
    optionSelected:
      'bg-gradient-to-r from-[#FFF0EA] to-[#FFF7F3] font-semibold text-[#D6330A] border border-[#FF4514]/30',
    optionFocused: 'bg-[#F6F3EF] text-[#111111] border border-transparent',
    optionIdle:
      'text-neutral-700 border border-transparent hover:bg-[#F6F3EF]',
    optionBadgeSelected: 'bg-[#FF4514] text-white',
    optionBadgeIdle: 'bg-[#F2EDE7] text-neutral-600',
    optionDescription: 'text-neutral-500',
    checkCircle: 'bg-[#FF4514] text-white shadow-2xs',
    emptyText: 'text-neutral-500',
  },
  cobalt: {
    trigger:
      'rounded-2xl border-[#1B5CFF]/20 bg-[#F4F7FF] text-[#0B0D12] hover:border-[#1B5CFF]/50 hover:bg-white focus-visible:ring-[#1B5CFF]/25 focus-visible:border-[#1B5CFF]',
    triggerOpen: 'border-[#1B5CFF]/75 bg-white ring-2 ring-[#1B5CFF]/15',
    prefixIcon: 'text-[#1B5CFF]',
    prefixLabel: 'text-slate-500',
    selectedText: 'text-[#0B0D12]',
    placeholderText: 'text-slate-400',
    triggerBadge: 'bg-[#E9F0FF] text-[#1B5CFF]',
    chevron: 'text-slate-500 group-hover:text-[#0B0D12]',
    chevronOpen: 'rotate-180 text-[#1B5CFF]',
    content:
      'border-[#1B5CFF]/15 bg-white/98 text-[#0B0D12] shadow-[0_24px_50px_-12px_rgba(27,92,255,0.2)]',
    searchBox: 'bg-[#F1F5FF] border-[#1B5CFF]/15',
    searchIcon: 'text-[#1B5CFF]',
    searchInput: 'text-[#0B0D12] placeholder:text-slate-400',
    optionSelected:
      'bg-gradient-to-r from-[#EAF0FF] to-[#F5F8FF] font-semibold text-[#1346CC] border border-[#1B5CFF]/30',
    optionFocused: 'bg-[#F1F5FF] text-[#0B0D12] border border-transparent',
    optionIdle: 'text-slate-700 border border-transparent hover:bg-[#F1F5FF]',
    optionBadgeSelected: 'bg-[#1B5CFF] text-white',
    optionBadgeIdle: 'bg-[#E9EEF8] text-slate-600',
    optionDescription: 'text-slate-500',
    checkCircle: 'bg-[#1B5CFF] text-white shadow-2xs',
    emptyText: 'text-slate-500',
  },
  obsidian: {
    trigger:
      'rounded-2xl border-white/[0.14] bg-[#11151B] text-white hover:border-emerald-400/50 hover:bg-[#161C24] focus-visible:ring-emerald-400/25 focus-visible:border-emerald-400',
    triggerOpen: 'border-emerald-400/75 bg-[#161C24] ring-2 ring-emerald-400/20',
    prefixIcon: 'text-emerald-400',
    prefixLabel: 'text-neutral-400',
    selectedText: 'text-white',
    placeholderText: 'text-neutral-500',
    triggerBadge: 'bg-emerald-500/15 text-emerald-300',
    chevron: 'text-neutral-400 group-hover:text-white',
    chevronOpen: 'rotate-180 text-emerald-400',
    content:
      'border-white/[0.12] bg-[#0F1319]/98 text-white shadow-[0_24px_54px_-12px_rgba(0,0,0,0.8)]',
    searchBox: 'bg-white/[0.06] border-white/[0.09]',
    searchIcon: 'text-emerald-400',
    searchInput: 'text-white placeholder:text-neutral-500',
    optionSelected:
      'bg-gradient-to-r from-emerald-500/20 to-emerald-500/10 font-semibold text-emerald-300 border border-emerald-400/35',
    optionFocused: 'bg-white/[0.08] text-white border border-transparent',
    optionIdle:
      'text-neutral-300 border border-transparent hover:bg-white/[0.07] hover:text-white',
    optionBadgeSelected: 'bg-emerald-500 text-black',
    optionBadgeIdle: 'bg-white/[0.08] text-neutral-300',
    optionDescription: 'text-neutral-400',
    checkCircle: 'bg-emerald-400 text-black shadow-2xs',
    emptyText: 'text-neutral-400',
  },
};

export function ThemedSelect({
  id,
  ariaLabel,
  value,
  onValueChange,
  options,
  placeholder = 'Select option...',
  prefixLabel,
  prefixIcon,
  searchable,
  searchPlaceholder = 'Search options...',
  disabled = false,
  size = 'default',
  themeVariant = 'crosx',
  className,
  triggerClassName,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prefersReducedMotion = Boolean(useReducedMotion());

  const tokens = THEME_TOKENS[themeVariant] || THEME_TOKENS.crosx;
  const shouldShowSearch = searchable ?? options.length > 5;

  // O(1) lookup map for selected option & index
  const optionLookup = useMemo(() => {
    const byValue = new Map<string, { option: SelectOption; index: number }>();
    for (let i = 0; i < options.length; i++) {
      byValue.set(options[i].value, { option: options[i], index: i });
    }
    return byValue;
  }, [options]);

  const selectedOption = optionLookup.get(value)?.option;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.badge && opt.badge.toLowerCase().includes(q)) ||
        (opt.description && opt.description.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const node = optionRefs.current[focusedIndex];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [open, focusedIndex]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setQuery('');
      const idx = optionLookup.get(value)?.index ?? 0;
      setFocusedIndex(idx);
      if (shouldShowSearch) {
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    }
  };

  const handleSelect = (val: string) => {
    onValueChange(val);
    handleOpenChange(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        handleOpenChange(true);
      } else {
        setFocusedIndex((prev) =>
          filteredOptions.length > 0 ? (prev + 1) % filteredOptions.length : 0
        );
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        handleOpenChange(true);
      } else {
        setFocusedIndex((prev) =>
          filteredOptions.length > 0
            ? (prev - 1 + filteredOptions.length) % filteredOptions.length
            : 0
        );
      }
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      setFocusedIndex(0);
    } else if (e.key === 'End' && open && filteredOptions.length > 0) {
      e.preventDefault();
      setFocusedIndex(filteredOptions.length - 1);
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      const target = filteredOptions[focusedIndex];
      if (target) {
        handleSelect(target.value);
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      handleOpenChange(false);
    }
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={id ? `${id}-listbox` : undefined}
          aria-label={ariaLabel || prefixLabel || placeholder}
          disabled={disabled}
          onKeyDown={handleKeyDown}
          className={cn(
            'group inline-flex w-full items-center justify-between gap-2.5 border text-left font-medium shadow-2xs transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap active:scale-[0.992]',
            tokens.trigger,
            open && tokens.triggerOpen,
            size === 'sm' ? 'h-10 px-4 text-[13px]' : 'h-11 px-4.5 text-sm',
            triggerClassName,
            className
          )}
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            {prefixIcon && (
              <span className={cn('shrink-0', tokens.prefixIcon)}>
                {prefixIcon}
              </span>
            )}
            {prefixLabel && (
              <span className={cn('text-[13px] font-medium shrink-0', tokens.prefixLabel)}>
                {prefixLabel}:
              </span>
            )}
            <span
              className={cn(
                'truncate font-semibold',
                selectedOption ? tokens.selectedText : cn('font-normal', tokens.placeholderText)
              )}
            >
              {selectedOption ? selectedOption.label : placeholder}
            </span>
            {selectedOption?.badge && (
              <span
                className={cn(
                  'hidden sm:inline-flex shrink-0 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold',
                  tokens.triggerBadge
                )}
              >
                {selectedOption.badge}
              </span>
            )}
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 transition-transform duration-200',
              tokens.chevron,
              open && tokens.chevronOpen
            )}
          />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onKeyDown={handleKeyDown}
          asChild
        >
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -4, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'z-[70] w-[var(--radix-popover-trigger-width)] min-w-[250px] max-w-[calc(100vw-1.5rem)] sm:max-w-[540px] overflow-hidden rounded-[22px] border backdrop-blur-xl p-2 outline-none focus:outline-none focus-visible:outline-none',
              tokens.content
            )}
          >
            {shouldShowSearch && (
              <div
                className={cn(
                  'mb-1.5 flex items-center gap-2 rounded-xl border px-3.5 py-2.5',
                  tokens.searchBox
                )}
              >
                <Search className={cn('h-4 w-4 shrink-0', tokens.searchIcon)} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setFocusedIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  className={cn(
                    'w-full bg-transparent text-sm focus:outline-none',
                    tokens.searchInput
                  )}
                />
              </div>
            )}

            <div
              id={id ? `${id}-listbox` : undefined}
              role="listbox"
              aria-label={ariaLabel || prefixLabel || placeholder}
              className="max-h-72 overflow-y-auto py-0.5 space-y-1"
            >
              {filteredOptions.length === 0 ? (
                <div className={cn('px-3.5 py-5 text-center text-sm', tokens.emptyText)}>
                  No matching options
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isFocused = idx === focusedIndex;
                  return (
                    <button
                      key={opt.value}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setFocusedIndex(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors duration-100 cursor-pointer',
                        isSelected
                          ? tokens.optionSelected
                          : isFocused
                            ? tokens.optionFocused
                            : tokens.optionIdle
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">
                            {opt.label}
                          </span>
                          {opt.badge && (
                            <span
                              className={cn(
                                'shrink-0 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold',
                                isSelected
                                  ? tokens.optionBadgeSelected
                                  : tokens.optionBadgeIdle
                              )}
                            >
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.description && (
                          <div
                            className={cn(
                              'mt-0.5 truncate text-xs font-normal',
                              tokens.optionDescription
                            )}
                          >
                            {opt.description}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <span
                          className={cn(
                            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                            tokens.checkCircle
                          )}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
