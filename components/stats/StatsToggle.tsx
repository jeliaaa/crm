'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';

// Shows or hides the statistics panel. The choice is a cookie, so the server
// knows it on the next visit and skips the queries while the panel is hidden.
export default function StatsToggle({ open }: { open: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    document.cookie = `calls_stats=${open ? 'hidden' : 'shown'}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-expanded={open}
      className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-white border border-slate-200 text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
    >
      <BarChart3 size={15} className="text-indigo-600" />
      {pending ? 'Loading…' : open ? 'Hide statistics' : 'Show statistics'}
      {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
    </button>
  );
}
