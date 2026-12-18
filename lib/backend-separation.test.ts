import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  NextRequest as ShimNextRequest,
  NextResponse as ShimNextResponse,
} from '../backend/next-shim/server';
import { createCrosXBackendServer } from '../backend/server';
import { isSameOriginMutationRequest } from './edge-security';
import { buildBackendOnlyArchive } from './backend-bundle';

test('backend next-shim handles cookies, redirects, binary buffers, and JSON identically to Next.js', async () => {
  const req = new ShimNextRequest(
    'https://api.crosx.in/api/auth?scope=session&test=1',
    {
      method: 'POST',
      headers: {
        cookie: 'crosx_admin_session=SES-TOKEN-123; theme=dark',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ hello: 'world' }),
    }
  );

  assert.equal(req.nextUrl.pathname, '/api/auth');
  assert.equal(req.nextUrl.searchParams.get('scope'), 'session');
  assert.equal(req.cookies.get('crosx_admin_session')?.value, 'SES-TOKEN-123');
  assert.equal(req.cookies.get('theme')?.value, 'dark');
  assert.deepEqual(await req.json(), { hello: 'world' });

  const jsonRes = ShimNextResponse.json({ ok: true }, { status: 201 });
  jsonRes.cookies.set('crosx_admin_session', 'NEW-SES', {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 3600,
    path: '/',
  });
  assert.equal(jsonRes.status, 201);
  const cookies = jsonRes.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  assert.ok(cookies[0].includes('HttpOnly'));
  assert.ok(cookies[0].includes('Secure'));
  assert.ok(cookies[0].includes('SameSite=None'));
  assert.ok(cookies[0].includes('Partitioned'));

  const redir = ShimNextResponse.redirect('https://partner.example/offer?c=1', 302);
  assert.equal(redir.status, 302);
  assert.equal(redir.headers.get('location'), 'https://partner.example/offer?c=1');

  const gifBuf = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const gifRes = new ShimNextResponse(gifBuf, {
    status: 200,
    headers: { 'Content-Type': 'image/gif' },
  });
  assert.equal(Buffer.from(await gifRes.arrayBuffer()).equals(gifBuf), true);
});

test('CSRF origin check blocks spoofed X-Forwarded-Host when trustedProxy=false and honors allowedOrigins', () => {
  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://evil.attacker.test',
      host: 'api.crosx.in',
      forwardedHost: 'evil.attacker.test',
      trustedProxy: false,
    }),
    false
  );

  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://admin.as.crosx.in',
      host: 'api.crosx.in',
      trustedProxy: false,
      allowedOrigins: ['https://admin.as.crosx.in'],
    }),
    true
  );
});

test('buildBackendOnlyArchive builds a valid frontend-free PKZIP bundle with all 10 routes and zero secrets', () => {
  const bundle = buildBackendOnlyArchive(process.cwd());
  assert.ok(bundle.zipBuffer.length > 50_000);
  // PKZIP local file header magic bytes: PK\x03\x04
  assert.equal(bundle.zipBuffer.readUInt32LE(0), 0x04034b50);
  assert.equal(bundle.includedRoutes, 10);

  const tmpZipPath = path.join(os.tmpdir(), `crosx-test-${Date.now()}.zip`);
  const tmpExtractDir = path.join(os.tmpdir(), `crosx-extract-${Date.now()}`);
  try {
    fs.writeFileSync(tmpZipPath, bundle.zipBuffer);
    fs.mkdirSync(tmpExtractDir, { recursive: true });
    execFileSync('unzip', ['-q', tmpZipPath, '-d', tmpExtractDir]);

    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'backend/server.ts')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'backend/next-shim/server.ts')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'app/api/tracking/engine/route.ts')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'ecosystem.config.cjs')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'nginx-azure-vm.conf')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'deploy-azure-vm.sh')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'DEPLOY_AZURE_VM.md')), true);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, '.env.example')), true);

    // Strictly ensure zero frontend components, tests, or live secrets inside ZIP
    assert.equal(fs.existsSync(path.join(tmpExtractDir, '.env')), false);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, '.env.local')), false);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'components')), false);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'lib/store-context.tsx')), false);
    assert.equal(fs.existsSync(path.join(tmpExtractDir, 'lib/crosx-logic.test.ts')), false);

    const exportedPkg = JSON.parse(
      fs.readFileSync(path.join(tmpExtractDir, 'package.json'), 'utf8')
    ) as { dependencies: Record<string, string> };
    assert.equal(exportedPkg.dependencies.react, undefined);
    assert.equal(exportedPkg.dependencies.next, 'file:./backend/next-shim');
  } finally {
    fs.rmSync(tmpZipPath, { force: true });
    fs.rmSync(tmpExtractDir, { recursive: true, force: true });
  }
});

test('createCrosXBackendServer serves health, pixel postbacks, CSRF defense, and auth gate on standalone HTTP port', async () => {
  const server = createCrosXBackendServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      mountedRoutes: string[];
    };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.mountedRoutes.length, 10);

    // Existing Global Postback / Tracking Engine pixel endpoint works identically
    const pixelRes = await fetch(
      `${baseUrl}/api/tracking/engine?action=pixel&offer_id=OFF-TEST&c=CLK-1&event=install`
    );
    assert.equal(pixelRes.status, 200);
    assert.equal(pixelRes.headers.get('content-type'), 'image/gif');

    // Spoofed X-Forwarded-Host Origin attack is blocked with HTTP 403
    const spoofRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.attacker.test',
        'X-Forwarded-Host': 'evil.attacker.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'login' }),
    });
    assert.equal(spoofRes.status, 403);

    // Probe protection
    const dotEnvRes = await fetch(`${baseUrl}/.env`);
    assert.equal(dotEnvRes.status, 404);

    // Live zero-interruption proxy forwarding test (Next.js route -> separated backend)
    const { maybeProxyToSeparatedBackend } = await import('./backend-proxy');
    const prevBackendUrl = process.env.BACKEND_API_URL;
    const prevSepFlag = process.env.CROSX_SEPARATED_BACKEND;
    const prevProxySecret = process.env.BACKEND_INTERNAL_PROXY_SECRET;
    try {
      process.env.CROSX_SEPARATED_BACKEND = '0';
      process.env.BACKEND_API_URL = baseUrl;
      process.env.BACKEND_INTERNAL_PROXY_SECRET = 'test-proxy-secret-32chars-minimum-ok';

      const nextInbound = new ShimNextRequest(
        'https://admin.as.crosx.in/api/tracking/engine?action=pixel&offer_id=OFF-PROXY&c=CLK-PROXY&event=install',
        {
          method: 'GET',
          headers: {
            'cf-connecting-ip': '203.0.113.55',
          },
        }
      );

      const proxiedRes = await maybeProxyToSeparatedBackend(
        nextInbound as unknown as Parameters<typeof maybeProxyToSeparatedBackend>[0]
      );
      assert.ok(proxiedRes);
      assert.equal(proxiedRes.status, 200);
      assert.equal(proxiedRes.headers.get('content-type'), 'image/gif');

      // Now close the upstream port so it becomes unreachable, and verify zero-interruption local failover
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const failoverRes = await maybeProxyToSeparatedBackend(
        nextInbound as unknown as Parameters<typeof maybeProxyToSeparatedBackend>[0]
      );
      assert.equal(failoverRes, null);

      // Under BACKEND_STRICT_PROXY=1, unreachable upstream returns 502 with safe diagnostics
      process.env.BACKEND_STRICT_PROXY = '1';
      const strictFailRes = await maybeProxyToSeparatedBackend(
        nextInbound as unknown as Parameters<typeof maybeProxyToSeparatedBackend>[0]
      );
      assert.ok(strictFailRes);
      assert.equal(strictFailRes.status, 502);
      const strictJson = (await strictFailRes.json()) as {
        code?: string;
        upstreamOrigin?: string;
      };
      assert.equal(strictJson.code, 'UPSTREAM_UNREACHABLE');
      assert.equal(strictJson.upstreamOrigin, baseUrl);
    } finally {
      delete process.env.BACKEND_STRICT_PROXY;
      if (prevBackendUrl === undefined) delete process.env.BACKEND_API_URL;
      else process.env.BACKEND_API_URL = prevBackendUrl;
      if (prevSepFlag === undefined) delete process.env.CROSX_SEPARATED_BACKEND;
      else process.env.CROSX_SEPARATED_BACKEND = prevSepFlag;
      if (prevProxySecret === undefined) delete process.env.BACKEND_INTERNAL_PROXY_SECRET;
      else process.env.BACKEND_INTERNAL_PROXY_SECRET = prevProxySecret;
    }
  } finally {
    if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});
