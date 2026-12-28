'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { useToast } from '@/components/shared/ToastProvider';
import { ArrowLeft, KeyRound } from 'lucide-react';

export default function ForgotPasswordPage() {
  const { success, error } = useToast();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setDevResetUrl(null);
    try {
      const res = await api.post('/auth/forgot-password', { email });
      success('Check your email', res.data?.message || 'If that account exists, a reset link is ready.');
      if (res.data?.data?.resetUrl) {
        setDevResetUrl(res.data.data.resetUrl);
      }
    } catch (err: any) {
      error('Request failed', err.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
        <Link href="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to login
        </Link>
        <div className="h-11 w-11 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
          <KeyRound className="h-5 w-5 text-blue-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Forgot password</h1>
          <p className="mt-1 text-sm text-slate-500">
            Enter your account email and we&apos;ll prepare a reset link.
          </p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-700">
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              placeholder="you@example.com"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold py-3 disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
        {devResetUrl && (
          <div className="rounded-2xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
            <p className="font-semibold">Local development reset link</p>
            <p>Email delivery is not configured yet. Use this link to reset:</p>
            <a href={devResetUrl} className="break-all text-blue-700 underline font-medium">
              {devResetUrl}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
