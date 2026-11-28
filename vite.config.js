import { defineConfig } from 'vite';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const revision = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const template = readFileSync(new URL('./scripts/sw-template.js', import.meta.url), 'utf8');
const shell = ['manifest.webmanifest', 'radar-sites.json', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable.png', 'icons/apple-touch-icon.png'];

export default defineConfig({
  base: './',
  resolve: { alias: { 'node:zlib': new URL('./radar/gzip.js', import.meta.url).pathname } },
  optimizeDeps: { exclude: ['nexrad-level-2-data'] },
  worker: { format: 'es' },
  build: { target: 'safari16.4', sourcemap: false },
  plugins: [{
    name: 'versioned-pwa',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = [...new Set(['index.html', ...Object.keys(bundle), ...shell])].sort();
        const hash = createHash('sha256').update(JSON.stringify([files, revision, template])).digest('hex').slice(0, 16);
        const source = template.replace('__FILES__', JSON.stringify(files.map(file => './' + file)))
          .replace('__CACHE__', JSON.stringify('wxvector-shell-' + hash));
        this.emitFile({ type: 'asset', fileName: 'sw.js', source });
        this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ revision }) });
      },
    },
  }],
});
