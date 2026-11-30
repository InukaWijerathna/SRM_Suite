import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'srm-suite-theme';
const listeners = new Set<() => void>();
let dark = false;
try {
  dark = localStorage.getItem(STORAGE_KEY) === 'dark';
} catch { /* Allow the switch to work without persistent storage. */ }

function applyTheme() {
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f172a' : '#4f46e5');
  listeners.forEach((listener) => listener());
}

// Restore before React paints, including on the login screen.
applyTheme();
window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY || event.key === null) {
    dark = event.key === null ? false : event.newValue === 'dark';
    applyTheme();
  }
});

export function setDarkMode(enabled: boolean) {
  dark = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'dark' : 'light');
  } catch { /* Retain the preference in memory for this session. */ }
  applyTheme();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDarkMode() {
  return useSyncExternalStore(subscribe, () => dark);
}
