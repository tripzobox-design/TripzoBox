import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const offlineShell: Plugin = {
  name: 'tripzobox-offline-shell',
  generateBundle(_options, bundle) {
    // Only precache core shell assets; lazy route chunks are cached dynamically on first navigation
    const coreAssets = Object.keys(bundle)
      .filter((name) => {
        if (/^assets\/(?:index|vendor-react|vendor-icons)-.+\.js$/.test(name)) return true;
        if (/^assets\/index-.+\.css$/.test(name)) return true;
        return false;
      })
      .map((name) => '/' + name);
    const files = ['/index.html', '/', '/favicon.png', '/logo.png', '/logo-icon.png', ...coreAssets];
    const fingerprint = coreAssets.join('|').slice(0, 64);
    const cacheName = 'tripzobox-shell-' + Buffer.from(fingerprint).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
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
    event.respondWith(fetch(request).catch(() => caches.match('/index.html').then(response => response || new Response('Open Tripzobox online once to enable offline access.', {status: 503}))));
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
