'use client';

import React, { useState, useMemo } from 'react';
import { type ColumnDef } from '@tanstack/react-table';
import {
  IndianRupee,
  ArrowUpRight,
  ArrowDownRight,
  Wallet,
  TrendingUp,
  Plus,
  CheckCircle2,
  Building2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCrosXStore } from '@/lib/store-context';
import {
  calculateRevenueSummaryMetrics,
  buildReconciledFinancialLedger,
  formatINR,
  type FinancialLedgerEntry,
  type BillingTransactionStatus,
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

export function RevenueView() {
  const {
    billings,
    payments,
    campaigns,
    addBillingTransaction,
    updateBillingStatus,
  } = useCrosXStore();

  // Scope filters for top-level reconciliation
  const [selectedCampaignScope, setSelectedCampaignScope] =
    useState<string>('ALL');
  const [selectedAdvertiserScope, setSelectedAdvertiserScope] =
    useState<string>('ALL');

  // Record Advertiser Billing modal state
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [invNumber, setInvNumber] = useState('INV-2026-10-108');
  const [invCampaignId, setInvCampaignId] = useState(
    campaigns[0]?.id || 'CMP-8492'
  );
  const [invAmount, setInvAmount] = useState('35000');
  const [invCurrency, setInvCurrency] = useState<SupportedCurrency>('INR');
  const [invStatus, setInvStatus] =
    useState<BillingTransactionStatus>('Received');
  const [invMethod, setInvMethod] = useState('RTGS Corporate Settlement');
  const [invGatewayRef, setInvGatewayRef] = useState('RTGS-CORP-20261025-88');
  const [invPeriod, setInvPeriod] = useState('2026-10 (Tranche 2)');
  const [invNotes, setInvNotes] = useState('');
  const [billingError, setBillingError] = useState<string | null>(null);

  const advertiserOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...campaigns.map((c) => c.brand),
        ...billings.map((b) => b.advertiserName),
      ])
    ).filter(Boolean);
    return [
      { label: 'All Advertisers', value: 'ALL' },
      ...names.map((n) => ({ label: n, value: n })),
    ];
  }, [campaigns, billings]);

  const campaignOptions = useMemo(
    () => [
      { label: 'All Campaigns & Offer IDs', value: 'ALL' },
      ...campaigns.map((c) => ({
        label: `${c.id} (${c.offerId}) · ${c.name}`,
        value: c.id,
      })),
    ],
    [campaigns]
  );

  // Scoped billings and payments so all summary cards, breakdowns, and ledger reconcile
  const scopedBillings = useMemo(
    () =>
      billings.filter((b) => {
        if (
          selectedCampaignScope !== 'ALL' &&
          b.campaignId !== selectedCampaignScope
        ) {
          return false;
        }
        if (
          selectedAdvertiserScope !== 'ALL' &&
          b.advertiserName !== selectedAdvertiserScope
        ) {
          return false;
        }
        return true;
      }),
    [billings, selectedCampaignScope, selectedAdvertiserScope]
  );

  const scopedPayments = useMemo(
    () =>
      payments.filter((p) => {
        if (
          selectedCampaignScope !== 'ALL' &&
          p.campaignId !== selectedCampaignScope
        ) {
          return false;
        }
        if (
          selectedAdvertiserScope !== 'ALL' &&
          p.advertiserName !== selectedAdvertiserScope
        ) {
          return false;
        }
        return true;
      }),
    [payments, selectedCampaignScope, selectedAdvertiserScope]
  );

  const revenueMetrics = useMemo(
    () =>
      calculateRevenueSummaryMetrics(scopedBillings, scopedPayments, campaigns),
    [scopedBillings, scopedPayments, campaigns]
  );

  const financialLedger = useMemo(
    () => buildReconciledFinancialLedger(scopedBillings, scopedPayments),
    [scopedBillings, scopedPayments]
  );

  const handleAddBilling = (e: React.FormEvent) => {
    e.preventDefault();
    setBillingError(null);
    const camp = campaigns.find((c) => c.id === invCampaignId);
    const res = addBillingTransaction({
      invoiceNumber: invNumber,
      advertiserName: camp?.brand || 'Enterprise Advertiser',
      campaignId: invCampaignId,
      sourceAmount: Number(invAmount),
      sourceCurrency: invCurrency,
      status: invStatus,
      paymentMethod: invMethod,
      gatewayReference: invGatewayRef,
      billingPeriod: invPeriod,
      notes: invNotes,
    });

    if (!res.ok) {
      setBillingError(res.error || 'Failed to record billing transaction.');
      toast.error(res.error || 'Failed to record billing transaction.');
      return;
    }

    toast.success(
      `Recorded advertiser billing ${res.record?.invoiceNumber} (${formatINR(res.record?.amountInr || 0, { minimumFractionDigits: 2 })})`
    );
    setBillingModalOpen(false);
    setInvNumber(`INV-2026-10-${Math.floor(110 + Math.random() * 800)}`);
    setInvGatewayRef(`RTGS-CORP-${Math.floor(100000 + Math.random() * 899999)}`);
    setInvNotes('');
  };

  const ledgerColumns = useMemo<ColumnDef<FinancialLedgerEntry, unknown>[]>(
    () => [
      {
        accessorKey: 'transactionId',
        header: 'Transaction ID',
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {row.original.transactionId}
            </div>
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Source: {row.original.sourceRecordId}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'transactionType',
        header: 'Transaction Type',
        cell: ({ row }) => {
          const t = row.original.transactionType;
          return (
            <span
              className={cn(
                'font-mono text-xs font-semibold',
                t === 'Advertiser Billing' &&
                  'text-emerald-600 dark:text-emerald-400',
                t === 'User Payout' && 'text-[#D92D10] dark:text-[#FB7A24]',
                t === 'Referral Payout' &&
                  'text-indigo-600 dark:text-indigo-400',
                t === 'Refund / Reversal' &&
                  'text-amber-600 dark:text-amber-400'
              )}
            >
              {t}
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
          <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
            {row.original.relatedConversionId || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'counterparty',
        header: 'Counterparty',
        cell: ({ row }) => (
          <div className="max-w-[200px] truncate text-xs text-slate-800 dark:text-slate-200">
            {row.original.counterparty}
          </div>
        ),
      },
      {
        accessorKey: 'direction',
        header: 'Credit / Debit',
        cell: ({ row }) => {
          const isCredit = row.original.direction === 'Credit';
          return (
            <span
              className={cn(
                'inline-flex items-center gap-1 font-mono text-xs font-semibold',
                isCredit
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
              )}
            >
              {isCredit ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              <span>{row.original.direction}</span>
            </span>
          );
        },
      },
      {
        accessorKey: 'amountInr',
        header: 'Amount (INR)',
        cell: ({ row }) => {
          const isCredit = row.original.direction === 'Credit';
          return (
            <div className="tabular-nums">
              <div
                className={cn(
                  'font-mono text-xs font-semibold',
                  isCredit
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
                )}
              >
                {isCredit ? '+' : '−'}
                {formatINR(row.original.amountInr, {
                  minimumFractionDigits: 2,
                })}
              </div>
              {row.original.sourceCurrency !== 'INR' && (
                <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {row.original.sourceCurrency} @ ₹
                  {row.original.exchangeRateToInr}
                </div>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
            {row.original.status}
          </span>
        ),
      },
      {
        accessorKey: 'gatewayReference',
        header: 'Gateway Reference',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
            {row.original.gatewayReference}
          </span>
        ),
      },
      {
        accessorKey: 'transactionDate',
        header: 'Transaction Date',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
            {row.original.transactionDate.replace('T', ' ').slice(0, 16)} UTC
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      {/* Page Header & Financial Scope Bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-slate-200 pb-5 dark:border-slate-800/90">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Earning</span>
            <span aria-hidden="true">·</span>
            <span>Billing & Financial Overview</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
              INR Standardized Ledger
            </span>
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Revenue — Billing & Financial Overview
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Reconcile verified advertiser billings received against completed user and referral payments, outstanding net funds balance, and accrual net margin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-56">
            <ThemedSelect
              ariaLabel="Filter by Campaign Scope"
              size="sm"
              value={selectedCampaignScope}
              onValueChange={setSelectedCampaignScope}
              options={campaignOptions}
            />
          </div>
          <div className="w-48">
            <ThemedSelect
              ariaLabel="Filter by Advertiser Scope"
              size="sm"
              value={selectedAdvertiserScope}
              onValueChange={setSelectedAdvertiserScope}
              options={advertiserOptions}
            />
          </div>
          <Button
            size="sm"
            onClick={() => {
              setBillingError(null);
              setBillingModalOpen(true);
            }}
            data-testid="open-record-billing-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Record Advertiser Billing</span>
          </Button>
        </div>
      </div>

      {/* 4 Revenue Summary Cards */}
      <div
        data-testid="revenue-summary-grid"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {/* 1. Total Billings Received (INR) */}
        <div
          data-testid="revenue-card-billings"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Billings Received (INR)
            </span>
            <Building2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatINR(revenueMetrics.totalBillingsReceivedInr, {
                minimumFractionDigits: 2,
              })}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {revenueMetrics.receivedBillingCount} settled
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Excludes Unpaid Invoices ({formatINR(revenueMetrics.unpaidInvoicesInr)}) & Pending Gateway ({formatINR(revenueMetrics.pendingGatewayBillingsInr)})
          </div>
        </div>

        {/* 2. Total Payments Made (INR) */}
        <div
          data-testid="revenue-card-payments"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Payments Made (INR)
            </span>
            <ArrowDownRight className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(revenueMetrics.totalPaymentsMadeInr, {
                minimumFractionDigits: 2,
              })}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              Verified Paid
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            User: {formatINR(revenueMetrics.userPayoutsMadeInr)} · Referral:{' '}
            {formatINR(revenueMetrics.referralPayoutsMadeInr)} · Pending:{' '}
            {formatINR(revenueMetrics.pendingOutgoingPayoutsInr)}
          </div>
        </div>

        {/* 3. Outstanding Balance (INR) */}
        <div
          data-testid="revenue-card-outstanding"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Outstanding Balance (INR)
            </span>
            <Wallet className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(revenueMetrics.outstandingBalanceInr, {
                minimumFractionDigits: 2,
              })}
            </span>
            <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
              Net Cash Position
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Total Billings Received ({formatINR(revenueMetrics.totalBillingsReceivedInr)}) − Total Payments Made ({formatINR(revenueMetrics.totalPaymentsMadeInr)})
          </div>
        </div>

        {/* 4. Net Revenue / Margin (INR) */}
        <div
          data-testid="revenue-card-margin"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Net Revenue / Margin (INR)
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(revenueMetrics.netRevenueMarginInr, {
                minimumFractionDigits: 2,
              })}
            </span>
            <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {revenueMetrics.netMarginPercent}% Margin
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Accrual basis: Recognized Billings ({formatINR(revenueMetrics.recognizedGrossBillingsInr)}) − Accrued Payouts ({formatINR(revenueMetrics.totalAccruedPayoutObligationsInr)})
          </div>
        </div>
      </div>

      {/* Campaign-Level Financial Performance & Pending Billing Collection Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Campaign Financial Performance Table (2 cols on lg) */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800/90">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Campaign-Level Financial Performance (INR)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reconciles verified billings received, user payouts, referral payouts, net cash balance, and accrual margin per campaign.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-[#090D16]/60 dark:text-slate-400">
                  <th className="px-4 py-2.5">Campaign / Offer ID</th>
                  <th className="px-4 py-2.5">Billings Received</th>
                  <th className="px-4 py-2.5">User Paid</th>
                  <th className="px-4 py-2.5">Referral Paid</th>
                  <th className="px-4 py-2.5">Outstanding Cash</th>
                  <th className="px-4 py-2.5">Net Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {revenueMetrics.campaignBreakdown.map((row) => (
                  <tr
                    key={row.campaignId}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.campaignName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {row.campaignId} · {row.offerId} · {row.advertiserName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatINR(row.billingsReceivedInr, {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                      {row.unpaidInvoicesInr > 0 && (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400">
                          +{formatINR(row.unpaidInvoicesInr)} unpaid inv
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatINR(row.userPayoutsPaidInr, {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatINR(row.referralPayoutsPaidInr, {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatINR(row.outstandingBalanceInr, {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatINR(row.netMarginInr, {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {row.netMarginPercent}% margin
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Advertiser Invoices & Billing Collection Panel */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623] flex flex-col justify-between">
          <div>
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800/90">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Advertiser Billing Invoices
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unpaid invoices and pending gateway mandates are excluded from Total Billings Received until reconciled.
              </p>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800/80 max-h-80 overflow-y-auto">
              {scopedBillings.map((bil) => (
                <div
                  key={bil.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {bil.invoiceNumber}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        · {bil.advertiserName}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {bil.campaignId} · {bil.status} ·{' '}
                      {formatINR(bil.amountInr, { minimumFractionDigits: 2 })}
                    </div>
                  </div>

                  {(bil.status === 'Unpaid Invoice' ||
                    bil.status === 'Pending Gateway') && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const ref = `RTGS-SETTLED-${bil.invoiceNumber}`;
                        updateBillingStatus(bil.id, 'Received', ref);
                        toast.success(
                          `Invoice ${bil.invoiceNumber} reconciled as Received (${formatINR(bil.amountInr, { minimumFractionDigits: 2 })})`
                        );
                      }}
                      className="h-7 px-2 text-[11px] shrink-0 text-emerald-600 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Mark Received</span>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-3 text-[11px] text-slate-500 dark:border-slate-800/90 dark:bg-[#090D16]/40 dark:text-slate-400">
            Refunded / Credit Notes:{' '}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {formatINR(revenueMetrics.refundedBillingsInr, {
                minimumFractionDigits: 2,
              })}
            </span>{' '}
            · Reversed Payouts:{' '}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {formatINR(revenueMetrics.reversedPayoutsInr, {
                minimumFractionDigits: 2,
              })}
            </span>
          </div>
        </div>
      </div>

      {/* Unified Financial Transaction Ledger */}
      <div className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Financial Transaction Ledger (Credit / Debit)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Paginated double-entry financial ledger reconciling every advertiser billing receipt, user payout, referral commission, and reversal.
          </p>
        </div>

        <DataTable
          data={financialLedger as unknown as Record<string, unknown>[]}
          columns={
            ledgerColumns as unknown as ColumnDef<Record<string, unknown>, unknown>[]
          }
          searchPlaceholder="Search Transaction ID, Campaign, Offer ID, Counterparty, Conversion ID, or Gateway Ref..."
          searchKeys={[
            'transactionId',
            'sourceRecordId',
            'transactionType',
            'campaignId',
            'offerId',
            'campaignName',
            'relatedConversionId',
            'counterparty',
            'direction',
            'status',
            'gatewayReference',
          ]}
          dateKey="transactionDate"
          exportFilename="crosx-financial-transaction-ledger.csv"
          exportColumns={[
            {
              header: 'Transaction ID',
              getValue: (r) => String(r.transactionId),
            },
            {
              header: 'Transaction Type',
              getValue: (r) => String(r.transactionType),
            },
            { header: 'Campaign ID', getValue: (r) => String(r.campaignId) },
            { header: 'Offer ID', getValue: (r) => String(r.offerId) },
            {
              header: 'Related Conversion ID',
              getValue: (r) => String(r.relatedConversionId || ''),
            },
            { header: 'Counterparty', getValue: (r) => String(r.counterparty) },
            { header: 'Credit / Debit', getValue: (r) => String(r.direction) },
            { header: 'Amount (INR)', getValue: (r) => Number(r.amountInr) },
            { header: 'Status', getValue: (r) => String(r.status) },
            {
              header: 'Gateway Reference',
              getValue: (r) => String(r.gatewayReference),
            },
            {
              header: 'Transaction Date',
              getValue: (r) => String(r.transactionDate),
            },
          ]}
          facets={[
            {
              key: 'transactionType',
              label: 'Transaction Type',
              options: [
                { label: 'Advertiser Billing', value: 'Advertiser Billing' },
                { label: 'User Payout', value: 'User Payout' },
                { label: 'Referral Payout', value: 'Referral Payout' },
                { label: 'Refund / Reversal', value: 'Refund / Reversal' },
              ],
            },
            {
              key: 'direction',
              label: 'Credit / Debit',
              options: [
                { label: 'Credit (+)', value: 'Credit' },
                { label: 'Debit (−)', value: 'Debit' },
              ],
            },
            {
              key: 'status',
              label: 'Status',
              options: [
                { label: 'Received', value: 'Received' },
                { label: 'Paid', value: 'Paid' },
                { label: 'Pending', value: 'Pending' },
                { label: 'Processing', value: 'Processing' },
                { label: 'Unpaid Invoice', value: 'Unpaid Invoice' },
                { label: 'Pending Gateway', value: 'Pending Gateway' },
                { label: 'Failed', value: 'Failed' },
                { label: 'Reversed', value: 'Reversed' },
                { label: 'Refunded', value: 'Refunded' },
              ],
            },
          ]}
          emptyTitle="No Financial Transactions Found"
          emptyDescription="No billing or payout ledger entries match the current scope and filter criteria."
        />
      </div>

      {/* Record Advertiser Billing Modal */}
      <Dialog open={billingModalOpen} onOpenChange={setBillingModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Record Advertiser Billing Transaction</DialogTitle>
            <DialogDescription>
              Log an incoming advertiser invoice or verified bank receipt with explicit currency conversion to INR.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddBilling} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="billing-invoice-num"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Invoice / Credit Note Number *
                </label>
                <Input
                  id="billing-invoice-num"
                  value={invNumber}
                  onChange={(e) => setInvNumber(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Campaign
                </label>
                <ThemedSelect
                  value={invCampaignId}
                  onValueChange={setInvCampaignId}
                  options={campaigns.map((c) => ({
                    label: `${c.id} · ${c.name} (${c.brand})`,
                    value: c.id,
                  }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="billing-amount"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Billing Amount *
                </label>
                <Input
                  id="billing-amount"
                  type="number"
                  step="0.01"
                  value={invAmount}
                  onChange={(e) => setInvAmount(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Currency
                </label>
                <ThemedSelect
                  value={invCurrency}
                  onValueChange={(v) => setInvCurrency(v as SupportedCurrency)}
                  options={[
                    { label: 'INR (₹)', value: 'INR' },
                    { label: 'USD ($ → ₹84.00)', value: 'USD' },
                    { label: 'EUR (€ → ₹91.20)', value: 'EUR' },
                    { label: 'GBP (£ → ₹106.50)', value: 'GBP' },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Billing Status
                </label>
                <ThemedSelect
                  value={invStatus}
                  onValueChange={(v) =>
                    setInvStatus(v as BillingTransactionStatus)
                  }
                  options={[
                    {
                      label: 'Received (Verified Bank Settlement)',
                      value: 'Received',
                    },
                    {
                      label: 'Unpaid Invoice (Excluded from Received)',
                      value: 'Unpaid Invoice',
                    },
                    {
                      label: 'Pending Gateway (Excluded from Received)',
                      value: 'Pending Gateway',
                    },
                    {
                      label: 'Refunded / Credit Note',
                      value: 'Refunded',
                    },
                  ]}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="billing-gateway-ref"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Gateway / UTR Reference *
                </label>
                <Input
                  id="billing-gateway-ref"
                  value={invGatewayRef}
                  onChange={(e) => setInvGatewayRef(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="billing-method"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Settlement Method
                </label>
                <Input
                  id="billing-method"
                  value={invMethod}
                  onChange={(e) => setInvMethod(e.target.value)}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="billing-period"
                  className="block font-semibold text-slate-700 dark:text-slate-300"
                >
                  Billing Period
                </label>
                <Input
                  id="billing-period"
                  value={invPeriod}
                  onChange={(e) => setInvPeriod(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            {billingError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {billingError}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBillingModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" data-testid="submit-billing-btn">
                Record Billing Entry
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
