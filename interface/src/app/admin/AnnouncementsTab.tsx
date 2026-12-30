'use client';

import React, { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import { useToast } from '@/components/shared/ToastProvider';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import type { Announcement } from '@/components/shared/NotificationBell';

const field = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-blue-600';

export default function AnnouncementsTab() {
  const { success, error } = useToast();
  const [items, setItems] = useState<Announcement[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Announcement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/announcements');
      setItems(res.data.data.items);
    } catch (err: any) {
      error(err.message || 'Could not load the announcements');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/announcements', { title, body });
      setTitle('');
      setBody('');
      success('Announcement published');
      await load();
      window.dispatchEvent(new Event('announcements-changed'));
    } catch (err: any) {
      error(err.message || 'Could not publish');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await api.delete(`/announcements/${pendingDelete._id}`);
      setPendingDelete(null);
      await load();
      window.dispatchEvent(new Event('announcements-changed'));
    } catch (err: any) {
      error(err.message || 'Could not delete');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <form onSubmit={publish} className="space-y-4 border-b border-slate-200 p-5">
        <label className="block text-sm font-semibold text-slate-700">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Dark mode is here" className={field} />
        </label>
        <label className="block text-sm font-semibold text-slate-700">
          What is new
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={5} className={`${field} resize-y`} />
        </label>
        <button
          type="submit"
          disabled={busy || !title.trim() || !body.trim()}
          className="cursor-pointer rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:cursor-default disabled:opacity-40"
        >
          Publish to everyone
        </button>
      </form>

      {items.length === 0 ? (
        <p className="px-6 py-12 text-center text-sm text-slate-500">You have not announced anything yet.</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {items.map((a) => (
            <li key={a._id} className="flex items-start justify-between gap-4 p-5">
              <div className="min-w-0">
                <p className="break-words font-semibold text-slate-900">{a.title}</p>
                <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-sm text-slate-500">{a.body}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {new Date(a.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              </div>
              <button type="button" onClick={() => setPendingDelete(a)} className="shrink-0 cursor-pointer text-sm font-semibold text-slate-500 hover:text-red-600">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this announcement?"
        description={pendingDelete ? `"${pendingDelete.title}" will disappear from everyone's notifications.` : ''}
        consequences={['This cannot be undone']}
        confirmLabel="Delete"
        loading={busy}
        onCancel={() => {
          if (!busy) setPendingDelete(null);
        }}
        onConfirm={remove}
      />
    </section>
  );
}
