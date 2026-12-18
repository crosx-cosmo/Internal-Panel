'use client';

import React, { useEffect } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

const ERROR_BOUNDARY_RELOAD_KEY = 'crosx_error_chunk_reload_at';

function isChunkError(error: Error | null | undefined): boolean {
  if (!error) return false;
  const msg = error.message || '';
  const stack = error.stack || '';
  return (
    error.name === 'ChunkLoadError' ||
    /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|CSS_CHUNK_LOAD_FAILED/i.test(
      msg
    ) ||
    (/Cannot read properties of undefined \(reading 'split'\)/i.test(msg) &&
      /encodeURIPath|__webpack_require__\.u/i.test(stack))
  );
}

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const chunkMismatch = isChunkError(error);

  useEffect(() => {
    if (!chunkMismatch || typeof window === 'undefined') return;
    try {
      const lastReload = Number(
        window.sessionStorage.getItem(ERROR_BOUNDARY_RELOAD_KEY) || '0'
      );
      const now = Date.now();
      if (!Number.isFinite(lastReload) || now - lastReload > 15_000) {
        window.sessionStorage.setItem(ERROR_BOUNDARY_RELOAD_KEY, String(now));
        window.location.reload();
      }
    } catch {
      // Ignore storage errors
    }
  }, [chunkMismatch]);

  const handleRecover = () => {
    if (chunkMismatch && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    reset();
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F6F3EE] dark:bg-[#0D0A09] px-4">
      <div className="w-full max-w-md rounded-3xl border border-black/[0.06] dark:border-white/10 bg-white dark:bg-[#171210] p-7 text-center shadow-xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF1E8] text-[#E03609] dark:bg-[#E03609]/20 dark:text-[#FB7A24]">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-[#111111] dark:text-white">
          {chunkMismatch ? 'Refreshing Latest App Version' : 'Something went wrong'}
        </h2>
        <p className="mt-1.5 text-sm text-[#52525B] dark:text-neutral-400">
          {chunkMismatch
            ? 'A newer version of CrosX was just deployed. Reload to load the latest view.'
            : error?.message || 'An unexpected rendering issue occurred.'}
        </p>
        <button
          type="button"
          onClick={handleRecover}
          className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] via-[#E03609] to-[#F5651C] px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:opacity-95 transition-opacity cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{chunkMismatch ? 'Reload App' : 'Reload View'}</span>
        </button>
      </div>
    </div>
  );
}
