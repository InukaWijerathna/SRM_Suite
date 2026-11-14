import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../src/services/storage.ts',import.meta.url),'utf8');
let js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
js=js.replace(/import \{ dayKey \} from '.\/lib\/time';/,'const dayKey=()=> "2026-11-14";').replace(/import \{ dayKey \} from '..\/lib\/time';/,'const dayKey=()=> "2026-11-14";');
const storage=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
function fakeStorage(){const data=new Map();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};return data;}
const snapshot={scriptUrl:'https://one.test/exec',entries:[],timeZone:'Asia/Colombo',fetchedAt:'2026-11-14T08:00:00Z',skippedRows:0};
test('history cache is scoped to its exact organization endpoint',()=>{fakeStorage();assert.equal(storage.saveHistory(snapshot),true);assert.equal(storage.loadHistory(snapshot.scriptUrl).scriptUrl,snapshot.scriptUrl);assert.equal(storage.loadHistory('https://two.test/exec'),null);});
test('changing organizations clears cached history without deleting preferences',()=>{const data=fakeStorage();storage.saveHistory(snapshot);data.set('sat.prefs.v1','{}');storage.clearOrgScopedData();assert.equal(storage.loadHistory(snapshot.scriptUrl),null);assert.equal(data.has('sat.prefs.v1'),true);});
test('cache quota failure is reported rather than throwing away loaded history',()=>{fakeStorage();globalThis.localStorage.setItem=()=>{throw new Error('QuotaExceededError')};assert.equal(storage.saveHistory(snapshot),false);});
