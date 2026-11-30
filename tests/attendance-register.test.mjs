import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source = fs.readFileSync(new URL('../src/lib/attendanceRegister.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { filterRegister } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const students = [
  { childId: 'A', fullName: 'Amal Silva', schoolGrade: '5', gnDivision: 'North', status: 'active' },
  { childId: 'B', fullName: 'Nimal Perera', schoolGrade: '5', gnDivision: 'South', status: 'active' },
  { childId: 'C', fullName: 'Kamal Silva', schoolGrade: '6', gnDivision: 'North', status: 'active' },
  { childId: 'D', fullName: 'Inactive Student', schoolGrade: '5', gnDivision: 'North', status: 'inactive' },
];
const filters = { query: '', grade: '', division: '', status: 'all' };
const marks = new Map([['A', { status: 'Present' }], ['B', { status: 'Absent' }]]);
test('unmarked students are excluded from the absent filter', () => {
  assert.deepEqual(filterRegister(students, marks, { ...filters, status: 'unmarked' }).map(s => s.childId), ['C']);
  assert.deepEqual(filterRegister(students, marks, { ...filters, status: 'Absent' }).map(s => s.childId), ['B']);
});
test('grade, division, and search narrow the same register together', () => {
  assert.deepEqual(filterRegister(students, marks, { ...filters, grade: '5', division: 'North', query: 'SILVA amal' }).map(s => s.childId), ['A']);
  assert.equal(filterRegister(students, marks, { ...filters, grade: '5', division: 'North', query: 'Nimal' }).length, 0);
});
test('inactive students never enter the attendance register', () => {
  assert.equal(filterRegister(students, new Map(), filters).length, 3);
});
test('newly marked students leave the unmarked filter without changing existing marks', () => {
  const updated = new Map(marks);
  updated.set('C', { status: 'Late' });
  assert.deepEqual(filterRegister(students, updated, { ...filters, status: 'unmarked' }), []);
  assert.deepEqual(filterRegister(students, updated, { ...filters, status: 'Late' }).map(s => s.childId), ['C']);
  assert.equal(marks.get('B').status, 'Absent');
});
