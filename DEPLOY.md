# Deploying CrosX Internal Panel to Vercel (`admin.as.crosx.in`)

This guide walks through deploying the CrosX Internal Panel (Next.js 15 App Router) to Vercel with Supabase PostgreSQL, Upstash Redis, and Cloudflare Turnstile.

---

## 1. Run Supabase SQL Schema Setup

1. Open your Supabase project dashboard and navigate to **SQL Editor**.
2. Copy the entire contents of [`crosx_supabase_setup.sql`](./crosx_supabase_setup.sql) and run it.
   - Creates all 24 production tables (`campaigns`, `clicks`, `submissions`, `conversions`, `referrals`, `trackers`, `tracker_open_events`, `payments`, `advertiser_billings`, `postback_configs`, `reports_snapshots`, `activity_logs`, `templates`, `ip_whitelist`, `api_keys`, `tracking_telemetry_logs`, `system_settings`, `admins`, `admin_profiles`, `admin_security_keys`, `admin_biometric_audit`, `admin_login_attempts`, `admin_audit_logs`, `chat_messages`).
   - Creates indexes on lookup columns (`click_id`, `campaign_id`, `offer_id`, `tx_id`, `email`, `key_hash`, `created_at`).
   - Enables Row Level Security (RLS) policies across all tables.
3. Under **Authentication > Users**, ensure your initial Super Admin user exists in Supabase Auth (and optionally insert a matching row into `public.admins` with `role = 'super_admin'`).

---

## 2. Import Repository into Vercel

1. Log in to [Vercel](https://vercel.com) and click **Add New... > Project**.
2. Import your Git repository containing this project.
3. Verify the Build & Output Settings:
   - **Framework Preset**: `Next.js`
   - **Build Command**: `npm run build` (`next build`)
   - **Install Command**: `npm install`

---

## 3. Add Upstash Redis Integration

1. In your Vercel project dashboard, go to the **Storage** (or **Integrations**) tab.
2. Select **Upstash > Upstash for Redis** (or **Vercel KV powered by Upstash**) and link it to your project for **Production**, **Preview**, and **Development** environments.
3. Linking Upstash automatically populates `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
   - Used for distributed session storage with TTL (`httpOnly`, `secure`, `sameSite=strict` session cookies), login brute-force rate limiting (`5 attempts / 15 min` per IP + email), `/api/v1/*` rate limiting, payment idempotency locks, and short-TTL (`30–120s`) dashboard/report read caching.

---

## 4. Configure Environment Variables in Vercel

In **Project Settings > Environment Variables**, configure the variables listed in [`.env.example`](./.env.example):

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_APP_URL` | Client + Server | `https://admin.as.crosx.in` |
| `NEXT_PUBLIC_SUPABASE_URL` | Client + Server | Supabase project URL (`https://<project-ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + Server | Supabase public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-Only** | Supabase service-role secret key |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Client + Server | Cloudflare Turnstile widget site key |
| `TURNSTILE_SECRET_KEY` | **Server-Only** | Cloudflare Turnstile server verification secret key |
| `UPSTASH_REDIS_REST_URL` / `KV_REST_API_URL` | **Server-Only** | Upstash Redis REST endpoint URL |
| `UPSTASH_REDIS_REST_TOKEN` / `KV_REST_API_TOKEN` | **Server-Only** | Upstash Redis REST bearer token |
| `CROSX_SESSION_SECRET` | **Server-Only** | Required 32+ character secret for HMAC-SHA256 session & tracker cookies |
| `API_KEY_PEPPER` | **Server-Only** | Required server secret for HMAC-SHA256 API key hashing & verification |
| `CROSX_ENCRYPTION_SECRET` | **Server-Only** | 32+ byte secret for AES-256-GCM field encryption |
| `CROSX_POSTBACK_HMAC_SECRET` | **Server-Only** | 32+ byte secret for S2S postback & click token signing |
| `GEMINI_API_KEY` | **Server-Only** | Google Gemini API key for `/api/gemini` server route |

---

## 5. Set Custom Domain (`admin.as.crosx.in`)

1. In Vercel, open **Project Settings > Domains**.
2. Enter `admin.as.crosx.in` and click **Add**.
3. In your DNS provider (e.g., Cloudflare DNS for `crosx.in`), add the CNAME record shown by Vercel:
   - **Type**: `CNAME`
   - **Name**: `admin.as`
   - **Target**: `cname.vercel-dns.com`
   - *(If using Cloudflare proxy, set SSL/TLS encryption mode to **Full (Strict)**).*
4. In Cloudflare Turnstile dashboard, ensure `admin.as.crosx.in` is added to your Turnstile widget's allowed hostnames.
5. Trigger a production deployment in Vercel (`vercel --prod` or push to `main`).
