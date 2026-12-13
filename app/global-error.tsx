'use client';

import React from 'react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#F6F3EE] text-[#111111] px-4 font-sans antialiased">
        <div className="w-full max-w-md rounded-3xl border border-black/[0.06] bg-white p-7 text-center shadow-xl">
          <h1 className="text-lg font-bold">CrosX Campaign Platform</h1>
          <p className="mt-2 text-sm text-[#52525B]">
            A critical display error occurred. Click below to restore the platform.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-5 inline-flex items-center justify-center rounded-full bg-[#E03609] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
          >
            Try Again
          </button>
        </div>
      </body>
    </html>
  );
}
