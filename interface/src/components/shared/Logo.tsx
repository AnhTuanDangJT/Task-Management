import React from 'react';

/** The product mark: staggered schedule blocks with a tick. Also in app/icon.svg. */
export default function Logo({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="#2563eb" />
      <rect x="13" y="13" width="30" height="9" rx="4.5" fill="#fff" />
      <rect x="21" y="27.5" width="30" height="9" rx="4.5" fill="#fff" />
      <rect x="13" y="42" width="20" height="9" rx="4.5" fill="#fff" />
      <path
        d="M38 46l4.5 4.5 9-10"
        fill="none"
        stroke="#fbbf24"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
