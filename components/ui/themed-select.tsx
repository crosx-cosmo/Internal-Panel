'use client';

import React, { useState, useMemo, useRef } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { ChevronDown, Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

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
  className?: string;
  triggerClassName?: string;
}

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
  className,
  triggerClassName,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const shouldShowSearch = searchable ?? options.length > 5;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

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

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setQuery('');
      const idx = options.findIndex((o) => o.value === value);
      setFocusedIndex(idx >= 0 ? idx : 0);
      if (shouldShowSearch) {
        setTimeout(() => searchInputRef.current?.focus(), 10);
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
            'group inline-flex w-full items-center justify-between gap-2.5 rounded-full border border-black/[0.08] bg-[#FAF8F5] text-left font-medium text-[#111111] shadow-2xs transition-colors duration-150 hover:border-[#D92D10]/35 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E03609]/30 focus-visible:border-[#E03609] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.14] dark:bg-[#1B1512] dark:text-[#F8FAFC] dark:hover:border-[#FB7A24]/50 dark:hover:bg-[#241C18] cursor-pointer whitespace-nowrap',
            open &&
              'border-[#E03609]/60 bg-white ring-2 ring-[#E03609]/15 dark:border-[#FB7A24]/70 dark:bg-[#241C18] dark:ring-[#FB7A24]/25',
            size === 'sm' ? 'h-10 px-4 text-[13px]' : 'h-11 px-4.5 text-sm',
            triggerClassName,
            className
          )}
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            {prefixIcon && (
              <span className="text-[#D95B16] dark:text-[#FB7A24] shrink-0">
                {prefixIcon}
              </span>
            )}
            {prefixLabel && (
              <span className="text-[13px] font-medium text-[#52525B] dark:text-neutral-400 shrink-0">
                {prefixLabel}:
              </span>
            )}
            <span
              className={cn(
                'truncate font-semibold',
                selectedOption
                  ? 'text-[#111111] dark:text-neutral-100'
                  : 'text-[#71717A] font-normal dark:text-neutral-400'
              )}
            >
              {selectedOption ? selectedOption.label : placeholder}
            </span>
            {selectedOption?.badge && (
              <span className="hidden sm:inline-flex shrink-0 rounded-full bg-[#FFF3E6] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#D95B16] dark:bg-[#E03609]/20 dark:text-[#FB7A24]">
                {selectedOption.badge}
              </span>
            )}
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-[#52525B] transition-transform duration-200 group-hover:text-[#111111] dark:text-neutral-400 dark:group-hover:text-white',
              open && 'rotate-180 text-[#E03609] dark:text-[#FB7A24]'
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
          className="z-[70] w-[var(--radix-popover-trigger-width)] min-w-[250px] max-w-[calc(100vw-1.5rem)] sm:max-w-[540px] overflow-hidden rounded-[22px] border border-black/[0.04] bg-white/98 backdrop-blur-xl p-2 text-[#111111] shadow-[0_24px_50px_-12px_rgba(36,10,4,0.22)] duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 dark:border-white/[0.07] dark:bg-[#171210] dark:text-neutral-100"
        >
          {shouldShowSearch && (
            <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-[#F6F3EE] px-3.5 py-2.5 border border-black/[0.04] dark:bg-neutral-900 dark:border-white/[0.06]">
              <Search className="h-4 w-4 text-[#D95B16] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFocusedIndex(0);
                }}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-sm text-[#111111] placeholder:text-[#71717A] focus:outline-none dark:text-neutral-100"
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
              <div className="px-3.5 py-5 text-center text-sm text-[#71717A] dark:text-neutral-400">
                No matching options
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isFocused = idx === focusedIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setFocusedIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm transition-all cursor-pointer',
                      isSelected
                        ? 'bg-gradient-to-r from-[#FFF1E8] to-[#FFF8F3] font-semibold text-[#B9160A] border border-[#F2541B]/25 dark:from-[#E03609]/25 dark:to-[#E03609]/10 dark:text-[#FB7A24]'
                        : isFocused
                          ? 'bg-[#F6F2EC] text-[#111111] dark:bg-neutral-800/80 dark:text-white'
                          : 'text-[#27272A] hover:bg-[#F6F2EC] dark:text-neutral-200 dark:hover:bg-neutral-800/60'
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
                                ? 'bg-[#E03609] text-white'
                                : 'bg-[#F2EDE7] text-[#3F3F46] dark:bg-neutral-800 dark:text-neutral-300'
                            )}
                          >
                            {opt.badge}
                          </span>
                        )}
                      </div>
                      {opt.description && (
                        <div className="mt-0.5 truncate text-xs font-normal text-[#52525B] dark:text-neutral-400">
                          {opt.description}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E03609] text-white shadow-2xs">
                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
