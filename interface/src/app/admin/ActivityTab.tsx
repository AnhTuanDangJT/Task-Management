'use client';

import React, { useEffect, useState } from 'react';
import api from '@/lib/api';
import { useToast } from '@/components/shared/ToastProvider';

interface Action {
  _id: string;
  actorEmail: string;
  action: string;
  detail: string;
  ip: string;
  createdAt: string;
}

export default function ActivityTab() {
  const { error } = useToast();
  const [items, setItems] = useState<Action[] | null>(null);

  useEffect(() => {
    api
      .get('/admin/actions')
      .then((res) => setItems(res.data.data.items))
      .catch((err) => {
        setItems([]);
        error(err.message || 'Could not load the activity');
      });
  }, []);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      {!items ? (
        <p className="px-6 py-12 text-center text-sm text-slate-500">Loading...</p>
      ) : items.length === 0 ? (
        <p className="px-6 py-12 text-center text-sm text-slate-500">Nothing recorded yet.</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {items.map((item) => (
            <li key={item._id} className="p-5">
              <p className="break-words font-semibold text-slate-900">{item.action}</p>
              {item.detail && <p className="break-words text-sm text-slate-600">{item.detail}</p>}
              <p className="mt-1 break-all text-xs text-slate-400">
                {new Date(item.createdAt).toLocaleString('en-GB')} · {item.actorEmail} · from {item.ip}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
