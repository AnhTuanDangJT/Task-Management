'use client';

import React, { useEffect, useRef, useState } from 'react';
import api from '@/lib/api';

/** Covers the whole site while it is closed from the control page. */
export default function MaintenanceScreen() {
  const [closed, setClosed] = useState(false);
  const wasClosed = useRef(false);

  useEffect(() => {
    const check = async () => {
      try {
        const res = await api.get('/health');
        const now = Boolean(res.data?.maintenance);
        // Reload when the site opens again, so the page fetches what it could not before.
        if (wasClosed.current && !now) window.location.reload();
        wasClosed.current = now;
        setClosed(now);
      } catch {
        // The server cannot be reached; each page reports that itself.
      }
    };
    check();
    const id = setInterval(check, 20_000);
    return () => clearInterval(id);
  }, []);

  if (!closed) return null;

  return (
    <div role="alertdialog" aria-label="Under maintenance" className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-slate-50 p-6 text-center">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">We will be back soon</h1>
      <p className="mt-3 max-w-sm text-slate-600">The site is closed for maintenance. This page opens again by itself.</p>
    </div>
  );
}
