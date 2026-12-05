import React from 'react';
import { CheckCircle2, Clock, PauseCircle, AlertTriangle, XCircle, FileEdit, Archive } from 'lucide-react';
import { cn } from '@/lib/utils';

type StatusValue =
  | 'active'
  | 'paused'
  | 'testing'
  | 'flagged'
  | 'draft'
  | 'completed'
  | 'verified'
  | 'pending'
  | 'rejected'
  | 'unique'
  | 'duplicate'
  | 'filtered'
  | 'approved'
  | 'chargeback'
  | 'disabled'
  | 'revoked'
  | 'archived';

interface StatusIndicatorProps {
  status: StatusValue;
  className?: string;
}

export function StatusIndicator({ status, className }: StatusIndicatorProps) {
  const config: Record<
    StatusValue,
    {
      label: string;
      pillClass: string;
      dotClass: string;
      Icon: React.ComponentType<{ className?: string }>;
    }
  > = {
    active: {
      label: 'Active',
      pillClass:
        'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      dotClass: 'bg-[#10B981]',
      Icon: CheckCircle2,
    },
    testing: {
      label: 'Testing',
      pillClass:
        'bg-[#FFF3E6] text-[#D95B16] border border-[#FDBA74]/60 dark:bg-[#E03609]/20 dark:text-[#FB7A24] dark:border-[#E03609]/40',
      dotClass: 'bg-[#F2541B]',
      Icon: Clock,
    },
    flagged: {
      label: 'Flagged',
      pillClass:
        'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dotClass: 'bg-[#EF4444]',
      Icon: AlertTriangle,
    },
    verified: {
      label: 'Verified',
      pillClass:
        'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      dotClass: 'bg-[#10B981]',
      Icon: CheckCircle2,
    },
    approved: {
      label: 'Approved',
      pillClass:
        'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      dotClass: 'bg-[#10B981]',
      Icon: CheckCircle2,
    },
    unique: {
      label: 'Unique',
      pillClass:
        'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      dotClass: 'bg-[#10B981]',
      Icon: CheckCircle2,
    },
    paused: {
      label: 'Paused',
      pillClass:
        'bg-[#FFF3E6] text-[#D95B16] border border-[#FDBA74]/60 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      dotClass: 'bg-[#F59E0B]',
      Icon: PauseCircle,
    },
    pending: {
      label: 'Pending',
      pillClass:
        'bg-[#FFF3E6] text-[#D95B16] border border-[#FDBA74]/60 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      dotClass: 'bg-[#F2541B]',
      Icon: Clock,
    },
    duplicate: {
      label: 'Duplicate',
      pillClass:
        'bg-[#FFF3E6] text-[#D95B16] border border-[#FDBA74]/60 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      dotClass: 'bg-[#F59E0B]',
      Icon: AlertTriangle,
    },
    draft: {
      label: 'Draft',
      pillClass:
        'bg-[#F3EFEA] text-[#52525B] border border-[#E5DFD6] dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700',
      dotClass: 'bg-[#71717A]',
      Icon: FileEdit,
    },
    completed: {
      label: 'Completed',
      pillClass:
        'bg-[#111111] text-white border border-[#111111] dark:bg-white dark:text-[#111111] dark:border-white',
      dotClass: 'bg-[#10B981]',
      Icon: CheckCircle2,
    },
    archived: {
      label: 'Archived',
      pillClass:
        'bg-[#F3EFEA] text-[#71717A] border border-[#E5DFD6] dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700',
      dotClass: 'bg-[#A1A1AA]',
      Icon: Archive,
    },
    disabled: {
      label: 'Disabled',
      pillClass:
        'bg-[#F3EFEA] text-[#71717A] border border-[#E5DFD6] dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700',
      dotClass: 'bg-[#A1A1AA]',
      Icon: PauseCircle,
    },
    rejected: {
      label: 'Rejected',
      pillClass:
        'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dotClass: 'bg-[#EF4444]',
      Icon: XCircle,
    },
    filtered: {
      label: 'Filtered',
      pillClass:
        'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dotClass: 'bg-[#EF4444]',
      Icon: XCircle,
    },
    chargeback: {
      label: 'Chargeback',
      pillClass:
        'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dotClass: 'bg-[#EF4444]',
      Icon: XCircle,
    },
    revoked: {
      label: 'Revoked',
      pillClass:
        'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      dotClass: 'bg-[#EF4444]',
      Icon: XCircle,
    },
  };

  const entry = config[status] || config.draft;
  const Icon = entry.Icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs sm:text-[13px] font-semibold tracking-tight whitespace-nowrap shadow-2xs transition-colors',
        entry.pillClass,
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{entry.label}</span>
    </span>
  );
}
