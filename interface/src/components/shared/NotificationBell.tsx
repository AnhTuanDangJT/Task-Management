'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Bell, X } from 'lucide-react';
import api from '@/lib/api';

export interface Announcement {
  _id: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

const day = (value: string) =>
  new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The bell and its panel of announcements. A red dot means something is unread. */
export default function NotificationBell({ className = '' }: { className?: string }) {
  const [items, setItems] = useState<Announcement[]>([]);
  const [open, setOpen] = useState(false);
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/announcements');
      setItems(res.data.data.items);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // Check again every minute, so a new post shows without reloading the page.
  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    // The admin page sends this after publishing or deleting.
    window.addEventListener('announcements-changed', load);
    return () => {
      clearInterval(id);
      window.removeEventListener('announcements-changed', load);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const view = async (item: Announcement) => {
    setOpenedId(item._id);
    if (item.read) return;
    setItems((prev) => prev.map((a) => (a._id === item._id ? { ...a, read: true } : a)));
    try {
      await api.post(`/announcements/${item._id}/read`);
    } catch {
      // The dot comes back on the next check.
    }
  };

  const unread = items.filter((a) => !a.read).length;
  const opened = items.find((a) => a._id === openedId);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setOpenedId(null);
          load();
        }}
        className={`relative rounded-lg p-2 transition-all cursor-pointer ${className}`}
        title="Notifications"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500" />}
      </button>

      {open &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex justify-end">
            <button type="button" aria-label="Close notifications" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/40" />
            <div role="dialog" aria-modal="true" aria-label="Notifications" className="relative flex h-full w-full max-w-md flex-col bg-white text-slate-900 shadow-xl">
              <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-5">
                {opened ? (
                  <button type="button" onClick={() => setOpenedId(null)} className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-600 hover:text-blue-600">
                    <ArrowLeft className="h-4 w-4" />
                    All notifications
                  </button>
                ) : (
                  <h2 className="text-lg font-bold">Notifications</h2>
                )}
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="cursor-pointer rounded-lg p-2 text-slate-500 hover:text-slate-900">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto">
                {opened ? (
                  <article className="p-5">
                    <h3 className="break-words text-xl font-bold">{opened.title}</h3>
                    <p className="mt-1 text-xs text-slate-400">{day(opened.createdAt)}</p>
                    <p className="mt-4 whitespace-pre-wrap break-words leading-relaxed text-slate-600">{opened.body}</p>
                  </article>
                ) : items.length === 0 ? (
                  <p className="px-5 py-12 text-center text-sm text-slate-500">
                    {failed ? 'Could not load notifications. Try again later.' : 'Nothing new yet.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200">
                    {items.map((a) => (
                      <li key={a._id}>
                        <button type="button" onClick={() => view(a)} className="flex w-full cursor-pointer items-start gap-3 p-5 text-left hover:bg-slate-50">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.read ? 'bg-transparent' : 'bg-red-500'}`} />
                          <span className="min-w-0">
                            <span className={`block break-words text-sm ${a.read ? 'font-medium text-slate-600' : 'font-bold text-slate-900'}`}>{a.title}</span>
                            <span className="mt-1 block text-xs text-slate-400">{day(a.createdAt)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
