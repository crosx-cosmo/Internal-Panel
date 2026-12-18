import fs from 'node:fs';
import path from 'node:path';
import { buildZipArchiveBuffer, type ZipArchiveEntry } from './zip-builder';

const BACKEND_ALLOWLISTED_FILES: readonly string[] = [
  // Standalone Node.js backend entrypoint & NextResponse/NextRequest shim
  'backend/load-env.ts',
  'backend/server.ts',
  'backend/tsconfig.json',
  'backend/next-shim/package.json',
  'backend/next-shim/server.ts',

  // All 10 existing API routes (exact paths, contracts & postback behavior preserved)
  'app/api/auth/route.ts',
  'app/api/backend/state/route.ts',
  'app/api/earning/payments/route.ts',
  'app/api/gemini/route.ts',
  'app/api/tracker/context/route.ts',
  'app/api/tracking/engine/route.ts',
  'app/api/v1/campaigns/route.ts',
  'app/api/v1/conversions/ingest/route.ts',
  'app/api/v1/submissions/validate/route.ts',
  'app/api/webhooks/dispatch/route.ts',

  // Core server-side domain, cryptography, database, Redis, and webhook modules
  'lib/auth-rbac.ts',
  'lib/backend-proxy.ts',
  'lib/backend-tracking-engine.ts',
  'lib/crosx-logic.ts',
  'lib/edge-security.ts',
  'lib/mock-data.ts',
  'lib/public-catalog-types.ts',
  'lib/security-shield.ts',
  'lib/session-server.ts',
  'lib/supabase-server.ts',
  'lib/supabase.ts',
  'lib/upstash-redis.ts',
  'lib/webhook-dispatcher.ts',
  'lib/webhook-types.ts',

  // SQL schema reference for database bootstrap if needed
  'crosx_supabase_setup.sql',
];

function buildBackendPackageJson(rootPackageJsonRaw: string | null): string {
  let rootDeps: Record<string, string> = {};
  if (rootPackageJsonRaw) {
    try {
      const parsed = JSON.parse(rootPackageJsonRaw) as {
        dependencies?: Record<string, string>;
      };
      if (parsed?.dependencies && typeof parsed.dependencies === 'object') {
        rootDeps = parsed.dependencies;
      }
    } catch {
      // Fallback to pinned defaults
    }
  }

  const pkg = {
    name: 'crosx-backend-azure',
    version: '1.0.0',
    private: true,
    description:
      'CrosX Standalone Separated Node.js Backend Service for Azure VM Deployment (All existing API routes & postback engine preserved)',
    scripts: {
      start: 'tsx backend/server.ts',
      dev: 'tsx watch backend/server.ts',
      typecheck: 'tsc -p tsconfig.json --noEmit',
    },
    dependencies: {
      '@google/genai': rootDeps['@google/genai'] || '^2.32.0',
      '@supabase/supabase-js': rootDeps['@supabase/supabase-js'] || '^2.120.0',
      '@upstash/ratelimit': rootDeps['@upstash/ratelimit'] || '^2.2.4',
      '@upstash/redis': rootDeps['@upstash/redis'] || '^1.41.1',
      next: 'file:./backend/next-shim',
      tsx: '^4.19.0',
      zod: rootDeps.zod || '^4.6.7',
    },
    devDependencies: {
      '@types/node': '^22',
      typescript: '^5.9.3',
    },
    engines: {
      node: '>=20.11.0',
    },
  };

  return JSON.stringify(pkg, null, 2) + '\n';
}

function buildBackendTsConfigJson(): string {
  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      lib: ['esnext', 'dom', 'dom.iterable'],
      allowJs: true,
      skipLibCheck: true,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      module: 'esnext',
      moduleResolution: 'bundler',
      allowImportingTsExtensions: true,
      resolveJsonModule: true,
      isolatedModules: true,
      baseUrl: '.',
      paths: {
        '@/*': ['./*'],
        'next/server': ['./backend/next-shim/server.ts'],
      },
    },
    include: ['backend/**/*.ts', 'app/api/**/*.ts', 'lib/**/*.ts'],
    exclude: ['node_modules'],
  };
  return JSON.stringify(tsconfig, null, 2) + '\n';
}

function buildBackendEnvExample(): string {
  return `# ============================================================================
# CrosX Separated Node.js Backend Environment Template (Azure VM Instance)
# Copy this file to .env and fill in your production secrets before starting.
# ============================================================================

NODE_ENV="production"
BACKEND_HOST="0.0.0.0"
BACKEND_PORT="4000"

# Comma-separated frontend origins permitted for CORS (e.g. your Vercel/AI Studio URL & custom domain)
BACKEND_ALLOWED_ORIGINS="https://admin.as.crosx.in,https://crosmo.crosx.in"

# Shared secret matching BACKEND_INTERNAL_PROXY_SECRET on the Next.js Frontend
# Prevents X-Forwarded-Host and X-CrosX-Proxy-Client-IP header spoofing
BACKEND_INTERNAL_PROXY_SECRET=""

# Supabase PostgreSQL (Required for persistent operational store & admin RBAC)
SUPABASE_URL=""
SUPABASE_ANON_KEY=""
SUPABASE_SERVICE_ROLE_KEY=""

# Upstash Redis REST (Required for distributed sessions, rate-limiting, & click/payment locks)
UPSTASH_REDIS_REST_URL=""
UPSTASH_REDIS_REST_TOKEN=""

# Core Cryptographic & Signing Secrets (32+ random characters recommended)
CROSX_SESSION_SECRET=""
API_KEY_PEPPER=""
CROSX_ENCRYPTION_SECRET=""
CROSX_POSTBACK_HMAC_SECRET=""

# Cloudflare Turnstile verification secret (Server-only)
TURNSTILE_SITE_KEY=""
TURNSTILE_SECRET_KEY=""

# Google Gemini Operational Briefs API Key (Server-only)
GEMINI_API_KEY=""

# Canonical domain used for generated postbacks and tracking URLs
NEXT_PUBLIC_CROSX_DOMAIN="https://crosmo.crosx.in"
`;
}

function buildPm2EcosystemConfig(): string {
  return `module.exports = {
  apps: [
    {
      name: 'crosx-backend',
      script: './node_modules/tsx/dist/cli.mjs',
      args: 'backend/server.ts',
      interpreter: 'node',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '768M',
      kill_timeout: 5000,
      env: {
        NODE_ENV: 'production',
        CROSX_SEPARATED_BACKEND: '1',
        BACKEND_HOST: '0.0.0.0',
        BACKEND_PORT: '4000',
      },
    },
  ],
};
`;
}

function buildNginxAzureVmConfig(): string {
  return `# /etc/nginx/sites-available/crosx-backend
# Production Reverse Proxy for CrosX Separated Node.js Backend on Azure VM

upstream crosx_backend_upstream {
    server 127.0.0.1:4000;
    keepalive 64;
}

server {
    listen 80;
    server_name api.crosx.in;

    # Redirect plain HTTP to HTTPS once Certbot / TLS certificate is active:
    # return 301 https://$host$request_uri;

    client_max_body_size 2m;
    server_tokens off;

    location / {
        proxy_pass http://crosx_backend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 35s;
        proxy_send_timeout 35s;
    }
}
`;
}

function buildDeployAzureScript(): string {
  return `#!/usr/bin/env bash
set -euo pipefail

echo "==> Checking Node.js runtime..."
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20+ is required. Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

node -v
npm -v

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "WARNING: Created .env from .env.example. Populate your secrets in .env before public traffic!"
fi

echo "==> Installing lightweight backend-only dependencies..."
npm install --omit=dev

if ! command -v pm2 >/dev/null 2>&1; then
  echo "==> Installing PM2 process manager globally..."
  sudo npm install -g pm2
fi

echo "==> Starting / reloading crosx-backend via PM2..."
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save

echo "==> Checking local backend health..."
sleep 2
curl -fsS http://127.0.0.1:4000/health && echo ""
echo "Done! CrosX Separated Backend is live on port 4000."
`;
}

function buildAzureVmReadme(): string {
  return `# CrosX Standalone Separated Node.js Backend (Azure VM Package)

This standalone backend bundle runs **all 10 existing CrosX API routes** (including Global Postbacks, Click/Submission/Conversion Tracking, Auth/RBAC, Outbound Webhooks, Payments, and Partner API v1) independently from the Next.js frontend with **zero URL or contract changes**.

## Included Existing Routes
- \`GET, POST /api/auth\`
- \`GET, POST /api/backend/state\`
- \`GET, POST /api/earning/payments\`
- \`POST /api/gemini\`
- \`GET, POST /api/tracker/context\`
- \`GET, POST, OPTIONS /api/tracking/engine\`
- \`GET /api/v1/campaigns\`
- \`POST /api/v1/conversions/ingest\`
- \`POST /api/v1/submissions/validate\`
- \`GET, POST /api/webhooks/dispatch\`
- \`GET /health\` (Azure Load Balancer health probe)

## Step 1: Azure VM Setup (Ubuntu 22.04 / 24.04)
1. Upload and extract this ZIP onto your Azure VM:
   \`\`\`bash
   unzip crosx-backend-azure.zip -d /opt/crosx-backend
   cd /opt/crosx-backend
   \`\`\`
2. Create \`.env\` from \`.env.example\` and configure all Supabase, Upstash Redis, Encryption, and Session secrets:
   \`\`\`bash
   cp .env.example .env
   nano .env
   \`\`\`
3. Run the automated deployment script:
   \`\`\`bash
   chmod +x deploy-azure-vm.sh
   ./deploy-azure-vm.sh
   \`\`\`
4. Put \`nginx-azure-vm.conf\` in \`/etc/nginx/sites-available/crosx-backend\`, enable SSL via Certbot (\`sudo certbot --nginx -d api.crosx.in\`), and open port \`443\` (or \`4000\` restricted to frontend/proxy) in your Azure NSG.

## Step 2: Connect Frontend (Zero-Interruption Switch)
On your Next.js Frontend (AI Studio / Vercel), set these two environment variables:
\`\`\`env
BACKEND_API_URL="https://api.crosx.in"
BACKEND_INTERNAL_PROXY_SECRET="<exact same random 32+ char string as backend .env>"
\`\`\`
All frontend requests AND existing partner Global Postback URLs (\`/api/tracking/engine\`) immediately route seamlessly to your Azure VM backend without changing a single campaign URL or partner integration!
`;
}

export interface BackendBundleResult {
  zipBuffer: Buffer;
  fileCount: number;
  includedRoutes: number;
  archiveSizeBytes: number;
  generatedAt: string;
}

/**
 * Packages strictly backend-only runtime files (zero frontend UI, zero tests,
 * zero local .env secrets) into a valid PKZIP archive ready for Azure VM deployment.
 */
export function buildBackendOnlyArchive(
  workspaceRoot: string = process.cwd()
): BackendBundleResult {
  const entries: ZipArchiveEntry[] = [];
  const rootResolved = path.resolve(workspaceRoot);
  const now = new Date();

  for (const relPath of BACKEND_ALLOWLISTED_FILES) {
    const targetPath = path.resolve(rootResolved, relPath);
    if (
      !targetPath.startsWith(rootResolved + path.sep) &&
      targetPath !== rootResolved
    ) {
      continue;
    }
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Required backend bundle file missing: ${relPath}`);
    }
    const content = fs.readFileSync(targetPath);
    entries.push({
      name: relPath,
      content,
      modifiedAt: now,
    });
  }

  let rootPkgRaw: string | null = null;
  const rootPkgPath = path.resolve(rootResolved, 'package.json');
  if (fs.existsSync(rootPkgPath)) {
    rootPkgRaw = fs.readFileSync(rootPkgPath, 'utf8');
  }

  entries.push(
    {
      name: 'package.json',
      content: buildBackendPackageJson(rootPkgRaw),
      modifiedAt: now,
    },
    {
      name: 'tsconfig.json',
      content: buildBackendTsConfigJson(),
      modifiedAt: now,
    },
    {
      name: '.env.example',
      content: buildBackendEnvExample(),
      modifiedAt: now,
    },
    {
      name: 'ecosystem.config.cjs',
      content: buildPm2EcosystemConfig(),
      modifiedAt: now,
    },
    {
      name: 'nginx-azure-vm.conf',
      content: buildNginxAzureVmConfig(),
      modifiedAt: now,
    },
    {
      name: 'deploy-azure-vm.sh',
      content: buildDeployAzureScript(),
      executable: true,
      modifiedAt: now,
    },
    {
      name: 'DEPLOY_AZURE_VM.md',
      content: buildAzureVmReadme(),
      modifiedAt: now,
    }
  );

  const zipBuffer = buildZipArchiveBuffer(entries);
  const includedRoutes = BACKEND_ALLOWLISTED_FILES.filter((f) =>
    f.startsWith('app/api/')
  ).length;

  return {
    zipBuffer,
    fileCount: entries.length,
    includedRoutes,
    archiveSizeBytes: zipBuffer.length,
    generatedAt: now.toISOString(),
  };
}
