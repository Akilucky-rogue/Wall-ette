
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/app/ErrorBoundary';
import { AppFailed } from './components/app/Failed';
// The brand's type, bundled with the app so it shows offline, never holds up
// the first paint and asks nothing of anyone else (brand kit: Manrope
// headings, Inter text). The icons' font is in styles.css.
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './styles.css';
import { initTheme } from './utils/theme';
import { markPlatform } from './utils/platform';
import { initCrashReports, reportProblem } from './services/crashReports';
import { onRefused } from './services/cloudSaves';
import { askBeforeLosingChanges } from './services/session';
import { clearLeftovers, KEEPING } from './services/thisComputer';

// Apply the stored theme before first paint (no flash of default palette).
initTheme();
// The platform's layout rules (index.html), also before the first paint.
markPlatform();
// Icons stay hidden until their font is here, so their names never flash as
// text (index.html). If it can't load, the names show.
const iconsReady = () => document.documentElement.classList.add('icons-ready');
if (document.fonts) document.fonts.load("24px 'Material Symbols Outlined'").then(iconsReady, iconsReady);
else iconsReady();

// Crash reports (Android): WebView errors, and changes the cloud refused, as
// their kind and error code only (audit M4).
initCrashReports();
onRefused((key, code) => reportProblem('Cloud write refused', { code, change: key.split(':')[0] }));

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
const start = () => root.render(
  <React.StrictMode>
    <ErrorBoundary where="app" fallback={() => <AppFailed />}>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

// On a computer that isn't theirs, what earlier versions left goes first
// (services/thisComputer.ts). Only a start that found something waits for it.
const cleared = clearLeftovers().then(again => { if (again) window.location.reload(); return again; });
if (KEEPING === 'waiting') void cleared.then(again => { if (!again) start(); });
else start();
askBeforeLosingChanges();
