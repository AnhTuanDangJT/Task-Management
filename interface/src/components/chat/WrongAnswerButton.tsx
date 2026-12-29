'use client';

import React, { useState } from 'react';
import api from '@/lib/api';

const MEANINGS = [
  ['create', 'Add something'],
  ['change', 'Change something'],
  ['delete', 'Cancel or delete'],
  ['complete', 'Mark as done'],
  ['view', 'See my plans'],
  ['free_time', 'Find free time'],
  ['confirm', 'Yes'],
  ['reject', 'No'],
  ['help', 'Ask for help'],
  ['chat', 'Greeting or thanks'],
  ['unknown', 'Something else'],
];

/** Admin only: records that the assistant misunderstood, and what was meant. */
export default function WrongAnswerButton({ logId, onSaved }: { logId: string; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const save = async () => {
    setState('saving');
    try {
      await api.post(`/admin/nlu-logs/${logId}/correction`, { intent, note });
      setState('saved');
      setOpen(false);
      onSaved?.();
    } catch {
      setState('failed');
    }
  };

  if (state === 'saved') {
    return <p className="ml-1.5 text-[11px] text-slate-500">Saved. Thank you.</p>;
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ml-1.5 text-[11px] font-semibold text-slate-400 hover:text-red-600 cursor-pointer"
      >
        That&apos;s wrong
      </button>
    );
  }

  return (
    <div className="max-w-md space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-sm">
      <label className="block font-semibold text-slate-700">
        What did you mean?
        <select
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 font-normal"
        >
          <option value="" disabled>Choose one</option>
          {MEANINGS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What went wrong? (optional)"
        maxLength={500}
        className="w-full rounded-lg border border-slate-200 p-2"
      />
      {state === 'failed' && <p className="text-red-600">Could not save. Try again.</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          disabled={!intent || state === 'saving'}
          className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer"
        >
          {state === 'saving' ? 'Saving...' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600 cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
}
