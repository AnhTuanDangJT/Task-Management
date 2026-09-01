import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy',
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-2xl mx-auto px-4 py-12 space-y-6">
        <Link href="/" className="text-xs font-semibold text-blue-600 hover:underline">
          ← Schedule Responsibility
        </Link>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Privacy Policy</h1>
        <p className="text-sm text-slate-500">Last updated: July 17, 2026</p>
        <div className="prose prose-slate prose-sm max-w-none space-y-4 text-slate-700">
          <p>
            Schedule Responsibility stores the account details and scheduling data you provide
            so we can create tasks and calendar blocks for you.
          </p>
          <h2 className="text-lg font-semibold text-slate-900">What we collect</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Account name, email, and password hash</li>
            <li>Tasks, chat messages, schedule blocks, and preferences you create</li>
            <li>Basic technical logs needed to keep the service reliable</li>
          </ul>
          <h2 className="text-lg font-semibold text-slate-900">How we use data</h2>
          <p>
            We use your data only to operate the product: authentication, task scheduling,
            and improving parse quality from failed messages you send in chat.
          </p>
          <h2 className="text-lg font-semibold text-slate-900">Your controls</h2>
          <p>
            You can update profile details, change your password, or delete your account
            from Settings. Deleting your account removes your tasks, chats, and schedule data.
          </p>
          <h2 className="text-lg font-semibold text-slate-900">Contact</h2>
          <p>
            Questions about privacy can be sent to the address associated with your deployment
            or project maintainer.
          </p>
        </div>
      </div>
    </div>
  );
}
