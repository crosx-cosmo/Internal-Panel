import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { CrosXProviders } from '@/lib/store-context';
import { Toaster } from 'sonner';

export const metadata: Metadata = {
  title: 'CrosX Internal Panel',
  description:
    'Enterprise Ad-Tech SaaS operations platform for campaign orchestration, real-time attribution reporting, postback management, template building, and API administration.',
  referrer: 'no-referrer',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    noarchive: true,
    nosnippet: true,
    noimageindex: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
      'max-video-preview': 0,
      'max-image-preview': 'none',
      'max-snippet': 0,
    },
  },
  openGraph: {
    title: 'CrosX Internal Panel',
    description:
      'Enterprise Ad-Tech SaaS operations platform for campaign orchestration, real-time attribution reporting, postback management, template building, and API administration.',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&family=JetBrains+Mono:wght@400..700&family=Plus+Jakarta+Sans:wght@400..800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F5F1EC] text-[#111111] dark:bg-[#0D0908] dark:text-neutral-100 font-sans antialiased selection:bg-[#FF3B00] selection:text-white transition-colors duration-200"
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          disableTransitionOnChange={false}
        >
          <CrosXProviders>
            {children}
            <Toaster
              position="bottom-right"
              richColors
              closeButton
              toastOptions={{
                className:
                  'font-sans rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-[#171210] text-[#111111] dark:text-neutral-100 shadow-xl',
              }}
            />
          </CrosXProviders>
        </ThemeProvider>
      </body>
    </html>
  );
}
