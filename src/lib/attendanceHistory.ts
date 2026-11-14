import type { HistoryEntry } from '../types';

export interface AttendanceSummary {
  present: number;
  late: number;
  absent: number;
  marked: number;
  attended: number;
  percentage: number | null;
}

/** Last appended sheet row wins, even when its timestamp is earlier than a previous row. */
export function latestDailyMarks(entries: HistoryEntry[]): HistoryEntry[] {
  const latest = new Map<string, HistoryEntry>();
  for (const entry of entries) {
    const key = `${entry.childId}\u0000${entry.date}`;
    const previous = latest.get(key);
    if (!previous || entry.rowNumber >= previous.rowNumber) latest.set(key, entry);
  }
  return [...latest.values()].sort((a, b) => b.date.localeCompare(a.date) || a.childId.localeCompare(b.childId));
}

export function filterHistory(entries: HistoryEntry[], from = '', to = '', childId?: string): HistoryEntry[] {
  return entries.filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to) && (!childId || entry.childId === childId));
}

export function summarizeAttendance(entries: HistoryEntry[]): AttendanceSummary {
  const result: AttendanceSummary = { present: 0, late: 0, absent: 0, marked: 0, attended: 0, percentage: null };
  for (const entry of entries) {
    if (entry.status === 'Present') result.present++;
    else if (entry.status === 'Late') result.late++;
    else if (entry.status === 'Absent') result.absent++;
  }
  result.marked = result.present + result.late + result.absent;
  result.attended = result.present + result.late;
  result.percentage = result.marked ? Math.round(result.attended / result.marked * 1000) / 10 : null;
  return result;
}

export function calendarDateInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (name: string) => parts.find(p => p.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
