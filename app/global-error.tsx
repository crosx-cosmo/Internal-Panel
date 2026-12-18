'use client';

import React from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isChunk =
    error?.name === 'ChunkLoadError' ||
    /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|CSS_CHUNK_LOAD_FAILED/i.test(
      error?.message || ''
    ) ||
    (/Cannot read properties of undefined \(reading 'split'\)/i.test(
      error?.message || ''
    ) &&
      /encodeURIPath|__webpack_require__\.u/i.test(error?.stack || ''));

  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#F6F3EE] text-[#111111] px-4 font-sans antialiased">
        <div className="w-full max-w-md rounded-3xl border border-black/[0.06] bg-white p-7 text-center shadow-xl">
          <h1 className="text-lg font-bold">CrosX Campaign Platform</h1>
          <p className="mt-2 text-sm text-[#52525B]">
            {isChunk
              ? 'A new update was deployed. Click below to reload the latest version.'
              : 'A critical display error occurred. Click below to restore the platform.'}
          </p>
          <button
            type="button"
            onClick={() => {
              if (isChunk && typeof window !== 'undefined') {
                window.location.reload();
                return;
              }
              reset();
            }}
            className="mt-5 inline-flex items-center justify-center rounded-full bg-[#E03609] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
          >
            {isChunk ? 'Reload App' : 'Try Again'}
          </button>
        </div>
      </body>
    </html>
  );
}
