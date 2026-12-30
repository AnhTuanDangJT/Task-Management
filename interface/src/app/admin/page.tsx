'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Download, Loader2, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import api from '@/lib/api';
import { useToast } from '@/components/shared/ToastProvider';
import DashboardLayout from '@/components/shared/DashboardLayout';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import WrongAnswerButton from '@/components/chat/WrongAnswerButton';
import AnnouncementsTab from './AnnouncementsTab';
import ActivityTab from './ActivityTab';

interface UserData {
  _id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  onboardingCompleted: boolean;
  createdAt: string;
}

interface AdminStats {
  totalUsers: number;
  totalTasks: number;
  totalBlocks: number;
}

interface MessageLog {
  _id: string;
  text: string;
  reply: string;
  intent: string;
  confidence: number;
  tags: unknown;
  pending: boolean;
  correction?: { intent: string | null; note: string };
  createdAt: string;
}

type Show = 'wrong' | 'unsure' | 'all';

const FILTERS: { id: Show; label: string; empty: string }[] = [
  { id: 'wrong', label: 'Marked wrong', empty: 'Nothing is marked wrong. Press "That\'s wrong" under a reply in the chat and it shows up here.' },
  { id: 'unsure', label: 'Model unsure', empty: 'No messages where the model was unsure.' },
  { id: 'all', label: 'All messages', empty: 'No messages saved yet. Send one in the chat.' },
];

const MEANINGS: Record<string, string> = {
  create: 'Add something',
  change: 'Change something',
  delete: 'Cancel or delete',
  complete: 'Mark as done',
  view: 'See my plans',
  free_time: 'Find free time',
  confirm: 'Yes',
  reject: 'No',
  help: 'Ask for help',
  chat: 'Greeting or thanks',
  unknown: 'Something else',
};
const meaning = (intent: string) => MEANINGS[intent] || intent;

const PAGE = 20;

const day = (value: string) =>
  new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const pill = (on: boolean) =>
  `rounded-full px-4 py-2 text-sm font-semibold transition active:scale-[0.98] cursor-pointer ${
    on ? 'bg-blue-600 text-white' : 'text-slate-600 ring-1 ring-slate-200 hover:text-blue-600'
  }`;
const quietButton =
  'inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:text-blue-600 active:scale-[0.98] disabled:opacity-40 cursor-pointer disabled:cursor-default';
const panel = 'rounded-2xl border border-slate-200 bg-white';

export default function AdminPage() {
  const { user } = useAuth();
  const { success, error } = useToast();
  const isAdmin = user?.role === 'admin';

  const [view, setView] = useState<'messages' | 'users' | 'news' | 'activity'>('messages');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<UserData[]>([]);
  const [messages, setMessages] = useState<MessageLog[]>([]);
  const [counts, setCounts] = useState<Record<Show, number>>({ wrong: 0, unsure: 0, all: 0 });
  const [show, setShow] = useState<Show>('wrong');
  const [visible, setVisible] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<UserData | null>(null);

  const loadMessages = useCallback(async () => {
    try {
      const res = await api.get('/admin/nlu-logs', { params: { show } });
      setMessages(res.data.data.items);
      setCounts(res.data.data.counts);
    } catch (err: any) {
      error(err.message || 'Could not load the messages');
    } finally {
      setLoading(false);
    }
  }, [show]);

  const loadAccounts = useCallback(async () => {
    try {
      const [statsRes, usersRes] = await Promise.all([api.get('/admin/stats'), api.get('/admin/users')]);
      setStats(statsRes.data.data.stats);
      setUsers(usersRes.data.data.users);
    } catch (err: any) {
      error(err.message || 'Could not load the accounts');
    }
  }, []);

  useEffect(() => {
    if (isAdmin) loadMessages();
  }, [isAdmin, loadMessages]);

  useEffect(() => {
    if (isAdmin) loadAccounts();
  }, [isAdmin, loadAccounts]);

  if (!user || !isAdmin) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center">
          <ShieldAlert className="mb-4 h-8 w-8 text-slate-400" />
          <h2 className="text-xl font-bold text-slate-900">Admins only</h2>
          <p className="mt-2 max-w-sm text-sm text-slate-500">Log in with an admin account to open this page.</p>
        </div>
      </DashboardLayout>
    );
  }

  // The same fields as scripts/export-messages.js, for whatever the filter shows.
  const download = () => {
    const lines = [...messages].reverse().map((m) =>
      JSON.stringify({
        text: m.text,
        pending: m.pending,
        intent: m.intent,
        confidence: Number(m.confidence.toFixed(3)),
        tags: m.tags,
        wrong: m.correction?.intent ? { meant: m.correction.intent, note: m.correction.note } : null,
        at: m.createdAt,
      })
    );
    const url = URL.createObjectURL(new Blob([lines.map((l) => `${l}\n`).join('')], { type: 'application/jsonl' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `messages-${show}.jsonl`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const toggleRole = async (target: UserData) => {
    const role = target.role === 'admin' ? 'user' : 'admin';
    setBusyId(target._id);
    try {
      await api.put(`/admin/users/${target._id}/role`, { role });
      success(`${target.name} is now ${role === 'admin' ? 'an admin' : 'a regular user'}`);
      await loadAccounts();
    } catch (err: any) {
      error(err.message || 'Could not change the role');
    } finally {
      setBusyId(null);
    }
  };

  const deleteUser = async () => {
    if (!pendingDelete) return;
    setBusyId(pendingDelete._id);
    try {
      await api.delete(`/admin/users/${pendingDelete._id}`);
      success(`Deleted ${pendingDelete.name}`);
      setPendingDelete(null);
      await loadAccounts();
    } catch (err: any) {
      error(err.message || 'Could not delete the account');
    } finally {
      setBusyId(null);
    }
  };

  const found = users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(search.toLowerCase()));
  const filter = FILTERS.find((f) => f.id === show)!;

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-5xl space-y-6 pb-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">Admin</h1>
            {stats && (
              <p className="mt-1 text-sm text-slate-500">
                Accounts: {stats.totalUsers} · Tasks: {stats.totalTasks} · Schedule blocks: {stats.totalBlocks}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              loadMessages();
              loadAccounts();
            }}
            className={quietButton}
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </header>

        <nav className="flex flex-wrap gap-2" aria-label="Admin sections">
          <button type="button" onClick={() => setView('messages')} aria-pressed={view === 'messages'} className={pill(view === 'messages')}>
            Messages
          </button>
          <button type="button" onClick={() => setView('users')} aria-pressed={view === 'users'} className={pill(view === 'users')}>
            Users
          </button>
          <button type="button" onClick={() => setView('news')} aria-pressed={view === 'news'} className={pill(view === 'news')}>
            Announcements
          </button>
          <button type="button" onClick={() => setView('activity')} aria-pressed={view === 'activity'} className={pill(view === 'activity')}>
            Activity
          </button>
        </nav>

        {view === 'activity' ? (
          <ActivityTab />
        ) : view === 'news' ? (
          <AnnouncementsTab />
        ) : view === 'messages' ? (
          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setShow(f.id);
                      setMessages([]);
                      setLoading(true);
                      setVisible(PAGE);
                    }}
                    aria-pressed={show === f.id}
                    className={`cursor-pointer text-sm font-semibold ${show === f.id ? 'text-blue-600' : 'text-slate-500 hover:text-slate-900'}`}
                  >
                    {f.label} <span className="tabular-nums">({counts[f.id]})</span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={download} disabled={messages.length === 0} className={quietButton}>
                <Download className="h-4 w-4" />
                Download
              </button>
            </div>

            {loading ? (
              <Loader2 className="mx-auto my-12 h-6 w-6 animate-spin text-blue-600" />
            ) : messages.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-slate-500">{filter.empty}</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {messages.slice(0, visible).map((m) => (
                  <li key={m._id} className="grid gap-3 p-5 md:grid-cols-[1fr_16rem]">
                    <div className="min-w-0 space-y-1.5">
                      <p className="break-words text-base font-semibold text-slate-900">{m.text}</p>
                      <p className="line-clamp-2 break-words text-sm text-slate-500" title={m.reply}>Reply: {m.reply}</p>
                      <p className="text-xs text-slate-400">{day(m.createdAt)}</p>
                    </div>
                    <div className="space-y-1.5 text-sm">
                      <p className="text-slate-600">
                        Understood as <span className="font-semibold text-slate-900">{meaning(m.intent)}</span>{' '}
                        <span className="tabular-nums text-slate-400">{Math.round(m.confidence * 100)}%</span>
                      </p>
                      {m.correction?.intent ? (
                        <>
                          <p className="text-slate-600">
                            You meant <span className="font-semibold text-blue-600">{meaning(m.correction.intent)}</span>
                          </p>
                          {m.correction.note && <p className="break-words text-slate-500">{m.correction.note}</p>}
                        </>
                      ) : (
                        <WrongAnswerButton logId={m._id} onSaved={loadMessages} />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {messages.length > visible && (
              <div className="border-t border-slate-200 p-4 text-center">
                <button type="button" onClick={() => setVisible((v) => v + PAGE)} className={quietButton}>
                  Show more
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className={panel}>
            <div className="border-b border-slate-200 p-4">
              <label className="relative block max-w-xs">
                <span className="sr-only">Search by name or email</span>
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or email"
                  className="w-full rounded-full border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none focus:border-blue-600"
                />
              </label>
            </div>

            {found.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-slate-500">No accounts match.</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {found.map((item) => {
                  const isSelf = String(item._id) === String(user.id);
                  return (
                    <li key={item._id} className="flex flex-wrap items-center justify-between gap-3 p-5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {item.name}
                          {item.role === 'admin' && <span className="ml-2 text-xs text-blue-600">Admin</span>}
                          {isSelf && <span className="ml-2 text-xs text-slate-400">You</span>}
                        </p>
                        <p className="break-all text-sm text-slate-500">{item.email}</p>
                        <p className="text-xs text-slate-400">
                          Joined {day(item.createdAt)}
                          {!item.onboardingCompleted && ', setup not finished'}
                        </p>
                      </div>
                      {!isSelf && (
                        <div className="flex gap-2">
                          <button type="button" onClick={() => toggleRole(item)} disabled={busyId === item._id} className={quietButton}>
                            {item.role === 'admin' ? 'Remove admin' : 'Make admin'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(item)}
                            disabled={busyId === item._id}
                            className={`${quietButton} hover:!text-red-600`}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this account?"
        description={pendingDelete ? `Permanently delete ${pendingDelete.name} (${pendingDelete.email}) and all of their data.` : ''}
        consequences={['Tasks, schedule blocks, chats and preferences will be removed', 'This cannot be undone']}
        confirmLabel="Delete account"
        loading={!!pendingDelete && busyId === pendingDelete._id}
        onCancel={() => {
          if (!busyId) setPendingDelete(null);
        }}
        onConfirm={deleteUser}
      />
    </DashboardLayout>
  );
}
