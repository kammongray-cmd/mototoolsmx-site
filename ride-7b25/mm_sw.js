// Export replaces this marker with the exact same-origin assets and their integrity hashes.
const assets = {"version": "effa2f9d11a037c6d7f1", "files": {"index.html": "sha256-A4UKOj0S/V6dBIcspGldBi0c2+X2w5q0yG8kwS8K5IQ=", "index.js": "sha256-M8lMsxdfMzO4Lio75ejob3eYbwqiBCsWMfY2ek5btro=", "index.pck": "sha256-Lo4k2N5Ltwg5TWwzO76m7uN1/FJnM98W0kEPh1G3GuA=", "index.wasm": "sha256-/HRnnjuX92h4lH/NT74SaMv6YYgYKi4zu8P13Jv6V9A=", "mm_theme.js": "sha256-DrjzNBT1nB0yKSIEL9MXHPJ4W71wCO9CIrsUCH8DBf0=", "mm_audio.js": "sha256-KE7XR3nih021s2kpTaeAAaL7j5Y7Icn5OraGNAumqV4=", "mm_offline.js": "sha256-6sdY05L+7XqloISZn4y455kaFL2VtGT1SveBjuNsp+I=", "index.apple-touch-icon.png": "sha256-AdT2PlJZQeBs509Rh9rQMNIKjVKgfONlrk6Ur5ejsfU=", "index.icon.png": "sha256-rTw1rQ+s9IfGGCBL2Y21QwNPyVIk6tx/CMep/zjVs7U=", "index.png": "sha256-PLRJXAuY375LZjy/K2g2RzVyM5vrZtkCNniTFipwvg4=", "index.audio.worklet.js": "sha256-W0dqnJzmQsDuQlZDbRvDHZw4+GisoPmo4qV8GNLewqM=", "index.audio.position.worklet.js": "sha256-vjOYW8cWDWv5ZG8lnNhrJZzWewLMspfuXET4rIQye8g=", "manifest.json": ""}};
const prefix = 'mesquite-mini-offline-';
const cacheName = prefix + assets.version;
const urls = new Set(Object.keys(assets.files).map(path => new URL(path, self.registration.scope).href));

const staging = 'mesquite-mini-first-load';

// Check one response at a time. Never trust an older or partial staging cache.
async function promote(cache, stage, url, integrity) {
  try {
    const response = await stage.match(url);
    if (!response || response.status !== 200) return false;
    const hash = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
    if ('sha256-' + btoa(String.fromCharCode(...new Uint8Array(hash))) !== integrity) return false;
    await cache.put(url, response);
    return true;
  } catch (_) {
    return false;
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // This version-specific cache is private until the entire install resolves.
    // On an upgrade the existing active worker keeps its own immutable cache.
    const cache = await caches.open(cacheName);
    try {
      const stage = await caches.has(staging) ? await caches.open(staging) : null;
      const requests = [];
      for (const [path, integrity] of Object.entries(assets.files)) {
        const url = new URL(path, self.registration.scope);
        if (stage && (path === 'index.wasm' || path === 'index.pck') &&
            await promote(cache, stage, url, integrity)) continue;
        requests.push(new Request(url, {cache: 'reload', credentials: 'omit', redirect: 'error', integrity}));
      }
      await cache.addAll(requests);
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    } finally {
      await caches.delete(staging).catch(() => {});
    }
  })());
});

// Keep the previous cache through activation. Only a successful boot of this
// exact version may retire it, and never delete another update being staged.
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = req.url === self.registration.scope ? new URL('index.html', req.url).href : req.url;
  if (!urls.has(url)) return;
  event.respondWith(caches.open(cacheName).then(cache => cache.match(url))
    .catch(() => null).then(response => response || fetch(req)));
});

self.addEventListener('message', event => {
  const reply = value => event.ports[0]?.postMessage(value);
  if (event.data === 'mm-version') return reply(assets.version);
  if (event.data?.type === 'mm-booted' && event.data.version === assets.version) {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      if (self.registration.waiting || self.registration.installing) return;
      for (const key of keys) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      }
    })());
    return;
  }
  if (event.data === 'mm-activate') {
    event.waitUntil((async () => {
      const tabs = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
      const alone = tabs.length === 1 && tabs[0].id === event.source?.id;
      if (alone) await self.skipWaiting();
      reply(alone);
    })());
    return;
  }
  if (event.data !== 'mm-offline-check' || !event.ports[0]) return;
  event.waitUntil((async () => {
    let complete = false;
    try {
      const cache = await caches.open(cacheName);
      const keys = new Set((await cache.keys()).map(req => req.url));
      complete = Array.from(urls).every(url => keys.has(url));
    } finally {
      event.ports[0].postMessage(complete);
    }
  })());
});
