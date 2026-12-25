// Service worker R-Trans PWA: cache vỏ app để mở offline.
// Gói dữ liệu người dùng tải lưu trong IndexedDB (không qua SW),
// manifest/gói trên trang luôn lấy bản mới nhất khi có mạng.
const CACHE = "rtrans-shell-v1";
const SHELL = ["./", "./index.html", "./manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Manifest dữ liệu: mạng trước, rớt mạng mới dùng bản cache (chỉ cache khi OK).
  // Gói dữ liệu (.entries.json.gz) đã lưu trong IndexedDB nên không nhân đôi vào SW cache.
  if (url.pathname.includes("/data/")) {
    if (url.pathname.endsWith(".entries.json.gz")) {
      event.respondWith(fetch(event.request));
      return;
    }
    event.respondWith(
      fetch(event.request)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => caches.match(event.request)),
    );
    return;
  }
  // Vỏ app + asset: cache trước, cập nhật nền.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
