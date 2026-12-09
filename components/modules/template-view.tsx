'use client';

import React, { useState, useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileCode2,
  FolderKanban,
  Plus,
  Trash2,
  Save,
  Eye,
  Copy,
  ArrowUp,
  ArrowDown,
  Code,
  Layout,
  Sparkles,
  ArrowRight,
  Zap,
  ShieldCheck,
  IndianRupee,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import type { TemplateRecord, TemplateField } from '@/lib/mock-data';
import { getSelectOptionsForTemplateField } from '@/lib/crosx-logic';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Switch, Checkbox } from '@/components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { DataTable } from '@/components/shared/data-table';
import { StatusIndicator } from '@/components/shared/status-indicator';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface TemplateViewProps {
  subSection: 'create' | 'all';
}

const TEMPLATE_TYPE_OPTIONS = [
  { label: 'Lead Capture', value: 'Lead Capture' },
  { label: 'Postback Schema', value: 'Postback Schema' },
  { label: 'Offer Wall', value: 'Offer Wall' },
  { label: 'Attribution Pixel', value: 'Attribution Pixel' },
];

const TEMPLATE_STATUS_OPTIONS = [
  { label: 'Active', value: 'active' },
  { label: 'Draft', value: 'draft' },
  { label: 'Archived', value: 'archived' },
];

const FIELD_TYPE_OPTIONS = [
  { label: 'Text', value: 'text' },
  { label: 'Email', value: 'email' },
  { label: 'Phone', value: 'phone' },
  { label: 'Number', value: 'number' },
  { label: 'Select', value: 'select' },
  { label: 'Checkbox', value: 'checkbox' },
];

const QUICK_FIELD_PRESETS: Array<{
  label: string;
  key: string;
  type: TemplateField['type'];
  placeholder: string;
  required: boolean;
}> = [
  {
    label: 'Full Name',
    key: 'full_name',
    type: 'text',
    placeholder: 'Enter your full name',
    required: true,
  },
  {
    label: 'Mobile Number',
    key: 'phone_number',
    type: 'phone',
    placeholder: '10-digit WhatsApp / mobile number',
    required: true,
  },
  {
    label: 'Email Address',
    key: 'email',
    type: 'email',
    placeholder: 'you@example.com',
    required: true,
  },
  {
    label: 'City / Pincode',
    key: 'city_pincode',
    type: 'text',
    placeholder: 'e.g. Mumbai 400001',
    required: false,
  },
  {
    label: 'Offer Terms Consent',
    key: 'offer_consent',
    type: 'checkbox',
    placeholder: 'I agree to complete the advertiser milestone using real details',
    required: true,
  },
];

export function TemplateView({ subSection }: TemplateViewProps) {
  const {
    templates,
    addTemplate,
    updateTemplate,
    deleteTemplate,
    setActiveSection,
  } = useCrosXStore();

  // Create Template Builder State (Starts clean with 0 pre-filled mock fields)
  const [tplName, setTplName] = useState('');
  const [tplType, setTplType] = useState<TemplateRecord['type']>('Lead Capture');
  const [tplStatus, setTplStatus] = useState<TemplateRecord['status']>('active');
  const [previewMode, setPreviewMode] = useState<'form' | 'json'>('form');
  const [fields, setFields] = useState<TemplateField[]>([]);
  const [previewUpi, setPreviewUpi] = useState('yourname@ybl');

  // Modal Preview for All Templates
  const [inspectingTemplate, setInspectingTemplate] =
    useState<TemplateRecord | null>(null);

  const handleAddField = () => {
    const idx = fields.length + 1;
    setFields((prev) => [
      ...prev,
      {
        id: `fld-${Date.now()}-${idx}`,
        key: `field_${idx}`,
        label: `Field ${idx}`,
        type: 'text',
        required: true,
        placeholder: 'Enter value...',
      },
    ]);
  };

  const handleQuickAddPreset = (
    preset: (typeof QUICK_FIELD_PRESETS)[number]
  ) => {
    if (fields.some((f) => f.key === preset.key)) {
      toast.info(`Field "${preset.label}" is already in this template.`);
      return;
    }
    setFields((prev) => [
      ...prev,
      {
        id: `fld-${Date.now()}-${preset.key}`,
        key: preset.key,
        label: preset.label,
        type: preset.type,
        required: preset.required,
        placeholder: preset.placeholder,
      },
    ]);
  };

  const handleUpdateField = (id: string, patch: Partial<TemplateField>) => {
    setFields((prev) =>
      prev.map((f) => (f.id === id ? { ...f, ...patch } : f))
    );
  };

  const handleRemoveField = (id: string) => {
    setFields((prev) => prev.filter((f) => f.id !== id));
  };

  const handleMoveField = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= fields.length) return;
    const copy = [...fields];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setFields(copy);
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || tplName.trim().length < 3) {
      toast.error('Template name must be at least 3 characters');
      return;
    }
    const created = addTemplate({
      name: tplName.trim(),
      type: tplType,
      status: tplStatus,
      fields,
    });
    toast.success(`Saved template "${created.name}" (${created.id})`);
    setActiveSection('template-all');
  };

  const templateColumns = useMemo<ColumnDef<TemplateRecord>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Template',
        cell: ({ row }) => (
          <div>
            <div className="font-display font-bold text-slate-900 dark:text-white">
              {row.original.name}
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              {row.original.id}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'type',
        header: 'Type',
        cell: ({ row }) => (
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {row.original.type}
          </span>
        ),
      },
      {
        id: 'fieldsCount',
        header: 'Fields',
        accessorFn: (row) => row.fields.length,
        cell: ({ row }) => (
          <div>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {row.original.fields.length}
            </span>{' '}
            <span className="text-slate-500">fields</span>
            <div className="font-mono text-[11px] text-slate-400 truncate max-w-[220px]">
              {row.original.fields.map((f) => f.key).join(', ') ||
                'UPI ID only'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'usageCount',
        header: 'Usage',
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            {row.original.usageCount} campaigns
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusIndicator status={row.original.status} />,
      },
      {
        accessorKey: 'updatedAt',
        header: 'Updated',
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {row.original.updatedAt}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setInspectingTemplate(t)}
                className="h-7 px-2.5 text-xs"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Preview</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Duplicate ${t.name}`}
                onClick={() => {
                  const copy = addTemplate({
                    name: `${t.name} (Copy)`,
                    type: t.type,
                    status: 'draft',
                    fields: t.fields,
                  });
                  toast.success(`Duplicated template as ${copy.id}`);
                }}
                className="h-7 w-7"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${t.name}`}
                onClick={() => {
                  deleteTemplate(t.id);
                  toast.success(`Deleted template ${t.id}`);
                }}
                className="h-7 w-7 text-red-600 hover:text-red-700 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        },
      },
    ],
    [addTemplate, deleteTemplate]
  );

  return (
    <div className="space-y-6">
      {/* Header & Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {subSection === 'create' ? 'Template Builder' : 'All Templates'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Design luxury user-facing cashback intake templates (/l/code) with
            real-time Framer Motion preview and schema validation.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#090D16]">
          <button
            type="button"
            onClick={() => setActiveSection('template-create')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
              subSection === 'create'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            )}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>Create Template</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('template-all')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
              subSection === 'all'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            )}
          >
            <FolderKanban className="h-3.5 w-3.5" />
            <span>All Templates ({templates.length})</span>
          </button>
        </div>
      </div>

      {subSection === 'create' ? (
        <form
          onSubmit={handleSaveTemplate}
          className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start"
        >
          {/* Left 7 Columns: Schema & Field Configuration */}
          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <CardTitle className="font-display">
                Template Metadata &amp; Field Schema
              </CardTitle>
              <CardDescription>
                Configure template properties and add participant intake fields.
                Note: The User UPI ID field (Click ID) is automatically included
                on every campaign link.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-1">
                  <Label htmlFor="tpl-name">Template Name</Label>
                  <Input
                    id="tpl-name"
                    placeholder="e.g. Instant UPI Cashback Form"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-type">Template Type</Label>
                  <ThemedSelect
                    id="tpl-type"
                    ariaLabel="Template Type"
                    value={tplType}
                    onValueChange={(val) =>
                      setTplType(val as TemplateRecord['type'])
                    }
                    options={TEMPLATE_TYPE_OPTIONS}
                    searchable={false}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-status">Status</Label>
                  <ThemedSelect
                    id="tpl-status"
                    ariaLabel="Template Status"
                    value={tplStatus}
                    onValueChange={(val) =>
                      setTplStatus(val as TemplateRecord['status'])
                    }
                    options={TEMPLATE_STATUS_OPTIONS}
                    searchable={false}
                  />
                </div>
              </div>

              {/* 1-Click Quick Field Presets Bar */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-[#090D16]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#FF3B00]" />
                    <span>Quick-Add Common CPA Fields</span>
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Click to append to schema
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {QUICK_FIELD_PRESETS.map((preset) => (
                    <motion.button
                      key={preset.key}
                      type="button"
                      whileHover={{ y: -1.5, scale: 1.02 }}
                      whileTap={{ scale: 0.97 }}
                      transition={{ duration: 0.14 }}
                      onClick={() => handleQuickAddPreset(preset)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#FF3B00] hover:text-[#FF3B00] px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <Plus className="h-3 w-3 text-[#FF3B00]" />
                      <span>{preset.label}</span>
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Dynamic Field List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Custom Participant Fields ({fields.length} fields)
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddField}
                    className="h-8 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Custom Field</span>
                  </Button>
                </div>

                {fields.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                    No extra fields added yet. Use the Quick-Add buttons above
                    (e.g. Full Name, Mobile Number) or click &ldquo;Add Custom
                    Field&rdquo;.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <AnimatePresence initial={false}>
                      {fields.map((field, idx) => (
                        <motion.div
                          key={field.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.97 }}
                          whileHover={{ y: -1 }}
                          transition={{ duration: 0.18 }}
                          className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-[#090D16]"
                        >
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-end">
                            <div className="space-y-1 sm:col-span-4">
                              <Label className="text-[11px]">
                                Display Label
                              </Label>
                              <Input
                                value={field.label}
                                onChange={(e) =>
                                  handleUpdateField(field.id, {
                                    label: e.target.value,
                                  })
                                }
                                className="h-8 text-xs"
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px]">Payload Key</Label>
                              <Input
                                value={field.key}
                                onChange={(e) =>
                                  handleUpdateField(field.id, {
                                    key: e.target.value
                                      .toLowerCase()
                                      .replace(/\s+/g, '_'),
                                  })
                                }
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px]">Data Type</Label>
                              <ThemedSelect
                                ariaLabel={`Data type for ${field.label}`}
                                size="sm"
                                searchable={false}
                                value={field.type}
                                onValueChange={(val) =>
                                  handleUpdateField(field.id, {
                                    type: val as TemplateField['type'],
                                  })
                                }
                                options={FIELD_TYPE_OPTIONS}
                              />
                            </div>
                            <div className="flex items-center justify-end gap-1 sm:col-span-2">
                              <button
                                type="button"
                                aria-label="Move field up"
                                onClick={() => handleMoveField(idx, 'up')}
                                disabled={idx === 0}
                                className="rounded p-1.5 text-slate-400 hover:bg-slate-200/60 disabled:opacity-30 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Move field down"
                                onClick={() => handleMoveField(idx, 'down')}
                                disabled={idx === fields.length - 1}
                                className="rounded p-1.5 text-slate-400 hover:bg-slate-200/60 disabled:opacity-30 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove field ${field.label}`}
                                onClick={() => handleRemoveField(field.id)}
                                className="rounded p-1.5 text-red-500 hover:bg-red-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/60 pt-2 dark:border-slate-800/80">
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              <span>Placeholder:</span>
                              <input
                                type="text"
                                value={field.placeholder}
                                onChange={(e) =>
                                  handleUpdateField(field.id, {
                                    placeholder: e.target.value,
                                  })
                                }
                                className="bg-transparent font-mono text-xs text-slate-700 focus:outline-none dark:text-slate-300"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-500">
                                Required
                              </span>
                              <Switch
                                aria-label={`Required toggle for ${field.label}`}
                                checked={field.required}
                                onCheckedChange={(val) =>
                                  handleUpdateField(field.id, { required: val })
                                }
                              />
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>

              <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-slate-800">
                <Button type="submit" size="sm">
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Template</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Right 5 Columns: Live Interactive Izanagi Sunset-Aura Preview */}
          <Card className="lg:col-span-5 h-fit overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="font-display">
                  Live Luxury Template Preview
                </CardTitle>
                <CardDescription>
                  Real-time rendering of how users see your /l/code offer portal
                </CardDescription>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#090D16] shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewMode('form')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0',
                    previewMode === 'form'
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500'
                  )}
                >
                  <Layout className="h-3 w-3 shrink-0" />
                  <span>Form UI</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('json')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0',
                    previewMode === 'json'
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500'
                  )}
                >
                  <Code className="h-3 w-3 shrink-0" />
                  <span>JSON Schema</span>
                </button>
              </div>
            </CardHeader>

            <CardContent>
              {previewMode === 'form' ? (
                <div className="izanagi-aurora-canvas rounded-2xl p-4 sm:p-5 border border-black/[0.06] space-y-4 text-[#111111]">
                  {/* Mini Hero Header inside Live Preview */}
                  <div className="text-center space-y-1.5 pt-1">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.07] bg-white/85 px-3 py-0.5 text-[10px] font-semibold text-neutral-700">
                      <span>{tplType} · /l/preview</span>
                      <ArrowRight className="h-2.5 w-2.5 text-[#FF3B00]" />
                    </div>
                    <h3 className="font-display text-lg font-extrabold tracking-tight text-[#111111]">
                      {tplName || 'Instant UPI Cashback Template'}
                    </h3>
                  </div>

                  {/* Frosted Glass Bento Frame inside Live Preview */}
                  <div className="izanagi-floating-frame rounded-2xl p-2">
                    <div className="rounded-xl bg-white p-4 space-y-4 border border-black/[0.04]">
                      {/* Cashback Banner */}
                      <div className="flex items-center justify-between rounded-xl border border-[#FF3B00]/15 bg-[#FFF9F5] px-3.5 py-2.5">
                        <div>
                          <span className="text-[10px] font-semibold text-neutral-500 block">
                            Your UPI Cashback Reward
                          </span>
                          <span className="font-display text-lg font-extrabold text-[#111111] inline-flex items-center gap-0.5 tabular-nums">
                            <IndianRupee className="h-4 w-4 text-[#FF3B00]" />
                            500
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-emerald-600">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Click ID = UPI
                        </span>
                      </div>

                      {/* Always-Present UPI Input Field */}
                      <motion.div
                        whileHover={{ y: -1 }}
                        transition={{ duration: 0.14 }}
                        className="rounded-xl border border-neutral-200 bg-[#FAF9F6] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <Label className="text-[11px] font-bold text-[#111111] flex items-center gap-1">
                            <Zap className="h-3 w-3 text-[#FF3B00]" />
                            <span>Your UPI ID (For Cashback Payout) *</span>
                          </Label>
                        </div>
                        <Input
                          value={previewUpi}
                          onChange={(e) => setPreviewUpi(e.target.value)}
                          className="h-9 rounded-lg bg-white border-neutral-200 font-mono text-xs text-[#111111]"
                        />
                      </motion.div>

                      {/* Dynamic Template Fields */}
                      <div className="space-y-3">
                        {fields.map((f) => (
                          <motion.div
                            key={f.id}
                            whileHover={{ y: -1 }}
                            transition={{ duration: 0.14 }}
                            className="space-y-1"
                          >
                            {f.type === 'checkbox' ? (
                              <div className="flex items-center gap-2 rounded-lg border border-neutral-200/80 bg-[#FAF9F6] p-2.5">
                                <Checkbox id={`prev-${f.id}`} defaultChecked />
                                <Label
                                  htmlFor={`prev-${f.id}`}
                                  className="text-xs font-medium text-[#111111]"
                                >
                                  {f.label}{' '}
                                  {f.required && (
                                    <span className="text-[#FF3B00]">*</span>
                                  )}
                                </Label>
                              </div>
                            ) : f.type === 'select' ? (
                              <>
                                <div className="flex items-center justify-between">
                                  <Label
                                    htmlFor={`prev-${f.id}`}
                                    className="text-xs font-semibold text-[#111111]"
                                  >
                                    {f.label}{' '}
                                    {f.required && (
                                      <span className="text-[#FF3B00]">*</span>
                                    )}
                                  </Label>
                                  <span className="font-mono text-[10px] text-neutral-400">
                                    {f.key}
                                  </span>
                                </div>
                                <ThemedSelect
                                  id={`prev-${f.id}`}
                                  ariaLabel={f.label}
                                  size="sm"
                                  searchable={false}
                                  value={
                                    getSelectOptionsForTemplateField(f)[0]
                                      ?.value ?? ''
                                  }
                                  onValueChange={() => {}}
                                  options={getSelectOptionsForTemplateField(f)}
                                />
                              </>
                            ) : (
                              <>
                                <div className="flex items-center justify-between">
                                  <Label
                                    htmlFor={`prev-${f.id}`}
                                    className="text-xs font-semibold text-[#111111]"
                                  >
                                    {f.label}{' '}
                                    {f.required && (
                                      <span className="text-[#FF3B00]">*</span>
                                    )}
                                  </Label>
                                  <span className="font-mono text-[10px] text-neutral-400">
                                    {f.key}
                                  </span>
                                </div>
                                <Input
                                  id={`prev-${f.id}`}
                                  type={
                                    f.type === 'number' ? 'number' : 'text'
                                  }
                                  placeholder={f.placeholder}
                                  defaultValue=""
                                  className="h-9 rounded-lg bg-[#FAF9F6] border-neutral-200 text-xs text-[#111111]"
                                />
                              </>
                            )}
                          </motion.div>
                        ))}
                      </div>

                      {/* Signature Izanagi Glowing CTA Button */}
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.015, y: -1 }}
                        whileTap={{ scale: 0.985 }}
                        transition={{ duration: 0.15 }}
                        onClick={() =>
                          toast.success(
                            'Simulated template submission passed schema validation'
                          )
                        }
                        className="izanagi-primary-btn w-full h-10 rounded-xl px-4 text-white font-display font-bold text-xs flex items-center justify-between cursor-pointer"
                      >
                        <span>Verify Intake Submission</span>
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/20">
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </motion.button>
                    </div>
                  </div>
                </div>
              ) : (
                <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs text-slate-200 dark:border-slate-800">
                  {JSON.stringify(
                    {
                      template_name: tplName,
                      template_type: tplType,
                      status: tplStatus,
                      currency_standard: 'INR',
                      schema_version: '2026-12',
                      properties: Object.fromEntries(
                        fields.map((f) => [
                          f.key,
                          {
                            type: f.type,
                            label: f.label,
                            required: f.required,
                          },
                        ])
                      ),
                    },
                    null,
                    2
                  )}
                </pre>
              )}
            </CardContent>
          </Card>
        </form>
      ) : (
        <>
          <DataTable
            data={templates as unknown as Record<string, unknown>[]}
            columns={
              templateColumns as unknown as ColumnDef<
                Record<string, unknown>,
                unknown
              >[]
            }
            searchPlaceholder="Search template name, ID, or type..."
            searchKeys={['name', 'id', 'type']}
            dateKey="updatedAt"
            exportFilename="crosx-templates.csv"
            facets={[
              {
                key: 'type',
                label: 'Type',
                options: [
                  { label: 'Lead Capture', value: 'Lead Capture' },
                  { label: 'Postback Schema', value: 'Postback Schema' },
                  { label: 'Offer Wall', value: 'Offer Wall' },
                ],
              },
              {
                key: 'status',
                label: 'Status',
                options: [
                  { label: 'Active', value: 'active' },
                  { label: 'Draft', value: 'draft' },
                  { label: 'Archived', value: 'archived' },
                ],
              },
            ]}
          />

          <Dialog
            open={!!inspectingTemplate}
            onOpenChange={(open) => !open && setInspectingTemplate(null)}
          >
            <DialogContent>
              {inspectingTemplate && (
                <>
                  <DialogHeader>
                    <DialogTitle className="font-display">
                      {inspectingTemplate.name}
                    </DialogTitle>
                    <DialogDescription>
                      {inspectingTemplate.id} · {inspectingTemplate.type} · Used
                      by {inspectingTemplate.usageCount} campaigns
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-2.5">
                    {inspectingTemplate.fields.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                      >
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {f.label}
                          </div>
                          <div className="font-mono text-[11px] text-[#FF3B00]">
                            {f.key}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">
                          {f.type} · {f.required ? 'required' : 'optional'}
                        </span>
                      </div>
                    ))}
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setInspectingTemplate(null)}
                    >
                      Close
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        updateTemplate(inspectingTemplate.id, {
                          status:
                            inspectingTemplate.status === 'active'
                              ? 'archived'
                              : 'active',
                        });
                        toast.success(
                          `Updated status for ${inspectingTemplate.id}`
                        );
                        setInspectingTemplate(null);
                      }}
                    >
                      Toggle Active/Archive
                    </Button>
                  </DialogFooter>
                </>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
