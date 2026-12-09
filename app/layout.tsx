import type { Metadata } from 'next';
import {
  Plus_Jakarta_Sans,
  Bricolage_Grotesque,
  JetBrains_Mono,
} from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { CrosXProviders } from '@/lib/store-context';
import { Toaster } from 'sonner';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-geist-sans',
  display: 'swap',
});

const bricolageGrotesque = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-display',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'CrosX Internal Panel',
  description:
    'Enterprise Ad-Tech SaaS operations platform for campaign orchestration, real-time attribution reporting, postback management, template building, and API administration.',
  openGraph: {
    title: 'CrosX Internal Panel',
    description:
      'Enterprise Ad-Tech SaaS operations platform for campaign orchestration, real-time attribution reporting, postback management, template building, and API administration.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CrosX Internal Panel',
    description:
      'Enterprise Ad-Tech SaaS operations platform for campaign orchestration, real-time attribution reporting, postback management, template building, and API administration.',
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
      className={`${plusJakartaSans.variable} ${bricolageGrotesque.variable} ${jetbrainsMono.variable}`}
    >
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
