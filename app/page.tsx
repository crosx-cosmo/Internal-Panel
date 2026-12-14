import type { Metadata } from 'next';
import { CrosmoLandingPage } from '@/components/landing/crosmo-landing-page';

export const metadata: Metadata = {
  title: "Crosmo × CrosX — India's Trusted Affiliate & Digital Marketing Partner Platform",
  description:
    'Crosmo and CrosX unite high-intent affiliate marketing, performance media buying, real-time tracking, and dependable partner payouts across India.',
};

export default function HomePage() {
  return <CrosmoLandingPage />;
}
