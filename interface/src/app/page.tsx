'use client';

import Link from 'next/link';
import { MotionConfig, motion } from 'framer-motion';
import { useAuth } from '@/lib/auth';
import Logo from '@/components/shared/Logo';
import CompanionRobot from '@/components/landing/CompanionRobot';
import ThemeToggle from '@/components/shared/ThemeToggle';
import Sections from '@/components/landing/Sections';
import GlowingGrid from '@/components/landing/GlowingGrid';

const reveal = {
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.25 },
  transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] as const },
};

const primaryButton =
  'rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.98]';

export default function LandingPage() {
  const { user } = useAuth();
  const action = user ? { href: '/chat', label: 'Open chat' } : { href: '/register', label: 'Get started' };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 selection:bg-blue-100">
        {/* Dots that light up around the mouse. */}
        <div className="pointer-events-none fixed inset-0" aria-hidden="true">
          <GlowingGrid />
        </div>

        <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 shadow-sm backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
            <Link href="/" className="flex items-center gap-2.5">
              <Logo className="h-9 w-9" />
              <span className="whitespace-nowrap text-base font-bold tracking-tight">Schedule Responsibility</span>
            </Link>
            <nav className="flex items-center gap-3 sm:gap-5">
              <ThemeToggle className="text-slate-600 hover:bg-slate-100 hover:text-slate-900" />
              <a href="#how-it-works" className="hidden text-sm font-medium text-slate-600 hover:text-slate-900 md:block">
                How it works
              </a>
              {!user && (
                <Link href="/login" className="hidden text-sm font-medium text-slate-600 hover:text-slate-900 sm:block">
                  Log in
                </Link>
              )}
              <Link href={action.href} className={`${primaryButton} hidden whitespace-nowrap sm:block`}>
                {action.label}
              </Link>
            </nav>
          </div>
        </header>

        <main className="relative">
          <section className="mx-auto grid max-w-6xl items-center gap-6 px-5 pb-20 pt-4 lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[1.15fr_0.85fr] lg:gap-10 lg:pt-0">
            <div className="order-2 flex flex-col items-center text-center lg:order-1 lg:items-start lg:text-left">
              <h1 className="text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl xl:text-6xl">
                Your schedule,
                <span className="block text-blue-600">our responsibility.</span>
              </h1>
              <p className="mb-8 mt-5 max-w-md text-lg leading-relaxed text-slate-600">
                Tell it your plans the way you would say them. They go on your schedule.
              </p>
              <div className="flex flex-wrap justify-center gap-3 lg:justify-start">
                <Link href={action.href} className={`${primaryButton} px-7 py-3.5 text-base`}>
                  {action.label}
                </Link>
                <a
                  href="#sample-week"
                  className="rounded-full bg-white px-7 py-3.5 text-base font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:text-blue-600 hover:ring-blue-600 active:scale-[0.98]"
                >
                  See how it works
                </a>
              </div>
            </div>

            {/* The robot follows the mouse. */}
            <div className="relative order-1 mx-auto aspect-square w-48 sm:w-64 lg:order-2 lg:w-full lg:max-w-md">
              <div className="absolute inset-[6%] rounded-full bg-blue-100/70" aria-hidden="true" />
              <div className="relative h-full w-full" aria-hidden="true">
                <CompanionRobot />
              </div>
            </div>
          </section>

          <Sections />

          <section className="mx-auto max-w-2xl px-5 py-24 text-center">
            <motion.div {...reveal}>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Hand over your first plan</h2>
              <p className="mt-4 text-slate-600">
                Free to use. English only for now. Weekly plans are booked 4 weeks at a time.
              </p>
              <Link href={action.href} className={`${primaryButton} mt-8 inline-block`}>
                {action.label}
              </Link>
            </motion.div>
          </section>
        </main>

        <footer className="relative border-t border-slate-200">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-slate-600 sm:flex-row">
            <p>© 2026 Schedule Responsibility</p>
            <div className="flex gap-5">
              <Link href="/privacy" className="hover:text-slate-900">Privacy</Link>
              <Link href="/terms" className="hover:text-slate-900">Terms</Link>
              <Link href="/login" className="hover:text-slate-900">Log in</Link>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
