import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { LoaderCircle, Search, TriangleAlert, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ChildRecord } from '../types';
import { hasMedicalAlert } from '../lib/health';
import { compareText } from '../lib/roster';
import { cn } from '../lib/cn';
import { StudentCard } from './StudentCard';
import { StudentDetailModal } from './StudentDetailModal';

type Filter = 'all' | 'medical' | 'underweight' | 'overweight';

const FILTERS: { id: Filter; label: string; test: (c: ChildRecord) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'medical', label: 'Medical Alert', test: hasMedicalAlert },
  { id: 'underweight', label: 'Underweight', test: (c) => c.weightCategory === 'underweight' },
  { id: 'overweight', label: 'Overweight', test: (c) => c.weightCategory === 'overweight' },
];

export function StudentDirectory({ onConfigure }: { onConfigure: () => void }) {
  const { students, rosterStatus, refreshRoster, isLive } = useApp();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<ChildRecord | null>(null);
  const deferredQuery = useDeferredValue(query);

  // Search runs in memory over the cached roster: no API reads, works offline.
  const index = useMemo(
    () =>
      [...students]
        .sort((a, b) => compareText(a.fullName, b.fullName))
        .map((child) => ({
          child,
          haystack: [
            child.fullName,
            child.nameLocal ?? '',
            child.childId,
            child.gnDivision,
            child.officeName ?? '',
            child.medicalCondition ?? '',
          ]
            .join(' ')
            .toLowerCase(),
        })),
    [students],
  );

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.id, students.filter(f.test).length])) as Record<Filter, number>,
    [students],
  );

  const results = useMemo(() => {
    const tokens = deferredQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const test = FILTERS.find((f) => f.id === filter)!.test;
    return index
      .filter(({ child, haystack }) => test(child) && tokens.every((t) => haystack.includes(t)))
      .map(({ child }) => child);
  }, [index, deferredQuery, filter]);

  const closeModal = useCallback(() => setSelected(null), []);

  if (!isLive) {
    return (
      <div className="mx-4 mt-10 rounded-2xl bg-white dark:bg-slate-900 p-6 text-center shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
        <Users className="mx-auto h-8 w-8 text-brand-500 dark:text-brand-300" aria-hidden="true" />
        <h2 className="mt-3 font-semibold text-slate-900 dark:text-slate-100">Connect your Google Sheet</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Configure your organization's connection to get started.</p>
        <button type="button" onClick={onConfigure} className="mt-4 min-h-touch rounded-xl bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700">
          Configure
        </button>
      </div>
    );
  }

  if (students.length === 0) {
    if (rosterStatus.state === 'ready' && !rosterStatus.error) {
      return (
        <div className="mx-4 mt-10 rounded-2xl bg-white dark:bg-slate-900 p-6 text-center shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
          <Users className="mx-auto h-8 w-8 text-brand-500 dark:text-brand-300" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-slate-900 dark:text-slate-100">No students yet</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Add students to your connected Google Sheet or use your registration form, then refresh the list.</p>
          <button type="button" onClick={() => void refreshRoster()} className="mt-4 min-h-touch rounded-xl bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700">
            Refresh student list
          </button>
        </div>
      );
    }
    return rosterStatus.state === 'error' || rosterStatus.error ? (
      <div className="mx-4 mt-10 rounded-2xl bg-white dark:bg-slate-900 p-6 text-center shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
        <TriangleAlert className="mx-auto h-8 w-8 text-amber-500" aria-hidden="true" />
        <p className="mt-3 font-semibold text-slate-900 dark:text-slate-100">Couldn&apos;t load students</p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{rosterStatus.error}</p>
        <button
          type="button"
          onClick={() => void refreshRoster()}
          className="mt-4 min-h-touch rounded-xl bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
        >
          Try again
        </button>
      </div>
    ) : (
      <div className="mt-24 flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400" role="status">
        <LoaderCircle className="h-8 w-8 animate-spin text-brand-600 dark:text-brand-300" aria-hidden="true" />
        <p className="text-sm">Loading students…</p>
      </div>
    );
  }

  return (
    <section aria-label="Student directory" className="px-4 pb-10 pt-4">
      <div className="sticky top-[var(--header-h,0px)] z-10 -mx-4 bg-slate-50/95 dark:bg-slate-950/95 px-4 pb-2 pt-1 backdrop-blur">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400 dark:text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, ID, GN division, condition"
            aria-label="Search students"
            autoComplete="off"
            enterKeyHint="search"
            className="min-h-touch w-full rounded-2xl border-0 bg-white dark:bg-slate-900 pl-11 pr-12 text-base text-slate-900 dark:text-slate-100 shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 pt-1" role="group" aria-label="Filters">
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.id)}
              className={cn(
                'flex min-h-touch shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1 ring-inset transition',
                active
                  ? 'bg-brand-600 text-white ring-brand-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 ring-slate-300 dark:ring-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800',
              )}
            >
              {f.label}
              <span
                className={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  active ? 'bg-white/25 dark:bg-slate-900/25' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
                )}
              >
                {counts[f.id]}
              </span>
            </button>
          );
        })}
      </div>

      <div
        role="status"
        className="mt-2 flex items-center justify-between rounded-t-xl bg-gradient-to-r from-brand-600 to-brand-500 px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-white"
      >
        <span>Student Directory</span>
        <span className="normal-case tracking-normal tabular-nums">
          Showing {results.length} of {students.length} students
        </span>
      </div>

      {results.length === 0 ? (
        <p className="rounded-b-xl bg-white dark:bg-slate-900 py-12 text-center text-slate-500 dark:text-slate-400 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
          No students match your search.
        </p>
      ) : (
        <ul className="space-y-2.5 rounded-b-xl bg-white dark:bg-slate-900 p-2.5 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
          {results.map((child) => (
            <li key={child.childId}>
              <StudentCard child={child} onOpen={setSelected} />
            </li>
          ))}
        </ul>
      )}

      {selected && <StudentDetailModal child={selected} onClose={closeModal} />}
    </section>
  );
}
