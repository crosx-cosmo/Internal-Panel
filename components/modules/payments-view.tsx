'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { type ColumnDef } from '@tanstack/react-table';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RotateCcw,
  Plus,
  Eye,
  Play,
  ShieldCheck,
  FileCheck2,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCrosXStore } from '@/lib/store-context';
import { getClientSessionHeaders } from '@/lib/auth-rbac';
import {
  calculatePaymentSummaryMetrics,
  formatINR,
  buildPaymentIdempotencyKey,
  type PaymentRecord,
  type PaymentRecipientType,
  type PaymentMethodType,
  type PaymentExecutionEnvironment,
  type SupportedCurrency,
} from '@/lib/crosx-logic';
import { DataTable } from '@/components/shared/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function PaymentsView() {
  const {
    payments,
    campaigns,
    conversions,
    referrals,
    profile,
    createEligiblePayment,
    executePaymentAction,
  } = useCrosXStore();

  const [gatewayInfo, setGatewayInfo] = useState<{
    providerConfigured: boolean;
    mode: PaymentExecutionEnvironment;
    providerLabel: string;
    webhookVerificationConfigured: boolean;
  }>({
    providerConfigured: false,
    mode: 'sandbox_mock',
    providerLabel: 'CrosX Payout Gateway (Test Verification Mode)',
    webhookVerificationConfigured: false,
  });

  useEffect(() => {
    let active = true;
    fetch('/api/earning/payments', {
      headers: getClientSessionHeaders(),
    })
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.ok && data.gateway) {
          setGatewayInfo(data.gateway);
        }
      })
      .catch(() => {
        // fallback to default sandbox status
      });
    return () => {
      active = false;
    };
  }, []);

  // Detail modal state
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const selectedPayment = useMemo(
    () => payments.find((p) => p.id === selectedPaymentId) ?? null,
    [payments, selectedPaymentId]
  );

  // Action confirmation modal state
  const [actionModal, setActionModal] = useState<{
    open: boolean;
    payment: PaymentRecord | null;
    action: 'initiate_payout' | 'retry_payout' | 'reconcile_payment' | 'reverse_payment';
    executionMode: PaymentExecutionEnvironment;
    gatewayReference: string;
    notes: string;
  }>({
    open: false,
    payment: null,
    action: 'initiate_payout',
    executionMode: 'sandbox_mock',
    gatewayReference: '',
    notes: '',
  });
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  // Create Eligible Payout modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newRecipientType, setNewRecipientType] =
    useState<PaymentRecipientType>('User');
  const [newCampaignId, setNewCampaignId] = useState<string>(
    campaigns[0]?.id || 'CMP-8492'
  );
  const [newRelatedConversionId, setNewRelatedConversionId] =
    useState<string>('');
  const [newRecipientName, setNewRecipientName] = useState<string>('');
  const [newRecipientIdentifier, setNewRecipientIdentifier] =
    useState<string>('');
  const [newPaymentMethod, setNewPaymentMethod] =
    useState<PaymentMethodType>('UPI');
  const [newSourceAmount, setNewSourceAmount] = useState<string>('3570');
  const [newSourceCurrency, setNewSourceCurrency] =
    useState<SupportedCurrency>('INR');
  const [createError, setCreateError] = useState<string | null>(null);

  const metrics = useMemo(
    () => calculatePaymentSummaryMetrics(payments),
    [payments]
  );

  const openActionDialog = (
    payment: PaymentRecord,
    action: 'initiate_payout' | 'retry_payout' | 'reconcile_payment' | 'reverse_payment'
  ) => {
    setActionModal({
      open: true,
      payment,
      action,
      executionMode:
        action === 'reconcile_payment' ? 'live_reconciled' : 'sandbox_mock',
      gatewayReference:
        action === 'reconcile_payment'
          ? `UTR-${Math.floor(400000000000 + Math.random() * 500000000000)}`
          : action === 'reverse_payment'
            ? `REV-${payment.gatewayReference || payment.id}`
            : '',
      notes: '',
    });
  };

  const handleConfirmFinancialAction = async () => {
    if (!actionModal.payment || isSubmittingAction) return;
    setIsSubmittingAction(true);
    try {
      const res = await executePaymentAction({
        paymentId: actionModal.payment.id,
        action: actionModal.action,
        executionMode: actionModal.executionMode,
        gatewayReference: actionModal.gatewayReference,
        notes: actionModal.notes,
      });

      if (!res.ok) {
        toast.error(res.message);
      } else {
        toast.success(res.message);
        setActionModal((prev) => ({ ...prev, open: false, payment: null }));
      }
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleCreateEligiblePayout = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const parsedAmount = Number(newSourceAmount);
    if (!newRecipientName.trim() || !newRecipientIdentifier.trim()) {
      setCreateError('Recipient Name and Recipient Account / UPI Identifier are required.');
      return;
    }

    const result = createEligiblePayment({
      recipientName: newRecipientName,
      recipientIdentifier: newRecipientIdentifier,
      recipientType: newRecipientType,
      campaignId: newCampaignId,
      relatedConversionId: newRelatedConversionId,
      paymentMethod: newPaymentMethod,
      sourceAmount: parsedAmount,
      sourceCurrency: newSourceCurrency,
    });

    if (!result.ok) {
      setCreateError(result.validation.reason);
      toast.error(result.validation.reason);
      return;
    }

    toast.success(
      `Created eligible ${newRecipientType} payout ${result.record?.id} (${formatINR(result.record?.amountInr || 0, { minimumFractionDigits: 2 })})`
    );
    setCreateModalOpen(false);
    setNewRelatedConversionId('');
    setNewRecipientName('');
    setNewRecipientIdentifier('');
  };

  // Eligible quick-select options for the Create Payout modal
  const eligibleReferenceOptions = useMemo(() => {
    if (newRecipientType === 'User') {
      return conversions
        .filter(
          (c) =>
            (c.status || '').toLowerCase() === 'approved' &&
            c.isPayableEvent !== false &&
            Number(c.payout || 0) > 0
        )
        .map((c) => {
          const alreadyExists = payments.some(
            (p) =>
              p.status !== 'Reversed' &&
              p.recipientType === 'User' &&
              p.relatedConversionId.toLowerCase() ===
                c.conversionId.toLowerCase()
          );
          return {
            id: c.conversionId,
            campaignId: c.campaignId,
            label: `${c.conversionId} · ${c.campaignId} (${c.eventType}) — ${c.sourceCurrency} ${c.payout}${alreadyExists ? ' [Already Queued/Paid]' : ' [Eligible]'}`,
            amount: c.payout,
            currency: c.sourceCurrency,
            alreadyExists,
            referrerName: undefined as string | undefined,
            referrerEmail: undefined as string | undefined,
          };
        });
    }
    return referrals
      .filter((r) => r.status === 'approved' && r.conversionCompleted)
      .map((r) => {
        const alreadyExists = payments.some(
          (p) =>
            p.status !== 'Reversed' &&
            p.recipientType === 'Referral' &&
            p.relatedConversionId.toLowerCase() === r.id.toLowerCase()
        );
        return {
          id: r.id,
          campaignId: r.campaignId,
          label: `${r.id} · ${r.referrerName} (${r.campaignId}) — ${r.currency} ${r.payoutAmount}${alreadyExists ? ' [Already Queued/Paid]' : ' [Eligible]'}`,
          amount: r.payoutAmount,
          currency: r.currency,
          alreadyExists,
          referrerName: r.referrerName,
          referrerEmail: `${r.referrerId} · ${r.referrerEmail}`,
        };
      });
  }, [newRecipientType, conversions, referrals, payments]);

  const paymentColumns = useMemo<ColumnDef<PaymentRecord, unknown>[]>(
    () => [
      {
        accessorKey: 'id',
        header: 'Payment ID',
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {row.original.id}
            </div>
            <div
              className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[145px]"
              title={row.original.idempotencyKey}
            >
              {row.original.idempotencyKey}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'recipientName',
        header: 'Recipient',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {row.original.recipientName}
            </div>
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {row.original.recipientIdentifier}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'recipientType',
        header: 'Recipient Type',
        cell: ({ row }) => {
          const isReferral = row.original.recipientType === 'Referral';
          return (
            <span
              className={cn(
                'font-mono text-xs font-semibold',
                isReferral
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-[#D92D10] dark:text-[#FB7A24]'
              )}
            >
              {row.original.recipientType}
            </span>
          );
        },
      },
      {
        accessorKey: 'campaignName',
        header: 'Campaign / Offer ID',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
              {row.original.campaignName}
            </div>
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {row.original.campaignId} · {row.original.offerId}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'relatedConversionId',
        header: 'Related Conversion ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
            {row.original.relatedConversionId}
          </span>
        ),
      },
      {
        accessorKey: 'paymentMethod',
        header: 'Payment Method',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
            {row.original.paymentMethod}
          </span>
        ),
      },
      {
        accessorKey: 'amountInr',
        header: 'Amount (INR)',
        cell: ({ row }) => (
          <div className="tabular-nums">
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {formatINR(row.original.amountInr, { minimumFractionDigits: 2 })}
            </div>
            {row.original.sourceCurrency !== 'INR' && (
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {row.original.sourceCurrency} {row.original.sourceAmount} @ ₹
                {row.original.exchangeRateToInr}
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Payment Status',
        cell: ({ row }) => {
          const st = row.original.status;
          const isMock = row.original.executionMode === 'sandbox_mock';
          return (
            <div>
              <div
                className={cn(
                  'inline-flex items-center gap-1.5 font-medium text-xs',
                  st === 'Paid' && !isMock && 'text-emerald-600 dark:text-emerald-400',
                  st === 'Paid' && isMock && 'text-amber-600 dark:text-amber-400',
                  st === 'Pending' && 'text-amber-600 dark:text-amber-400',
                  st === 'Processing' && 'text-[#D92D10] dark:text-[#FB7A24]',
                  st === 'Failed' && 'text-red-600 dark:text-red-400',
                  st === 'Reversed' && 'text-slate-500 dark:text-slate-400 line-through'
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    st === 'Paid' && !isMock && 'bg-emerald-500',
                    st === 'Paid' && isMock && 'bg-amber-500',
                    st === 'Pending' && 'bg-amber-500',
                    st === 'Processing' && 'bg-[#E03609] animate-pulse',
                    st === 'Failed' && 'bg-red-500',
                    st === 'Reversed' && 'bg-slate-400'
                  )}
                />
                <span>{st}</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {st === 'Paid'
                  ? isMock
                    ? 'Test Verification (No Transfer)'
                    : 'Verified Settlement'
                  : row.original.failureReason
                    ? 'Retryable Failure'
                    : 'Audit Tracked'}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'gatewayReference',
        header: 'Transaction / Gateway Reference',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
            {row.original.gatewayReference}
          </span>
        ),
      },
      {
        accessorKey: 'createdDate',
        header: 'Created Date',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
            {row.original.createdDate.replace('T', ' ').slice(0, 16)} UTC
          </span>
        ),
      },
      {
        accessorKey: 'paidDate',
        header: 'Paid Date',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
            {row.original.paidDate
              ? `${row.original.paidDate.replace('T', ' ').slice(0, 16)} UTC`
              : '—'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedPaymentId(p.id)}
                className="h-7 px-2 text-[11px]"
              >
                <Eye className="h-3 w-3" />
                <span>Details</span>
              </Button>

              {p.status === 'Pending' && (
                <Button
                  size="sm"
                  onClick={() => openActionDialog(p, 'initiate_payout')}
                  className="h-7 px-2 text-[11px]"
                >
                  <Play className="h-3 w-3" />
                  <span>Initiate</span>
                </Button>
              )}

              {p.status === 'Failed' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openActionDialog(p, 'retry_payout')}
                  className="h-7 px-2 text-[11px] text-amber-600 dark:text-amber-400"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Retry</span>
                </Button>
              )}

              {(p.status === 'Processing' || p.status === 'Pending') && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openActionDialog(p, 'reconcile_payment')}
                  className="h-7 px-2 text-[11px] text-emerald-600 dark:text-emerald-400"
                >
                  <FileCheck2 className="h-3 w-3" />
                  <span>Reconcile</span>
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-5 dark:border-slate-800/90">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Earning</span>
            <span aria-hidden="true">·</span>
            <span>User & Referral Payout Ledger</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-[#D92D10] dark:text-[#FB7A24]">
              Idempotency Enforced
            </span>
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Payments — User & Referral Payout Management
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Manage verified user and historical referral payouts with transaction-level idempotency, gateway reconciliation, and immutable audit trails.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            onClick={() => {
              setCreateError(null);
              setCreateModalOpen(true);
            }}
            data-testid="open-create-payout-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Eligible Payout</span>
          </Button>
        </div>
      </div>

      {/* Gateway Provider Status Bar */}
      <div
        data-testid="payment-gateway-banner"
        className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800/90 dark:bg-[#0F1623]"
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24] shrink-0" />
          <div>
            <span className="font-semibold text-slate-900 dark:text-white">
              Payment Gateway Provider:{' '}
            </span>
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {gatewayInfo.providerLabel}
            </span>
            <span className="mx-2 text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Test verification executions are labeled{' '}
              <code className="font-mono text-amber-600 dark:text-amber-400">
                TEST-VERIFY-*
              </code>{' '}
              and excluded from verified production Paid totals.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <Lock className="h-3.5 w-3.5 text-emerald-500" />
          <span>Authorized Role: {profile.role}</span>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <div
        data-testid="payments-summary-grid"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {/* 1. Total Payments */}
        <div
          data-testid="payment-card-total"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Payments
            </span>
            <CreditCard className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metrics.totalPaymentsCount}
            </span>
            <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {formatINR(metrics.totalVolumeInr, { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Persisted User & Referral payout records across all lifecycle states
          </div>
        </div>

        {/* 2. Paid Amount (INR) */}
        <div
          data-testid="payment-card-paid"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Paid Amount (INR)
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatINR(metrics.paidAmountInr, { minimumFractionDigits: 2 })}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {metrics.verifiedPaidCount} settled
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            User: {formatINR(metrics.userPaidInr)} · Referral:{' '}
            {formatINR(metrics.referralPaidInr)}
            {metrics.sandboxPaidCount > 0 && (
              <span className="ml-1 text-amber-600 dark:text-amber-400">
                · Test Verification: {formatINR(metrics.sandboxPaidAmountInr)}
              </span>
            )}
          </div>
        </div>

        {/* 3. Pending Amount (INR) */}
        <div
          data-testid="payment-card-pending"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Pending Amount (INR)
            </span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(metrics.pendingAmountInr, { minimumFractionDigits: 2 })}
            </span>
            <span className="font-mono text-xs text-amber-600 dark:text-amber-400">
              {metrics.pendingCount} in queue
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            User: {formatINR(metrics.userPendingInr)} · Referral:{' '}
            {formatINR(metrics.referralPendingInr)} (incl. {metrics.processingCount} Processing)
          </div>
        </div>

        {/* 4. Failed Payments (INR) */}
        <div
          data-testid="payment-card-failed"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Failed Payments (INR)
            </span>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
              {formatINR(metrics.failedAmountInr, { minimumFractionDigits: 2 })}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {metrics.failedCount} failed
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Retryable gateway errors · Reversed ({metrics.reversedCount}):{' '}
            {formatINR(metrics.reversedAmountInr)}
          </div>
        </div>
      </div>

      {/* Payments Table */}
      <DataTable
        data={payments as unknown as Record<string, unknown>[]}
        columns={
          paymentColumns as unknown as ColumnDef<Record<string, unknown>, unknown>[]
        }
        searchPlaceholder="Search Payment ID, Recipient, Conversion ID, Campaign, Offer ID, or UTR..."
        searchKeys={[
          'id',
          'recipientName',
          'recipientIdentifier',
          'recipientType',
          'campaignId',
          'offerId',
          'campaignName',
          'relatedConversionId',
          'paymentMethod',
          'status',
          'gatewayReference',
          'idempotencyKey',
        ]}
        dateKey="createdDate"
        exportFilename="crosx-payments-ledger.csv"
        exportColumns={[
          { header: 'Payment ID', getValue: (r) => String(r.id) },
          { header: 'Recipient', getValue: (r) => String(r.recipientName) },
          {
            header: 'Recipient Identifier',
            getValue: (r) => String(r.recipientIdentifier),
          },
          { header: 'Recipient Type', getValue: (r) => String(r.recipientType) },
          { header: 'Campaign ID', getValue: (r) => String(r.campaignId) },
          { header: 'Offer ID', getValue: (r) => String(r.offerId) },
          {
            header: 'Related Conversion ID',
            getValue: (r) => String(r.relatedConversionId),
          },
          { header: 'Payment Method', getValue: (r) => String(r.paymentMethod) },
          { header: 'Amount (INR)', getValue: (r) => Number(r.amountInr) },
          { header: 'Payment Status', getValue: (r) => String(r.status) },
          { header: 'Execution Mode', getValue: (r) => String(r.executionMode) },
          {
            header: 'Gateway Reference',
            getValue: (r) => String(r.gatewayReference),
          },
          { header: 'Idempotency Key', getValue: (r) => String(r.idempotencyKey) },
          { header: 'Created Date', getValue: (r) => String(r.createdDate) },
          { header: 'Paid Date', getValue: (r) => String(r.paidDate || '') },
        ]}
        facets={[
          {
            key: 'recipientType',
            label: 'Recipient Type',
            options: [
              { label: 'User Payouts', value: 'User' },
              { label: 'Referral Payouts', value: 'Referral' },
            ],
          },
          {
            key: 'status',
            label: 'Payment Status',
            options: [
              { label: 'Paid', value: 'Paid' },
              { label: 'Pending', value: 'Pending' },
              { label: 'Processing', value: 'Processing' },
              { label: 'Failed', value: 'Failed' },
              { label: 'Reversed', value: 'Reversed' },
            ],
          },
          {
            key: 'paymentMethod',
            label: 'Method',
            options: [
              { label: 'UPI', value: 'UPI' },
              { label: 'IMPS', value: 'IMPS' },
              { label: 'NEFT', value: 'NEFT' },
              { label: 'Bank Wire', value: 'Bank Wire' },
            ],
          },
        ]}
        emptyTitle="No Matching Payout Records"
        emptyDescription="No user or referral payout records match the active filters."
      />

      {/* Payment Details & Audit Trail Modal */}
      <Dialog
        open={Boolean(selectedPayment)}
        onOpenChange={(open) => !open && setSelectedPaymentId(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Payout Record Details — {selectedPayment?.id}
            </DialogTitle>
            <DialogDescription>
              Full financial attribution, idempotency protection key, and immutable settlement audit log.
            </DialogDescription>
          </DialogHeader>

          {selectedPayment && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#090D16]/60">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Recipient ({selectedPayment.recipientType})
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {selectedPayment.recipientName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedPayment.recipientIdentifier}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Campaign & Conversion Linkage
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {selectedPayment.campaignName} ({selectedPayment.campaignId} ·{' '}
                    {selectedPayment.offerId})
                  </div>
                  <div className="font-mono text-[11px] text-[#D92D10] dark:text-[#FB7A24]">
                    Linked ID: {selectedPayment.relatedConversionId}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Standardized Amount (INR)
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {formatINR(selectedPayment.amountInr, {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Source: {selectedPayment.sourceCurrency}{' '}
                    {selectedPayment.sourceAmount} @ Rate ₹
                    {selectedPayment.exchangeRateToInr}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Gateway Reference & Idempotency Key
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white">
                    {selectedPayment.gatewayReference}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 break-all">
                    {selectedPayment.idempotencyKey}
                  </div>
                </div>
              </div>

              {/* Audit Trail */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Settlement & Reconciliation Audit Trail ({selectedPayment.auditTrail.length})
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {selectedPayment.auditTrail.map((entry) => (
                    <div key={entry.id} className="p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {entry.action}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {entry.timestamp.replace('T', ' ').slice(0, 19)} UTC
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>By: {entry.actor}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          {entry.statusFrom ? `${entry.statusFrom} → ` : ''}
                          {entry.statusTo}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">Ref: {entry.gatewayReference}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          Mode:{' '}
                          {entry.mode === 'sandbox_mock'
                            ? 'Test Verification'
                            : 'Verified Production'}
                        </span>
                      </div>
                      {entry.notes && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {entry.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <DialogFooter className="flex flex-wrap items-center justify-between gap-2">
                {selectedPayment.status === 'Paid' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const target = selectedPayment;
                      setSelectedPaymentId(null);
                      openActionDialog(target, 'reverse_payment');
                    }}
                    className="text-red-600 dark:text-red-400"
                  >
                    Reverse Payout
                  </Button>
                ) : (
                  <div />
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedPaymentId(null)}
                >
                  Close
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Financial Action Confirmation Dialog */}
      <Dialog
        open={actionModal.open}
        onOpenChange={(open) =>
          !open && setActionModal((prev) => ({ ...prev, open: false }))
        }
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {actionModal.action === 'initiate_payout' &&
                `Initiate Payout — ${actionModal.payment?.id}`}
              {actionModal.action === 'retry_payout' &&
                `Retry Failed Payout — ${actionModal.payment?.id}`}
              {actionModal.action === 'reconcile_payment' &&
                `Reconcile Payment Status — ${actionModal.payment?.id}`}
              {actionModal.action === 'reverse_payment' &&
                `Reverse Settled Payout — ${actionModal.payment?.id}`}
            </DialogTitle>
            <DialogDescription>
              {actionModal.action === 'reconcile_payment'
                ? 'Verify bank UTR or gateway settlement reference before marking this payout as Paid.'
                : actionModal.action === 'reverse_payment'
                  ? 'Record an authorized clawback/reversal in the financial ledger.'
                  : 'Choose whether to run a Test Verification check or queue this payout in Processing for verified bank UTR reconciliation.'}
            </DialogDescription>
          </DialogHeader>

          {actionModal.payment && (
            <div className="space-y-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Recipient:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {actionModal.payment.recipientName} (
                    {actionModal.payment.recipientType})
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-slate-500">Payout Amount (INR):</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatINR(actionModal.payment.amountInr, {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-slate-500">Idempotency Key:</span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {actionModal.payment.idempotencyKey}
                  </span>
                </div>
              </div>

              {(actionModal.action === 'initiate_payout' ||
                actionModal.action === 'retry_payout') && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Execution Mode
                  </label>
                  <ThemedSelect
                    value={actionModal.executionMode}
                    onValueChange={(val) =>
                      setActionModal((prev) => ({
                        ...prev,
                        executionMode: val as PaymentExecutionEnvironment,
                      }))
                    }
                    options={[
                      {
                        label:
                          'Test Mode Verification (TEST-VERIFY-* · No Live Transfer)',
                        value: 'sandbox_mock',
                      },
                      {
                        label:
                          'Production Dispatch Queue (Transitions to Processing · Awaits UTR)',
                        value: 'live_reconciled',
                      },
                    ]}
                  />
                </div>
              )}

              {(actionModal.action === 'reconcile_payment' ||
                actionModal.action === 'reverse_payment') && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="reconcile-utr-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {actionModal.action === 'reconcile_payment'
                      ? 'Verified Bank UTR / Settlement Reference *'
                      : 'Reversal Reference *'}
                  </label>
                  <Input
                    id="reconcile-utr-input"
                    value={actionModal.gatewayReference}
                    onChange={(e) =>
                      setActionModal((prev) => ({
                        ...prev,
                        gatewayReference: e.target.value,
                      }))
                    }
                    placeholder="e.g. UTR-429184710999 or IMPS-8829104499"
                    className="font-mono text-xs"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="action-audit-notes"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Operator Audit Notes
                </label>
                <Input
                  id="action-audit-notes"
                  value={actionModal.notes}
                  onChange={(e) =>
                    setActionModal((prev) => ({
                      ...prev,
                      notes: e.target.value,
                    }))
                  }
                  placeholder="Optional verification or reconciliation note..."
                  className="text-xs"
                />
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setActionModal((prev) => ({ ...prev, open: false }))
                  }
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={isSubmittingAction}
                  onClick={handleConfirmFinancialAction}
                  data-testid="confirm-payment-action-btn"
                >
                  {isSubmittingAction
                    ? 'Processing...'
                    : 'Confirm & Record in Audit Log'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Create Eligible Payout Modal */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Eligible Payout Record</DialogTitle>
            <DialogDescription>
              Validates conversion or referral eligibility and enforces idempotency keys so duplicate payouts cannot be created.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateEligiblePayout} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Recipient Type
                </label>
                <ThemedSelect
                  value={newRecipientType}
                  onValueChange={(val) => {
                    setNewRecipientType(val as PaymentRecipientType);
                    setCreateError(null);
                  }}
                  options={[
                    { label: 'User Payout', value: 'User' },
                    { label: 'Referral Payout', value: 'Referral' },
                  ]}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Campaign
                </label>
                <ThemedSelect
                  value={newCampaignId}
                  onValueChange={(val) => setNewCampaignId(val)}
                  options={campaigns.map((c) => ({
                    label: `${c.id} · ${c.name}`,
                    value: c.id,
                  }))}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Quick-Fill from Confirmed Conversions / Referrals
              </label>
              <ThemedSelect
                value={newRelatedConversionId}
                onValueChange={(val) => {
                  setNewRelatedConversionId(val);
                  const matched = eligibleReferenceOptions.find(
                    (o) => o.id === val
                  );
                  if (matched) {
                    setNewCampaignId(matched.campaignId);
                    setNewSourceAmount(String(matched.amount));
                    setNewSourceCurrency(matched.currency);
                    if ('referrerName' in matched && typeof matched.referrerName === 'string') {
                      setNewRecipientName(matched.referrerName);
                      setNewRecipientIdentifier(
                        typeof matched.referrerEmail === 'string' ? matched.referrerEmail : ''
                      );
                    }
                  }
                  setCreateError(null);
                }}
                options={[
                  {
                    label: 'Select or enter conversion / referral ID below...',
                    value: '',
                  },
                  ...eligibleReferenceOptions.map((o) => ({
                    label: o.label,
                    value: o.id,
                  })),
                ]}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="payout-conv-id"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Related Conversion / Referral ID *
                </label>
                <Input
                  id="payout-conv-id"
                  value={newRelatedConversionId}
                  onChange={(e) => {
                    setNewRelatedConversionId(e.target.value);
                    setCreateError(null);
                  }}
                  placeholder="e.g. conv_8821901 or REF-9401"
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Payment Method
                </label>
                <ThemedSelect
                  value={newPaymentMethod}
                  onValueChange={(val) =>
                    setNewPaymentMethod(val as PaymentMethodType)
                  }
                  options={[
                    { label: 'UPI', value: 'UPI' },
                    { label: 'IMPS', value: 'IMPS' },
                    { label: 'NEFT', value: 'NEFT' },
                    { label: 'Bank Wire', value: 'Bank Wire' },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="payout-recipient-name"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Recipient Legal Name *
                </label>
                <Input
                  id="payout-recipient-name"
                  value={newRecipientName}
                  onChange={(e) => setNewRecipientName(e.target.value)}
                  placeholder="e.g. Vikramaditya Rao"
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="payout-recipient-identifier"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Recipient UPI / Bank Identifier *
                </label>
                <Input
                  id="payout-recipient-identifier"
                  value={newRecipientIdentifier}
                  onChange={(e) => setNewRecipientIdentifier(e.target.value)}
                  placeholder="e.g. v.rao@okicici or HDFC-0049182"
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="payout-source-amount"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Payout Amount *
                </label>
                <Input
                  id="payout-source-amount"
                  type="number"
                  step="0.01"
                  value={newSourceAmount}
                  onChange={(e) => setNewSourceAmount(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Contract Currency
                </label>
                <ThemedSelect
                  value={newSourceCurrency}
                  onValueChange={(val) =>
                    setNewSourceCurrency(val as SupportedCurrency)
                  }
                  options={[
                    { label: 'INR (₹)', value: 'INR' },
                    { label: 'USD ($ → ₹84.00)', value: 'USD' },
                    { label: 'EUR (€ → ₹91.20)', value: 'EUR' },
                    { label: 'GBP (£ → ₹106.50)', value: 'GBP' },
                  ]}
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-400">
              Computed Idempotency Key:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-200">
                {buildPaymentIdempotencyKey(
                  newCampaignId,
                  newRelatedConversionId || 'pending_id',
                  newRecipientType
                )}
              </span>
            </div>

            {createError && (
              <div
                data-testid="payout-eligibility-error"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                {createError}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCreateModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" data-testid="submit-create-payout-btn">
                Validate & Queue Payout
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
