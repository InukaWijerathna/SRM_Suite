import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { backend } from './auth-harness.mjs';

const source=fs.readFileSync(new URL('../src/lib/attendanceHistory.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {latestDailyMarks,filterHistory,summarizeAttendance,calendarDateInZone}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
function mark(rowNumber,date,status='Present',childId='LKA0060001',timestamp=date+'T08:00:00Z') {return {rowNumber,date,status,childId,timestamp,logId:'log-'+rowNumber};}

test('latest appended row wins per child/day, not latest timestamp',()=>{
 const entries=[mark(2,'2026-11-14','Present','A','2026-11-14T10:00:00Z'),mark(4,'2026-11-14','Absent','A','2026-11-14T08:00:00Z'),mark(3,'2026-11-14','Late','A'),mark(5,'2026-11-14','Present','B')];
 const result=latestDailyMarks(entries);assert.equal(result.length,2);assert.equal(result.find(e=>e.childId==='A').status,'Absent');assert.equal(result.find(e=>e.childId==='B').status,'Present');
});
test('Present and Late count as attended, Absent stays in denominator',()=>{
 const s=summarizeAttendance([mark(2,'2026-11-12','Present'),mark(3,'2026-11-13','Late'),mark(4,'2026-11-14','Absent')]);
 assert.equal(s.percentage,66.7);assert.equal(s.attended,2);assert.equal(s.marked,3);
});
test('no marks means no percentage, not zero percent or inferred absence',()=>{assert.equal(summarizeAttendance([]).percentage,null);assert.equal(summarizeAttendance([mark(2,'2026-11-14','Absent')]).percentage,0);});
test('date and student filters include both boundaries',()=>{
 const entries=latestDailyMarks([mark(2,'2026-10-31'),mark(3,'2026-11-01'),mark(4,'2026-11-14'),mark(5,'2026-11-15'),mark(6,'2026-11-14','Late','OTHER')]);
 assert.deepEqual(filterHistory(entries,'2026-11-01','2026-11-14','LKA0060001').map(e=>e.date),['2026-11-14','2026-11-01']);
});
test('correction does not inflate percentage denominator',()=>{const daily=latestDailyMarks([mark(2,'2026-11-13','Absent'),mark(3,'2026-11-13','Present'),mark(4,'2026-11-14','Late')]);assert.equal(summarizeAttendance(daily).marked,2);assert.equal(summarizeAttendance(daily).percentage,100);});

function historyBackend(data,role='editor',timeZone='Asia/Colombo') {
 const b=backend(role);const rows=[['log_id','timestamp','child_id','attendance_status'],...data];let logReads=0;
 const logs={getLastRow:()=>rows.length,getLastColumn:()=>4,getRange:(r,c,n,m)=>({getValues:()=>{logReads++;return rows.slice(r-1,r-1+n).map(row=>row.slice(c-1,c-1+m));}})};
 const original=b.ctx.getSpreadsheet_;
 b.ctx.getSpreadsheet_=()=>({getSpreadsheetTimeZone:()=>timeZone,getSheetByName:name=>name==='attendance_logs'?logs:original().getSheetByName(name)});
 return {...b,rows,logReads:()=>logReads};
}
function log(n,timestamp='2026-11-14T08:00:00Z',status='Present'){return ['id-'+n,timestamp,'LKA0060001',status];}
test('history denies anonymous access before reading logs',()=>{const b=historyBackend([log(1)]);assert.equal(b.post({action:'attendanceHistory'}).code,'AUTH_REQUIRED');assert.equal(b.logReads(),0);});
test('viewer may read history with spreadsheet-local dates',()=>{const b=historyBackend([log(1,'2026-11-13T20:00:00Z')],'viewer');const s=b.login();const result=b.post({action:'attendanceHistory',token:s.token});assert.equal(result.ok,true);assert.equal(result.entries[0].date,'2026-11-14');assert.equal(result.entries[0].rowNumber,2);assert.equal(result.timeZone,'Asia/Colombo');});
test('pagination keeps original snapshot when new marks arrive during loading',()=>{const b=historyBackend(Array.from({length:1001},(_,i)=>log(i)));const s=b.login();const first=b.post({action:'attendanceHistory',token:s.token});assert.equal(first.entries.length,1000);assert.equal(first.nextCursor,1002);b.rows.push(log(1002));const second=b.post({action:'attendanceHistory',token:s.token,cursor:first.nextCursor,snapshotRow:first.snapshotRow});assert.equal(second.entries.length,1);assert.equal(second.nextCursor,null);assert.equal(second.snapshotRow,first.snapshotRow);});
test('empty log returns an empty complete snapshot',()=>{const b=historyBackend([]);const s=b.login();const r=b.post({action:'attendanceHistory',token:s.token});assert.equal(r.ok,true);assert.deepEqual(r.entries,[]);assert.equal(r.nextCursor,null);});
test('invalid rows are counted, not included as false attendance',()=>{const b=historyBackend([log(1,'not-a-date'),log(2,'2026-11-14T08:00:00Z','Bogus'),log(3)]);const s=b.login();const r=b.post({action:'attendanceHistory',token:s.token});assert.equal(r.entries.length,1);assert.equal(r.skippedRows,2);});
test('invalid pagination input is rejected',()=>{const b=historyBackend([log(1)]);const s=b.login();for(const fields of [{cursor:-1},{cursor:'2'},{cursor:2,snapshotRow:999},{cursor:2.5},{cursor:8}]){assert.equal(b.post({action:'attendanceHistory',token:s.token,...fields}).ok,false);}});

test('month presets use the spreadsheet calendar even across UTC month boundaries',()=>{assert.equal(calendarDateInZone(new Date('2026-10-31T20:00:00Z'),'Asia/Colombo'),'2026-11-01');});
