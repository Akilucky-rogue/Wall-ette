import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app's version comes from android/app/build.gradle, so the web code and
// the Android build can't disagree. Profile and the splash screen show it;
// "What's new" compares versionCodes. A build without it stops here rather
// than shipping version 0, which would replay old release notes.
const gradle = readFileSync(new URL('./android/app/build.gradle', import.meta.url), 'utf8');
const versionName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1];
const versionCode = Number(/versionCode\s+(\d+)/.exec(gradle)?.[1]);
if (!versionName || !Number.isInteger(versionCode) || versionCode < 1) {
  throw new Error('vite.config.ts: no versionCode/versionName in android/app/build.gradle');
}

// Each build's own id. The web app compares it with version.json, written
// next to it, to find out a tab is running code from before the last deploy
// (services/webVersion.ts).
const buildId = `${versionCode}-${Date.now().toString(36)}`;

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'wallette-version-json',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: `${JSON.stringify({ build: buildId, version: versionName })}\n`,
        });
      },
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(versionName),
    __APP_BUILD__: JSON.stringify(versionCode),
    __WEB_BUILD__: JSON.stringify(buildId),
    // The test build's web code (scripts/build-qa.mjs sets WALLETTE_QA=1):
    // never for a release, which `npm run android` rebuilds without it.
    __QA_BUILD__: JSON.stringify(process.env.WALLETTE_QA === '1'),
    // The iPhone app's web code, when the cloud build has put Firebase's
    // GoogleService-Info.plist in the app (.github/workflows/ios-build.yml
    // sets WALLETTE_IOS_CRASH_REPORTS=1 and checks the file got there): only
    // then may it send crash reports (services/crashReports.ts).
    __IOS_CRASH_REPORTS__: JSON.stringify(process.env.WALLETTE_IOS_CRASH_REPORTS === '1'),
  },
  server: {
    host: '0.0.0.0',
    port: 8080,
  },
  preview: {
    host: '0.0.0.0',
    port: 8080,
  },
  esbuild: {
    // Strip console.* and debugger statements from production bundles.
    // Preserve console.warn and console.error for actionable runtime issues.
    drop: ['debugger'],
    pure: ['console.log', 'console.info', 'console.debug', 'console.trace'],
  },
  build: {
    // Keep source maps off by default for smaller bundles; flip on for debugging.
    sourcemap: false,
    // Always clear stale hashed chunks from previous builds (audit Phase 4.4).
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        // Payments from your apps while the Android app is closed: a hidden
        // WebView loads it (background/capture.ts, CaptureRunner.java).
        capture: fileURLToPath(new URL('./capture.html', import.meta.url)),
      },
    },
  },
});