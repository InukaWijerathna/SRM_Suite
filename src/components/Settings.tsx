import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  CircleAlert,
  CircleCheck,
  Database,
  Download,
  ExternalLink,
  FileCode,
  FileSpreadsheet,
  KeyRound,
  ListChecks,
  LoaderCircle,
  LogOut,
  Moon,
  Phone,
  Settings2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, pingScript } from '../services/api';
import { useBackHandler } from '../lib/backButton';
import { cn } from '../lib/cn';
import { setDarkMode, useDarkMode } from '../lib/theme';

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

const REPO = 'https://github.com/InukaWijerathna/SRM_Suite';
const CODE_GS_URL = `${REPO}/blob/main/apps-script/Code.gs`;
const REGISTRATION_GS_URL = `${REPO}/blob/main/apps-script/Registration.gs`;
const APPS_SCRIPT_GUIDE_URL = 'https://developers.google.com/apps-script/guides/web';
const BLANK_TEMPLATE_URL = '/templates/srm-suite-blank-template.xlsx';

const SETUP_STEPS = [
  {
    title: 'Get a blank student sheet',
    detail: 'Download the template below, then upload it to Google Drive and open it there.',
  },
  {
    title: 'Convert it to Google Sheets',
    detail: 'In Drive: File → Save as Google Sheets. (It must be a native Sheet, not an uploaded .xlsx file.)',
  },
  {
    title: 'Add the backend script',
    detail: "In the Sheet: Extensions → Apps Script. Paste in Code.gs, save, run setup once, then run setUserPassword to create an editor account. Approve the permissions it asks for.",
  },
  {
    title: 'Publish it as a web app',
    detail: 'Deploy → New deployment → Web app. Execute as "Me", who has access "Anyone". Copy the URL it gives you (ends in /exec).',
  },
  {
    title: 'Connect it here',
    detail: 'Paste that URL below, tap Test connection, then Save.',
  },
];

interface SettingsProps {
  onClose: () => void;
}

/**
 * Where each organization connects its own Google Sheet. Nothing here is built into the app
 * — it's entered once, kept on-device (see services/storage.ts), and can be changed to a
 * different sheet at any time without a new app build.
 */
export function Settings({ onClose }: SettingsProps) {
  const darkMode = useDarkMode();
  const { orgConfig, setOrgConfig, isLive, username, logout } = useApp();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useBackHandler(onClose);

  const [orgName, setOrgName] = useState(orgConfig.orgName);
  const [scriptUrl, setScriptUrl] = useState(orgConfig.scriptUrl);
  const [apiKey, setApiKey] = useState(orgConfig.apiKey);
  const [countryCode, setCountryCode] = useState(orgConfig.countryCode);
  const [nationalLength, setNationalLength] = useState(String(orgConfig.nationalLength));

  const [testState, setTestState] = useState<{ state: 'idle' | 'testing' | 'ok' | 'error'; message?: string }>({
    state: 'idle',
  });
  const [saved, setSaved] = useState(false);
  // Open by default until connected — once an org is live, collapse it out of the way.
  const [instructionsOpen, setInstructionsOpen] = useState(!isLive);

  // Focus trap + Esc-to-close, matching the student detail modal.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
  }, [onClose]);

  const [templateError, setTemplateError] = useState<string | null>(null);
  const [configMessage, setConfigMessage] = useState<{ state: 'ok' | 'error'; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // The <a download> attribute works in a browser, but Capacitor's Android WebView has no
  // download manager wired up for it and silently does nothing. On native, fetch the bundled
  // asset ourselves and hand it to the OS share sheet instead, so the user can save it to
  // Drive, Files, or anywhere else — that's the closest native equivalent of "download" here.
  const handleDownloadTemplate = async () => {
    if (!Capacitor.isNativePlatform()) return; // let the plain <a download> handle it on web
    setTemplateError(null);
    try {
      const res = await fetch(BLANK_TEMPLATE_URL);
      if (!res.ok) throw new Error('fetch failed');
      const blob = await res.blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      const written = await Filesystem.writeFile({
        path: 'srm-suite-blank-template.xlsx',
        data: base64,
        directory: Directory.Cache,
      });
      await Share.share({ title: 'SRM Suite blank student sheet', url: written.uri });
    } catch {
      setTemplateError('Could not open the share sheet — try again, or download it from a browser instead.');
    }
  };

  // Lets an admin back up or move a sheet connection between devices without retyping the
  // script URL/API key. Exports exactly what's currently in the form (not necessarily saved
  // yet), so you can review/tweak before exporting.
  const buildConfigExport = () =>
    JSON.stringify(
      {
        srmSuiteConnection: 1 as const,
        orgName: orgName.trim(),
        scriptUrl: scriptUrl.trim(),
        apiKey: apiKey.trim(),
        countryCode: countryCode.replace(/\D/g, '') || '94',
        nationalLength: Math.max(4, Math.min(15, Number(nationalLength) || 9)),
      },
      null,
      2,
    );

  const exportFilename = () => {
    const slug = orgName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return `${slug || 'srm-suite'}-connection.json`;
  };

  const handleExportConfig = async () => {
    setConfigMessage(null);
    const json = buildConfigExport();
    const filename = exportFilename();
    if (Capacitor.isNativePlatform()) {
      try {
        const written = await Filesystem.writeFile({ path: filename, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
        await Share.share({ title: 'SRM Suite Sheet connection', url: written.uri });
      } catch {
        setConfigMessage({ state: 'error', text: 'Could not open the share sheet — try again.' });
      }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    setConfigMessage(null);
    try {
      const parsed = JSON.parse(await file.text());
      if (typeof parsed !== 'object' || parsed === null || typeof parsed.scriptUrl !== 'string') {
        throw new Error('not a connection file');
      }
      setOrgName(typeof parsed.orgName === 'string' ? parsed.orgName : '');
      setScriptUrl(parsed.scriptUrl);
      setApiKey(typeof parsed.apiKey === 'string' ? parsed.apiKey : '');
      setCountryCode(typeof parsed.countryCode === 'string' ? parsed.countryCode : '94');
      setNationalLength(String(Number(parsed.nationalLength) || 9));
      setTestState({ state: 'idle' });
      setConfigMessage({ state: 'ok', text: 'Loaded — review the fields below, then Save to connect.' });
    } catch {
      setConfigMessage({ state: 'error', text: 'That file is not a valid SRM Suite connection export.' });
    }
  };

  const describeError = (err: unknown) =>
    err instanceof ApiError ? err.message : 'Could not reach that URL.';

  const handleTest = async () => {
    setTestState({ state: 'testing' });
    try {
      await pingScript(scriptUrl.trim(), apiKey.trim());
      setTestState({ state: 'ok', message: 'Connected successfully.' });
    } catch (err) {
      setTestState({ state: 'error', message: describeError(err) });
    }
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const length = Math.max(4, Math.min(15, Number(nationalLength) || 9));
    setOrgConfig({
      orgName: orgName.trim(),
      scriptUrl: scriptUrl.trim(),
      apiKey: apiKey.trim(),
      countryCode: countryCode.replace(/\D/g, '') || '94',
      nationalLength: length,
    });
    setSaved(true);
    setTimeout(onClose, 650);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-start">
      <div className="absolute inset-0 animate-fade-in bg-slate-900/60" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="settings-panel relative flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-white dark:bg-slate-900 shadow-2xl"
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-100 dark:border-slate-700 px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))]">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300">
            <Settings2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="settings-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Settings &amp; connection
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isLive ? 'Connected' : 'Not connected yet'} — this device only, nothing is built into the app.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
          <section aria-labelledby="appearance-title" className="border-b border-slate-100 dark:border-slate-700 px-5 py-4">
            <h3 id="appearance-title" className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">Appearance</h3>
            <div className="flex items-center gap-3">
              <Moon className="h-5 w-5 shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
              <div className="flex-1">
                <label id="dark-mode-label" htmlFor="dark-mode-toggle" className="text-sm font-semibold text-slate-800 dark:text-slate-100">Dark mode</label>
                <p id="dark-mode-description" className="text-xs text-slate-500 dark:text-slate-400">Saved on this device. Applies immediately.</p>
              </div>
              <button id="dark-mode-toggle" type="button" role="switch" aria-checked={darkMode} aria-labelledby="dark-mode-label" aria-describedby="dark-mode-description" onClick={() => setDarkMode(!darkMode)} className="flex min-h-touch min-w-touch items-center justify-center rounded-lg">
                <span className={cn('flex h-7 w-12 items-center rounded-full px-1 transition-colors', darkMode ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-600')}>
                  <span className={cn('h-5 w-5 rounded-full bg-white shadow-sm transition-transform', darkMode && 'translate-x-5')} />
                </span>
              </button>
            </div>
          </section>
          <div className="border-b border-slate-100 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60 px-5 py-4">
            <button
              type="button"
              onClick={() => setInstructionsOpen((v) => !v)}
              aria-expanded={instructionsOpen}
              className="flex w-full items-center gap-2 text-left text-sm font-bold text-slate-800 dark:text-slate-100"
            >
              <ListChecks className="h-4 w-4 shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
              First time setting this up?
              <span className="ml-auto text-xs font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">
                {instructionsOpen ? 'Hide steps' : 'Show steps'}
              </span>
            </button>

            {instructionsOpen && (
              <div className="mt-3">
                <a
                  href={BLANK_TEMPLATE_URL}
                  download="srm-suite-blank-template.xlsx"
                  onClick={(e) => {
                    if (!Capacitor.isNativePlatform()) return;
                    e.preventDefault();
                    void handleDownloadTemplate();
                  }}
                  className="flex min-h-touch items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98]"
                >
                  <Download className="h-5 w-5" aria-hidden="true" />
                  Download blank student sheet (.xlsx)
                </a>
                {templateError && (
                  <p className="mt-2 flex items-start gap-1.5 text-sm font-medium text-rose-700 dark:text-rose-300" role="alert">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {templateError}
                  </p>
                )}

                <ol className="mt-4 space-y-3">
                  {SETUP_STEPS.map((step, i) => (
                    <li key={step.title} className="flex gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-900/60 text-xs font-bold text-brand-700 dark:text-brand-300">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{step.title}</p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{step.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="mt-4 flex flex-wrap gap-2">
                  <a
                    href={CODE_GS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-touch items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 px-3.5 text-sm font-semibold text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileCode className="h-4 w-4 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                    Code.gs <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                  </a>
                  <a
                    href={REGISTRATION_GS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-touch items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 px-3.5 text-sm font-semibold text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileCode className="h-4 w-4 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                    Registration.gs (optional) <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                  </a>
                  <a
                    href={APPS_SCRIPT_GUIDE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-touch items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 px-3.5 text-sm font-semibold text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                    Apps Script guide <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                  </a>
                </div>
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Registration.gs adds a Google Form that registers a student, generates their QR code and adds them
                  to the sheet automatically. Optional — you can add students by editing the sheet directly instead.
                </p>
              </div>
            )}
          </div>

          <form onSubmit={handleSave} className="px-5 py-4">
            <label className="block">
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Organization name</span>
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Elpitiya Divisional Office"
                className="mt-1.5 min-h-touch w-full rounded-xl border-0 bg-slate-50 dark:bg-slate-950 px-3.5 text-base shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600"
              />
              <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Shown in the app header.</span>
            </label>

            <label className="mt-4 block">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <Database className="h-4 w-4 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                Apps Script web app URL
              </span>
              <input
                type="url"
                value={scriptUrl}
                onChange={(e) => {
                  setScriptUrl(e.target.value);
                  setTestState({ state: 'idle' });
                }}
                placeholder="https://script.google.com/macros/s/.../exec"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className="mt-1.5 min-h-touch w-full rounded-xl border-0 bg-slate-50 dark:bg-slate-950 px-3.5 font-mono text-sm shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600"
              />
              <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                From Deploy → New deployment → Web app in your sheet's Apps Script editor (see the steps above).
              </span>
            </label>

            <label className="mt-4 block">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <KeyRound className="h-4 w-4 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                API key <span className="font-normal text-slate-400 dark:text-slate-400">(optional)</span>
              </span>
              <input
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestState({ state: 'idle' });
                }}
                placeholder="Only if your deployment set one"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className="mt-1.5 min-h-touch w-full rounded-xl border-0 bg-slate-50 dark:bg-slate-950 px-3.5 font-mono text-sm shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600"
              />
            </label>

            <div className="mt-3">
              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={!scriptUrl.trim() || testState.state === 'testing'}
                className="flex min-h-touch items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-4 text-sm font-semibold text-slate-700 dark:text-slate-200 transition hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                {testState.state === 'testing' ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Database className="h-4 w-4" aria-hidden="true" />
                )}
                Test connection
              </button>
              {testState.state === 'ok' && (
                <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300" role="status">
                  <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {testState.message}
                </p>
              )}
              {testState.state === 'error' && (
                <p className="mt-2 flex items-start gap-1.5 text-sm font-medium text-rose-700 dark:text-rose-300" role="alert">
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {testState.message}
                </p>
              )}
            </div>

            <div className="mt-5 border-t border-slate-100 dark:border-slate-700 pt-4">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <Phone className="h-4 w-4 text-slate-400 dark:text-slate-400" aria-hidden="true" />
                Phone number format
              </span>
              <div className="mt-1.5 flex gap-2">
                <label className="flex-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Country dialing code</span>
                  <input
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="94"
                    inputMode="numeric"
                    className="mt-1 min-h-touch w-full rounded-xl border-0 bg-slate-50 dark:bg-slate-950 px-3.5 text-base shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600"
                  />
                </label>
                <label className="w-28">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Digits (no code)</span>
                  <input
                    value={nationalLength}
                    onChange={(e) => setNationalLength(e.target.value.replace(/\D/g, '').slice(0, 2))}
                    placeholder="9"
                    inputMode="numeric"
                    className="mt-1 min-h-touch w-full rounded-xl border-0 bg-slate-50 dark:bg-slate-950 px-3.5 text-base shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600"
                  />
                </label>
              </div>
              <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                Used for tel: and WhatsApp links. Default is Sri Lanka (94, 9 digits) — change for your country.
              </span>
            </div>

            <div className="mt-5 border-t border-slate-100 dark:border-slate-700 pt-4">
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Backup this connection</span>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Export the fields above as a file to move this connection to another device, or re-import it here
                later. It contains your API key — keep it as private as the sheet itself.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportConfig()}
                  disabled={!scriptUrl.trim()}
                  className="flex min-h-touch items-center justify-center gap-2 rounded-xl bg-white dark:bg-slate-900 px-4 text-sm font-semibold text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-700 transition hover:bg-slate-50 dark:hover:bg-slate-950 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex min-h-touch items-center justify-center gap-2 rounded-xl bg-white dark:bg-slate-900 px-4 text-sm font-semibold text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-700 transition hover:bg-slate-50 dark:hover:bg-slate-950"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Import
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void handleImportFile(file);
                  }}
                />
              </div>
              {configMessage && (
                <p
                  className={cn(
                    'mt-2 flex items-start gap-1.5 text-sm font-medium',
                    configMessage.state === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300',
                  )}
                  role={configMessage.state === 'ok' ? 'status' : 'alert'}
                >
                  {configMessage.state === 'ok' ? (
                    <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  {configMessage.text}
                </p>
              )}
            </div>

            <div className="mt-6 flex flex-col gap-2">
              <button
                type="submit"
                className={cn(
                  'flex min-h-touch items-center justify-center gap-2 rounded-xl px-5 font-bold text-white shadow-sm transition active:scale-[0.98]',
                  saved ? 'bg-emerald-600' : 'bg-brand-600 hover:bg-brand-700',
                )}
              >
                {saved ? <CircleCheck className="h-5 w-5" aria-hidden="true" /> : null}
                {saved ? 'Saved' : 'Save'}
              </button>
              {username && (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-3 ring-1 ring-slate-200 dark:ring-slate-700">
                  <span className="text-sm text-slate-600 dark:text-slate-300">
                    Signed in as <span className="font-semibold text-slate-900 dark:text-slate-100">{username}</span>
                  </span>
                  <button
                    type="button"
                    onClick={logout}
                    className="flex min-h-touch items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Log out
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
