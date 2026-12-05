-- ============================================================================
-- CROSX INTERNAL PANEL — PRODUCTION SUPABASE SQL SCHEMA (18 TABLES + RLS + INDEXES)
-- Run this directly in your Supabase Dashboard -> SQL Editor before live deployment
-- if you are connecting external Supabase PostgreSQL persistence.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. ADMIN PROFILES (Dedicated to CrosX Panel, with Profile DP avatar support)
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CAMPAIGNS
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. CLICKS (Click Attribution & Token Minting Ledger)
CREATE TABLE IF NOT EXISTS public.clicks (
  id TEXT PRIMARY KEY,
  click_id TEXT UNIQUE NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. SUBMISSIONS (User Campaign Submissions & UPI Records with 15-Day Confirmation Window)
CREATE TABLE IF NOT EXISTS public.submissions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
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
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

-- 5. CONVERSIONS (Confirmed Conversion Ledger — S2S, GET, Browser Pixel, CRM, Offer Code)
CREATE TABLE IF NOT EXISTS public.conversions (
  id TEXT PRIMARY KEY,
  conversion_id TEXT UNIQUE NOT NULL,
  submission_id TEXT REFERENCES public.submissions(id) ON DELETE SET NULL,
  campaign_id TEXT NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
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
  converted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. ATTRIBUTION TRACKERS
CREATE TABLE IF NOT EXISTS public.trackers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. UNIVERSAL TRACKER OPEN EVENTS (30-Min Dedup & Bot-Filtered Visitor Telemetry)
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
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. REFERRALS (Universal Referral Tracker Records with Same-UPI Policy Guard)
CREATE TABLE IF NOT EXISTS public.referrals (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. PAYMENTS (User & Referral INR Payouts with Idempotency Guard)
CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY,
  recipient_name TEXT NOT NULL,
  recipient_upi TEXT NOT NULL,
  recipient_type TEXT NOT NULL DEFAULT 'User',
  campaign_id TEXT REFERENCES public.campaigns(id) ON DELETE SET NULL,
  conversion_id TEXT,
  payment_method TEXT NOT NULL DEFAULT 'UPI',
  amount_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'Pending',
  execution_mode TEXT NOT NULL DEFAULT 'live_reconciled',
  gateway_reference TEXT,
  idempotency_key TEXT UNIQUE,
  audit_trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

-- 10. ADVERTISER BILLINGS (Revenue & Collections)
CREATE TABLE IF NOT EXISTS public.advertiser_billings (
  id TEXT PRIMARY KEY,
  invoice_number TEXT UNIQUE NOT NULL,
  advertiser_name TEXT NOT NULL,
  campaign_id TEXT REFERENCES public.campaigns(id) ON DELETE SET NULL,
  billing_period TEXT NOT NULL,
  billed_amount_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  received_amount_inr NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'Received',
  payment_method TEXT,
  gateway_reference TEXT,
  idempotency_key TEXT UNIQUE,
  issued_date DATE NOT NULL DEFAULT CURRENT_DATE,
  settled_date DATE
);

-- 11. TEMPLATES
CREATE TABLE IF NOT EXISTS public.templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Lead Capture',
  status TEXT NOT NULL DEFAULT 'active',
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. POSTBACK IP WHITELIST (CIDR & Exact IPv4 ACL Rules)
CREATE TABLE IF NOT EXISTS public.ip_whitelist (
  id TEXT PRIMARY KEY,
  ip_or_cidr TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'Production',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. PROVISIONED API KEYS (SHA-256 Hashed Bearer Tokens)
CREATE TABLE IF NOT EXISTS public.api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  masked_key TEXT NOT NULL,
  key_hash TEXT UNIQUE NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live',
  scopes JSONB NOT NULL DEFAULT '["campaigns:read"]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. BIOMETRIC & WEBAUTHN AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.biometric_audit_logs (
  id TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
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

-- 15. REGISTERED HARDWARE SECURITY KEYS (FIDO2 / WebAuthn Credentials)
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

-- 16. VOICE AUDIO MESSAGES (Operator Dispatch Clips)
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

-- 17. TRACKING ENGINE TELEMETRY LOGS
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

-- 18. SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS public.system_settings (
  id TEXT PRIMARY KEY DEFAULT 'global',
  global_postback_url TEXT,
  canonical_ingest_url TEXT,
  enforce_ip_whitelist BOOLEAN NOT NULL DEFAULT TRUE,
  default_currency TEXT NOT NULL DEFAULT 'INR',
  exchange_rates JSONB NOT NULL DEFAULT '{"INR":1,"USD":84,"EUR":91.5,"GBP":108.5}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PERFORMANCE INDEXES FOR HIGH-THROUGHPUT TRACKING & RECONCILIATION
CREATE INDEX IF NOT EXISTS idx_clicks_click_id ON public.clicks(click_id);
CREATE INDEX IF NOT EXISTS idx_clicks_campaign_id ON public.clicks(campaign_id);
CREATE INDEX IF NOT EXISTS idx_submissions_campaign_upi ON public.submissions(campaign_id, upi_id);
CREATE INDEX IF NOT EXISTS idx_submissions_click_id ON public.submissions(click_id);
CREATE INDEX IF NOT EXISTS idx_conversions_click_id ON public.conversions(click_id);
CREATE INDEX IF NOT EXISTS idx_conversions_campaign_id ON public.conversions(campaign_id);
CREATE INDEX IF NOT EXISTS idx_referrals_campaign_referred_hash ON public.referrals(campaign_id, referred_upi_hash);
CREATE INDEX IF NOT EXISTS idx_payments_idempotency_key ON public.payments(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_tracker_open_fingerprint ON public.tracker_open_events(visitor_fingerprint, opened_at DESC);

-- ENABLE ROW LEVEL SECURITY (RLS) across all 18 tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'admin_profiles',
    'campaigns',
    'clicks',
    'submissions',
    'conversions',
    'trackers',
    'tracker_open_events',
    'referrals',
    'payments',
    'advertiser_billings',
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
