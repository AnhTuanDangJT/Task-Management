'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useToast } from '@/components/shared/ToastProvider';
import { CheckCircle2, Clock, Globe2, ListChecks, ArrowRight } from 'lucide-react';

const TIMEZONES = [
  'America/Montreal',
  'America/Toronto',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Vancouver',
  'Europe/London',
  'Europe/Paris',
  'Asia/Tokyo',
  'UTC',
];

type Step = 'welcome' | 'timezone' | 'hours' | 'done';

export default function OnboardingWizard({ onComplete }: { onComplete?: () => void }) {
  const router = useRouter();
  const { success, error } = useToast();
  const [step, setStep] = useState<Step>('welcome');
  const [saving, setSaving] = useState(false);
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Montreal'
  );
  const [wakeUpTime, setWakeUpTime] = useState('07:00');
  const [sleepTime, setSleepTime] = useState('23:00');
  const [preferredWorkStart, setPreferredWorkStart] = useState('09:00');
  const [preferredWorkEnd, setPreferredWorkEnd] = useState('17:00');

  useEffect(() => {
    if (!TIMEZONES.includes(timezone)) {
      setTimezone('UTC');
    }
  }, [timezone]);

  const finish = async () => {
    try {
      setSaving(true);
      await api.put('/preferences', {
        timezone,
        wakeUpTime,
        sleepTime,
        preferredWorkStart,
        preferredWorkEnd,
      });
      await api.put('/auth/me', { onboardingCompleted: true });
      success('You are set up', 'Create a task manually or ask Chat to plan your day.');
      onComplete?.();
      router.push('/dashboard');
    } catch (err: any) {
      error('Could not save setup', err.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl shadow-sm p-6 sm:p-8 space-y-6">
        {step === 'welcome' && (
          <>
            <div className="h-12 w-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
              <ListChecks className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Welcome to Schedule Responsibility
              </h1>
              <p className="mt-2 text-sm text-slate-500 leading-relaxed">
                Three quick steps so scheduling matches your day — then you can add tasks
                manually or in Chat.
              </p>
            </div>
            <ul className="space-y-2 text-sm text-slate-600">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-blue-600" /> Set your timezone
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-blue-600" /> Confirm work hours
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-blue-600" /> Create your first task
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setStep('timezone')}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold py-3 cursor-pointer"
            >
              Get started <ArrowRight className="h-4 w-4" />
            </button>
          </>
        )}

        {step === 'timezone' && (
          <>
            <div className="h-12 w-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
              <Globe2 className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">Your timezone</h2>
              <p className="mt-1 text-sm text-slate-500">
                Deadlines and schedule blocks use this timezone.
              </p>
            </div>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm bg-white focus:border-blue-500 focus:outline-none"
            >
              {[timezone, ...TIMEZONES.filter((tz) => tz !== timezone)].map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep('welcome')}
                className="flex-1 rounded-full border border-slate-200 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep('hours')}
                className="flex-1 rounded-full bg-blue-600 hover:bg-blue-700 text-white py-3 text-sm font-semibold cursor-pointer"
              >
                Continue
              </button>
            </div>
          </>
        )}

        {step === 'hours' && (
          <>
            <div className="h-12 w-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
              <Clock className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">When do you work?</h2>
              <p className="mt-1 text-sm text-slate-500">
                We only place schedule blocks inside these hours.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Wake up
                <input
                  type="time"
                  value={wakeUpTime}
                  onChange={(e) => setWakeUpTime(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Sleep
                <input
                  type="time"
                  value={sleepTime}
                  onChange={(e) => setSleepTime(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Work start
                <input
                  type="time"
                  value={preferredWorkStart}
                  onChange={(e) => setPreferredWorkStart(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Work end
                <input
                  type="time"
                  value={preferredWorkEnd}
                  onChange={(e) => setPreferredWorkEnd(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                />
              </label>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep('timezone')}
                className="flex-1 rounded-full border border-slate-200 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep('done')}
                className="flex-1 rounded-full bg-blue-600 hover:bg-blue-700 text-white py-3 text-sm font-semibold cursor-pointer"
              >
                Continue
              </button>
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <div className="h-12 w-12 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">You&apos;re ready</h2>
              <p className="mt-1 text-sm text-slate-500 leading-relaxed">
                Next, add a task manually or describe one in Chat. We&apos;ll place it around
                your availability.
              </p>
            </div>
            <div className="grid gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await finish();
                  router.push('/tasks?new=1');
                }}
                className="w-full rounded-full bg-blue-600 hover:bg-blue-700 text-white py-3 text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Create my first task'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={finish}
                className="w-full rounded-full border border-slate-200 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                Go to dashboard
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
