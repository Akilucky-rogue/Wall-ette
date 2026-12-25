// Which npm packages' code is really in what we ship, for the open-source
// notices (assets/open-source, scripts/open-source.py):
//   appPackages()   the app's own bundle, both of its pages (esbuild, a second)
//   sitePackages()  the website's pages as browsers get them (a full build)
// Run it to print both: node scripts/open-source-web.mjs
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageOf = file => /node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/.exec(file.replace(/\\/g, '/'))?.[1];

export const appPackages = async () => {
  const assets = [];
  const r = await build({
    absWorkingDir: ROOT, entryPoints: ['index.tsx', 'background/capture.ts'], outdir: join(tmpdir(), 'wallette-open-source'),
    bundle: true, splitting: true, minify: true, write: false, metafile: true, format: 'esm', platform: 'browser', target: 'es2022', logLevel: 'silent',
    define: {
      'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true', 'import.meta.env.MODE': '"production"', 'import.meta.env.BASE_URL': '"/"', 'process.env.NODE_ENV': '"production"',
      __APP_VERSION__: '"0"', __APP_BUILD__: '1', __WEB_BUILD__: '"0"', __QA_BUILD__: 'false', __IOS_CRASH_REPORTS__: 'true',
    },
    loader: { '.css': 'empty', '.png': 'empty', '.jpg': 'empty', '.webp': 'empty', '.svg': 'empty', '.woff2': 'empty' },
    plugins: [{
      name: 'files-by-address',
      setup(b) {
        b.onResolve({ filter: /\?(raw|url|inline)$/ }, a => { assets.push(a.path); return { path: a.path, namespace: 'by-address' }; });
        b.onLoad({ filter: /.*/, namespace: 'by-address' }, () => ({ contents: 'export default ""' }));
      },
    }],
  });
  const found = new Set();
  for (const out of Object.values(r.metafile.outputs)) for (const [file, { bytesInOutput }] of Object.entries(out.inputs)) {
    const name = packageOf(file);
    if (name && bytesInOutput) found.add(name);
  }
  // Files taken whole, by their address: pdf.js's worker.
  for (const path of assets) if (!/^[./]/.test(path)) found.add(packageOf(`node_modules/${path}`));
  return [...found].sort();
};

export const sitePackages = async () => {
  const { createBuilder } = await import(pathToFileURL(join(ROOT, 'site/node_modules/vite/dist/node/index.js')).href);
  const found = new Set();
  const was = process.cwd();
  process.chdir(join(ROOT, 'site'));
  try {
    const builder = await createBuilder({
      root: join(ROOT, 'site'), logLevel: 'error',
      plugins: [{
        name: 'packages', enforce: 'post',
        generateBundle(_, bundle) {
          if (this.environment.name !== 'client') return;
          for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk') for (const [file, m] of Object.entries(chunk.modules)) {
            const name = packageOf(file.replace(/\0/g, ''));
            if (name && m.renderedLength) found.add(name);
          }
        },
      }],
    });
    await builder.buildApp();
  } finally {
    process.chdir(was);
  }
  return [...found].sort();
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await appPackages();
  const site = process.argv.includes('--app') ? [] : await sitePackages();
  console.log(JSON.stringify({ app, site }));
  process.exit(0);
}
