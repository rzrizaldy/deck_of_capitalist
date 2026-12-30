// Keeps the game opening on a weak or missing connection. The page itself always comes from
// the network first, so a new release shows up on the next visit.
const CACHE = 'deck-1';
// Script tags and plain fetches send different headers but want the same file.
const SAME = { ignoreVary: true };
const build = path => path.match(/^(.*\/assets\/[\w.]+?)-[\w-]{8}\.(js|css)$/);

// The host answers unknown paths with the page itself; never store that as an asset.
const storable = (response, page) => response.status === 200 && response.type === 'basic' &&
  (page || !(response.headers.get('content-type') || '').includes('text/html'));

async function store(request, response, page = false) {
  if (!storable(response, page)) return;
  const cache = await caches.open(CACHE);
  const mine = build(new URL(request.url ?? request, location).pathname);
  if (mine) {
    for (const old of await cache.keys()) {
      const other = build(new URL(old.url).pathname);
      if (other && other[1] === mine[1] && other[2] === mine[2] && old.url !== (request.url ?? request)) await cache.delete(old, SAME);
    }
  }
  await cache.put(request, response);
}

// The city and share screens load their code later. Save it up front, or they fail offline.
async function saveCode(html) {
  const cache = await caches.open(CACHE);
  const names = text => [...new Set(text.match(/[\w.]+-[\w-]{8}\.(?:js|css)\b/g) ?? [])].map(name => new URL('./assets/' + name, location).href);
  const get = async url => {
    const saved = await cache.match(url, SAME);
    if (saved) return saved;
    const response = await fetch(url);
    await store(url, response.clone());
    return response;
  };
  const entry = names(html);
  const code = await Promise.all(entry.map(url => get(url).then(response => response.text())));
  await Promise.all(names(code.join('\n')).filter(url => !entry.includes(url)).map(url => get(url).catch(() => {})));
}
async function savePage(response) {
  const html = await response.clone().text();
  await store(new URL('./', location).href, response, true);
  await saveCode(html);
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(fetch('./', { cache: 'no-cache' }).then(savePage).catch(() => {}));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('deck-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

// Files loaded before this worker took over.
self.addEventListener('message', event => {
  if (!Array.isArray(event.data)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of event.data) {
      if (new URL(url).origin !== location.origin || url.endsWith('.mp4') || await cache.match(url, SAME)) continue;
      await fetch(url).then(response => store(url, response)).catch(() => {});
    }
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || request.headers.has('range') || url.pathname.endsWith('.mp4')) return;
  if (request.mode === 'navigate') {
    const home = new URL('./', location).href;
    event.respondWith(fetch(request).then(response => {
      event.waitUntil(savePage(response.clone()).catch(() => {}));
      return response;
    }).catch(async () => (await caches.match(home, SAME)) ?? Response.error()));
    return;
  }
  if (!url.pathname.includes('/assets/')) return;
  event.respondWith((async () => {
    const saved = await caches.match(request, SAME);
    if (saved && build(url.pathname)) return saved; // The name changes with the content.
    const fresh = fetch(request).then(response => {
      event.waitUntil(store(request, response.clone()));
      return response;
    });
    if (!saved) return fresh;
    event.waitUntil(fresh.catch(() => {}));
    return saved;
  })());
});
