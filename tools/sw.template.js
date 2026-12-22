// Keeps the app working offline. It stores only this site's own public files: never the
// vault, a key, or anything from another site. Online, the newest file always wins.
const CACHE = "finsecretary-__VERSION__";
const FILES = __FILES__;
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith("finsecretary-") && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/bridge/")) return;
  e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === "navigate" && await caches.match("./")) || Response.error()));
});
