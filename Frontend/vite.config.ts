import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'

const offlineShell: Plugin = {
  name: 'tripzobox-offline-shell',
  generateBundle(_options, bundle) {
    // Precache shell assets + TravelVaultPage (for offline Emergency Access) dependency tree; other lazy routes cache on first visit
    const precacheSet = new Set<string>();
    const collectChunkDeps = (fileName: string) => {
      if (!fileName || precacheSet.has(fileName)) return;
      const item = bundle[fileName];
      if (!item) return;
      precacheSet.add(fileName);
      if (item.type === 'chunk') {
        item.imports.forEach(collectChunkDeps);
        if (item.viteMetadata?.importedCss) {
          item.viteMetadata.importedCss.forEach((css) => precacheSet.add(css));
        }
      }
    };

    for (const [name, item] of Object.entries(bundle)) {
      if (/^assets\/index-.+\.css$/.test(name)) {
        precacheSet.add(name);
      } else if (
        item.type === 'chunk' &&
        (item.isEntry || /^assets\/(?:index|vendor-react|vendor-icons|TravelVaultPage)-.+\.js$/.test(name))
      ) {
        collectChunkDeps(name);
      }
    }

    const coreAssets = Array.from(precacheSet).sort().map((name) => '/' + name);
    const files = Array.from(
      new Set(['/index.html', '/', '/favicon.png', '/logo.png', '/logo-icon.png', ...coreAssets])
    );
    const cacheName =
      'tripzobox-shell-' +
      createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const CACHE = ${JSON.stringify(cacheName)};
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('tripzobox-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match('/index.html', { ignoreSearch: true })
          .then(res => res || caches.match('/', { ignoreSearch: true }))
          .then(response => response || new Response('Open Tripzobox online once to enable offline access.', { status: 503 }))
      )
    );
  } else if (FILES.includes(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request, {ignoreSearch: true}).then(cached => cached || fetch(request).then(networkRes => {
        if (networkRes && networkRes.status === 200 && url.pathname.startsWith('/assets/')) {
          const copy = networkRes.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
        }
        return networkRes;
      }))
    );
  }
});
` });
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), offlineShell],
  server: {
    port: 5173,
    host: true
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-icons': ['lucide-react'],
          'vendor-motion': ['framer-motion'],
        },
      },
    },
  },
})
