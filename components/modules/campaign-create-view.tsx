'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { motion, useReducedMotion } from 'motion/react';
import {
  Check,
  ChevronRight,
  ChevronLeft,
  Save,
  Rocket,
  Link2,
  FileCode2,
  IndianRupee,
  Sliders,
  ShieldCheck,
  Calendar,
  Upload,
  Trash2,
  RefreshCw,
  Plus,
  Bell,
  AlertTriangle,
  Cpu,
  Layout,
  Code,
  Smartphone,
  Tablet,
  Monitor,
  CheckCircle2,
  Copy,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  convertToINR,
  formatINR,
  formatCompactNumber,
  calculateProfitMargins,
  MACRO_TOKEN_LIBRARY,
  encodeCampaignShortCode,
  buildCampaignUrlSlug,
  generateUniqueOfferId,
  isOfferIdUnique,
  isValidIPv4OrCIDR,
  DEFAULT_ADVANCED_OPTIONS,
  buildDefaultTemplatePreviewValues,
  validateTemplatePreviewSubmission,
  getCurrentLocalTodayIsoDate,
  getCurrentMonthLastDayIsoDate,
  resolveTemplateUiTheme,
  type TemplateSubmissionValidationResult,
  type SupportedCurrency,
  type TrackingMethod,
  type CampaignLogoAsset,
  type CampaignConversionEvent,
  type CampaignEventAlert,
  type CampaignAdvancedOptions,
  type CustomPayoutOverrideRule,
} from '@/lib/crosx-logic';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { ThemedDatePicker } from '@/components/ui/themed-date-picker';
import { Switch } from '@/components/ui/controls';
import { StatusIndicator } from '@/components/shared/status-indicator';
import { TemplateThemePreview } from '@/components/shared/template-theme-preview';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface WizardFormValues {
  // Step 01: Basic Details
  offerId: string;
  name: string;
  brand: string;
  category: string;
  description: string;
  warningNotice: string;
  status: 'active' | 'paused' | 'draft';
  startDate: string;
  endDate: string;
  totalCap: number;
  unlimitedCap: boolean;
  // Step 02: Tracking Details
  trackingMethod: TrackingMethod;
  trackingUrl: string;
  clickTrackingEnabled: boolean;
  conversionTrackingEnabled: boolean;
  attributionWindowDays: number;
  attributionModel: 'last_touch' | 'first_touch' | 'linear' | 'time_decay';
  postbackOverrideUrl: string;
  // Step 03: Template Selection
  templateId: string;
  // Step 04: Payout Configuration
  payoutType: string;
  advertiserPayout: number;
  payoutAmount: number;
  referralPayout: number;
  currency: SupportedCurrency;
  payableEventId: string;
  leadEventId: string;
  conversionCondition: string;
}

const STEPS = [
  { id: 1, number: '01', title: 'Basic Details', subtitle: 'Offer ID, brand, caps & logo', icon: Sliders },
  { id: 2, number: '02', title: 'Tracking Details', subtitle: 'Method, macros & events', icon: Link2 },
  { id: 3, number: '03', title: 'Template Selection', subtitle: 'Schema & payload binding', icon: FileCode2 },
  { id: 4, number: '04', title: 'Payout Config', subtitle: 'Margins & payable event', icon: IndianRupee },
  { id: 5, number: '05', title: 'Advanced Options', subtitle: 'Referral, overrides & UPI', icon: Cpu },
  { id: 6, number: '06', title: 'Review & Publish', subtitle: 'Audit contract & launch', icon: ShieldCheck },
];

const VERTICAL_SUGGESTIONS = [
  'Fintech',
  'Banking',
  'Mutual Funds',
  'E-commerce',
  'Gaming',
  'Education',
  'Insurance',
  'B2B SaaS',
  'Cybersecurity',
  'CleanTech',
];

const PAYOUT_MODEL_PRESETS = [
  'CPA',
  'CPL',
  'CPI',
  'CPS',
  'Revenue Share',
  'Hybrid CPA + RevShare',
  'Custom Milestone',
];

const STATUS_OPTIONS = [
  { label: 'Active (Immediate Routing)', value: 'active' },
  { label: 'Paused (Hold Traffic)', value: 'paused' },
  { label: 'Draft (Internal Review)', value: 'draft' },
];

const CURRENCY_OPTIONS = [
  { label: 'INR (₹ · Default Reporting)', value: 'INR', description: 'Native Indian Rupee settlement (1:1)' },
  { label: 'USD ($ · Converted to INR)', value: 'USD', description: 'Converted via reference FX rate' },
  { label: 'EUR (€ · Converted to INR)', value: 'EUR', description: 'Converted via reference FX rate' },
  { label: 'GBP (£ · Converted to INR)', value: 'GBP', description: 'Converted via reference FX rate' },
];

const ALERT_TRIGGER_OPTIONS = [
  { label: 'Repeated Tracking Failures', value: 'repeated_tracking_failures' },
  { label: 'Low Conversion Volume Drop', value: 'low_conversion_volume' },
  { label: 'Rejected Events Spike', value: 'rejected_events_spike' },
  { label: 'Cap Reached Threshold (%)', value: 'cap_reached_threshold' },
];

const ALERT_SEVERITY_OPTIONS = [
  { label: 'Critical (Pager / Immediate)', value: 'critical' },
  { label: 'Warning (Ops Alert)', value: 'warning' },
  { label: 'Info (Audit Digest)', value: 'info' },
];

const DEFAULT_ALERT_CHANNEL: CampaignEventAlert['channel'] = 'slack_ops';

const SAME_UPI_POLICY_OPTIONS = [
  { label: 'Flag for Manual Fraud Review (Hold Settlement)', value: 'manual_fraud_review' },
  { label: 'Restrict Payout Until Enhanced KYC', value: 'restrict_payout_until_kyc' },
  { label: 'Audit Log Only (Allow Settlement)', value: 'audit_log_only' },
];

export function CampaignCreateView() {
  const {
    campaigns,
    templates,
    settings,
    addCampaign,
    updateCampaign,
    setActiveSection,
    editingWizardCampaignId,
    setEditingWizardCampaignId,
  } = useCrosXStore();

  const prefersReducedMotion = useReducedMotion();
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [stepError, setStepError] = useState<string | null>(null);

  const editingCampaign = useMemo(
    () => campaigns.find((c) => c.id === editingWizardCampaignId) ?? null,
    [campaigns, editingWizardCampaignId]
  );

  const defaultOfferId = useMemo(
    () =>
      editingCampaign?.offerId ||
      generateUniqueOfferId(campaigns.map((c) => c.offerId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editingCampaign?.id]
  );

  const defaultStartDate = useMemo(
    () => getCurrentLocalTodayIsoDate(),
    []
  );
  const defaultEndDate = useMemo(
    () => getCurrentMonthLastDayIsoDate(),
    []
  );

  const [logoAsset, setLogoAsset] = useState<CampaignLogoAsset | null>(
    editingCampaign?.logoAsset ?? null
  );
  const [processSteps, setProcessSteps] = useState<string[]>(
    editingCampaign?.processSteps && editingCampaign.processSteps.length > 0
      ? editingCampaign.processSteps
      : [
          'Enter your active UPI ID and submit the required lead details.',
          'Complete the offer event step in the same session without switching devices.',
          'Wait for automatic event confirmation to receive instant INR cashback in your UPI account.',
        ]
  );
  const [conversionEvents, setConversionEvents] = useState<CampaignConversionEvent[]>(
    editingCampaign?.conversionEvents ?? []
  );
  const [eventAlerts, setEventAlerts] = useState<CampaignEventAlert[]>(
    editingCampaign?.eventAlerts ?? []
  );
  const [advancedOptions, setAdvancedOptions] = useState<CampaignAdvancedOptions>(
    editingCampaign?.advancedOptions ?? { ...DEFAULT_ADVANCED_OPTIONS }
  );

  // Local inputs for adding a new Conversion Event in Step 02
  const [newEvtName, setNewEvtName] = useState('');
  const [newEvtIdentifier, setNewEvtIdentifier] = useState('');
  const [newEvtIdentifierTouched, setNewEvtIdentifierTouched] = useState(false);
  const [newEvtDesc, setNewEvtDesc] = useState('');

  // Local inputs for adding an Event Alert in Step 02
  const [newAlertEventId, setNewAlertEventId] = useState<string>(
    editingCampaign?.payableEventId ||
      editingCampaign?.conversionEvents?.[0]?.identifier ||
      ''
  );
  const [newAlertCondition, setNewAlertCondition] =
    useState<CampaignEventAlert['triggerCondition']>('repeated_tracking_failures');
  const [newAlertThreshold, setNewAlertThreshold] = useState('');
  const [newAlertSeverity, setNewAlertSeverity] =
    useState<CampaignEventAlert['severity']>('warning');

  // Local inputs for adding a Custom Payout Override in Step 05
  const [overrideEventId, setOverrideEventId] = useState<string>(
    editingCampaign?.conversionEvents?.[0]?.identifier ?? ''
  );
  const [overrideAdvInr, setOverrideAdvInr] = useState<number>(0);
  const [overrideUserInr, setOverrideUserInr] = useState<number>(0);
  const [overrideRefInr, setOverrideRefInr] = useState<number>(0);

  const form = useForm<WizardFormValues>({
    defaultValues: {
      offerId: defaultOfferId,
      name: editingCampaign?.name ?? '',
      brand: editingCampaign?.brand ?? '',
      category: editingCampaign?.category ?? 'Fintech',
      description: editingCampaign?.description ?? '',
      warningNotice: editingCampaign?.warningNotice ?? '',
      status:
        editingCampaign?.status === 'completed'
          ? 'active'
          : editingCampaign?.status ?? 'active',
      startDate: editingCampaign?.startDate ?? defaultStartDate,
      endDate: editingCampaign?.endDate ?? defaultEndDate,
      totalCap: editingCampaign?.totalCap ?? editingCampaign?.dailyCap ?? 1000,
      unlimitedCap: editingCampaign?.unlimitedCap ?? false,
      trackingMethod: editingCampaign?.trackingMethod ?? 'S2S',
      trackingUrl: editingCampaign?.trackingUrl ?? '',
      clickTrackingEnabled: editingCampaign?.clickTrackingEnabled ?? true,
      conversionTrackingEnabled: editingCampaign?.conversionTrackingEnabled ?? true,
      attributionWindowDays: editingCampaign?.attributionWindowDays ?? 30,
      attributionModel: editingCampaign?.attributionModel ?? 'last_touch',
      postbackOverrideUrl: editingCampaign?.postbackOverrideUrl ?? '',
      templateId: editingCampaign?.templateId ?? templates[0]?.id ?? '',
      payoutType: editingCampaign?.payoutType ?? 'CPA',
      advertiserPayout: editingCampaign?.advertiserPayout ?? 0,
      payoutAmount: editingCampaign?.payoutAmount ?? 0,
      referralPayout: editingCampaign?.referralPayout ?? 0,
      currency: editingCampaign?.currency ?? 'INR',
      payableEventId:
        editingCampaign?.payableEventId ||
        editingCampaign?.conversionEvents?.[0]?.identifier ||
        '',
      leadEventId: editingCampaign?.leadEventId || '',
      conversionCondition: editingCampaign?.conversionCondition ?? '',
    },
  });

  useEffect(() => {
    if (editingCampaign) {
      form.reset({
        offerId: editingCampaign.offerId,
        name: editingCampaign.name,
        brand: editingCampaign.brand,
        category: editingCampaign.category,
        description: editingCampaign.description,
        warningNotice: editingCampaign.warningNotice ?? '',
        status:
          editingCampaign.status === 'completed' ? 'active' : editingCampaign.status,
        startDate: editingCampaign.startDate,
        endDate: editingCampaign.endDate,
        totalCap: editingCampaign.totalCap ?? editingCampaign.dailyCap ?? 1000,
        unlimitedCap: editingCampaign.unlimitedCap ?? false,
        trackingMethod: editingCampaign.trackingMethod ?? 'S2S',
        trackingUrl: editingCampaign.trackingUrl,
        clickTrackingEnabled: editingCampaign.clickTrackingEnabled,
        conversionTrackingEnabled: editingCampaign.conversionTrackingEnabled,
        attributionWindowDays: editingCampaign.attributionWindowDays,
        attributionModel: editingCampaign.attributionModel,
        postbackOverrideUrl: editingCampaign.postbackOverrideUrl ?? '',
        templateId: editingCampaign.templateId,
        payoutType: editingCampaign.payoutType,
        advertiserPayout:
          editingCampaign.advertiserPayout ?? editingCampaign.payoutAmount,
        payoutAmount: editingCampaign.payoutAmount,
        referralPayout: editingCampaign.referralPayout ?? 0,
        currency: editingCampaign.currency,
        payableEventId:
          editingCampaign.payableEventId ||
          editingCampaign.conversionEvents?.[0]?.identifier ||
          '',
        leadEventId: editingCampaign.leadEventId || '',
        conversionCondition: editingCampaign.conversionCondition,
      });
      setLogoAsset(editingCampaign.logoAsset ?? null);
      setProcessSteps(
        editingCampaign.processSteps && editingCampaign.processSteps.length > 0
          ? editingCampaign.processSteps
          : [
              'Enter your active UPI ID and submit the required lead details.',
              'Complete the offer event step in the same session without switching devices.',
              'Wait for automatic event confirmation to receive instant INR cashback in your UPI account.',
            ]
      );
      setConversionEvents(editingCampaign.conversionEvents ?? []);
      setEventAlerts(editingCampaign.eventAlerts ?? []);
      setAdvancedOptions(
        editingCampaign.advancedOptions ?? { ...DEFAULT_ADVANCED_OPTIONS }
      );
    }
  }, [editingCampaign, form]);

  const watched = form.watch();
  const selectedTemplate =
    templates.find((t) => t.id === watched.templateId) ?? templates[0];

  // Step 03: Select Template Dropdown Options & Interactive Live Form Preview State
  const templateOptions = useMemo(
    () =>
      templates.map((tpl) => {
        const theme = resolveTemplateUiTheme(tpl.type);
        return {
          label: tpl.name,
          value: tpl.id,
          badge: `${tpl.id} · ${theme.label}`,
          description: `${theme.badge} · ${tpl.fields.length} schema fields · Used by ${tpl.usageCount} campaigns`,
        };
      }),
    [templates]
  );

  const [templatePreviewTab, setTemplatePreviewTab] = useState<'live_form' | 'schema_json'>('live_form');
  const [templatePreviewViewport, setTemplatePreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [templatePreviewValues, setTemplatePreviewValues] = useState<Record<string, string | boolean>>(() =>
    selectedTemplate ? buildDefaultTemplatePreviewValues(selectedTemplate.fields, true) : {}
  );
  const [templateValidationResult, setTemplateValidationResult] =
    useState<TemplateSubmissionValidationResult | null>(null);

  // Synchronize interactive Live Form Preview values when selected template changes
  useEffect(() => {
    if (selectedTemplate) {
      const nextDefaults = buildDefaultTemplatePreviewValues(selectedTemplate.fields, true);
      setTemplatePreviewValues(nextDefaults);
      setTemplateValidationResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplate?.id]);

  const handleUpdatePreviewField = (key: string, value: string | boolean) => {
    setTemplatePreviewValues((prev) => ({
      ...prev,
      [key]: value,
    }));
    if (templateValidationResult) {
      setTemplateValidationResult(null);
    }
  };

  const handleTestTemplateSubmission = () => {
    if (!selectedTemplate) return;
    const result = validateTemplatePreviewSubmission(
      selectedTemplate.fields,
      templatePreviewValues
    );
    setTemplateValidationResult(result);
    if (result.valid) {
      toast.success(
        `Verified "${selectedTemplate.name}" (${selectedTemplate.id}) — all ${selectedTemplate.fields.length} schema fields passed validation`
      );
    } else {
      const issues = [...result.missingFields, ...result.invalidEmailFields];
      toast.error(`Template validation failed: check ${issues.join(', ')}`);
    }
  };

  // NOTE: Never overwrite or inject CrosX internal offerId into the Advertiser Destination URL.
  // Advertisers carry their own network offer_id / oId inside their tracking link; CrosX Offer ID is strictly internal for reports & user tracking.

  const offerIdUnique = isOfferIdUnique(
    watched.offerId || '',
    campaigns,
    editingCampaign?.id
  );

  // Convert Advertiser, User, and Referral payouts into INR for standardized margin calculation
  const advConversion = convertToINR(
    Number(watched.advertiserPayout) || 0,
    watched.currency,
    settings.exchangeRates
  );
  const userConversion = convertToINR(
    Number(watched.payoutAmount) || 0,
    watched.currency,
    settings.exchangeRates
  );
  const refConversion = convertToINR(
    Number(watched.referralPayout) || 0,
    watched.currency,
    settings.exchangeRates
  );

  const profitMargins = calculateProfitMargins(
    advConversion.amountInInr,
    userConversion.amountInInr,
    refConversion.amountInInr
  );

  const totalCapExposureInr = watched.unlimitedCap
    ? null
    : userConversion.amountInInr * (Number(watched.totalCap) || 0);

  const coreMacros = useMemo(
    () =>
      MACRO_TOKEN_LIBRARY.filter(
        (m) => m.category === 'core' && m.token !== 'offer_id'
      ),
    []
  );
  const subIdMacros = useMemo(
    () => MACRO_TOKEN_LIBRARY.filter((m) => m.category === 'sub_id'),
    []
  );

  const payableEventOptions = useMemo(
    () =>
      conversionEvents.map((evt) => ({
        label: `${evt.name} (${evt.identifier})`,
        value: evt.identifier,
        description: evt.description,
      })),
    [conversionEvents]
  );

  const leadEventOptions = useMemo(
    () => [
      {
        label: 'None (Disable Lead Counting)',
        value: '',
        description: 'Do not count any event from this campaign toward Dashboard Total Leads',
      },
      ...conversionEvents.map((evt) => ({
        label: `${evt.name} (${evt.identifier})`,
        value: evt.identifier,
        description: evt.description,
      })),
    ],
    [conversionEvents]
  );

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast.error('Unsupported logo format. Please upload PNG, JPEG, or WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Logo image must be 2 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const asset: CampaignLogoAsset = {
        fileName: file.name,
        mimeType: file.type as CampaignLogoAsset['mimeType'],
        sizeBytes: file.size,
        storagePath: `storage://crosx-assets/campaigns/${(watched.offerId || 'OFR').trim()}/${file.name}`,
        dataUrl: result,
        uploadedAt: new Date().toISOString(),
      };
      setLogoAsset(asset);
      toast.success(`Uploaded campaign logo "${file.name}"`);
    };
    reader.readAsDataURL(file);
  };

  const handleInsertMacro = (macroSyntax: string, tokenName: string) => {
    const currentUrl = watched.trackingUrl || '';
    const separator = currentUrl.includes('?') ? '&' : '?';
    const paramKey =
      tokenName === 'c' ? 'click_id' : tokenName === 'x' ? 'sub1' : tokenName;
    const nextUrl = `${currentUrl}${separator}${paramKey}=${macroSyntax}`;
    form.setValue('trackingUrl', nextUrl);
    toast.success(`Inserted ${paramKey}=${macroSyntax} into Tracking URL`);
  };

  const handleAddConversionEvent = () => {
    const cleanName = newEvtName.trim();
    const rawId =
      newEvtIdentifier.trim() ||
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');
    const cleanId = rawId
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!cleanName || !cleanId) {
      toast.error('Provide an Event Name (e.g. Trade Complete) and a valid Event Identifier (e.g. trade_complete).');
      return;
    }
    if (conversionEvents.some((e) => e.identifier.toLowerCase() === cleanId)) {
      toast.error(`Conversion event identifier "${cleanId}" already exists.`);
      return;
    }
    const created: CampaignConversionEvent = {
      id: `evt_${Date.now()}`,
      name: cleanName,
      identifier: cleanId,
      description: newEvtDesc.trim() || cleanName,
      active: true,
      payoutMappingInr: 0,
      isProtectedHistorical: false,
    };
    const updated = [...conversionEvents, created];
    setConversionEvents(updated);
    if (!watched.payableEventId) {
      form.setValue('payableEventId', created.identifier);
    }
    if (!watched.conversionCondition) {
      form.setValue('conversionCondition', created.description);
    }
    if (!newAlertEventId) {
      setNewAlertEventId(created.identifier);
    }
    if (!overrideEventId) {
      setOverrideEventId(created.identifier);
    }
    setNewEvtName('');
    setNewEvtIdentifier('');
    setNewEvtIdentifierTouched(false);
    setNewEvtDesc('');
    toast.success(`Added conversion event "${cleanName}" (${cleanId})`);
  };

  const handleRemoveConversionEvent = (evt: CampaignConversionEvent) => {
    const nextEvents = conversionEvents.filter((item) => item.id !== evt.id);
    setConversionEvents(nextEvents);
    if (watched.payableEventId === evt.identifier) {
      form.setValue('payableEventId', nextEvents[0]?.identifier || '');
    }
    if (watched.leadEventId === evt.identifier) {
      form.setValue('leadEventId', '');
    }
    toast.success(`Removed conversion event "${evt.name}" (${evt.identifier})`);
  };

  const handleAddEventAlert = () => {
    const resolvedEventId =
      newAlertEventId.trim() ||
      watched.payableEventId ||
      conversionEvents[0]?.identifier ||
      '';
    if (!resolvedEventId) {
      toast.error('Add at least one Conversion Event above before creating an Event Alert.');
      return;
    }
    if (!newAlertThreshold.trim()) {
      toast.error('Specify a threshold condition for the event alert (e.g. 85% or 5 failures in 15m).');
      return;
    }
    const alertItem: CampaignEventAlert = {
      id: `alt_${Date.now()}`,
      eventIdentifier: resolvedEventId,
      triggerCondition: newAlertCondition,
      thresholdValue: newAlertThreshold.trim(),
      severity: newAlertSeverity,
      channel: DEFAULT_ALERT_CHANNEL,
      enabled: true,
    };
    setEventAlerts((prev) => [...prev, alertItem]);
    setNewAlertThreshold('');
    toast.success(`Added ${alertItem.severity.toUpperCase()} alert for ${alertItem.eventIdentifier}`);
  };

  const handleAddCustomPayoutOverride = () => {
    const resolvedEventId =
      overrideEventId || watched.payableEventId || conversionEvents[0]?.identifier || '';
    if (!resolvedEventId) {
      toast.error('Add at least one Conversion Event in Step 02 before creating an override.');
      return;
    }
    const rule: CustomPayoutOverrideRule = {
      id: `ovr_${Date.now()}`,
      eventIdentifier: resolvedEventId,
      advertiserPayoutInr: Math.max(0, Number(overrideAdvInr) || 0),
      userPayoutInr: Math.max(0, Number(overrideUserInr) || 0),
      referralPayoutInr: Math.max(0, Number(overrideRefInr) || 0),
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setAdvancedOptions((prev) => ({
      ...prev,
      customPayoutOverrides: [...prev.customPayoutOverrides, rule],
    }));
    toast.success(`Added custom payout override for event "${rule.eventIdentifier}"`);
  };

  const ensureConversionEventsCommitted = (): CampaignConversionEvent[] => {
    if (conversionEvents.length > 0) {
      if (newEvtName.trim()) {
        const cleanName = newEvtName.trim();
        const cleanId = (
          newEvtIdentifier.trim() ||
          cleanName
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_')
            .replace(/^_+|_+$/g, '')
        )
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '');
        if (
          cleanId &&
          !conversionEvents.some((e) => e.identifier.toLowerCase() === cleanId)
        ) {
          const pendingEvt: CampaignConversionEvent = {
            id: `evt_${Date.now()}`,
            name: cleanName,
            identifier: cleanId,
            description: newEvtDesc.trim() || cleanName,
            active: true,
            payoutMappingInr: 0,
            isProtectedHistorical: false,
          };
          const merged = [...conversionEvents, pendingEvt];
          setConversionEvents(merged);
          setNewEvtName('');
          setNewEvtIdentifier('');
          setNewEvtIdentifierTouched(false);
          setNewEvtDesc('');
          return merged;
        }
      }
      return conversionEvents;
    }

    const cleanName = newEvtName.trim() || 'Campaign Complete';
    const cleanId =
      (
        newEvtIdentifier.trim() ||
        cleanName
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '')
      )
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'campaign_complete';

    const fallbackEvt: CampaignConversionEvent = {
      id: `evt_${Date.now()}`,
      name: cleanName,
      identifier: cleanId,
      description: newEvtDesc.trim() || cleanName,
      active: true,
      payoutMappingInr: 0,
      isProtectedHistorical: false,
    };
    const nextList = [fallbackEvt];
    setConversionEvents(nextList);
    if (!watched.payableEventId) {
      form.setValue('payableEventId', fallbackEvt.identifier);
    }
    if (!watched.conversionCondition) {
      form.setValue('conversionCondition', fallbackEvt.description);
    }
    setNewEvtName('');
    setNewEvtIdentifier('');
    setNewEvtIdentifierTouched(false);
    setNewEvtDesc('');
    return nextList;
  };

  const failStepValidation = (msg: string): false => {
    setStepError(msg);
    toast.error(msg);
    return false;
  };

  const validateStep = (stepToCheck: number): boolean => {
    setStepError(null);
    if (stepToCheck === 1) {
      if (!watched.name || watched.name.trim().length < 2) {
        return failStepValidation('Campaign Name is required (minimum 2 characters).');
      }
      if (!watched.brand || watched.brand.trim().length < 2) {
        return failStepValidation('Brand / Advertiser name is required.');
      }
      if (!watched.category || watched.category.trim().length < 2) {
        return failStepValidation('Vertical Category is required.');
      }
      if (!watched.offerId || watched.offerId.trim().length < 3) {
        return failStepValidation('Offer ID is required.');
      }
      if (!offerIdUnique) {
        return failStepValidation(
          `Offer ID "${watched.offerId.trim()}" is already in use by another campaign. Please enter or generate a unique Offer ID.`
        );
      }
      if (
        !watched.unlimitedCap &&
        (Number.isNaN(Number(watched.totalCap)) ||
          Number(watched.totalCap) < 0 ||
          !Number.isInteger(Number(watched.totalCap)))
      ) {
        return failStepValidation('Total Caps must be a non-negative integer.');
      }
      if (!watched.description || watched.description.trim().length < 10) {
        const autoDesc = `${watched.name.trim()} official campaign by ${watched.brand.trim()} (${watched.category.trim()}).`;
        form.setValue('description', autoDesc);
      }
      if (!watched.startDate || !watched.endDate) {
        return failStepValidation('Start Date and End Date are required.');
      }
      if (watched.endDate < watched.startDate) {
        return failStepValidation('End Date cannot be earlier than Start Date.');
      }
    } else if (stepToCheck === 2) {
      let rawUrl = (watched.trackingUrl || '').trim();
      if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
        rawUrl = `https://${rawUrl}`;
        form.setValue('trackingUrl', rawUrl);
      }
      try {
        new URL(rawUrl);
      } catch {
        return failStepValidation(
          'Advertiser Destination URL is required in Step 02 (e.g. https://advertiser.com/offer).'
        );
      }
      ensureConversionEventsCommitted();
    } else if (stepToCheck === 3) {
      if (!watched.templateId) {
        return failStepValidation('Please select a campaign schema template.');
      }
    } else if (stepToCheck === 4) {
      if (!watched.payoutType || watched.payoutType.trim().length === 0) {
        form.setValue('payoutType', 'CPA');
      }
      if (Number(watched.advertiserPayout) < 0 || Number.isNaN(Number(watched.advertiserPayout))) {
        return failStepValidation('Advertiser Payout must be a non-negative number.');
      }
      if (Number(watched.payoutAmount) < 0 || Number.isNaN(Number(watched.payoutAmount))) {
        return failStepValidation('User Payout must be a non-negative number.');
      }
      if (Number(watched.referralPayout) < 0 || Number.isNaN(Number(watched.referralPayout))) {
        return failStepValidation('Referral Payout must be a non-negative number.');
      }
      const ensuredEvents = ensureConversionEventsCommitted();
      if (!watched.payableEventId) {
        form.setValue('payableEventId', ensuredEvents[0]?.identifier || 'campaign_complete');
      }
      if (!watched.conversionCondition || watched.conversionCondition.trim().length < 3) {
        form.setValue(
          'conversionCondition',
          ensuredEvents[0]?.description || 'Verified Conversion Event'
        );
      }
    } else if (stepToCheck === 5) {
      if (
        advancedOptions.ipSimulationTestMode &&
        !isValidIPv4OrCIDR(advancedOptions.syntheticTestIp || '')
      ) {
        return failStepValidation(
          'Sandbox Synthetic Test IP must be a valid IPv4/IPv6 address or CIDR block.'
        );
      }
    }
    return true;
  };

  const handleNext = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(6, prev + 1));
    }
  };

  const handleBack = () => {
    setStepError(null);
    setCurrentStep((prev) => Math.max(1, prev - 1));
  };

  const buildCampaignPayload = (overrideStatus?: 'active' | 'paused' | 'draft') => {
    const ensuredEvents = ensureConversionEventsCommitted();
    const cleanOfferId =
      watched.offerId.trim() ||
      generateUniqueOfferId(campaigns.map((c) => c.offerId));
    const cleanTotalCap = watched.unlimitedCap
      ? 0
      : Math.max(0, Math.floor(Number(watched.totalCap) || 0));

    let cleanTrackingUrl = (watched.trackingUrl || '').trim();
    if (cleanTrackingUrl && !/^https?:\/\//i.test(cleanTrackingUrl)) {
      cleanTrackingUrl = `https://${cleanTrackingUrl}`;
    }

    return {
      offerId: cleanOfferId,
      name: watched.name.trim() || 'Untitled CrosX Campaign',
      brand: watched.brand.trim() || 'Unassigned Brand',
      category: watched.category.trim() || 'Fintech',
      description:
        watched.description.trim() ||
        `${watched.name.trim() || 'CrosX'} official campaign by ${watched.brand.trim() || 'Advertiser'}.`,
      processSteps: processSteps.map((step) => step.trim()).filter(Boolean),
      warningNotice: watched.warningNotice?.trim() || undefined,
      status: overrideStatus ?? watched.status,
      startDate: watched.startDate,
      endDate: watched.endDate,
      totalCap: cleanTotalCap,
      unlimitedCap: watched.unlimitedCap,
      logoAsset,
      trackingMethod: watched.trackingMethod,
      trackingUrl: cleanTrackingUrl,
      clickTrackingEnabled: watched.clickTrackingEnabled,
      conversionTrackingEnabled: watched.conversionTrackingEnabled,
      attributionWindowDays: Number(watched.attributionWindowDays) || 30,
      attributionModel: watched.attributionModel,
      postbackOverrideUrl: watched.postbackOverrideUrl?.trim() || undefined,
      conversionEvents: ensuredEvents,
      eventAlerts,
      templateId: watched.templateId,
      payoutType: watched.payoutType.trim() || 'CPA',
      advertiserPayout: Math.max(0, Number(watched.advertiserPayout) || 0),
      payoutAmount: Math.max(0, Number(watched.payoutAmount) || 0),
      referralPayout: Math.max(0, Number(watched.referralPayout) || 0),
      currency: watched.currency,
      exchangeRateToInr: userConversion.exchangeRateUsed ?? 1,
      payableEventId:
        watched.payableEventId ||
        ensuredEvents[0]?.identifier ||
        'campaign_complete',
      leadEventId: watched.leadEventId?.trim() || undefined,
      conversionCondition:
        watched.conversionCondition.trim() || 'Verified Conversion Event',
      dailyCap: cleanTotalCap,
      advancedOptions: {
        ...advancedOptions,
        referralFeaturesEnabled:
          Boolean(advancedOptions.referralFeaturesEnabled) ||
          Math.max(0, Number(watched.referralPayout) || 0) > 0 ||
          advancedOptions.customPayoutOverrides.some(
            (o) => Number(o.referralPayoutInr) > 0
          ),
      },
    };
  };

  const handleSaveDraft = () => {
    const payload = buildCampaignPayload('draft');
    if (editingCampaign) {
      updateCampaign(editingCampaign.id, payload);
      setEditingWizardCampaignId(null);
      toast.success(`Updated draft "${payload.name}" (${payload.offerId})`);
    } else {
      addCampaign(payload);
      toast.success(`Saved draft "${payload.name}" (${payload.offerId}) to All Campaigns`);
    }
    setActiveSection('campaign-all');
  };

  const handlePublishCampaign = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    for (let s = 1; s <= 5; s++) {
      if (!validateStep(s)) {
        setCurrentStep(s);
        return;
      }
    }

    const payload = buildCampaignPayload();
    if (editingCampaign) {
      updateCampaign(editingCampaign.id, payload);
      setEditingWizardCampaignId(null);
      toast.success(
        `Updated campaign "${payload.name}" (${editingCampaign.id} · ${payload.offerId})`
      );
    } else {
      const created = addCampaign(payload);
      toast.success(
        `Published "${created.name}" (${created.id} · ${created.offerId}) — User Payout ${formatINR(userConversion.amountInInr)} (${created.payoutType})`
      );
    }
    setActiveSection('campaign-all');
  };

  const progressPercentage = Math.round((currentStep / 6) * 100);

  return (
    <div className="space-y-6">
      {/* Enterprise Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-4 dark:border-slate-800/90">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#D92D10] dark:text-[#FB7A24]">
            <span>Campaign Wizard V2 · Enterprise Provisioning</span>
            <span>·</span>
            <span>Step 0{currentStep} of 06</span>
            {editingCampaign && (
              <Badge variant="info">Editing {editingCampaign.id}</Badge>
            )}
          </div>
          <h1 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {editingCampaign ? `Edit Campaign · ${editingCampaign.name}` : 'Create Campaign'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Configure Offer ID, multi-method tracking macros, conversion events, INR unit economics & margins, advanced fraud rules, and final contract review.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => handlePublishCampaign()}>
            <Rocket className="h-3.5 w-3.5" />
            <span>{editingCampaign ? 'Save Updates' : 'Publish Campaign'}</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleSaveDraft}>
            <Save className="h-3.5 w-3.5" />
            <span>Save as Draft</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingWizardCampaignId(null);
              setActiveSection('campaign-all');
            }}
          >
            Cancel
          </Button>
        </div>
      </div>

      {/* 6-Step Enterprise Stepper Bar */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-3 sm:p-4 shadow-2xs dark:border-slate-800/90 dark:bg-[#0F1623]">
        <div className="mb-2.5 flex items-center justify-between text-xs sm:text-sm">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Campaign Wizard Progress
          </span>
          <span className="font-mono text-xs sm:text-sm font-bold text-[#D92D10] dark:text-[#FB7A24] tabular-nums">
            Step 0{currentStep} / 06 ({progressPercentage}%)
          </span>
        </div>
        <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-[#E03609] transition-all duration-300"
            style={{ width: `${progressPercentage}%` }}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          {STEPS.map((step) => {
            const isCompleted = currentStep > step.id;
            const isCurrent = currentStep === step.id;
            return (
              <MotionActionButton
                key={step.id}
                type="button"
                motionPreset="subtle"
                onClick={() => {
                  if (step.id < currentStep || validateStep(currentStep)) {
                    setCurrentStep(step.id);
                  }
                }}
                className={cn(
                  'group flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer',
                  isCurrent
                    ? 'border-[#E03609] bg-[#FFF3EC]/50 shadow-2xs dark:border-[#E03609] dark:bg-[#E03609]/15'
                    : isCompleted
                    ? 'border-emerald-500/40 bg-emerald-50/20 dark:border-emerald-500/30 dark:bg-emerald-950/10'
                    : 'border-slate-200 bg-slate-50/40 opacity-85 hover:opacity-100 hover:border-slate-300 dark:border-slate-800 dark:bg-[#090D16]/60'
                )}
              >
                <div
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold transition-colors',
                    isCurrent
                      ? 'bg-[#E03609] text-white shadow-xs'
                      : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  )}
                >
                  {isCompleted ? <Check className="h-4 w-4" /> : step.number}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {step.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {step.subtitle}
                  </div>
                </div>
              </MotionActionButton>
            );
          })}
        </div>
      </div>

      {stepError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-600 dark:text-red-400"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{stepError}</span>
        </div>
      )}

      {/* Main Builder (Full-Width — Live Contract Summary Removed) */}
      <form onSubmit={handlePublishCampaign} className="grid grid-cols-1 gap-6">
        <Card className="w-full shadow-2xs">
          <motion.div
            key={currentStep}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* =========================================================
                STEP 01: BASIC DETAILS
               ========================================================= */}
            {currentStep === 1 && (
              <>
                <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
                  <CardTitle>01. Basic Details, Offer Identity & Total Caps</CardTitle>
                  <CardDescription>
                    Configure Campaign Name, Brand/Advertiser, Vertical Category, unique Offer ID, Total Caps, Campaign Logo, and Flight Window.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5 pt-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-name">Campaign Name *</Label>
                      <Input
                        id="cmp-name"
                        placeholder="e.g. HDFC Sky Demat Account Q4"
                        {...form.register('name')}
                      />
                      <p className="text-[11px] text-slate-400">
                        Minimum 3 characters. Displayed across publisher feeds and reports.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-brand">Brand / Advertiser *</Label>
                      <Input
                        id="cmp-brand"
                        placeholder="e.g. HDFC Sky Financial Services"
                        {...form.register('brand')}
                      />
                      <p className="text-[11px] text-slate-400">
                        Stored separately from campaign name for advertiser reconciliation.
                      </p>
                    </div>
                  </div>

                  {/* Offer ID & Routing Status */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="cmp-offer-id">Offer ID *</Label>
                        <span
                          className={cn(
                            'font-mono text-[10px] font-semibold',
                            offerIdUnique
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          )}
                        >
                          {offerIdUnique ? '✓ Unique Offer ID' : '✕ Duplicate Offer ID'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          id="cmp-offer-id"
                          className="font-mono uppercase"
                          placeholder="e.g. OFR-9012"
                          {...form.register('offerId')}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label="Regenerate Unique Offer ID"
                          onClick={() => {
                            const nextId = generateUniqueOfferId(
                              campaigns.map((c) => c.offerId)
                            );
                            form.setValue('offerId', nextId);
                            toast.success(`Generated unique Offer ID: ${nextId}`);
                          }}
                          className="shrink-0"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Generate</span>
                        </Button>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Internal CrosX Offer ID used only inside Submissions, Clicks, Conversions &amp; User Tracker reports (never sent to Advertiser URLs).
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-status">Initial Routing Status</Label>
                      <ThemedSelect
                        id="cmp-status"
                        ariaLabel="Initial Status"
                        value={watched.status}
                        onValueChange={(val) =>
                          form.setValue('status', val as 'active' | 'paused' | 'draft')
                        }
                        options={STATUS_OPTIONS}
                        searchable={false}
                      />
                      <p className="text-[11px] text-slate-400">
                        Controls whether traffic redirects immediately upon publish.
                      </p>
                    </div>
                  </div>

                  {/* Vertical Category Free-Text Input + Suggestions */}
                  <div className="space-y-1.5">
                    <Label htmlFor="cmp-category">Vertical Category *</Label>
                    <Input
                      id="cmp-category"
                      placeholder="Enter vertical (e.g. Fintech, Banking, Mutual Funds, Gaming, Insurance...)"
                      {...form.register('category')}
                    />
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] text-slate-400">Quick Verticals:</span>
                      {VERTICAL_SUGGESTIONS.map((vert) => (
                        <MotionActionButton
                          key={vert}
                          type="button"
                          motionPreset="subtle"
                          onClick={() => form.setValue('category', vert)}
                          className={cn(
                            'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                            watched.category.trim().toLowerCase() === vert.toLowerCase()
                              ? 'border-[#E03609] bg-[#FFF3EC] text-[#B9160A] dark:border-[#E03609] dark:bg-[#E03609]/20 dark:text-[#FDBA74]'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-300'
                          )}
                        >
                          {vert}
                        </MotionActionButton>
                      ))}
                    </div>
                  </div>

                  {/* Total Caps Configuration */}
                  <div className="rounded-xl border border-black/[0.04] bg-slate-50/50 p-4 dark:border-white/[0.06] dark:bg-[#090D16]/60">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <Label htmlFor="cmp-total-cap" className="text-xs font-semibold">
                          Total Campaign Main Payable Event Cap *
                        </Label>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Maximum permitted main payable events across the campaign lifecycle. Enforced across attribution and reporting.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 dark:text-slate-400">
                          Unlimited Cap Mode
                        </span>
                        <Switch
                          aria-label="Enable Unlimited Cap Mode"
                          checked={watched.unlimitedCap}
                          onCheckedChange={(val) => form.setValue('unlimitedCap', val)}
                        />
                      </div>
                    </div>

                    {!watched.unlimitedCap ? (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                        <div>
                          <Input
                            id="cmp-total-cap"
                            type="number"
                            min={0}
                            step={1}
                            className="font-mono tabular-nums"
                            {...form.register('totalCap', { valueAsNumber: true })}
                          />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          Max Cap Exposure:{' '}
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {formatINR(totalCapExposureInr ?? 0)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 rounded-lg border border-[#E03609]/20 bg-[#FFF3EC]/70 px-3 py-2 text-xs text-[#D92D10] dark:text-[#FB7A24]">
                        Unlimited Main Payable Event Cap active — campaign will accept uncapped qualified payable events during the active flight window.
                      </div>
                    )}
                  </div>

                  {/* Campaign Logo Upload */}
                  <div className="rounded-xl border border-black/[0.04] bg-slate-50/50 p-4 dark:border-white/[0.06] dark:bg-[#090D16]/60">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Campaign Brand Logo (PNG, JPEG, WebP)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Displayed in All Campaigns, offer walls, and partner postback directories.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor="cmp-logo-upload"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.06] bg-white px-3 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#0F1623] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>{logoAsset ? 'Replace Logo' : 'Upload Image'}</span>
                          <input
                            id="cmp-logo-upload"
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleLogoFileChange}
                            className="sr-only"
                          />
                        </label>
                        {logoAsset && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setLogoAsset(null);
                              toast.info('Removed campaign logo');
                            }}
                            className="text-red-600 hover:text-red-700 dark:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    {logoAsset && (
                      <div className="mt-3 flex items-center gap-3.5 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#0F1623]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={logoAsset.dataUrl}
                          alt={logoAsset.fileName}
                          className="h-12 w-12 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                        />
                        <div className="min-w-0 flex-1 text-xs">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {logoAsset.fileName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {(logoAsset.sizeBytes / 1024).toFixed(1)} KB · {logoAsset.mimeType} ·{' '}
                            {logoAsset.storagePath}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cmp-desc">Description &amp; Traffic Guidelines *</Label>
                    <Textarea
                      id="cmp-desc"
                      placeholder="Specify allowed traffic channels, geo restrictions, and qualification criteria..."
                      {...form.register('description')}
                    />
                  </div>

                  {/* Step-by-Step Campaign Process Builder (Displayed on Submission, Referral & Tracker Pages) */}
                  <div className="rounded-2xl border border-black/[0.06] bg-[#FAF8F5] p-4 sm:p-5 space-y-3.5 dark:border-white/[0.1] dark:bg-[#140F0D]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-[#111111] dark:text-white">
                          Step-by-Step Campaign Process
                        </div>
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5">
                          Shown in exact order on the Submission Page, Referral Page, and Campaign Tracker so users follow every milestone accurately.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setProcessSteps((prev) => [...prev, ''])}
                        className="shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Step</span>
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-500/25 dark:bg-amber-950/30 dark:text-amber-100">
                      <span>
                        Dynamic Cashback Macro:{' '}
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#D92D10] border border-amber-200 dark:bg-[#1A1412] dark:border-amber-500/30 dark:text-[#FB7A24]">
                          {'{PAYOUT}'}
                        </code>{' '}
                        auto-displays each user&apos;s exact cashback (including custom referral payouts).
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setProcessSteps((prev) => {
                            if (prev.length === 0) {
                              return [
                                'After completing all the steps, you will get flat {PAYOUT} cashback directly to your UPI ID.',
                              ];
                            }
                            const next = [...prev];
                            const lastIdx = next.length - 1;
                            const curr = next[lastIdx] || '';
                            next[lastIdx] = curr.includes('{PAYOUT}')
                              ? curr
                              : curr
                                ? `${curr.trim()} {PAYOUT}`
                                : 'After completing all the steps, you will get flat {PAYOUT} cashback.';
                            return next;
                          })
                        }
                        className="h-7 px-2.5 text-[11px] font-semibold text-[#B9160A] hover:bg-amber-100/80 dark:text-[#FB7A24]"
                      >
                        Insert {'{PAYOUT}'}
                      </Button>
                    </div>

                    <div className="space-y-2.5">
                      {processSteps.map((stepVal, idx) => (
                        <div
                          key={`wizard-step-${idx}`}
                          className="flex items-center gap-2.5"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FF3B00] font-mono text-xs font-bold text-white tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <Input
                            aria-label={`Process step ${idx + 1}`}
                            placeholder={`Describe step ${idx + 1} (tip: use {PAYOUT} for dynamic cashback)...`}
                            value={stepVal}
                            onChange={(e) => {
                              const next = [...processSteps];
                              next[idx] = e.target.value;
                              setProcessSteps(next);
                            }}
                          />
                          {processSteps.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Remove step ${idx + 1}`}
                              onClick={() =>
                                setProcessSteps((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                              className="shrink-0 text-rose-600 hover:text-rose-700 dark:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Custom Warning Notice right beneath Process Steps */}
                    <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.1] space-y-1.5">
                      <Label
                        htmlFor="cmp-warning-notice"
                        className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-[#D92D10] dark:text-[#FB7A24]" />
                        <span>Custom Warning Notice (Shown Right After Process Steps)</span>
                      </Label>
                      <Textarea
                        id="cmp-warning-notice"
                        placeholder="e.g. Use a fresh mobile number & unique UPI ID. Do not use VPN, incognito mode, or duplicate accounts — non-compliant leads will be rejected."
                        className="min-h-[82px]"
                        {...form.register('warningNotice')}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 text-[#D92D10] dark:text-[#FB7A24]" />
                        <span>Campaign Flight Schedule (Current Month Auto-Bound)</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#D92D10] dark:text-[#FB7A24]">
                        {watched.startDate} → {watched.endDate}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="cmp-start">Start Date (Today Default)</Label>
                        <ThemedDatePicker
                          id="cmp-start"
                          value={watched.startDate}
                          onChange={(nextIso) => {
                            form.setValue('startDate', nextIso);
                            if (watched.endDate && watched.endDate < nextIso) {
                              form.setValue('endDate', nextIso);
                            }
                          }}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="cmp-end">End Date (Current Month End Default)</Label>
                        <ThemedDatePicker
                          id="cmp-end"
                          value={watched.endDate}
                          minDate={watched.startDate}
                          onChange={(nextIso) => form.setValue('endDate', nextIso)}
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </>
            )}

            {/* =========================================================
                STEP 02: TRACKING DETAILS
               ========================================================= */}
            {currentStep === 2 && (
              <>
                <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
                  <CardTitle>02. Advertiser Tracking URL, Macros &amp; Conversion Events</CardTitle>
                  <CardDescription>
                    Universal S2S + Multi-Protocol tracking is enabled by default (automatically accepts S2S, GET, Pixel, CRM &amp; Offer Code callbacks). Add your Advertiser Destination URL and conversion events below.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 pt-5">

                  {/* Advertiser Destination URL */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="cmp-tracking-url">
                        Advertiser Destination URL * (Stealth Deep-Link Target)
                      </Label>
                      <div className="flex items-center gap-3">
                        <MotionActionButton
                          type="button"
                          motionPreset="subtle"
                          onClick={() => {
                            const current = (form.getValues('trackingUrl') || '').trim();
                            if (!current) {
                              toast.info(
                                'Paste your Advertiser Offer URL first, then click to append macros.'
                              );
                              return;
                            }
                            const sep = current.includes('?') ? '&' : '?';
                            const nextUrl = current.includes('{c}')
                              ? current
                              : `${current}${sep}click_id={c}&sub1={x}`;
                            form.setValue('trackingUrl', nextUrl);
                            toast.success('Appended click_id={c} & sub1={x} macros');
                          }}
                          className="text-[11px] font-semibold text-[#D92D10] hover:underline dark:text-[#FB7A24] cursor-pointer"
                        >
                          + Append ?click_id=&#123;c&#125;&amp;sub1=&#123;x&#125;
                        </MotionActionButton>
                        {watched.trackingUrl && (
                          <MotionActionButton
                            type="button"
                            motionPreset="subtle"
                            onClick={() => form.setValue('trackingUrl', '')}
                            className="text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 cursor-pointer"
                          >
                            Clear
                          </MotionActionButton>
                        )}
                      </div>
                    </div>
                    <Input
                      id="cmp-tracking-url"
                      placeholder="https://advertiser-offer-domain.com/register?click_id={c}&sub1={x}"
                      className="font-mono text-xs"
                      {...form.register('trackingUrl')}
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Enter your real Advertiser Offer / Tracking Link. Upon submission on <code className="font-mono">/&#123;CampaignName&#125;/Campaign</code>, users are routed here via a zero-referrer stealth deep-link tunnel with <code className="font-mono">&#123;c&#125;</code> = User UPI ID (default param <code className="font-mono">click_id</code>) and <code className="font-mono">&#123;x&#125;</code> = Referral ID (default param <code className="font-mono">sub1</code>).
                    </p>
                  </div>

                  {/* Organized Macro Token Library */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Macro Token Library (Click to Append to Tracking URL)
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Primary Sub ID <code className="font-mono text-[#D92D10] dark:text-[#FB7A24]">&#123;x&#125;</code> is distinct from secondary parameter slots <code className="font-mono">&#123;x1&#125;</code> through <code className="font-mono">&#123;x10&#125;</code>. Server-resolved tokens (<code className="font-mono">&#123;payout&#125;</code>, <code className="font-mono">&#123;ip&#125;</code>, <code className="font-mono">&#123;timestamp&#125;</code>) are populated from trusted backend state.
                      </p>
                    </div>

                    {/* Core Macros */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Core Attribution & Server Macros
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {coreMacros.map((m) => (
                          <MotionActionButton
                            key={m.token}
                            type="button"
                            motionPreset="subtle"
                            title={m.description}
                            onClick={() => handleInsertMacro(m.syntax, m.token)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-left transition-colors hover:border-[#E03609] hover:bg-[#FFF3EC]/40 dark:border-slate-800 dark:bg-[#0F1623] dark:hover:border-[#E03609] cursor-pointer"
                          >
                            <span className="font-mono text-xs font-bold text-[#D92D10] dark:text-[#FB7A24]">
                              {m.syntax}
                            </span>
                            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              {m.label}
                            </span>
                            {m.serverResolved && (
                              <span className="rounded bg-emerald-500/10 px-1 py-0.2 font-mono text-[9px] text-emerald-600 dark:text-emerald-400">
                                SRV
                              </span>
                            )}
                          </MotionActionButton>
                        ))}
                      </div>
                    </div>

                    {/* Secondary Sub IDs x1 - x10 */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Secondary Sub ID Slots (&#123;x1&#125; – &#123;x10&#125;)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {subIdMacros.map((m) => (
                          <MotionActionButton
                            key={m.token}
                            type="button"
                            motionPreset="subtle"
                            title={m.description}
                            onClick={() => handleInsertMacro(m.syntax, m.token)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 transition-colors hover:border-[#E03609] hover:text-[#D92D10] dark:border-slate-800 dark:bg-[#0F1623] dark:text-slate-300 cursor-pointer"
                          >
                            <span className="font-bold text-[#D92D10] dark:text-[#FB7A24]">
                              {m.syntax}
                            </span>
                            <span className="text-[10px] text-slate-400">{m.label}</span>
                          </MotionActionButton>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Click / Conversion Switches & Attribution */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-[#090D16]/50">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Click Tracking
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Generate unique &#123;c&#125; tokens & fingerprint deduplication
                        </div>
                      </div>
                      <Switch
                        aria-label="Enable Click Tracking"
                        checked={watched.clickTrackingEnabled}
                        onCheckedChange={(val) => form.setValue('clickTrackingEnabled', val)}
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-[#090D16]/50">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Conversion Tracking
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Validate server-to-server &#123;event&#125; callbacks
                        </div>
                      </div>
                      <Switch
                        aria-label="Enable Conversion Tracking"
                        checked={watched.conversionTrackingEnabled}
                        onCheckedChange={(val) => form.setValue('conversionTrackingEnabled', val)}
                      />
                    </div>
                  </div>

                  {/* Multi-Stage Conversion Events Builder */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Campaign Conversion Events ({conversionEvents.length})
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          <strong>Event Name</strong> (e.g. <span className="font-semibold text-slate-700 dark:text-slate-200">Trade Complete</span>) is shown to Users on the Offer Form &amp; Lead Status Tracker. <strong>Event Identifier</strong> (e.g. <code className="font-mono text-[#D92D10] dark:text-[#FB7A24]">trade_complete</code>) is used in your Advertiser S2S Postback URL (<code className="font-mono">&amp;event=trade_complete</code>).
                        </div>
                      </div>
                    </div>

                    {conversionEvents.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-white/70 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-[#0F1623]/60 dark:text-slate-400">
                        No conversion events configured yet. Add your campaign milestone below (for example: Event Name <strong>Trade Complete</strong> → Identifier <code className="font-mono text-[#D92D10] dark:text-[#FB7A24]">trade_complete</code>).
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {conversionEvents.map((evt) => (
                          <div
                            key={evt.id}
                            className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#0F1623]"
                          >
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                  {evt.name}
                                </span>
                                <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                  User Tracker Display Label
                                </span>
                                <code className="rounded bg-[#E03609]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                                  event={evt.identifier}
                                </code>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {evt.description}
                              </p>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                <span>Active</span>
                                <Switch
                                  aria-label={`Toggle event ${evt.identifier}`}
                                  checked={evt.active}
                                  onCheckedChange={(val) =>
                                    setConversionEvents((prev) =>
                                      prev.map((item) =>
                                        item.id === evt.id ? { ...item, active: val } : item
                                      )
                                    )
                                  }
                                />
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Remove event ${evt.identifier}`}
                                onClick={() => handleRemoveConversionEvent(evt)}
                                className="h-7 px-2 text-xs text-red-600 hover:text-red-700 dark:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Add New Conversion Event Row */}
                    <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-slate-200 sm:grid-cols-12 dark:border-slate-800">
                      <div className="sm:col-span-3">
                        <Input
                          aria-label="New Event Name"
                          placeholder="Event Name (e.g. Trade Complete)"
                          value={newEvtName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setNewEvtName(val);
                            if (!newEvtIdentifierTouched) {
                              setNewEvtIdentifier(
                                val
                                  .trim()
                                  .toLowerCase()
                                  .replace(/[^a-z0-9_]+/g, '_')
                                  .replace(/^_+|_+$/g, '')
                              );
                            }
                          }}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          aria-label="New Event Identifier"
                          className="font-mono text-xs"
                          placeholder="identifier (e.g. trade_complete)"
                          value={newEvtIdentifier}
                          onChange={(e) => {
                            setNewEvtIdentifierTouched(true);
                            setNewEvtIdentifier(e.target.value);
                          }}
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <Input
                          aria-label="New Event Description"
                          placeholder="Description (e.g. Complete 1st F&O or Equity Trade)"
                          value={newEvtDesc}
                          onChange={(e) => setNewEvtDesc(e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAddConversionEvent}
                          className="w-full h-9"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add Event</span>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Operational Event Alerting Builder */}
                  <div className="rounded-xl border border-black/[0.04] bg-slate-50/40 p-4 space-y-4 dark:border-white/[0.06] dark:bg-[#090D16]/60">
                    <div className="flex items-center gap-2">
                      <Bell className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Event Alerts ({eventAlerts.length})
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Optional operational alerts triggered automatically when tracking callbacks fail, rejected events spike, or conversion caps reach your threshold.
                        </div>
                      </div>
                    </div>

                    {eventAlerts.length > 0 && (
                      <div className="space-y-2">
                        {eventAlerts.map((alt) => (
                          <div
                            key={alt.id}
                            className="flex flex-col gap-2 rounded-lg border border-black/[0.04] bg-white p-3 sm:flex-row sm:items-center sm:justify-between dark:border-white/[0.06] dark:bg-[#0F1623]"
                          >
                            <div className="space-y-0.5 text-xs">
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant={
                                    alt.severity === 'critical'
                                      ? 'danger'
                                      : alt.severity === 'warning'
                                      ? 'warning'
                                      : 'info'
                                  }
                                >
                                  {alt.severity.toUpperCase()}
                                </Badge>
                                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                  {alt.eventIdentifier}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-600 dark:text-slate-300">
                                  {alt.triggerCondition.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Threshold: {alt.thresholdValue} → Channel: {alt.channel}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Switch
                                aria-label={`Toggle alert ${alt.id}`}
                                checked={alt.enabled}
                                onCheckedChange={(val) =>
                                  setEventAlerts((prev) =>
                                    prev.map((a) =>
                                      a.id === alt.id ? { ...a, enabled: val } : a
                                    )
                                  )
                                }
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setEventAlerts((prev) =>
                                    prev.filter((a) => a.id !== alt.id)
                                  )
                                }
                                className="h-7 px-2 text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-black/[0.04] sm:grid-cols-12 dark:border-white/[0.06]">
                      <div className="sm:col-span-4">
                        <ThemedSelect
                          ariaLabel="Alert Trigger Condition"
                          value={newAlertCondition}
                          onValueChange={(val) =>
                            setNewAlertCondition(
                              val as CampaignEventAlert['triggerCondition']
                            )
                          }
                          options={ALERT_TRIGGER_OPTIONS}
                          searchable={false}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <ThemedSelect
                          ariaLabel="Alert Severity"
                          value={newAlertSeverity}
                          onValueChange={(val) =>
                            setNewAlertSeverity(val as CampaignEventAlert['severity'])
                          }
                          options={ALERT_SEVERITY_OPTIONS}
                          searchable={false}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          aria-label="Alert Threshold"
                          placeholder="e.g. 85% cap or 5 errors"
                          value={newAlertThreshold}
                          onChange={(e) => setNewAlertThreshold(e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAddEventAlert}
                          className="w-full h-11"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add Alert</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </>
            )}

            {/* =========================================================
                STEP 03: TEMPLATE SELECTION & LIVE FORM PREVIEW
               ========================================================= */}
            {currentStep === 3 && (
              <>
                <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>03. Template Selection & Schema Binding</CardTitle>
                      <CardDescription>
                        Select a campaign intake or postback validation template from the dropdown and test its interactive Live Form Preview for Offer ID {watched.offerId}.
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setActiveSection('template-create')}
                      className="h-8 text-xs shrink-0 self-start sm:self-auto"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Open Template Builder</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5 pt-5">
                  {/* Select Template Dropdown Control */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-[#090D16]/60 space-y-3">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
                      <div className="space-y-1.5 md:col-span-8">
                        <div className="flex items-center justify-between">
                          <Label htmlFor="cmp-template-select">Select Template *</Label>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {templates.length} available templates
                          </span>
                        </div>
                        <ThemedSelect
                          id="cmp-template-select"
                          ariaLabel="Select Template"
                          value={watched.templateId}
                          onValueChange={(val) => {
                            form.setValue('templateId', val);
                            const found = templates.find((t) => t.id === val);
                            if (found) {
                              toast.success(`Selected template "${found.name}" (${found.id})`);
                            }
                          }}
                          options={templateOptions}
                          placeholder="Choose a lead capture or S2S validation template..."
                          searchPlaceholder="Search templates by name, ID, or type..."
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 md:col-span-4 md:justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            if (!selectedTemplate) return;
                            setTemplatePreviewValues(
                              buildDefaultTemplatePreviewValues(selectedTemplate.fields, false)
                            );
                            setTemplateValidationResult(null);
                          }}
                          className="h-9 text-xs"
                        >
                          Clear Fields
                        </Button>
                      </div>
                    </div>

                    {selectedTemplate && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 text-xs dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="info">{selectedTemplate.id}</Badge>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedTemplate.name}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {selectedTemplate.type}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-[11px] text-[#D92D10] dark:text-[#FB7A24]">
                            {selectedTemplate.fields.length} schema fields ({selectedTemplate.fields.filter((f) => f.required).length} required)
                          </span>
                        </div>
                        <StatusIndicator status={selectedTemplate.status} />
                      </div>
                    )}
                  </div>

                  {/* Live Template Preview & Interactive Form Container */}
                  {selectedTemplate && (
                    <motion.div
                      key={selectedTemplate.id}
                      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className="rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#090D16] overflow-hidden"
                    >
                      {/* Preview Toolbar */}
                      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#0F1623]">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              Live Template Preview: {selectedTemplate.name}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Bound to Offer ID{' '}
                            <code className="font-mono font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                              {watched.offerId}
                            </code>{' '}
                            · {watched.trackingMethod} Ingestion · Payable Event{' '}
                            <code className="font-mono text-slate-700 dark:text-slate-300">
                              {watched.payableEventId}
                            </code>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {/* Responsive Viewport Width Switcher */}
                          {templatePreviewTab === 'live_form' && (
                            <div
                              role="group"
                              aria-label="Preview Viewport Width"
                              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#090D16]"
                            >
                              <MotionActionButton
                                type="button"
                                motionPreset="subtle"
                                onClick={() => setTemplatePreviewViewport('desktop')}
                                aria-label="Desktop Preview Width"
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                                  templatePreviewViewport === 'desktop'
                                    ? 'bg-[#E03609] text-white'
                                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                )}
                              >
                                <Monitor className="h-3 w-3" />
                                <span className="hidden sm:inline">Desktop</span>
                              </MotionActionButton>
                              <MotionActionButton
                                type="button"
                                motionPreset="subtle"
                                onClick={() => setTemplatePreviewViewport('tablet')}
                                aria-label="Tablet Preview Width"
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                                  templatePreviewViewport === 'tablet'
                                    ? 'bg-[#E03609] text-white'
                                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                )}
                              >
                                <Tablet className="h-3 w-3" />
                                <span className="hidden sm:inline">Tablet</span>
                              </MotionActionButton>
                              <MotionActionButton
                                type="button"
                                motionPreset="subtle"
                                onClick={() => setTemplatePreviewViewport('mobile')}
                                aria-label="Mobile Preview Width"
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                                  templatePreviewViewport === 'mobile'
                                    ? 'bg-[#E03609] text-white'
                                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                )}
                              >
                                <Smartphone className="h-3 w-3" />
                                <span className="hidden sm:inline">Mobile</span>
                              </MotionActionButton>
                            </div>
                          )}

                          {/* Mode Switcher: Live Form Preview vs Schema & S2S Payload */}
                          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#090D16]">
                            <MotionActionButton
                              type="button"
                              motionPreset="subtle"
                              onClick={() => setTemplatePreviewTab('live_form')}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                                templatePreviewTab === 'live_form'
                                  ? 'bg-slate-900 text-white dark:bg-[#E03609] dark:text-white'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                              )}
                            >
                              <Layout className="h-3.5 w-3.5" />
                              <span>Live Form Preview</span>
                            </MotionActionButton>
                            <MotionActionButton
                              type="button"
                              motionPreset="subtle"
                              onClick={() => setTemplatePreviewTab('schema_json')}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                                templatePreviewTab === 'schema_json'
                                  ? 'bg-slate-900 text-white dark:bg-[#E03609] dark:text-white'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                              )}
                            >
                              <Code className="h-3.5 w-3.5" />
                              <span>Schema & S2S Payload</span>
                            </MotionActionButton>
                          </div>
                        </div>
                      </div>

                      {/* Preview Body */}
                      <div className="p-4 sm:p-5">
                        {templatePreviewTab === 'live_form' ? (
                          <div
                            className={cn(
                              'mx-auto transition-all duration-200 space-y-4',
                              templatePreviewViewport === 'mobile' && 'max-w-[360px]',
                              templatePreviewViewport === 'tablet' && 'max-w-[560px]',
                              templatePreviewViewport === 'desktop' && 'max-w-full'
                            )}
                          >
                            {/* Live Visual UI Theme Preview matching the selected template design */}
                            <TemplateThemePreview
                              templateName={watched.name || selectedTemplate.name}
                              templateType={selectedTemplate.type}
                              fields={selectedTemplate.fields}
                              previewUpi="yourname@okaxis"
                              fieldValues={templatePreviewValues}
                              onFieldValueChange={handleUpdatePreviewField}
                              onSimulateSubmit={handleTestTemplateSubmission}
                              payoutLabel={formatINR(userConversion.amountInInr).replace('₹', '')}
                              offerTag={`/${buildCampaignUrlSlug(watched.name || watched.offerId || 'Offer')}/Campaign`}
                              submitLabel="Verify & Simulate Lead Submission"
                              viewport={templatePreviewViewport}
                            />

                            {/* Interactive Schema Validation Feedback */}
                            <div className="hidden" aria-hidden="true">
                              {watched.brand}
                            </div>

                            {/* Schema Field Quick Reference & Validation Trigger */}
                            <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#0F1623]">
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                Active Theme:{' '}
                                <strong className="font-semibold text-slate-900 dark:text-white">
                                  {resolveTemplateUiTheme(selectedTemplate.type).label}
                                </strong>{' '}
                                · Test required schema rules and inspect the bound S2S callback payload.
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                onClick={handleTestTemplateSubmission}
                                className="w-full sm:w-auto shrink-0"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Verify & Simulate Lead Submission</span>
                              </Button>
                            </div>

                            {templateValidationResult && !templateValidationResult.valid && (
                              <div
                                role="alert"
                                className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400 space-y-1"
                              >
                                <div className="font-semibold flex items-center gap-1.5">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                  <span>Schema Validation Failed</span>
                                </div>
                                {templateValidationResult.missingFields.length > 0 && (
                                  <div>
                                    Missing required fields:{' '}
                                    <span className="font-semibold">
                                      {templateValidationResult.missingFields.join(', ')}
                                    </span>
                                  </div>
                                )}
                                {templateValidationResult.invalidEmailFields.length > 0 && (
                                  <div>
                                    Invalid email syntax:{' '}
                                    <span className="font-semibold">
                                      {templateValidationResult.invalidEmailFields.join(', ')}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {templateValidationResult && templateValidationResult.valid && (
                              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-2">
                                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300 font-semibold">
                                  <span className="flex items-center gap-1.5">
                                    <Check className="h-3.5 w-3.5" />
                                    Schema Verified — Bound Intake & S2S Payload Ready
                                  </span>
                                  <span className="font-mono text-[10px]">HTTP 200 SIMULATION</span>
                                </div>
                                <pre className="overflow-x-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] text-emerald-300">
                                  {JSON.stringify(
                                    {
                                      offer_id: watched.offerId,
                                      template_id: selectedTemplate.id,
                                      template_type: selectedTemplate.type,
                                      tracking_method: watched.trackingMethod,
                                      payable_event: watched.payableEventId,
                                      user_payout_inr: userConversion.amountInInr,
                                      validated_payload:
                                        templateValidationResult.normalizedValues,
                                    },
                                    null,
                                    2
                                  )}
                                </pre>
                              </div>
                            )}
                          </div>
                        ) : (
                          /* Schema & S2S Payload Mapping Inspector Tab */
                          <div className="space-y-4">
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              {selectedTemplate.fields.map((field) => (
                                <div
                                  key={field.id}
                                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-[#0F1623]"
                                >
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-slate-900 dark:text-white">
                                      {field.label}
                                    </span>
                                    <span
                                      className={cn(
                                        'rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                                        field.required
                                          ? 'bg-[#E03609]/10 text-[#D92D10] dark:bg-[#E03609]/20 dark:text-[#FB7A24]'
                                          : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                      )}
                                    >
                                      {field.type} · {field.required ? 'required' : 'optional'}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 flex items-center justify-between font-mono text-[11px]">
                                    <span className="text-[#D92D10] dark:text-[#FB7A24]">
                                      key: &quot;{field.key}&quot;
                                    </span>
                                    <span className="text-slate-400 truncate max-w-[180px]">
                                      eg: {field.placeholder}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs text-slate-200 dark:border-slate-800">
                              {JSON.stringify(
                                {
                                  schema_contract: selectedTemplate.id,
                                  template_name: selectedTemplate.name,
                                  template_type: selectedTemplate.type,
                                  bound_offer_id: watched.offerId,
                                  tracking_method: watched.trackingMethod,
                                  payable_event: watched.payableEventId,
                                  fields: selectedTemplate.fields.map((f) => ({
                                    key: f.key,
                                    label: f.label,
                                    type: f.type,
                                    required: f.required,
                                    sample: templatePreviewValues[f.key] ?? f.placeholder,
                                  })),
                                },
                                null,
                                2
                              )}
                            </pre>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </CardContent>
              </>
            )}

            {/* =========================================================
                STEP 04: PAYOUT CONFIGURATION
               ========================================================= */}
            {currentStep === 4 && (
              <>
                <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
                  <CardTitle>04. Payout Configuration, Profit Margin Engine & Payable Event</CardTitle>
                  <CardDescription>
                    Configure custom Payout Model, Advertiser & User unit economics, real-time INR profit margin audit, and mandatory Payable Event binding.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5 pt-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-payout-type">Payout Model (Text Input) *</Label>
                      <Input
                        id="cmp-payout-type"
                        placeholder="e.g. CPA, CPL, CPI, CPS, Revenue Share, Hybrid..."
                        {...form.register('payoutType')}
                      />
                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        {PAYOUT_MODEL_PRESETS.map((preset) => (
                          <MotionActionButton
                            key={preset}
                            type="button"
                            motionPreset="subtle"
                            onClick={() => form.setValue('payoutType', preset)}
                            className={cn(
                              'rounded border px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer',
                              watched.payoutType.trim().toLowerCase() === preset.toLowerCase()
                                ? 'border-[#E03609] bg-[#FFF3EC] text-[#B9160A] dark:border-[#E03609] dark:bg-[#E03609]/20 dark:text-[#FDBA74]'
                                : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-400'
                            )}
                          >
                            {preset}
                          </MotionActionButton>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-currency">Contract Currency</Label>
                      <ThemedSelect
                        id="cmp-currency"
                        ariaLabel="Contract Currency"
                        value={watched.currency}
                        onValueChange={(val) =>
                          form.setValue('currency', val as SupportedCurrency)
                        }
                        options={CURRENCY_OPTIONS}
                        searchable={false}
                      />
                    </div>
                  </div>

                  {/* Unit Economics: Advertiser Payout, User Payout & Referral Payout */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-advertiser-payout">
                        Advertiser Payout ({watched.currency}) *
                      </Label>
                      <Input
                        id="cmp-advertiser-payout"
                        type="number"
                        step="0.5"
                        min={0}
                        className="font-mono tabular-nums"
                        {...form.register('advertiserPayout', { valueAsNumber: true })}
                      />
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        INR: {formatINR(advConversion.amountInInr)}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-user-payout">
                        User / Publisher Payout ({watched.currency}) *
                      </Label>
                      <Input
                        id="cmp-user-payout"
                        type="number"
                        step="0.5"
                        min={0}
                        className="font-mono tabular-nums"
                        {...form.register('payoutAmount', { valueAsNumber: true })}
                      />
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        INR: {formatINR(userConversion.amountInInr)}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-referral-payout">
                        Referral Payout ({watched.currency})
                      </Label>
                      <Input
                        id="cmp-referral-payout"
                        data-testid="cmp-referral-payout-input"
                        type="number"
                        step="0.5"
                        min={0}
                        className="font-mono tabular-nums"
                        {...form.register('referralPayout', { valueAsNumber: true })}
                      />
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        INR: {formatINR(refConversion.amountInInr)} · Auto-enables /r/ link when &gt; 0
                      </p>
                    </div>
                  </div>

                  {/* Auto-Calculated Profit Margin (%) Engine Card */}
                  <div
                    className={cn(
                      'rounded-xl border p-4 space-y-3',
                      profitMargins.isNegativeGross
                        ? 'border-red-500/40 bg-red-500/10'
                        : 'border-[#E03609]/30 bg-[#FFF3EC]/70 dark:bg-[#E03609]/10'
                    )}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Auto-Calculated Profit Margin (%) & Unit Economics (INR)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Formula: ((Advertiser Payout − User Payout) / Advertiser Payout) × 100
                        </div>
                      </div>
                      {profitMargins.isNegativeGross && (
                        <Badge variant="danger">Negative Margin Warning</Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-[#0F1623]">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Gross Profit Margin (%)
                        </div>
                        <div
                          className={cn(
                            'mt-1 font-mono text-lg font-bold tabular-nums',
                            profitMargins.isNegativeGross
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          )}
                        >
                          {profitMargins.isZeroAdvertiser
                            ? 'N/A (Zero Advertiser Payout)'
                            : `${profitMargins.grossMarginPercent}% (${formatINR(profitMargins.grossProfitInr)})`}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-[#0F1623]">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Net Profit per Confirmed Conversion (INR)
                        </div>
                        <div
                          className={cn(
                            'mt-1 font-mono text-lg font-bold tabular-nums',
                            profitMargins.isNegativeNet
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-[#D92D10] dark:text-[#FB7A24]'
                          )}
                        >
                          {profitMargins.isZeroAdvertiser
                            ? 'N/A (Zero Advertiser Payout)'
                            : `${profitMargins.netMarginPercent}% (${formatINR(profitMargins.netProfitInr)})`}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mandatory Payable Event Selector, Lead Event Selector & Condition */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-payable-event">
                        Mandatory Payable Event (From Step 02) *
                      </Label>
                      <ThemedSelect
                        id="cmp-payable-event"
                        ariaLabel="Mandatory Payable Event"
                        value={watched.payableEventId}
                        onValueChange={(val) => form.setValue('payableEventId', val)}
                        options={payableEventOptions}
                        searchable={false}
                      />
                      <p className="text-[11px] text-slate-400">
                        Revenue &amp; User Payout are calculated strictly from this event using Campaign Payout (client payout macro ignored).
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="cmp-condition">Conversion Qualification Condition *</Label>
                      <Input
                        id="cmp-condition"
                        placeholder="e.g. Instant KYC Approved + Initial Deposit"
                        {...form.register('conversionCondition')}
                      />
                      <p className="text-[11px] text-slate-400">
                        Contractual qualification rule audited before ledger settlement.
                      </p>
                    </div>
                  </div>

                  {/* Eligible Lead Event Selector (Feeds Dashboard Total Leads KPI) */}
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 items-start">
                      <div className="space-y-1.5">
                        <Label htmlFor="cmp-lead-event">
                          Eligible Lead Event (Dashboard Total Leads)
                        </Label>
                        <ThemedSelect
                          id="cmp-lead-event"
                          ariaLabel="Eligible Lead Event"
                          value={watched.leadEventId || ''}
                          onValueChange={(val) => form.setValue('leadEventId', val)}
                          options={leadEventOptions}
                          searchable={false}
                        />
                      </div>
                      <div className="space-y-1 pt-1 sm:pt-6">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Separate Lead Funnel vs Revenue Accounting
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Choose which Step 02 event (such as <span className="font-mono">App_installed</span> or <span className="font-mono">Registration</span>) counts toward Dashboard <strong>Total Leads</strong>. Lead events never inflate <strong>Total Conversion</strong> or <strong>Total Revenue</strong>.
                        </p>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </>
            )}

            {/* =========================================================
                STEP 05: ADVANCED OPTIONS
               ========================================================= */}
            {currentStep === 5 && (
              <>
                <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
                  <CardTitle>05. Advanced Options & Fraud Controls</CardTitle>
                  <CardDescription>
                    Configure restricted IP simulation, custom payout overrides, payable event verification, and Same UPI ID policy.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5 pt-5">
                  {/* A. Sandbox IP Simulation */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          A. Controlled Sandbox-Only Synthetic IP Test Mode
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Simulate geo/IP routing rules in staging without affecting live production attribution headers.
                        </div>
                      </div>
                      <Switch
                        aria-label="Enable Sandbox Synthetic IP Test Mode"
                        checked={advancedOptions.ipSimulationTestMode}
                        onCheckedChange={(val) =>
                          setAdvancedOptions((prev) => ({
                            ...prev,
                            ipSimulationTestMode: val,
                          }))
                        }
                      />
                    </div>

                    {advancedOptions.ipSimulationTestMode && (
                      <div className="pt-2">
                        <Label htmlFor="cmp-synthetic-ip">Sandbox Synthetic Test IPv4 / CIDR</Label>
                        <Input
                          id="cmp-synthetic-ip"
                          className="mt-1 font-mono text-xs"
                          value={advancedOptions.syntheticTestIp}
                          onChange={(e) =>
                            setAdvancedOptions((prev) => ({
                              ...prev,
                              syntheticTestIp: e.target.value,
                            }))
                          }
                        />
                      </div>
                    )}
                  </div>

                  {/* B. Custom Payout Overrides */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          B. Custom Payout Overrides (Event-Level Tiering)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Override default campaign payouts for specific funnel events with full audit logging.
                        </div>
                      </div>
                      <Switch
                        aria-label="Enable Custom Payout Overrides"
                        checked={advancedOptions.customPayoutEnabled}
                        onCheckedChange={(val) =>
                          setAdvancedOptions((prev) => ({
                            ...prev,
                            customPayoutEnabled: val,
                          }))
                        }
                      />
                    </div>

                    {advancedOptions.customPayoutEnabled && (
                      <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                        {advancedOptions.customPayoutOverrides.length > 0 && (
                          <div className="space-y-2">
                            {advancedOptions.customPayoutOverrides.map((ovr) => (
                              <div
                                key={ovr.id}
                                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0F1623]"
                              >
                                <div className="font-mono">
                                  <span className="font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                                    {ovr.eventIdentifier}
                                  </span>{' '}
                                  · Adv: {formatINR(ovr.advertiserPayoutInr)} · User:{' '}
                                  {formatINR(ovr.userPayoutInr)}
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setAdvancedOptions((prev) => ({
                                      ...prev,
                                      customPayoutOverrides:
                                        prev.customPayoutOverrides.filter(
                                          (item) => item.id !== ovr.id
                                        ),
                                    }))
                                  }
                                  className="h-7 px-2 text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <div className="sm:col-span-4">
                            <ThemedSelect
                              ariaLabel="Override Event"
                              value={overrideEventId}
                              onValueChange={setOverrideEventId}
                              options={payableEventOptions}
                              searchable={false}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Input
                              aria-label="Override Advertiser INR"
                              type="number"
                              placeholder="Adv ₹"
                              value={overrideAdvInr}
                              onChange={(e) => setOverrideAdvInr(Number(e.target.value))}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Input
                              aria-label="Override User INR"
                              type="number"
                              placeholder="User ₹"
                              value={overrideUserInr}
                              onChange={(e) => setOverrideUserInr(Number(e.target.value))}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Input
                              aria-label="Override Referral INR"
                              type="number"
                              placeholder="Ref ₹"
                              value={overrideRefInr}
                              onChange={(e) => setOverrideRefInr(Number(e.target.value))}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleAddCustomPayoutOverride}
                              className="w-full h-9"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Add Rule</span>
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* C. Payable Events Verification (Always Visible) */}
                  <div className="rounded-xl border border-[#E03609]/30 bg-[#FFF3EC]/70 p-4 space-y-3 dark:bg-[#E03609]/10">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          C. Payable Events Verification (Always Active)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Primary Payable Event bound in Step 04:{' '}
                          <code className="font-mono font-bold text-[#D92D10] dark:text-[#FB7A24]">
                            {watched.payableEventId}
                          </code>
                        </div>
                      </div>
                      <Badge variant="info">Mandatory Gate</Badge>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#0F1623]">
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          Enforce HMAC Server Signature on Payable Event
                        </span>
                        <Switch
                          aria-label="Enforce HMAC Server Signature"
                          checked={advancedOptions.enforceServerSideEventSignature}
                          onCheckedChange={(val) =>
                            setAdvancedOptions((prev) => ({
                              ...prev,
                              enforceServerSideEventSignature: val,
                            }))
                          }
                        />
                      </div>

                      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#0F1623]">
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          Require Idempotency Key per Conversion ID
                        </span>
                        <Switch
                          aria-label="Require Idempotency Key"
                          checked={advancedOptions.requireIdempotencyKeyOnPayableEvent}
                          onCheckedChange={(val) =>
                            setAdvancedOptions((prev) => ({
                              ...prev,
                              requireIdempotencyKeyOnPayableEvent: val,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* D. Same UPI ID Policy */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          D. Same UPI ID Policy
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Privacy-safe SHA-256 VPA deduplication policy across conversions.
                        </div>
                      </div>
                      <Switch
                        aria-label="Enable Same UPI ID Policy"
                        checked={advancedOptions.sameUpiIdEnabled}
                        onCheckedChange={(val) =>
                          setAdvancedOptions((prev) => ({
                            ...prev,
                            sameUpiIdEnabled: val,
                          }))
                        }
                      />
                    </div>

                    {advancedOptions.sameUpiIdEnabled && (
                      <ThemedSelect
                        ariaLabel="Same UPI ID Policy Action"
                        value={advancedOptions.sameUpiPolicyAction}
                        onValueChange={(val) =>
                          setAdvancedOptions((prev) => ({
                            ...prev,
                            sameUpiPolicyAction:
                              val as CampaignAdvancedOptions['sameUpiPolicyAction'],
                          }))
                        }
                        options={SAME_UPI_POLICY_OPTIONS}
                        searchable={false}
                      />
                    )}
                  </div>

                  {/* E. Referral Program & Partner Short Link (/r/code) */}
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-50/40 p-4 space-y-2 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          E. Referral Program &amp; Partner Short Link (/r/code)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Automatically activates whenever Referral Payout &gt; ₹0 (currently{' '}
                          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                            {formatINR(refConversion.amountInInr)}
                          </span>
                          ).
                        </div>
                      </div>
                      <Switch
                        aria-label="Enable Referral Link"
                        checked={
                          Boolean(advancedOptions.referralFeaturesEnabled) ||
                          refConversion.amountInInr > 0
                        }
                        onCheckedChange={(val) =>
                          setAdvancedOptions((prev) => ({
                            ...prev,
                            referralFeaturesEnabled: val,
                          }))
                        }
                      />
                    </div>
                  </div>
                </CardContent>
              </>
            )}

            {/* =========================================================
                STEP 06: REVIEW & PUBLISH
               ========================================================= */}
            {currentStep === 6 && (
              <>
                <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
                  <CardTitle>06. Review & Publish Campaign Contract</CardTitle>
                  <CardDescription>
                    Verify all configured parameters across Steps 01–05 before publishing to the live CrosX attribution ledger.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-5 text-xs">
                  {/* Section 1: Basic Details */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        01. Basic Details & Total Caps
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep(1)}
                        className="h-7 text-xs text-[#D92D10]"
                      >
                        Edit Step 01
                      </Button>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <div>
                        <div className="text-[11px] text-slate-400">Campaign & Brand</div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {watched.name || 'Untitled'} · {watched.brand || 'Unassigned'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Offer ID & Vertical</div>
                        <div className="font-mono font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                          {watched.offerId} · {watched.category}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Total Campaign Main Payable Event Cap</div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {watched.unlimitedCap
                            ? 'Unlimited Cap'
                            : `${formatCompactNumber(Number(watched.totalCap) || 0)} payable events`}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Tracking & Events */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        02. Tracking Protocol, Macros & Events
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep(2)}
                        className="h-7 text-xs text-[#D92D10]"
                      >
                        Edit Step 02
                      </Button>
                    </div>
                    <div className="mt-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="info">{watched.trackingMethod}</Badge>
                        <span className="text-slate-500">
                          {conversionEvents.length} Conversion Event(s) · {eventAlerts.length} Alert Rule(s)
                        </span>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700 break-all dark:border-slate-800 dark:bg-[#0F1623] dark:text-slate-300">
                        {watched.trackingUrl}
                      </div>
                    </div>
                  </div>

                  {/* Section 3 & 4: Template + Payout & Margins */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        03 & 04. Template, Payout Unit Economics & Profit Margins (INR)
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep(4)}
                        className="h-7 text-xs text-[#D92D10]"
                      >
                        Edit Step 04
                      </Button>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div>
                        <div className="text-[11px] text-slate-400">Payout &amp; Lead Events</div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {watched.payoutType} → {watched.payableEventId}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          Lead: {watched.leadEventId || 'Disabled'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Advertiser Payout (INR)</div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {formatINR(advConversion.amountInInr)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">User Payout (INR)</div>
                        <div className="font-mono font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                          {formatINR(userConversion.amountInInr)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Gross / Net Margin</div>
                        <div
                          className={cn(
                            'font-mono font-semibold',
                            profitMargins.isNegativeNet
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          )}
                        >
                          {profitMargins.isZeroAdvertiser
                            ? 'N/A'
                            : `${profitMargins.grossMarginPercent}% / ${profitMargins.netMarginPercent}%`}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 5: Advanced Options */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-[#090D16]/60">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        05. Advanced Options & Fraud Policy Summary
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep(5)}
                        className="h-7 text-xs text-[#D92D10]"
                      >
                        Edit Step 05
                      </Button>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-[11px]">
                      <div>
                        <span className="text-slate-400">Custom Payout Overrides:</span>{' '}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {advancedOptions.customPayoutEnabled
                            ? `${advancedOptions.customPayoutOverrides.length} rule(s)`
                            : 'Disabled'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Same UPI ID Policy:</span>{' '}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {advancedOptions.sameUpiIdEnabled
                            ? advancedOptions.sameUpiPolicyAction.replace(/_/g, ' ')
                            : 'Disabled'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Sandbox IP Simulation:</span>{' '}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {advancedOptions.ipSimulationTestMode
                            ? advancedOptions.syntheticTestIp
                            : 'Off'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Template Bound:</span>{' '}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {selectedTemplate?.id} ({selectedTemplate?.name})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Section 6: Generated Campaign & Referral Links Preview */}
                  {(() => {
                    const previewId = editingCampaign?.id || watched.offerId || 'CMP-NEW';
                    const campaignSlug = buildCampaignUrlSlug(
                      {
                        id: previewId,
                        offerId: watched.offerId || previewId,
                        name: watched.name || watched.offerId || 'Offer',
                      },
                      campaigns
                    );
                    const refShort = encodeCampaignShortCode(
                      { id: previewId, offerId: watched.offerId || previewId },
                      'referral'
                    );
                    const baseOrigin =
                      typeof window !== 'undefined' && window.location.origin
                        ? window.location.origin
                        : 'https://crosmo.crosx.in';
                    const subUrl = `${baseOrigin}/${campaignSlug}/Campaign`;
                    const refUrl = `${baseOrigin}/r/${refShort}`;

                    return (
                      <div className="rounded-xl border border-[#E03609]/30 bg-[#E03609]/[0.04] p-4 space-y-3 dark:border-[#E03609]/30 dark:bg-[#E03609]/[0.06]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E03609]/20 pb-2.5">
                          <div className="flex items-center gap-2">
                            <Link2 className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
                            <span className="font-semibold text-slate-900 dark:text-white">
                              06. Generated Campaign &amp; Referral Links
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                            Click ID (&#123;c&#125;) = User UPI ID · Sub ID (&#123;x&#125;) = Referral ID
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5 dark:border-slate-800 dark:bg-[#0F1623]">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                                1. User Submission Campaign Link
                              </span>
                              <MotionActionButton
                                type="button"
                                motionPreset="subtle"
                                onClick={() => {
                                  navigator.clipboard?.writeText(subUrl);
                                  toast.success('Copied User Submission Campaign Link');
                                }}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                <span>Copy</span>
                              </MotionActionButton>
                            </div>
                            <div className="font-mono text-xs font-semibold text-[#D92D10] dark:text-[#FB7A24] break-all">
                              {subUrl}
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              Opens template form (UPI ID + details), maps Click ID = User UPI, and redirects straight to Advertiser URL.
                            </p>
                          </div>

                          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5 dark:border-slate-800 dark:bg-[#0F1623]">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                                2. Referral / Influencer Generator Link
                              </span>
                              <MotionActionButton
                                type="button"
                                motionPreset="subtle"
                                onClick={() => {
                                  navigator.clipboard?.writeText(refUrl);
                                  toast.success('Copied Referral Generator Link');
                                }}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                <span>Copy</span>
                              </MotionActionButton>
                            </div>
                            <div className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 break-all">
                              {refUrl}
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              Influencers select campaign, customize User + Referrer payout split, and generate a /{campaignSlug}/Campaign?ref=&lt;code&gt; link.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </CardContent>
              </>
            )}
          </motion.div>

          {/* Step Footer Navigation */}
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              disabled={currentStep === 1}
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous Step</span>
            </Button>

            {currentStep < 6 ? (
              <Button
                key="step-continue-btn"
                type="button"
                onClick={handleNext}
              >
                <span>Continue to Step 0{currentStep + 1}</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                key="step-publish-btn"
                type="button"
                onClick={() => handlePublishCampaign()}
              >
                <Rocket className="h-4 w-4" />
                <span>
                  {editingCampaign ? 'Save Campaign Updates' : 'Publish Campaign'}
                </span>
              </Button>
            )}
          </div>
        </Card>
      </form>
    </div>
  );
}
