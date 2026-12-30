'use client';

import React, { useEffect, useState } from 'react';
import DashboardLayout from '@/components/shared/DashboardLayout';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { User } from '@/types';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { PageSkeleton } from '@/components/shared/Skeleton';
import { useToast } from '@/components/shared/ToastProvider';
import {
  Globe,
  ShieldAlert,
  Loader2,
  User as UserIcon,
  Mail,
  Hash,
  Calendar,
  Lock,
  Clock,
} from 'lucide-react';
import { format } from 'date-fns';

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Montreal',
  'America/Toronto',
  'America/Vancouver',
  'Europe/London',
  'Europe/Paris',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Australia/Sydney',
  'UTC',
];

function formatDate(value?: string) {
  if (!value) return '—';
  try {
    return format(new Date(value), 'MMMM d, yyyy');
  } catch {
    return '—';
  }
}

export default function PreferencesPage() {
  const { refreshUser, logout } = useAuth();
  const { success, error } = useToast();
  const [profile, setProfile] = useState<User | null>(null);
  const [profileForm, setProfileForm] = useState({
    name: '',
    email: '',
    currentPassword: '',
    newPassword: '',
  });
  const [prefs, setPrefs] = useState({
    timezone: 'America/Montreal',
    wakeUpTime: '07:00',
    sleepTime: '23:00',
    preferredWorkStart: '09:00',
    preferredWorkEnd: '17:00',
    maxTaskHoursPerDay: 4,
    breakDurationMinutes: 15,
  });
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const [profileRes, prefsRes] = await Promise.all([
        api.get('/auth/me'),
        api.get('/preferences'),
      ]);

      if (profileRes.data?.success && profileRes.data?.data?.user) {
        const user = profileRes.data.data.user;
        setProfile(user);
        setProfileForm({
          name: user.name || '',
          email: user.email || '',
          currentPassword: '',
          newPassword: '',
        });
      }

      if (prefsRes.data?.success && prefsRes.data?.data?.preferences) {
        const p = prefsRes.data.data.preferences;
        setPrefs({
          timezone: p.timezone || 'America/Montreal',
          wakeUpTime: p.wakeUpTime || '07:00',
          sleepTime: p.sleepTime || '23:00',
          preferredWorkStart: p.preferredWorkStart || '09:00',
          preferredWorkEnd: p.preferredWorkEnd || '17:00',
          maxTaskHoursPerDay: p.maxTaskHoursPerDay ?? 4,
          breakDurationMinutes: p.breakDurationMinutes ?? 15,
        });
      }
    } catch (err: any) {
      error('Failed to load settings', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const payload: Record<string, string> = {
        name: profileForm.name.trim(),
        email: profileForm.email.trim(),
      };
      // The server asks for the current password before changing the email or password.
      if (profileForm.currentPassword) payload.currentPassword = profileForm.currentPassword;
      if (profileForm.newPassword) payload.newPassword = profileForm.newPassword;
      const res = await api.put('/auth/me', payload);
      if (res.data?.success && res.data?.data?.user) {
        const user = res.data.data.user;
        // A new login for this device, sent after the email or password changes.
        if (res.data.data.token) localStorage.setItem('token', res.data.data.token);
        setProfile(user);
        setProfileForm((prev) => ({
          ...prev,
          name: user.name,
          email: user.email,
          currentPassword: '',
          newPassword: '',
        }));
        await refreshUser();
        success('Profile updated');
      }
    } catch (err: any) {
      error('Could not update profile', err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const res = await api.put('/preferences', prefs);
      if (res.data?.success && res.data?.data?.preferences) {
        const p = res.data.data.preferences;
        setPrefs((prev) => ({
          ...prev,
          timezone: p.timezone || prev.timezone,
          wakeUpTime: p.wakeUpTime || prev.wakeUpTime,
          sleepTime: p.sleepTime || prev.sleepTime,
          preferredWorkStart: p.preferredWorkStart || prev.preferredWorkStart,
          preferredWorkEnd: p.preferredWorkEnd || prev.preferredWorkEnd,
          maxTaskHoursPerDay: p.maxTaskHoursPerDay ?? prev.maxTaskHoursPerDay,
          breakDurationMinutes: p.breakDurationMinutes ?? prev.breakDurationMinutes,
        }));
        success('Schedule preferences saved');
      }
    } catch (err: any) {
      error('Could not save preferences', err.message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      error('Enter your password to confirm deletion');
      return;
    }
    setDeleting(true);
    try {
      await api.delete('/auth/me', { data: { password: deletePassword } });
      success('Account deleted');
      setDeleteOpen(false);
      logout();
    } catch (err: any) {
      error('Could not delete account', err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <DashboardLayout>
        <PageSkeleton />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-3xl">
        <div>
          <h2 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900">
            Settings
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Manage your account, work hours, and timezone.
          </p>
        </div>

        <form
          onSubmit={handleSaveProfile}
          className="bg-white border border-slate-200 rounded-3xl p-6 lg:p-8 shadow-sm space-y-6"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserIcon className="h-4 w-4 text-blue-600" />
            <h3 className="font-sans font-bold text-md text-slate-900">Personal information</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 uppercase tracking-wider">
                <UserIcon className="h-3.5 w-3.5" />
                Full name
              </label>
              <input
                type="text"
                required
                value={profileForm.name}
                onChange={(e) => setProfileForm((prev) => ({ ...prev, name: e.target.value }))}
                className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 uppercase tracking-wider">
                <Mail className="h-3.5 w-3.5" />
                Email address
              </label>
              <input
                type="email"
                required
                value={profileForm.email}
                onChange={(e) => setProfileForm((prev) => ({ ...prev, email: e.target.value }))}
                className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-slate-500" />
              <h4 className="text-sm font-semibold text-slate-900">Change password or email</h4>
              <span className="text-xs text-slate-400">(your current password is needed for either)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                  Current password
                </label>
                <input
                  type="password"
                  value={profileForm.currentPassword}
                  onChange={(e) =>
                    setProfileForm((prev) => ({ ...prev, currentPassword: e.target.value }))
                  }
                  className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                  New password
                </label>
                <input
                  type="password"
                  value={profileForm.newPassword}
                  onChange={(e) =>
                    setProfileForm((prev) => ({ ...prev, newPassword: e.target.value }))
                  }
                  minLength={8}
                  className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
            <div className="rounded-2xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Hash className="h-3.5 w-3.5" />
                Account ID
              </div>
              <p className="mt-1.5 text-sm font-medium text-slate-900 break-all">
                {profile?.id || '—'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Calendar className="h-3.5 w-3.5" />
                Member since
              </div>
              <p className="mt-1.5 text-sm font-medium text-slate-900">
                {formatDate(profile?.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-full shadow-sm flex items-center gap-2 cursor-pointer"
            >
              {savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}
              Save profile
            </button>
          </div>
        </form>

        <form
          onSubmit={handleSavePrefs}
          className="bg-white border border-slate-200 rounded-3xl p-6 lg:p-8 shadow-sm space-y-6"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Clock className="h-4 w-4 text-blue-600" />
            <h3 className="font-sans font-bold text-md text-slate-900">Schedule preferences</h3>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 uppercase tracking-wider">
              <Globe className="h-3.5 w-3.5" />
              Timezone
            </label>
            <select
              value={prefs.timezone}
              onChange={(e) => setPrefs((prev) => ({ ...prev, timezone: e.target.value }))}
              className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm bg-white focus:border-blue-500 focus:outline-none"
            >
              {[prefs.timezone, ...TIMEZONES.filter((tz) => tz !== prefs.timezone)].map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {(
              [
                ['wakeUpTime', 'Wake up'],
                ['sleepTime', 'Sleep'],
                ['preferredWorkStart', 'Work start'],
                ['preferredWorkEnd', 'Work end'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
                {label}
                <input
                  type="time"
                  value={prefs[key]}
                  onChange={(e) => setPrefs((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <label className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
              Max task hours / day
              <input
                type="number"
                min={1}
                max={16}
                value={prefs.maxTaskHoursPerDay}
                onChange={(e) =>
                  setPrefs((prev) => ({
                    ...prev,
                    maxTaskHoursPerDay: Number(e.target.value) || 1,
                  }))
                }
                className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
              Break minutes
              <input
                type="number"
                min={0}
                max={120}
                value={prefs.breakDurationMinutes}
                onChange={(e) =>
                  setPrefs((prev) => ({
                    ...prev,
                    breakDurationMinutes: Number(e.target.value) || 0,
                  }))
                }
                className="mt-1.5 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex items-center justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={savingPrefs}
              className="px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-full shadow-sm flex items-center gap-2 cursor-pointer"
            >
              {savingPrefs && <Loader2 className="h-4 w-4 animate-spin" />}
              Save preferences
            </button>
          </div>
        </form>

        <div className="bg-white border border-red-100 rounded-3xl p-6 lg:p-8 shadow-sm space-y-4">
          <div className="flex items-center gap-2 border-b border-red-50 pb-3">
            <ShieldAlert className="h-4 w-4 text-red-600" />
            <h3 className="font-sans font-bold text-md text-slate-900">Danger zone</h3>
          </div>
          <p className="text-sm text-slate-500 leading-relaxed">
            Delete your account and all tasks, chats, and schedule blocks. This cannot be undone.
          </p>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="px-5 py-2.5 rounded-full border border-red-200 text-red-700 text-sm font-semibold hover:bg-red-50 cursor-pointer"
          >
            Delete account
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete your account?"
        description="Enter your password to permanently delete your account and all associated data."
        consequences={[
          'All tasks and schedule blocks will be removed',
          'Chat history will be deleted',
          'This action cannot be undone',
        ]}
        confirmLabel="Delete account"
        loading={deleting}
        onCancel={() => {
          if (!deleting) {
            setDeleteOpen(false);
            setDeletePassword('');
          }
        }}
        onConfirm={handleDeleteAccount}
      >
        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-700">
          Password
          <input
            type="password"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            placeholder="Your current password"
          />
        </label>
      </ConfirmDialog>
    </DashboardLayout>
  );
}
