const CACHE = 'stokku-v6';

const CSS = ['base', 'layout', 'component', 'modal', 'grid', 'toolbar', 'ui-motion'];
const JS = ['storage', 'formula', 'search', 'share', 'excel', 'grid-core', 'grid-ui', 'grid-data',
  'grid-extra', 'grid-fix', 'drive', 'doctor', 'pin', 'keypad', 'formulabar', 'warnarumus', 'app', 'ui-motion', 'docs', 'note'];

const LOCAL = ['./', './index.html', './manifest.json', './icon-stokku-192.png', './icon-stokku-512.png']
  .concat(CSS.map(n => './css/' + n + '.css'), JS.map(n => './js/' + n + '.js'));

// Library & font dari CDN (versinya tetap, jadi aman disimpan)
const PDF = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const CDN = [
  'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
  'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js',
  PDF + 'pdf.min.js',
  PDF + 'pdf.worker.min.js'
];
const CDN_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // satu per satu: satu file hilang tidak menggagalkan semuanya
      .then(c => Promise.allSettled(LOCAL.concat(CDN).map(u => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('stokku-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const save = (req, res) => {
  if (res.ok || res.type === 'opaque') {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(req, copy));
  }
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // file dari menu Bagikan: simpan sementara, lalu buka aplikasi
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      const data = await req.formData();
      let file = data.get('file');
      const teks = data.get('text');
      if (!file && teks) file = new File([teks], 'Teks dibagikan.txt', { type: 'text/plain' });
      if (file) {
        const inbox = await caches.open('share-inbox');
        await inbox.put('./shared-file', new Response(file, {
          headers: { 'content-type': file.type, 'x-name': encodeURIComponent(file.name || 'file') }
        }));
      }
      return Response.redirect('./index.html', 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // CDN & font: ambil dari cache dulu
  if (CDN_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => save(req, res))));
    return;
  }
  // Domain lain (Google Drive, login) tidak disentuh
  if (url.origin !== location.origin) return;

  // File aplikasi: internet dulu supaya update langsung terpakai, cache kalau offline
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(res => save(req, res))
      .catch(async () =>
        (await caches.match(req)) ||
        (await caches.match(req, { ignoreSearch: true })) ||
        (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))
  );
});
