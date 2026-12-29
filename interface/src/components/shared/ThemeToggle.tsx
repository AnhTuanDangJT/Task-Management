'use client';

import { usePathname } from 'next/navigation';
import { Moon, Sun } from 'lucide-react';

// The class on <html> is the source of truth; layout.tsx sets it before the page paints.
function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  try {
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  } catch {
    // Private browsing can block storage; the switch still works for this visit.
  }
}

export default function ThemeToggle({ className = '' }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Switch between light and dark mode"
      title="Light / dark mode"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${className}`}
    >
      <Moon className="h-4 w-4 dark:hidden" />
      <Sun className="hidden h-4 w-4 dark:block" />
    </button>
  );
}

// Pages without a header bar of their own get the switch in the corner.
const CORNER_PAGES = ['/login', '/register', '/forgot-password', '/reset-password', '/privacy', '/terms'];

export function CornerThemeToggle() {
  const pathname = usePathname();
  if (!CORNER_PAGES.includes(pathname)) return null;
  return (
    <ThemeToggle className="fixed right-4 top-4 z-50 bg-white text-slate-700 shadow-md ring-1 ring-slate-200 hover:text-blue-600" />
  );
}
