-- ============================================================================
-- CROSX INTERNAL PANEL — PRODUCTION SUPABASE SQL SCHEMA (24 TABLES + RLS + INDEXES)
-- Run this directly in your Supabase Dashboard -> SQL Editor before live deployment
-- on Vercel (https://admin.as.crosx.in).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. ADMINS (Internal Panel Administrators with scrypt-hashed credentials — never plain-text)
CREATE TABLE IF NOT EXISTS public.admins (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Administrator',
  role_code TEXT NOT NULL DEFAULT 'admin',
  department TEXT NOT NULL DEFAULT 'Campaign Operations',
  timezone TEXT NOT NULL DEFAULT 'UTC+05:30 (Asia/Kolkata · IST)',
  account_status TEXT NOT NULL DEFAULT 'active',
  two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  session_timeout_minutes INTEGER NOT NULL DEFAULT 60,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

-- 2. ADMIN PROFILES (Dedicated to CrosX Panel, with Profile DP avatar support)
CREATE TABLE IF NOT EXISTS public.admin_profiles (
  id TEXT PRIMARY KEY DEFAULT 'crosx-primary-admin',
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Administrator',
  role_code TEXT NOT NULL DEFAULT 'admin',
  department TEXT NOT NULL DEFAULT 'Campaign Operations',
  timezone TEXT NOT NULL DEFAULT 'UTC+05:30 (Asia/Kolkata · IST)',
  account_status TEXT NOT NULL DEFAULT 'active',
  two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  session_timeout_minutes INTEGER NOT NULL DEFAULT 60,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

-- 3. ADMIN LOGIN ATTEMPTS (Authentication Telemetry & Brute-Force Audit Trail)
CREATE TABLE IF NOT EXISTS public.admin_login_attempts (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  email TEXT NOT NULL,
  actor_name TEXT,
  ip_address TEXT NOT NULL,
  user_agent TEXT,
  device_type TEXT DEFAULT 'Desktop',
  location TEXT DEFAULT 'Cloudflare Edge',
  succeeded BOOLEAN NOT NULL DEFAULT FALSE,
  failure_reason TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. ADMIN AUDIT LOGS (RBAC, Security, and Operational Audit Ledger)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'admin',
  event_category TEXT NOT NULL DEFAULT 'security',
  event_action TEXT NOT NULL,
  target_resource TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. CAMPAIGNS
CREATE TABLE IF NOT EXISTS public.campaigns (
  id TEXT PRIMARY KEY,
  offer_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'CPA / Fintech',
  status TEXT NOT NULL DEFAULT 'active',
  currency TEXT NOT NULL DEFAULT 'INR',
  exchange_rate_to_inr NUMERIC(12, 4) NOT NULL DEFAULT 1.0000,
  advertiser_payout_original NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  publisher_payout_original NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  referral_payout_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  daily_cap INTEGER NOT NULL DEFAULT 500,
  total_cap INTEGER NOT NULL DEFAULT 10000,
  start_date DATE,
  end_date DATE,
  preview_url TEXT,
  tracking_url TEXT NOT NULL,
  attribution_method TEXT NOT NULL DEFAULT 'S2S',
  payable_event_id TEXT,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  event_alerts JSONB NOT NULL DEFAULT '[]'::jsonb,
  advanced_options JSONB NOT NULL DEFAULT '{}'::jsonb,
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. CLICKS (Click Attribution & Token Minting Ledger)
CREATE TABLE IF NOT EXISTS public.clicks (
  id TEXT PRIMARY KEY,
  click_id TEXT UNIQUE NOT NULL,
  campaign_id TEXT NOT NULL,
  offer_id TEXT,
  campaign_name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'pub_aff_northstar',
  sub_id TEXT,
  ip_address TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'IN',
  device TEXT NOT NULL DEFAULT 'Desktop',
  os TEXT NOT NULL DEFAULT 'Linux / Unix',
  status TEXT NOT NULL DEFAULT 'unique',
  latency_ms INTEGER NOT NULL DEFAULT 12,
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. SUBMISSIONS (User Campaign Submissions & UPI Records with 15-Day Confirmation Window)
CREATE TABLE IF NOT EXISTS public.submissions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  offer_id TEXT,
  click_id TEXT NOT NULL,
  sub_id TEXT,
  user_identifier TEXT NOT NULL,
  upi_id TEXT,
  user_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  referral_id TEXT,
  template_id TEXT,
  ip_address TEXT,
  device_os TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  payout_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  revenue_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  record_json JSONB,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

-- 8. CONVERSIONS (Confirmed Conversion Ledger — S2S, GET, Browser Pixel, CRM, Offer Code)
CREATE TABLE IF NOT EXISTS public.conversions (
  id TEXT PRIMARY KEY,
  conversion_id TEXT UNIQUE NOT NULL,
  submission_id TEXT,
  campaign_id TEXT NOT NULL,
  offer_id TEXT,
  click_id TEXT NOT NULL,
  sub_id TEXT,
  event_name TEXT NOT NULL DEFAULT 'kyc_approved',
  tracking_method TEXT NOT NULL DEFAULT 'S2S',
  status TEXT NOT NULL DEFAULT 'approved',
  revenue_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  payout_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ip_address TEXT,
  transaction_id TEXT,
  is_simulation BOOLEAN NOT NULL DEFAULT FALSE,
  record_json JSONB,
  converted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. ATTRIBUTION TRACKERS
CREATE TABLE IF NOT EXISTS public.trackers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  offer_id TEXT,
  tracker_type TEXT NOT NULL DEFAULT 'S2S',
  partner_source TEXT,
  endpoint_url TEXT NOT NULL,
  postback_callback_url TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  total_clicks INTEGER NOT NULL DEFAULT 0,
  unique_clicks INTEGER NOT NULL DEFAULT 0,
  conversions INTEGER NOT NULL DEFAULT 0,
  referral_conversions INTEGER NOT NULL DEFAULT 0,
  payout_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. UNIVERSAL TRACKER OPEN EVENTS (30-Min Dedup & Bot-Filtered Visitor Telemetry)
CREATE TABLE IF NOT EXISTS public.tracker_open_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  visitor_fingerprint TEXT NOT NULL,
  campaign_id TEXT,
  offer_id TEXT,
  device TEXT NOT NULL DEFAULT 'Mobile',
  os TEXT NOT NULL DEFAULT 'Android 15',
  is_bot_filtered BOOLEAN NOT NULL DEFAULT FALSE,
  is_duplicate_within_window BOOLEAN NOT NULL DEFAULT FALSE,
  record_json JSONB,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. REFERRALS (Universal Referral Tracker Records with Same-UPI Policy Guard)
CREATE TABLE IF NOT EXISTS public.referrals (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  offer_id TEXT,
  referrer_code TEXT NOT NULL,
  referrer_name TEXT,
  referrer_upi TEXT NOT NULL,
  referred_user TEXT NOT NULL,
  referred_upi TEXT NOT NULL,
  referred_upi_hash TEXT,
  same_upi_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  same_upi_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  conversion_completed BOOLEAN NOT NULL DEFAULT FALSE,
  qualification_status TEXT NOT NULL DEFAULT 'pending',
  reward_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  payout_status TEXT NOT NULL DEFAULT 'pending',
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. PAYMENTS (User & Referral INR Payouts with Idempotency Guard)
CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY,
  recipient_name TEXT NOT NULL,
  recipient_upi TEXT NOT NULL,
  recipient_type TEXT NOT NULL DEFAULT 'User',
  campaign_id TEXT,
  conversion_id TEXT,
  payment_method TEXT NOT NULL DEFAULT 'UPI',
  amount_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'Pending',
  execution_mode TEXT NOT NULL DEFAULT 'live_reconciled',
  gateway_reference TEXT,
  idempotency_key TEXT UNIQUE,
  audit_trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

-- 13. ADVERTISER BILLINGS (Revenue & Collections)
CREATE TABLE IF NOT EXISTS public.advertiser_billings (
  id TEXT PRIMARY KEY,
  invoice_number TEXT UNIQUE NOT NULL,
  advertiser_name TEXT NOT NULL,
  campaign_id TEXT,
  billing_period TEXT NOT NULL,
  billed_amount_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  received_amount_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'Received',
  payment_method TEXT,
  gateway_reference TEXT,
  idempotency_key TEXT UNIQUE,
  record_json JSONB,
  issued_date DATE NOT NULL DEFAULT CURRENT_DATE,
  settled_date DATE
);

-- 14. POSTBACK CONFIGS (Global S2S Postback & Multi-Protocol Adapter Configuration)
CREATE TABLE IF NOT EXISTS public.postback_configs (
  id TEXT PRIMARY KEY DEFAULT 'global',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  canonical_ingest_url TEXT NOT NULL DEFAULT 'https://admin.as.crosx.in/api/tracking/engine',
  callback_url TEXT,
  method_adapters JSONB NOT NULL DEFAULT '[]'::jsonb,
  record_json JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. REPORTS SNAPSHOTS (Persisted Reporting Ledger for Clicks, Submissions, Conversions, Referrals & Payments)
CREATE TABLE IF NOT EXISTS public.reports_snapshots (
  id TEXT PRIMARY KEY,
  report_type TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  report_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. ACTIVITY LOGS (Operational Mutation & Console Audit Feed)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'campaign',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. TEMPLATES
CREATE TABLE IF NOT EXISTS public.templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Lead Capture',
  status TEXT NOT NULL DEFAULT 'active',
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. POSTBACK IP WHITELIST (CIDR & Exact IPv4 ACL Rules)
CREATE TABLE IF NOT EXISTS public.ip_whitelist (
  id TEXT PRIMARY KEY,
  ip_or_cidr TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'Production',
  status TEXT NOT NULL DEFAULT 'active',
  record_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. PROVISIONED API KEYS (SHA-256 Hashed Bearer Tokens)
CREATE TABLE IF NOT EXISTS public.api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  masked_key TEXT NOT NULL,
  key_hash TEXT UNIQUE NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live',
  scopes JSONB NOT NULL DEFAULT '["campaigns:read"]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  record_json JSONB,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. BIOMETRIC & WEBAUTHN AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.biometric_audit_logs (
  id TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
  actor_name TEXT,
  credential_id TEXT NOT NULL,
  credential_type TEXT NOT NULL,
  authenticator_attachment TEXT NOT NULL DEFAULT 'cross-platform',
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'verified',
  sign_count INTEGER NOT NULL DEFAULT 1,
  previous_sign_count INTEGER NOT NULL DEFAULT 0,
  sign_count_monotonic BOOLEAN NOT NULL DEFAULT TRUE,
  device_identifier TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  location TEXT,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. REGISTERED HARDWARE SECURITY KEYS (FIDO2 / WebAuthn Credentials)
CREATE TABLE IF NOT EXISTS public.registered_security_keys (
  id TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
  key_nickname TEXT NOT NULL,
  credential_id TEXT UNIQUE NOT NULL,
  credential_type TEXT NOT NULL,
  authenticator_attachment TEXT NOT NULL DEFAULT 'cross-platform',
  transports JSONB NOT NULL DEFAULT '["usb", "nfc"]'::jsonb,
  aaguid TEXT NOT NULL,
  public_key_fingerprint TEXT NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

-- 22. VOICE AUDIO MESSAGES (Legacy Table Compatibility)
CREATE TABLE IF NOT EXISTS public.voice_messages (
  id TEXT PRIMARY KEY,
  sender_email TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  sender_avatar_url TEXT,
  recipient_channel TEXT NOT NULL DEFAULT 'Operations Desk',
  caption TEXT,
  audio_data_url TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'audio/wav',
  duration_seconds NUMERIC(8, 2) NOT NULL DEFAULT 1.00,
  waveform_peaks JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'delivered',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. TRACKING ENGINE TELEMETRY LOGS
CREATE TABLE IF NOT EXISTS public.tracking_telemetry_logs (
  id TEXT PRIMARY KEY,
  protocol TEXT NOT NULL,
  endpoint TEXT NOT NULL DEFAULT '/api/tracking/engine',
  campaign_id TEXT NOT NULL,
  click_id TEXT,
  txn_id TEXT,
  event_name TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 200,
  outcome TEXT NOT NULL DEFAULT 'accepted',
  client_ip_masked TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 12,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS public.system_settings (
  id TEXT PRIMARY KEY DEFAULT 'global',
  global_postback_url TEXT,
  canonical_ingest_url TEXT,
  enforce_ip_whitelist BOOLEAN NOT NULL DEFAULT TRUE,
  default_currency TEXT NOT NULL DEFAULT 'INR',
  exchange_rates JSONB NOT NULL DEFAULT '{"INR":1,"USD":84,"EUR":91.5,"GBP":108.5}'::jsonb,
  record_json JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- IDEMPOTENT COLUMN UPGRADES FOR EXISTING INSTALLATIONS
-- Ensures pre-existing tables from earlier schema versions receive all new columns before index creation
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS password_hash TEXT DEFAULT '';
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS full_name TEXT DEFAULT 'Administrator';
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS role_code TEXT DEFAULT 'admin';
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS department TEXT DEFAULT 'Campaign Operations';
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'UTC+05:30 (Asia/Kolkata · IST)';
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS account_status TEXT DEFAULT 'active';
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS session_timeout_minutes INTEGER DEFAULT 60;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

ALTER TABLE public.admin_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.admin_profiles ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS actor_name TEXT;
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS ip_address TEXT DEFAULT '0.0.0.0';
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS device_type TEXT DEFAULT 'Desktop';
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS location TEXT DEFAULT 'Cloudflare Edge';
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS succeeded BOOLEAN DEFAULT FALSE;
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS failure_reason TEXT;
ALTER TABLE public.admin_login_attempts ADD COLUMN IF NOT EXISTS attempted_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS actor_email TEXT DEFAULT 'admin@as.crosx.in';
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS actor_role TEXT DEFAULT 'admin';
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS event_category TEXT DEFAULT 'security';
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS event_action TEXT DEFAULT '';
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS target_resource TEXT DEFAULT '';
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS ip_address TEXT DEFAULT '0.0.0.0';
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS payable_event_id TEXT;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS events JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS event_alerts JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS advanced_options JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS record_json JSONB;

ALTER TABLE public.clicks ADD COLUMN IF NOT EXISTS click_id TEXT;
ALTER TABLE public.clicks ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.clicks ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.clicks ADD COLUMN IF NOT EXISTS sub_id TEXT;
ALTER TABLE public.clicks ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.clicks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS click_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS sub_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS user_identifier TEXT DEFAULT '';
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS upi_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS user_data JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS referral_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS template_id TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS conversion_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS submission_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS click_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS sub_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS event_name TEXT DEFAULT 'kyc_approved';
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS tracking_method TEXT DEFAULT 'S2S';
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS transaction_id TEXT;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS is_simulation BOOLEAN DEFAULT FALSE;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.conversions ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.trackers ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.trackers ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.trackers ADD COLUMN IF NOT EXISTS referral_conversions INTEGER DEFAULT 0;
ALTER TABLE public.trackers ADD COLUMN IF NOT EXISTS record_json JSONB;

ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS event_type TEXT DEFAULT 'universal_campaign_tracker_open';
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS visitor_fingerprint TEXT DEFAULT '';
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS device TEXT DEFAULT 'Mobile';
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS os TEXT DEFAULT 'Android 15';
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS is_bot_filtered BOOLEAN DEFAULT FALSE;
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS is_duplicate_within_window BOOLEAN DEFAULT FALSE;
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.tracker_open_events ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS offer_id TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referrer_code TEXT DEFAULT '';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referrer_name TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referrer_upi TEXT DEFAULT '';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referred_user TEXT DEFAULT '';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referred_upi TEXT DEFAULT '';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referred_upi_hash TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS same_upi_allowed BOOLEAN DEFAULT FALSE;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS same_upi_flagged BOOLEAN DEFAULT FALSE;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS conversion_completed BOOLEAN DEFAULT FALSE;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS qualification_status TEXT DEFAULT 'pending';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS reward_inr NUMERIC(14, 2) DEFAULT 0.00;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS payout_status TEXT DEFAULT 'pending';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS conversion_id TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS execution_mode TEXT DEFAULT 'live_reconciled';
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS gateway_reference TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS audit_trail JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

ALTER TABLE public.advertiser_billings ADD COLUMN IF NOT EXISTS campaign_id TEXT;
ALTER TABLE public.advertiser_billings ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE public.advertiser_billings ADD COLUMN IF NOT EXISTS record_json JSONB;

ALTER TABLE public.postback_configs ADD COLUMN IF NOT EXISTS enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE public.postback_configs ADD COLUMN IF NOT EXISTS canonical_ingest_url TEXT DEFAULT 'https://admin.as.crosx.in/api/tracking/engine';
ALTER TABLE public.postback_configs ADD COLUMN IF NOT EXISTS callback_url TEXT;
ALTER TABLE public.postback_configs ADD COLUMN IF NOT EXISTS method_adapters JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.postback_configs ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.postback_configs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.reports_snapshots ADD COLUMN IF NOT EXISTS report_type TEXT DEFAULT 'conversion';
ALTER TABLE public.reports_snapshots ADD COLUMN IF NOT EXISTS campaign_id TEXT DEFAULT 'GLOBAL';
ALTER TABLE public.reports_snapshots ADD COLUMN IF NOT EXISTS reference_id TEXT DEFAULT '';
ALTER TABLE public.reports_snapshots ADD COLUMN IF NOT EXISTS report_payload JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.reports_snapshots ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS actor TEXT DEFAULT 'Administrator';
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS action TEXT DEFAULT '';
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS target TEXT DEFAULT '';
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'campaign';
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.templates ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.ip_whitelist ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS key_hash TEXT;
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS record_json JSONB;
ALTER TABLE public.biometric_audit_logs ADD COLUMN IF NOT EXISTS actor_name TEXT;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS record_json JSONB;

-- PERFORMANCE INDEXES FOR HIGH-THROUGHPUT TRACKING & RECONCILIATION
CREATE INDEX IF NOT EXISTS idx_admins_email ON public.admins(email);
CREATE INDEX IF NOT EXISTS idx_admin_login_attempts_email_time ON public.admin_login_attempts(email, attempted_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_time ON public.admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clicks_click_id ON public.clicks(click_id);
CREATE INDEX IF NOT EXISTS idx_clicks_campaign_id ON public.clicks(campaign_id);
CREATE INDEX IF NOT EXISTS idx_submissions_campaign_upi ON public.submissions(campaign_id, upi_id);
CREATE INDEX IF NOT EXISTS idx_submissions_click_id ON public.submissions(click_id);
CREATE INDEX IF NOT EXISTS idx_conversions_click_id ON public.conversions(click_id);
CREATE INDEX IF NOT EXISTS idx_conversions_campaign_id ON public.conversions(campaign_id);
CREATE INDEX IF NOT EXISTS idx_referrals_campaign_referred_hash ON public.referrals(campaign_id, referred_upi_hash);
CREATE INDEX IF NOT EXISTS idx_payments_idempotency_key ON public.payments(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_tracker_open_fingerprint ON public.tracker_open_events(visitor_fingerprint, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_snapshots_type_campaign ON public.reports_snapshots(report_type, campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON public.activity_logs(created_at DESC);

-- ENABLE ROW LEVEL SECURITY (RLS) ACROSS ALL 24 TABLES
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'admins',
    'admin_profiles',
    'admin_login_attempts',
    'admin_audit_logs',
    'campaigns',
    'clicks',
    'submissions',
    'conversions',
    'trackers',
    'tracker_open_events',
    'referrals',
    'payments',
    'advertiser_billings',
    'postback_configs',
    'reports_snapshots',
    'activity_logs',
    'templates',
    'ip_whitelist',
    'api_keys',
    'biometric_audit_logs',
    'registered_security_keys',
    'voice_messages',
    'tracking_telemetry_logs',
    'system_settings'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow authenticated full access" ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY "Allow authenticated full access" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
      tbl
    );
  END LOOP;
END $$;

-- PUBLIC TRACKER READ/INSERT POLICIES FOR UNIVERSAL CAMPAIGN & REFERRAL TRACKERS
DROP POLICY IF EXISTS "Public read active campaigns" ON public.campaigns;
CREATE POLICY "Public read active campaigns" ON public.campaigns
  FOR SELECT TO anon USING (lower(status) = 'active');

DROP POLICY IF EXISTS "Public insert clicks" ON public.clicks;
CREATE POLICY "Public insert clicks" ON public.clicks
  FOR INSERT TO anon WITH CHECK (true);

DROP POLICY IF EXISTS "Public insert submissions" ON public.submissions;
CREATE POLICY "Public insert submissions" ON public.submissions
  FOR INSERT TO anon WITH CHECK (true);

DROP POLICY IF EXISTS "Public read own submissions" ON public.submissions;
CREATE POLICY "Public read own submissions" ON public.submissions
  FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "Public insert referrals" ON public.referrals;
CREATE POLICY "Public insert referrals" ON public.referrals
  FOR INSERT TO anon WITH CHECK (true);

DROP POLICY IF EXISTS "Public read referrals" ON public.referrals;
CREATE POLICY "Public read referrals" ON public.referrals
  FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "Public insert tracker open events" ON public.tracker_open_events;
CREATE POLICY "Public insert tracker open events" ON public.tracker_open_events
  FOR INSERT TO anon WITH CHECK (true);
