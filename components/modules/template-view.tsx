'use client';

import React, { useState, useMemo, useCallback } from 'react';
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
  Pencil,
  X,
  ArrowUp,
  ArrowDown,
  Code,
  Layout,
  Sparkles,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import type { TemplateRecord, TemplateField } from '@/lib/mock-data';
import {
  TEMPLATE_UI_THEMES,
  resolveTemplateUiTheme,
} from '@/lib/crosx-logic';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Switch } from '@/components/ui/controls';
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
import { TemplateThemePreview } from '@/components/shared/template-theme-preview';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface TemplateViewProps {
  subSection: 'create' | 'all';
}

const TEMPLATE_TYPE_OPTIONS = TEMPLATE_UI_THEMES.map((theme) => ({
  label: theme.label,
  value: theme.value,
  badge: theme.badge,
  description: theme.description,
}));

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

  // Create / Edit Template Builder State (Starts clean with 0 pre-filled mock fields)
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplType, setTplType] = useState<TemplateRecord['type']>('Aurora Glass');
  const [tplStatus, setTplStatus] = useState<TemplateRecord['status']>('active');
  const [previewMode, setPreviewMode] = useState<'form' | 'json'>('form');
  const [fields, setFields] = useState<TemplateField[]>([]);
  const [previewUpi, setPreviewUpi] = useState('yourname@ybl');

  // Modal Preview & Confirmation Dialogs for All Templates
  const [inspectingTemplate, setInspectingTemplate] =
    useState<TemplateRecord | null>(null);
  const [deletingTemplate, setDeletingTemplate] =
    useState<TemplateRecord | null>(null);
  const [archivingTemplate, setArchivingTemplate] =
    useState<TemplateRecord | null>(null);

  const resetBuilderForm = useCallback(() => {
    setEditingTemplateId(null);
    setTplName('');
    setTplType('Aurora Glass');
    setTplStatus('active');
    setFields([]);
    setPreviewMode('form');
  }, []);

  const handleStartEditTemplate = useCallback(
    (tpl: TemplateRecord) => {
      setEditingTemplateId(tpl.id);
      setTplName(tpl.name);
      setTplType(tpl.type);
      setTplStatus(tpl.status);
      setFields(tpl.fields.map((f) => ({ ...f })));
      setPreviewMode('form');
      setInspectingTemplate(null);
      setActiveSection('template-create');
    },
    [setActiveSection]
  );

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
    if (editingTemplateId) {
      updateTemplate(editingTemplateId, {
        name: tplName.trim(),
        type: tplType,
        status: tplStatus,
        fields,
      });
      toast.success(`Updated template "${tplName.trim()}" (${editingTemplateId})`);
      resetBuilderForm();
      setActiveSection('template-all');
      return;
    }
    const created = addTemplate({
      name: tplName.trim(),
      type: tplType,
      status: tplStatus,
      fields,
    });
    toast.success(`Saved template "${created.name}" (${created.id})`);
    resetBuilderForm();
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
        header: 'Template Design',
        cell: ({ row }) => {
          const theme = resolveTemplateUiTheme(row.original.type);
          return (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center -space-x-1 shrink-0" aria-hidden="true">
                {theme.swatches.map((hex, i) => (
                  <span
                    key={`${theme.id}-sw-${i}`}
                    className="h-3 w-3 rounded-full border border-black/15 dark:border-white/25"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
              <div className="min-w-0">
                <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                  {theme.label}
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  {theme.badge}
                </div>
              </div>
            </div>
          );
        },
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
                onClick={() => handleStartEditTemplate(t)}
                className="h-7 px-2.5 text-xs"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </Button>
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
                onClick={() => setDeletingTemplate(t)}
                className="h-7 w-7 text-red-600 hover:text-red-700 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        },
      },
    ],
    [addTemplate, handleStartEditTemplate]
  );

  return (
    <div className="space-y-6">
      {/* Header & Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {subSection === 'create'
              ? editingTemplateId
                ? `Edit Template (${editingTemplateId})`
                : 'Template Builder'
              : 'All Templates'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-neutral-300">
            Design luxury user-facing cashback intake templates (/&#123;CampaignName&#125;/Campaign) with
            real-time Framer Motion preview and schema validation.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-white/[0.1] dark:bg-[#1E1815]">
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => {
              resetBuilderForm();
              setActiveSection('template-create');
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
              subSection === 'create'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#2B221D] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-neutral-300'
            )}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>{editingTemplateId ? 'Editing Template' : 'Create Template'}</span>
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => {
              resetBuilderForm();
              setActiveSection('template-all');
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
              subSection === 'all'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#2B221D] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-neutral-300'
            )}
          >
            <FolderKanban className="h-3.5 w-3.5" />
            <span>All Templates ({templates.length})</span>
          </MotionActionButton>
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
                              <MotionActionButton
                                type="button"
                                motionPreset="icon"
                                aria-label="Move field up"
                                onClick={() => handleMoveField(idx, 'up')}
                                disabled={idx === 0}
                                className="rounded p-1.5 text-slate-400 hover:bg-slate-200/60 disabled:opacity-30 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </MotionActionButton>
                              <MotionActionButton
                                type="button"
                                motionPreset="icon"
                                aria-label="Move field down"
                                onClick={() => handleMoveField(idx, 'down')}
                                disabled={idx === fields.length - 1}
                                className="rounded p-1.5 text-slate-400 hover:bg-slate-200/60 disabled:opacity-30 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </MotionActionButton>
                              <MotionActionButton
                                type="button"
                                motionPreset="icon"
                                aria-label={`Remove field ${field.label}`}
                                onClick={() => handleRemoveField(field.id)}
                                className="rounded p-1.5 text-red-500 hover:bg-red-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </MotionActionButton>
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

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                {editingTemplateId ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      resetBuilderForm();
                      setActiveSection('template-all');
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel Edit</span>
                  </Button>
                ) : (
                  <span />
                )}
                <Button type="submit" size="sm">
                  <Save className="h-3.5 w-3.5" />
                  <span>{editingTemplateId ? 'Update Template' : 'Save Template'}</span>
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
                  Real-time rendering of how users see your /&#123;CampaignName&#125;/Campaign offer portal
                </CardDescription>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#090D16] shrink-0">
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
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
                </MotionActionButton>
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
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
                </MotionActionButton>
              </div>
            </CardHeader>

            <CardContent>
              {previewMode === 'form' ? (
                <TemplateThemePreview
                  templateName={tplName}
                  templateType={tplType}
                  fields={fields}
                  previewUpi={previewUpi}
                  onPreviewUpiChange={setPreviewUpi}
                  submitLabel="Verify Intake Submission"
                  onSimulateSubmit={() =>
                    toast.success(
                      `Simulated "${resolveTemplateUiTheme(tplType).label}" template submission passed schema validation`
                    )
                  }
                />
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
                label: 'Design Theme',
                options: TEMPLATE_UI_THEMES.map((theme) => ({
                  label: theme.label,
                  value: theme.value,
                })),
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
            <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
              {inspectingTemplate && (
                <>
                  <DialogHeader>
                    <DialogTitle className="font-display">
                      {inspectingTemplate.name}
                    </DialogTitle>
                    <DialogDescription>
                      {inspectingTemplate.id} ·{' '}
                      {resolveTemplateUiTheme(inspectingTemplate.type).label} (
                      {resolveTemplateUiTheme(inspectingTemplate.type).badge}) ·
                      Used by {inspectingTemplate.usageCount} campaigns
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <TemplateThemePreview
                      templateName={inspectingTemplate.name}
                      templateType={inspectingTemplate.type}
                      fields={inspectingTemplate.fields}
                      previewUpi="yourname@ybl"
                      submitLabel="Submit & Proceed"
                    />
                    {inspectingTemplate.fields.length > 0 && (
                      <div className="space-y-2">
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
                    )}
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
                      variant="outline"
                      size="sm"
                      onClick={() => handleStartEditTemplate(inspectingTemplate)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit Template</span>
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (inspectingTemplate.status === 'active') {
                          setArchivingTemplate(inspectingTemplate);
                        } else {
                          updateTemplate(inspectingTemplate.id, {
                            status: 'active',
                          });
                          toast.success(
                            `Activated template ${inspectingTemplate.id}`
                          );
                          setInspectingTemplate(null);
                        }
                      }}
                    >
                      {inspectingTemplate.status === 'active'
                        ? 'Archive Template'
                        : 'Activate Template'}
                    </Button>
                  </DialogFooter>
                </>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}

      {/* Confirm Delete Template */}
      <ConfirmActionDialog
        open={!!deletingTemplate}
        onOpenChange={(open) => !open && setDeletingTemplate(null)}
        variant="danger"
        title={`Delete template ${deletingTemplate?.id ?? ''}?`}
        description="This permanently removes the template schema. Campaigns bound to this template may need to bind another template."
        itemSummary={
          deletingTemplate
            ? `${deletingTemplate.name} (${deletingTemplate.id})`
            : undefined
        }
        confirmLabel="Delete Template"
        onConfirm={() => {
          if (!deletingTemplate) return;
          deleteTemplate(deletingTemplate.id);
          toast.success(`Deleted template ${deletingTemplate.id}`);
          setDeletingTemplate(null);
        }}
      />

      {/* Confirm Archive Template */}
      <ConfirmActionDialog
        open={!!archivingTemplate}
        onOpenChange={(open) => !open && setArchivingTemplate(null)}
        variant="warning"
        title={`Archive template ${archivingTemplate?.id ?? ''}?`}
        description="Archiving pauses this template from being selected in new campaigns until reactivated."
        itemSummary={
          archivingTemplate
            ? `${archivingTemplate.name} (${archivingTemplate.id})`
            : undefined
        }
        confirmLabel="Archive Template"
        onConfirm={() => {
          if (!archivingTemplate) return;
          updateTemplate(archivingTemplate.id, { status: 'archived' });
          toast.success(`Archived template ${archivingTemplate.id}`);
          setArchivingTemplate(null);
          setInspectingTemplate(null);
        }}
      />
    </div>
  );
}
