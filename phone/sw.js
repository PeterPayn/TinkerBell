// Offline cache for Pocket Spark. The deploy workflow replaces "dev" with the
// commit id, so every deploy gets a fresh cache.
const VERSION = "dev";
const CACHE = "pocket-spark-" + VERSION;
const FILES = [
  "./", "index.html", "style.css", "app.js", "frames.js", "snooze.js", "qr.js", "jsqr.js",
  "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
