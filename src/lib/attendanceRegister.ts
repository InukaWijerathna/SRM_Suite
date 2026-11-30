import type { AttendanceStatus, ChildRecord } from '../types';

export type RegisterStatus = 'all' | 'unmarked' | AttendanceStatus;

/** Filters the register without assigning a status to students who are unmarked. */
export function filterRegister(
  students: ChildRecord[],
  marks: ReadonlyMap<string, { status: AttendanceStatus }>,
  filters: { query: string; grade: string; division: string; status: RegisterStatus },
): ChildRecord[] {
  const tokens = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return students.filter(student => {
    if (student.status !== 'active') return false;
    if (filters.grade && student.schoolGrade !== filters.grade) return false;
    if (filters.division && student.gnDivision !== filters.division) return false;
    const status = marks.get(student.childId)?.status;
    if (filters.status === 'unmarked' && status) return false;
    if (filters.status !== 'all' && filters.status !== 'unmarked' && status !== filters.status) return false;
    const text = `${student.fullName} ${student.childId}`.toLowerCase();
    return tokens.every(token => text.includes(token));
  });
}
