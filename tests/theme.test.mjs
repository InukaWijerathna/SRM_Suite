import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = fs.readFileSync(new URL('../src/lib/theme.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
function theme(saved, blocked = false) {
  const values = new Map(saved ? [['srm-suite-theme', saved]] : []);
  const classes = new Set(), style = {}, events = {};
  let color;
  const ctx = {exports: {}, require: () => ({useSyncExternalStore: (_subscribe, snapshot) => snapshot()}),
    localStorage: {
      getItem: key => {if (blocked) throw Error('Blocked'); return values.get(key);},
      setItem: (key, value) => {if (blocked) throw Error('Blocked'); values.set(key, value);}
    },
    window: {addEventListener: (name, callback) => {events[name] = callback;}},
    document: {documentElement: {style, classList: {toggle: (key, on) => on ? classes.add(key) : classes.delete(key)}},
      querySelector: () => ({setAttribute: (_key, value) => {color = value;}})}
  };
  vm.runInNewContext(js, ctx);
  return {api: ctx.exports, values, classes, style, events, color: () => color};
}
test('light is the default; saved dark mode restores before render', () => {
  assert.equal(theme().api.useDarkMode(), false);
  const t = theme('dark');
  assert.equal(t.api.useDarkMode(), true);
  assert.equal(t.classes.has('dark'), true);
  assert.equal(t.style.colorScheme, 'dark');
});
test('switch persists both modes and updates browser chrome', () => {
  const t = theme(); t.api.setDarkMode(true);
  assert.equal(t.values.get('srm-suite-theme'), 'dark');
  assert.equal(t.color(), '#0f172a');
  t.api.setDarkMode(false);
  assert.equal(t.classes.has('dark'), false);
  assert.equal(t.values.get('srm-suite-theme'), 'light');
  assert.equal(t.color(), '#4f46e5');
});
test('blocked storage still allows switching for this session', () => {
  const t = theme(undefined, true); t.api.setDarkMode(true);
  assert.equal(t.api.useDarkMode(), true);
});
test('changes and clearing in another tab update the theme', () => {
  const t = theme(); t.events.storage({key: 'srm-suite-theme', newValue: 'dark'});
  assert.equal(t.api.useDarkMode(), true);
  t.events.storage({key: null}); assert.equal(t.api.useDarkMode(), false);
});
