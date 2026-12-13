import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F1EC] px-4 text-center dark:bg-[#0D0908]">
      <div className="rounded-3xl border border-black/[0.06] bg-white p-8 shadow-sm max-w-md w-full dark:border-white/[0.08] dark:bg-[#171210]">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/crosx-logo-transparent.png"
            alt="CrosX Campaign Platform"
            className="h-12 w-12 object-contain dark:hidden"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/crosx-logo-light.png"
            alt="CrosX Campaign Platform"
            className="hidden h-12 w-12 object-contain dark:block"
          />
        </div>
        <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#D92D10] dark:text-[#FB7A24]">
          404 · Route Not Found
        </div>
        <h1 className="mt-2 text-xl font-bold tracking-tight text-[#111111] dark:text-white">
          CrosX Campaign Platform
        </h1>
        <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          The requested attribution or campaign route could not be located. Return to the main workspace.
        </p>
        <div className="mt-5">
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-full bg-gradient-to-r from-[#B9160A] via-[#DF2D0C] to-[#F35B1C] px-5 text-xs font-semibold text-white transition-opacity hover:opacity-95"
          >
            Return to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
