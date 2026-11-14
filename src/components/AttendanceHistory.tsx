import { useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, ChevronRight, History, LoaderCircle, RefreshCw, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAttendanceHistory } from '../context/AttendanceHistoryContext';
import { calendarDateInZone, filterHistory, latestDailyMarks, summarizeAttendance, type AttendanceSummary } from '../lib/attendanceHistory';
import { compareText } from '../lib/roster';
import { cn } from '../lib/cn';
import type { AttendanceStatus } from '../types';

const STATUS_STYLE: Record<AttendanceStatus, string> = {
  Present: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  Late: 'bg-amber-50 text-amber-800 ring-amber-200',
  Absent: 'bg-rose-50 text-rose-800 ring-rose-200',
};
function displayDate(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function percentage(value: number | null) { return value === null ? '—' : `${value}%`; }
function Summary({ value }: { value: AttendanceSummary }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-3">
        <div><p className="text-xs text-slate-500">Attendance percentage</p><p className="mt-1 text-3xl font-bold text-brand-700">{percentage(value.percentage)}</p></div>
        <p className="text-right text-xs text-slate-500">{value.attended} attended<br />{value.marked} marked records</p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        {([{ name: 'Present', count: value.present }, { name: 'Late', count: value.late }, { name: 'Absent', count: value.absent }] as const).map(item => <div key={item.name} className={cn('rounded-xl px-2 py-2 ring-1', STATUS_STYLE[item.name])}><span className="block text-lg font-bold">{item.count}</span>{item.name}</div>)}
      </div>
    </div>
  );
}

/** Saved attendance for every student, or a focused view embedded in a student profile. */
export function AttendanceHistory({ studentId, compact = false }: { studentId?: string; compact?: boolean }) {
  const { students, queue, isOnline, isLive } = useApp();
  const { snapshot, loading, error, refresh } = useAttendanceHistory();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'students' | 'dates'>('students');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [sort, setSort] = useState('name');
  const [limit, setLimit] = useState(100);
  const focusId = studentId || selectedId;
  const invalidRange = !!from && !!to && from > to;
  const daily = useMemo(() => latestDailyMarks(snapshot?.entries ?? []), [snapshot]);
  const range = useMemo(() => invalidRange ? [] : filterHistory(daily, from, to), [daily, from, to, invalidRange]);
  const dates = useMemo(() => [...new Set(range.map(e => e.date))].sort().reverse(), [range]);
  const date = dates.includes(selectedDate) ? selectedDate : dates[0] || '';
  const focused = useMemo(() => focusId ? range.filter(e => e.childId === focusId) : [], [range, focusId]);
  const totals = useMemo(() => {
    const map = new Map<string, typeof range>();
    for (const entry of range) { const list = map.get(entry.childId) ?? []; list.push(entry); map.set(entry.childId, list); }
    return new Map([...map].map(([id, entries]) => [id, summarizeAttendance(entries)]));
  }, [range]);
  const studentsForReport = useMemo(() => {
    const map = new Map(students.map(s => [s.childId, { childId: s.childId, fullName: s.fullName, missing: false }]));
    for (const entry of daily) if (!map.has(entry.childId)) map.set(entry.childId, { childId: entry.childId, fullName: entry.childId, missing: true });
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return [...map.values()].filter(s => tokens.every(t => `${s.fullName} ${s.childId}`.toLowerCase().includes(t))).sort((a, b) => {
      if (sort === 'percentage') {
        const left = totals.get(a.childId)?.percentage ?? Infinity;
        const right = totals.get(b.childId)?.percentage ?? Infinity;
        if (left !== right) return left - right;
      }
      return compareText(a.fullName, b.fullName);
    });
  }, [students, daily, query, sort, totals]);
  const focusName = studentsForReport.find(s => s.childId === focusId)?.fullName || students.find(s => s.childId === focusId)?.fullName || focusId;
  const dayMarks = useMemo(() => new Map(range.filter(e => e.date === date).map(e => [e.childId, e])), [range, date]);
  const summary = useMemo(() => {
    const visible = new Set(studentsForReport.map(s => s.childId));
    return summarizeAttendance(focusId ? focused : range.filter(e => visible.has(e.childId) && (mode !== 'dates' || e.date === date)));
  }, [focusId, focused, mode, range, date, studentsForReport]);

  if (!isLive) return <p className="p-5 text-sm text-slate-600">Configure your Google Sheet to view attendance history.</p>;

  return (
    <section aria-label={studentId ? 'Student attendance history' : 'Attendance history'} className={compact ? 'space-y-4' : 'space-y-4 px-4 py-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {!compact && <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900"><History className="h-5 w-5 text-brand-600" aria-hidden="true" />Attendance history</h2>}
          <p className="mt-1 text-xs text-slate-500">Saved records only{snapshot ? ` · ${snapshot.timeZone}` : ''}</p>
          {snapshot && <p className="mt-1 text-xs text-slate-500">Updated {new Date(snapshot.fetchedAt).toLocaleString('en-GB')}</p>}
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading || !isOnline} aria-label="Refresh attendance history" className="flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-xl bg-white px-3 text-brand-700 ring-1 ring-slate-200 disabled:opacity-50">{loading ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-5 w-5" aria-hidden="true" />}</button>
      </div>
      {error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}{snapshot ? ' Displaying available history.' : ''}</p>}
      {!isOnline && snapshot && !error && <p className="text-xs text-amber-800">Offline · showing saved history.</p>}
      {queue.length > 0 && <p className="rounded-xl bg-brand-50 p-3 text-xs text-brand-800">{queue.length} pending attendance record{queue.length === 1 ? '' : 's'} are excluded. Sync them to include them in history.</p>}
      {!!snapshot?.skippedRows && <p className="text-xs text-amber-800">{snapshot.skippedRows} incomplete or invalid log rows were ignored. Check the attendance_logs sheet.</p>}
      {loading && !snapshot && <p role="status" className="py-8 text-center text-sm text-slate-500">Loading attendance history…</p>}
      {!snapshot && !loading && !error && <p className="text-sm text-slate-500">Open online to load attendance history.</p>}
      {snapshot && <>
        <div className="grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs font-semibold text-slate-600">From<input type="date" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setLimit(100); }} className="mt-1 block min-h-touch w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2 text-sm" /></label>
          <label className="min-w-0 text-xs font-semibold text-slate-600">To<input type="date" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setLimit(100); }} className="mt-1 block min-h-touch w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2 text-sm" /></label>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setFrom(''); setTo(''); setLimit(100); }} className="min-h-touch rounded-xl bg-white px-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">All time</button>
          <button type="button" onClick={() => { const today = calendarDateInZone(new Date(), snapshot.timeZone); setFrom(`${today.slice(0, 7)}-01`); setTo(today); setLimit(100); }} className="min-h-touch rounded-xl bg-white px-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">This month</button>
        </div>
        {invalidRange ? <p role="alert" className="text-sm text-rose-700">The From date must be on or before the To date.</p> : <>
          <p className="text-xs leading-relaxed text-slate-500">Percentage = (Present + Late) ÷ marked records. Unmarked days are excluded, not treated as absent.</p>
          {!studentId && focusId && <button type="button" onClick={() => { setSelectedId(null); setLimit(100); }} className="flex min-h-touch items-center gap-2 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />All students</button>}
          {!studentId && focusId && <div><h3 className="break-words font-bold text-slate-900">{focusName}</h3><p className="font-mono text-xs text-slate-500">{focusId}</p></div>}
          {!focusId && <div className="flex rounded-xl bg-slate-200 p-1" role="group" aria-label="History view">{(['students', 'dates'] as const).map(item => <button key={item} type="button" aria-pressed={mode === item} onClick={() => { setMode(item); setLimit(100); }} className={cn('min-h-touch flex-1 rounded-lg text-sm font-semibold', mode === item ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600')}>{item === 'students' ? 'All students' : 'By date'}</button>)}</div>}
          <Summary value={summary} />
          {focusId ? <>
            <h3 className="text-sm font-bold text-slate-700">Dated records ({focused.length})</h3>
            {focused.length === 0 ? <p className="rounded-xl bg-white p-4 text-sm text-slate-500">No saved attendance for this student in the selected period.</p> : <ul className="divide-y divide-slate-100 rounded-xl bg-white px-3 ring-1 ring-slate-200">{focused.slice(0, limit).map(e => <li key={`${e.childId}-${e.date}`} className="flex items-center justify-between gap-3 py-3"><span className="flex items-center gap-2 text-sm"><CalendarDays className="h-4 w-4 text-slate-400" aria-hidden="true" /><time dateTime={e.date}>{displayDate(e.date)}</time></span><span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold ring-1', STATUS_STYLE[e.status])}>{e.status}</span></li>)}</ul>}
            {focused.length > limit && <button type="button" onClick={() => setLimit(n => n + 100)} className="min-h-touch w-full rounded-xl bg-white text-sm font-semibold text-brand-700 ring-1 ring-slate-200">Show more dates</button>}
          </> : <>
            {mode === 'dates' && <label className="block text-xs font-semibold text-slate-600">Attendance date<select value={date} onChange={e => { setSelectedDate(e.target.value); setLimit(100); }} className="mt-1 block min-h-touch w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" disabled={!dates.length}>{dates.length ? dates.map(d => <option key={d} value={d}>{displayDate(d)}</option>) : <option value="">No marked dates in this period</option>}</select></label>}
            <label className="relative block"><Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" /><input type="search" aria-label="Search attendance history students" placeholder="Search student name or ID" value={query} onChange={e => { setQuery(e.target.value); setLimit(100); }} className="min-h-touch w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm" /></label>
            {mode === 'students' && <label className="flex items-center justify-between gap-2 text-xs text-slate-500">{studentsForReport.length} students<select aria-label="Sort history students" value={sort} onChange={e => setSort(e.target.value)} className="min-h-touch rounded-xl border border-slate-200 bg-white px-2 text-sm"><option value="name">Name</option><option value="percentage">Lowest attendance first</option></select></label>}
            <ul className="space-y-2">{studentsForReport.slice(0, limit).map(s => {
              const totalsForStudent = totals.get(s.childId) ?? summarizeAttendance([]);
              const mark = dayMarks.get(s.childId);
              return <li key={s.childId}><button type="button" onClick={() => { setSelectedId(s.childId); setLimit(100); }} className="flex min-h-touch w-full items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-slate-200 hover:bg-brand-50">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{s.fullName}</p><p className="font-mono text-xs text-slate-500">{s.childId}</p>{s.missing && <p className="text-xs text-slate-500">Not in current directory</p>}{mode === 'students' && <p className="mt-1 text-xs text-slate-500">{totalsForStudent.marked ? `${totalsForStudent.present} present · ${totalsForStudent.late} late · ${totalsForStudent.absent} absent` : 'No marked days'}</p>}</div>
                {mode === 'dates' ? <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold ring-1', mark ? STATUS_STYLE[mark.status] : 'bg-slate-50 text-slate-500 ring-slate-200')}>{mark?.status || 'Not marked'}</span> : <span className="text-lg font-bold text-brand-700">{percentage(totalsForStudent.percentage)}</span>}
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </button></li>;
            })}</ul>
            {studentsForReport.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No students match this search.</p>}
            {studentsForReport.length > limit && <button type="button" onClick={() => setLimit(n => n + 100)} className="min-h-touch w-full rounded-xl bg-white text-sm font-semibold text-brand-700 ring-1 ring-slate-200">Show more students</button>}
          </>}
        </>}
      </>}
    </section>
  );
}
