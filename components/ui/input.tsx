import * as React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex h-11 w-full rounded-2xl border border-black/[0.12] bg-[#FAF8F5] px-4 py-2.5 text-sm sm:text-[15px] font-medium text-[#111111] caret-[#E03609] placeholder:text-[#52525B] placeholder:font-normal focus-visible:bg-white focus-visible:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E03609]/25 focus-visible:border-[#E03609] disabled:cursor-not-allowed disabled:opacity-55 dark:border-white/[0.16] dark:bg-[#201916] dark:text-[#F5F2EE] dark:caret-[#FB7A24] dark:placeholder:text-[#A8A098] dark:focus-visible:bg-[#271F1B] dark:focus-visible:text-white dark:focus-visible:border-[#FB7A24] dark:focus-visible:ring-[#FB7A24]/30',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn(
      'text-sm font-semibold text-[#18181B] dark:text-[#F5F2EE] leading-snug tracking-[0.005em] peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
      className
    )}
    {...props}
  />
));
Label.displayName = LabelPrimitive.Root.displayName;

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        'flex min-h-[104px] w-full rounded-2xl border border-black/[0.12] bg-[#FAF8F5] px-4 py-3 text-sm sm:text-[15px] font-medium text-[#111111] caret-[#E03609] leading-relaxed placeholder:text-[#52525B] placeholder:font-normal focus-visible:bg-white focus-visible:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E03609]/25 focus-visible:border-[#E03609] disabled:cursor-not-allowed disabled:opacity-55 dark:border-white/[0.16] dark:bg-[#201916] dark:text-[#F5F2EE] dark:caret-[#FB7A24] dark:placeholder:text-[#A8A098] dark:focus-visible:bg-[#271F1B] dark:focus-visible:text-white dark:focus-visible:border-[#FB7A24] dark:focus-visible:ring-[#FB7A24]/30',
        className
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = 'Textarea';

export { Input, Label, Textarea };
