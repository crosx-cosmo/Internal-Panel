'use client';

import React, { useState, useMemo, useEffect, useDeferredValue } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  type RowSelectionState,
} from '@tanstack/react-table';
import {
  Search,
  SlidersHorizontal,
  Download,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Inbox,
  RefreshCw,
  Calendar,
  X,
} from 'lucide-react';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from '@/components/ui/controls';
import { filterRecordsByQueryAndFacets } from '@/lib/crosx-logic';
import { useCrosXStore } from '@/lib/store-context';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

export interface FacetFilterConfig<T> {
  key: keyof T;
  label: string;
  options: { label: string; value: string }[];
}

export interface BulkActionConfig<T> {
  label: string;
  variant?: 'default' | 'outline' | 'destructive' | 'secondary';
  onExecute: (selectedRows: T[], clearSelection: () => void) => void;
}

export interface ExportColumnConfig<T> {
  header: string;
  getValue: (row: T) => string | number;
}

interface DataTableProps<T extends Record<string, unknown>> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  searchPlaceholder?: string;
  searchKeys: (keyof T)[];
  facets?: FacetFilterConfig<T>[];
  dateKey?: keyof T;
  bulkActions?: BulkActionConfig<T>[];
  exportFilename?: string;
  exportColumns?: ExportColumnConfig<T>[];
  emptyTitle?: string;
  emptyDescription?: string;
  onEmptyAction?: () => void;
  emptyActionLabel?: string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRefresh?: () => Promise<boolean | void> | void;
  enableStateSimulation?: boolean;
}

const DATE_PRESET_OPTIONS = [
  { label: 'All Dates', value: 'all' },
  { label: 'Last 24 Hours', value: 'today' },
  { label: 'Last 7 Days', value: '7d' },
  { label: 'Last 30 Days', value: '30d' },
  { label: 'Last 90 Days', value: '90d' },
];

const PAGE_SIZE_OPTIONS = [
  { label: '5 / page', value: '5' },
  { label: '10 / page', value: '10' },
  { label: '20 / page', value: '20' },
  { label: '50 / page', value: '50' },
];

export function DataTable<T extends Record<string, unknown>>({
  data,
  columns,
  searchPlaceholder = 'Filter records...',
  searchKeys,
  facets = [],
  dateKey,
  bulkActions = [],
  exportFilename = 'crosx-export.csv',
  exportColumns,
  emptyTitle = 'No matching records found',
  emptyDescription = 'Adjust your active filters or search query to view records.',
  onEmptyAction,
  emptyActionLabel = 'Reset Filters',
  isLoading = false,
  error = null,
  onRetry,
  onRefresh,
}: DataTableProps<T>) {
  const { settings, refreshBackendState } = useCrosXStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFacets, setActiveFacets] = useState<Partial<Record<keyof T, string>>>({});
  const [datePreset, setDatePreset] = useState<'all' | 'today' | '7d' | '30d' | '90d'>('all');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const [tableRefreshing, setTableRefreshing] = useState(false);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Reset pagination to page 0 when filters or search change
  const facetsKey = JSON.stringify(activeFacets);
  useEffect(() => {
    setPagination((prev) => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
  }, [deferredSearchQuery, facetsKey, datePreset]);

  const filteredData = useMemo(() => {
    return filterRecordsByQueryAndFacets(data, {
      searchQuery: deferredSearchQuery,
      searchKeys,
      facets: activeFacets,
      dateKey,
      datePreset,
    });
  }, [data, deferredSearchQuery, searchKeys, activeFacets, dateKey, datePreset]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      pagination,
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const selectedRows = table.getFilteredSelectedRowModel().rows.map((r) => r.original);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    datePreset !== 'all' ||
    Object.values(activeFacets).some((v) => v && v !== 'all');

  const resetAllFilters = () => {
    setSearchQuery('');
    setDatePreset('all');
    setActiveFacets({});
  };

  const handleExportCsv = () => {
    const rowsToExport = selectedRows.length > 0 ? selectedRows : filteredData;
    if (rowsToExport.length === 0) {
      toast.error('No records available to export');
      return;
    }
    const sanitizeCsvCell = (rawValue: unknown): string => {
      const str = String(rawValue ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    let csvLines: string[];
    if (exportColumns && exportColumns.length > 0) {
      csvLines = [
        exportColumns.map((c) => sanitizeCsvCell(c.header)).join(','),
        ...rowsToExport.map((row) =>
          exportColumns
            .map((c) => sanitizeCsvCell(c.getValue(row)))
            .join(',')
        ),
      ];
    } else {
      const headers = Object.keys(rowsToExport[0]);
      csvLines = [
        headers.map((h) => sanitizeCsvCell(h)).join(','),
        ...rowsToExport.map((row) =>
          headers
            .map((h) => sanitizeCsvCell(row[h]))
            .join(',')
        ),
      ];
    }
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', exportFilename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success(`Exported ${rowsToExport.length} records (INR standardized) to ${exportFilename}`);
  };

  const currentPageIndex = table.getState().pagination.pageIndex;
  const totalPages = Math.max(1, table.getPageCount());

  const pageNumberItems = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i);
    }
    const items: (number | 'ellipsis-left' | 'ellipsis-right')[] = [0];
    if (currentPageIndex > 2) {
      items.push('ellipsis-left');
    }
    const start = Math.max(1, currentPageIndex - 1);
    const end = Math.min(totalPages - 2, currentPageIndex + 1);
    for (let i = start; i <= end; i++) {
      items.push(i);
    }
    if (currentPageIndex < totalPages - 3) {
      items.push('ellipsis-right');
    }
    items.push(totalPages - 1);
    return items;
  }, [currentPageIndex, totalPages]);

  return (
    <div className="w-full space-y-[1.35rem]">
      {/* Filter & Controls Bento Toolbar */}
      <div className="flex w-full flex-col gap-3 rounded-2xl border border-black/[0.08] bg-white p-3 sm:p-4 shadow-[0_8px_22px_-10px_rgba(32,12,4,0.04)] lg:flex-row lg:items-center lg:justify-between dark:border-white/[0.1] dark:bg-[#191411]">
        <div className="flex flex-1 flex-wrap items-center gap-[0.75rem]">
          <div className="relative w-full sm:w-[22rem] max-w-full">
            <Search className="pointer-events-none absolute left-[1.125rem] top-1/2 h-[1.05rem] w-[1.05rem] -translate-y-1/2 text-[#D95B16]" />
            <Input
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-[2.75rem] pr-[2.5rem] h-[2.875rem] w-full rounded-full border border-black/[0.1] bg-[#FAF8F5] text-[0.9375rem] font-medium text-[#111111] placeholder:text-[#52525B] focus:bg-white focus:border-[#E03609] dark:border-white/[0.16] dark:bg-[#201916] dark:text-[#F5F2EE] dark:placeholder:text-[#A8A098] dark:focus:bg-[#271F1B] dark:focus:border-[#FB7A24]"
            />
            {searchQuery && (
              <MotionActionButton
                type="button"
                motionPreset="icon"
                aria-label="Clear search query"
                onClick={() => {
                  setSearchQuery('');
                }}
                className="absolute right-[0.875rem] top-1/2 -translate-y-1/2 rounded-full p-[0.25rem] text-[#71717A] hover:bg-[#F3EFEA] hover:text-[#111111] dark:hover:text-white cursor-pointer"
              >
                <X className="h-[1rem] w-[1rem]" />
              </MotionActionButton>
            )}
          </div>

          {dateKey && (
            <div className="w-full sm:w-auto sm:min-w-[11.25rem]">
              <ThemedSelect
                ariaLabel="Date range filter"
                value={datePreset}
                onValueChange={(val) =>
                  setDatePreset(val as 'all' | 'today' | '7d' | '30d' | '90d')
                }
                options={DATE_PRESET_OPTIONS}
                prefixIcon={<Calendar className="h-[1rem] w-[1rem]" />}
                searchable={false}
                triggerClassName="h-[2.875rem] text-[0.9375rem] border-[0.5px] border-black/[0.03]"
              />
            </div>
          )}

          {facets.map((facet) => (
            <div key={String(facet.key)} className="w-full sm:w-auto sm:min-w-[11.25rem]">
              <ThemedSelect
                ariaLabel={`Filter by ${facet.label}`}
                prefixLabel={facet.label}
                value={activeFacets[facet.key] ?? 'all'}
                onValueChange={(val) =>
                  setActiveFacets((prev) => ({
                    ...prev,
                    [facet.key]: val,
                  }))
                }
                options={[{ label: 'All', value: 'all' }, ...facet.options]}
                triggerClassName="h-[2.875rem] text-[0.9375rem] border-[0.5px] border-black/[0.03]"
              />
            </div>
          ))}

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="h-[2.875rem] px-[1.125rem] text-[0.9375rem] font-semibold text-[#D92D10] hover:bg-[#FFF3EC] hover:text-[#B9160A]"
            >
              Reset Filters
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-[0.65rem]">
          <Button
            variant="outline"
            size="sm"
            aria-label="Refresh table telemetry"
            onClick={async () => {
              setTableRefreshing(true);
              try {
                if (onRefresh) {
                  await onRefresh();
                  toast.success('Live records synchronized from database');
                } else {
                  const ok = await refreshBackendState();
                  if (ok) {
                    toast.success('Live records synchronized from database');
                  } else {
                    toast.error('Unable to refresh live records right now');
                  }
                }
              } finally {
                setTableRefreshing(false);
              }
            }}
            className="h-[2.875rem] px-[1.125rem] text-[0.9375rem] border-[0.5px] border-black/[0.03]"
          >
            <RefreshCw
              className={cn(
                'h-[1rem] w-[1rem] text-[#D95B16]',
                (isLoading || tableRefreshing) && 'animate-spin'
              )}
            />
            <span className="hidden sm:inline">Refresh</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-[2.875rem] px-[1.125rem] text-[0.9375rem] border-[0.5px] border-black/[0.03]"
              >
                <SlidersHorizontal className="h-[1rem] w-[1rem] text-[#D95B16]" />
                <span>Columns</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[13.5rem]">
              {table
                .getAllColumns()
                .filter((col) => col.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize text-[0.875rem] py-[0.5rem]"
                    checked={column.getIsVisible()}
                    onCheckedChange={(val) => column.toggleVisibility(!!val)}
                  >
                    {column.id.replace(/([A-Z])/g, ' $1').trim()}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="obsidian"
            size="sm"
            onClick={handleExportCsv}
            className="h-[2.875rem] px-[1.35rem] text-[0.9375rem]"
          >
            <Download className="h-[1rem] w-[1rem]" />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedRows.length > 0 && (
        <div className="flex w-full flex-wrap items-center justify-between gap-[0.875rem] rounded-[1.35rem] border-[0.5px] border-[#F2541B]/18 bg-gradient-to-r from-[#FFF3EC] to-[#FFF9F5] px-[1.35rem] py-[0.875rem] shadow-2xs dark:border-[#E03609]/25 dark:from-[#E03609]/15 dark:to-[#171210]">
          <div className="flex items-center gap-[0.65rem] text-[0.9375rem] font-semibold text-[#B9160A] dark:text-[#FB7A24]">
            <span className="inline-flex h-[1.6rem] min-w-[1.6rem] items-center justify-center rounded-full bg-[#E03609] px-[0.5rem] font-mono text-[0.75rem] font-bold text-white tabular-nums">
              {selectedRows.length}
            </span>
            <span>row{selectedRows.length > 1 ? 's' : ''} selected</span>
          </div>
          <div className="flex items-center gap-[0.65rem]">
            {bulkActions.map((action, idx) => (
              <Button
                key={idx}
                size="sm"
                variant={action.variant ?? 'default'}
                onClick={() => action.onExecute(selectedRows, () => setRowSelection({}))}
                className="h-[2.375rem] text-[0.875rem]"
              >
                {action.label}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRowSelection({})}
              className="h-[2.375rem] text-[0.875rem]"
            >
              Clear selection
            </Button>
          </div>
        </div>
      )}

      {/* Bento Table Surface — Slim Border & Full-Width Fluid Layout */}
      <div className="crosx-bento-card w-full overflow-hidden rounded-2xl border border-black/[0.08] bg-white dark:border-white/[0.1] dark:bg-[#191411]">
        {error ? (
          <div className="flex flex-col items-center justify-center px-[1.75rem] py-[4rem] text-center">
            <div className="mb-[0.75rem] flex h-[3rem] w-[3rem] items-center justify-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-[1.5rem] w-[1.5rem]" />
            </div>
            <h4 className="text-[1.0625rem] font-semibold text-[#111111] dark:text-white">
              Attribution Telemetry Stream Interrupted
            </h4>
            <p className="mt-[0.35rem] max-w-[28rem] text-[0.9375rem] text-[#52525B] dark:text-neutral-300">
              {error}
            </p>
            {onRetry && (
              <Button
                variant="outline"
                size="sm"
                onClick={onRetry}
                className="mt-[1rem]"
              >
                <RefreshCw className="h-[1rem] w-[1rem]" />
                <span>Retry Query</span>
              </Button>
            )}
          </div>
        ) : isLoading || tableRefreshing ? (
          <div
            data-testid="data-table-skeleton"
            className="divide-y divide-black/[0.02] dark:divide-white/[0.03] select-none"
          >
            <div className="grid grid-cols-6 gap-[1rem] bg-[#FAF7F2] px-[1.5rem] py-[1.15rem] dark:bg-neutral-900/60">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="crosx-skeleton h-[1rem] w-[7rem] rounded-full"
                />
              ))}
            </div>
            {Array.from({ length: 6 }).map((_, rIdx) => (
              <div
                key={rIdx}
                className="grid grid-cols-6 gap-[1rem] px-[1.5rem] py-[1.15rem] items-center"
              >
                <div className="flex items-center gap-[0.75rem] col-span-2">
                  <div className="crosx-skeleton h-[2.5rem] w-[2.5rem] rounded-full shrink-0" />
                  <div className="space-y-[0.5rem] flex-1">
                    <div className="crosx-skeleton h-[1rem] w-[10rem] rounded-full" />
                    <div className="crosx-skeleton h-[0.75rem] w-[7rem] rounded-full" />
                  </div>
                </div>
                <div className="crosx-skeleton h-[1.75rem] w-[6rem] rounded-full" />
                <div className="crosx-skeleton h-[1rem] w-[5rem] rounded-full" />
                <div className="crosx-skeleton h-[1rem] w-[6rem] rounded-full" />
                <div className="crosx-skeleton h-[1rem] w-[7rem] rounded-full justify-self-end" />
              </div>
            ))}
          </div>
        ) : table.getRowModel().rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-[1.75rem] py-[4rem] text-center">
            <div className="mb-[0.75rem] flex h-[3rem] w-[3rem] items-center justify-center rounded-full bg-[#FFF3E6] text-[#D95B16] dark:bg-neutral-800 dark:text-[#FB7A24]">
              <Inbox className="h-[1.5rem] w-[1.5rem]" />
            </div>
            <h4 className="text-[1.0625rem] font-semibold text-[#111111] dark:text-white">
              {emptyTitle}
            </h4>
            <p className="mt-[0.35rem] max-w-[28rem] text-[0.9375rem] text-[#52525B] dark:text-neutral-300">
              {emptyDescription}
            </p>
            {(hasActiveFilters || onEmptyAction) && (
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  if (hasActiveFilters) {
                    resetAllFilters();
                  } else if (onEmptyAction) {
                    onEmptyAction();
                  }
                }}
                className="mt-[1rem]"
              >
                {hasActiveFilters
                  ? 'Reset All Filters'
                  : emptyActionLabel}
              </Button>
            )}
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left text-[0.9375rem]">
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    className="border-b border-black/[0.07] bg-[#FAF8F5] dark:border-white/[0.09] dark:bg-[#211A16]"
                  >
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sorted = header.column.getIsSorted();
                      return (
                        <th
                          key={header.id}
                          className="h-[3.75rem] px-[1.15rem] text-[0.8125rem] font-bold uppercase tracking-wider text-[#27272A] dark:text-[#E7E2DC] whitespace-nowrap select-none"
                        >
                          {header.isPlaceholder ? null : canSort ? (
                            <MotionActionButton
                              type="button"
                              motionPreset="subtle"
                              onClick={header.column.getToggleSortingHandler()}
                              className={cn(
                                'inline-flex items-center gap-[0.4rem] rounded-full px-[0.75rem] py-[0.4rem] -ml-[0.75rem] hover:bg-[#EFEAE2] hover:text-[#111111] dark:hover:bg-white/[0.08] dark:hover:text-white cursor-pointer',
                                sorted && 'bg-[#FFF3E6] text-[#B9160A] dark:bg-[#E03609]/25 dark:text-[#FDBA74]'
                              )}
                            >
                              <span>
                                {flexRender(
                                  header.column.columnDef.header,
                                  header.getContext()
                                )}
                              </span>
                              {sorted === 'asc' ? (
                                <ArrowUp className="h-[0.9rem] w-[0.9rem] text-[#E03609] dark:text-[#FB7A24]" />
                              ) : sorted === 'desc' ? (
                                <ArrowDown className="h-[0.9rem] w-[0.9rem] text-[#E03609] dark:text-[#FB7A24]" />
                              ) : (
                                <ArrowUpDown className="h-[0.9rem] w-[0.9rem] opacity-65" />
                              )}
                            </MotionActionButton>
                          ) : (
                            flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    data-state={row.getIsSelected() && 'selected'}
                    className={cn(
                      'hover:bg-[#FFF8F3]/90 dark:hover:bg-white/[0.04] data-[state=selected]:bg-[#FFF1E8]/85 dark:data-[state=selected]:bg-[#E03609]/20',
                      settings.compactTableDensity ? 'h-[3.5rem]' : 'h-[4.25rem]'
                    )}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={cn(
                          'px-[1.15rem] align-middle whitespace-nowrap text-[0.9375rem] text-[#111111] dark:text-[#F5F2EE]',
                          settings.compactTableDensity ? 'py-[0.75rem]' : 'py-[1.05rem]'
                        )}
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Slim-Edge, High-Readability Pagination Footer */}
        {!isLoading && !tableRefreshing && !error && table.getRowModel().rows.length > 0 && (
          <div
            data-testid="data-table-pagination"
            className="crosx-pagination-surface flex w-full flex-col gap-3 bg-[#FAF8F5]/95 xl:flex-row xl:items-center xl:justify-between dark:bg-[#211A16]"
          >
            <div className="flex flex-wrap items-center gap-2 text-sm sm:text-[0.95rem] text-[#27272A] dark:text-[#E7E2DC] tabular-nums">
              <span className="font-medium">Showing</span>
              <span className="rounded-lg bg-white px-2.5 py-1 text-sm sm:text-[0.95rem] font-bold text-[#111111] shadow-2xs border border-black/[0.08] dark:bg-[#2B221D] dark:border-white/[0.12] dark:text-white">
                {currentPageIndex * table.getState().pagination.pageSize + 1}–
                {Math.min(
                  (currentPageIndex + 1) * table.getState().pagination.pageSize,
                  filteredData.length
                )}
              </span>
              <span className="font-medium">of</span>
              <span className="text-base font-bold text-[#111111] dark:text-white">
                {filteredData.length}
              </span>
              <span className="font-medium">records</span>
              <span className="inline-flex items-center rounded-lg bg-[#EFEAE2]/90 px-2.5 py-1 font-mono text-xs sm:text-sm font-semibold text-[#3F3F46] dark:bg-neutral-800 dark:text-neutral-200">
                Page {currentPageIndex + 1} of {totalPages}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
              <div className="flex items-center gap-2 text-sm text-[#27272A] dark:text-neutral-200">
                <span className="font-semibold whitespace-nowrap">Rows</span>
                <div className="w-[7.5rem]">
                  <ThemedSelect
                    ariaLabel="Rows per page"
                    size="default"
                    searchable={false}
                    value={String(table.getState().pagination.pageSize)}
                    onValueChange={(val) => table.setPageSize(Number(val))}
                    options={PAGE_SIZE_OPTIONS}
                    triggerClassName="h-10 text-sm font-semibold bg-white border border-black/[0.06]"
                  />
                </div>
              </div>

              {/* Compact Edge-Border Pill Pagination Controls with Crisp Larger Labels */}
              <div
                aria-label="Pagination Navigation"
                className="crosx-pagination-pill-rail inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-1 rounded-full bg-white p-1 dark:bg-[#171210]"
              >
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  aria-label="Previous page"
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                  className="inline-flex h-9 sm:h-10 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 sm:px-3 text-sm font-semibold text-[#18181B] transition-colors hover:bg-[#F5EFEA] disabled:pointer-events-none disabled:opacity-35 dark:text-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">Prev</span>
                </MotionActionButton>

                {pageNumberItems.map((item) => {
                  if (item === 'ellipsis-left' || item === 'ellipsis-right') {
                    return (
                      <span
                        key={item}
                        className="px-1 sm:px-1.5 text-sm font-semibold text-[#71717A] select-none"
                      >
                        …
                      </span>
                    );
                  }
                  const isActivePage = item === currentPageIndex;
                  return (
                    <MotionActionButton
                      key={item}
                      type="button"
                      motionPreset="icon"
                      aria-label={`Page ${item + 1}`}
                      aria-current={isActivePage ? 'page' : undefined}
                      onClick={() => table.setPageIndex(item)}
                      className={cn(
                        'inline-flex h-9 min-w-9 sm:h-10 sm:min-w-10 shrink-0 items-center justify-center rounded-full px-2.5 sm:px-3 text-sm font-bold tabular-nums transition-colors cursor-pointer',
                        isActivePage
                          ? 'bg-gradient-to-r from-[#B9160A] via-[#E03609] to-[#F35B1C] text-white shadow-[0_4px_12px_-2px_rgba(217,45,16,0.45)]'
                          : 'text-[#27272A] hover:bg-[#F5EFEA] hover:text-[#111111] dark:text-neutral-200 dark:hover:bg-neutral-800'
                      )}
                    >
                      {item + 1}
                    </MotionActionButton>
                  );
                })}

                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  aria-label="Next page"
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                  className="inline-flex h-9 sm:h-10 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 sm:px-3 text-sm font-semibold text-[#18181B] transition-colors hover:bg-[#F5EFEA] disabled:pointer-events-none disabled:opacity-35 dark:text-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="h-4 w-4" />
                </MotionActionButton>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
