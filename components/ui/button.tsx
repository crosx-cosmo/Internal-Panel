'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { motion, useReducedMotion, type Transition } from 'motion/react';
import { cn } from '@/lib/utils';

export type ButtonMotionPreset = 'default' | 'subtle' | 'icon' | 'none';

export const ACTION_BUTTON_SPRING: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 26,
  mass: 0.65,
};

export function getActionButtonMotion(
  preset: ButtonMotionPreset,
  disabled: boolean,
  prefersReducedMotion: boolean
) {
  if (disabled || prefersReducedMotion || preset === 'none') {
    return {
      whileHover: undefined,
      whileTap: undefined,
      transition: undefined,
    };
  }

  if (preset === 'icon') {
    return {
      whileHover: { scale: 1.07, y: -0.5 },
      whileTap: { scale: 0.92, y: 0.5 },
      transition: ACTION_BUTTON_SPRING,
    };
  }

  if (preset === 'subtle') {
    return {
      whileHover: { y: -1, scale: 1.012 },
      whileTap: { scale: 0.965, y: 0 },
      transition: ACTION_BUTTON_SPRING,
    };
  }

  return {
    whileHover: { y: -1.5, scale: 1.018 },
    whileTap: { scale: 0.96, y: 0.5 },
    transition: ACTION_BUTTON_SPRING,
  };
}

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-[color,background-color,border-color,box-shadow,filter,opacity] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E03609]/45 disabled:pointer-events-none disabled:opacity-45 shrink-0 cursor-pointer will-change-transform',
  {
    variants: {
      variant: {
        default:
          'bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] text-white shadow-[0_8px_20px_-6px_rgba(217,45,16,0.45)] hover:shadow-[0_12px_26px_-5px_rgba(217,45,16,0.6)] hover:brightness-105 border border-white/15 dark:from-[#C81E0D] dark:to-[#F2541B]',
        brand:
          'bg-gradient-to-r from-[#9E0E06] via-[#D92D10] to-[#FA681E] text-white shadow-[0_10px_24px_-6px_rgba(217,45,16,0.5)] hover:brightness-105 border border-white/15',
        obsidian:
          'bg-[#111111] text-white hover:bg-[#27272A] shadow-[0_8px_18px_-6px_rgba(0,0,0,0.3)] dark:bg-white dark:text-[#111111]',
        pillWhite:
          'bg-white text-[#111111] hover:bg-[#FAF8F5] shadow-[0_10px_25px_-6px_rgba(64,10,4,0.28)]',
        destructive:
          'bg-gradient-to-r from-[#B91C1C] to-[#EF4444] text-white shadow-[0_6px_16px_-4px_rgba(220,38,38,0.4)] hover:brightness-105',
        outline:
          'border border-[#DDD6CC] bg-[#FAF8F5] text-[#18181B] hover:bg-white hover:border-[#D92D10]/40 hover:text-[#B9160A] shadow-2xs dark:border-neutral-800 dark:bg-[#171210] dark:text-neutral-200 dark:hover:border-[#E03609]/50 dark:hover:bg-neutral-800/80',
        secondary:
          'bg-[#F3EFEA] text-[#18181B] hover:bg-[#EAE3DC] border border-black/[0.05] dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700',
        ghost:
          'text-[#3F3F46] hover:bg-[#F5EFEA] hover:text-[#B9160A] dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white',
        link: 'text-[#D92D10] underline-offset-4 hover:underline dark:text-[#FB7A24]',
      },
      size: {
        default: 'h-10.5 px-5 py-2.5 text-sm',
        sm: 'h-9.5 px-4 text-[13px]',
        lg: 'h-12 px-7 text-base',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  motionPreset?: ButtonMotionPreset;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, motionPreset, disabled, ...props }, ref) => {
    const prefersReducedMotion = Boolean(useReducedMotion());

    if (asChild) {
      return (
        <Slot
          className={cn(
            buttonVariants({ variant, size }),
            'transition-transform duration-150 hover:-translate-y-[1px] active:scale-[0.97]',
            className
          )}
          ref={ref}
          {...props}
        />
      );
    }

    const resolvedPreset: ButtonMotionPreset =
      motionPreset ??
      (variant === 'link'
        ? 'subtle'
        : size === 'icon'
          ? 'icon'
          : 'default');

    const motionProps = getActionButtonMotion(
      resolvedPreset,
      Boolean(disabled),
      prefersReducedMotion
    );

    return (
      <motion.button
        ref={ref}
        disabled={disabled}
        whileHover={motionProps.whileHover}
        whileTap={motionProps.whileTap}
        transition={motionProps.transition}
        className={cn(buttonVariants({ variant, size, className }))}
        {...(props as Record<string, unknown>)}
      />
    );
  }
);
Button.displayName = 'Button';

export interface MotionActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  motionPreset?: ButtonMotionPreset;
}

const MotionActionButton = React.forwardRef<
  HTMLButtonElement,
  MotionActionButtonProps
>(({ className, motionPreset = 'subtle', disabled, ...props }, ref) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const motionProps = getActionButtonMotion(
    motionPreset,
    Boolean(disabled),
    prefersReducedMotion
  );

  return (
    <motion.button
      ref={ref}
      disabled={disabled}
      whileHover={motionProps.whileHover}
      whileTap={motionProps.whileTap}
      transition={motionProps.transition}
      className={cn('will-change-transform', className)}
      {...(props as Record<string, unknown>)}
    />
  );
});
MotionActionButton.displayName = 'MotionActionButton';

export { Button, MotionActionButton, buttonVariants };
