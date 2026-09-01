import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms',
};

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-2xl mx-auto px-4 py-12 space-y-6">
        <Link href="/" className="text-xs font-semibold text-blue-600 hover:underline">
          ← Schedule Responsibility
        </Link>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Terms of Use</h1>
        <p className="text-sm text-slate-500">Last updated: July 17, 2026</p>
        <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
          <p>
            By using Schedule Responsibility you agree to use the service for personal
            planning, keep your login credentials secure, and provide accurate task details.
          </p>
          <p>
            The assistant may misread natural language. Always review created tasks and
            schedule blocks. You are responsible for meeting your own deadlines.
          </p>
          <p>
            The service is provided as-is without warranties of uninterrupted availability.
            We may update features over time; material account changes (like deletion) remain
            under your control in Settings.
          </p>
          <p>
            If you do not agree with these terms, do not create an account or continue using
            the product.
          </p>
        </div>
      </div>
    </div>
  );
}
