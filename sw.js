/* NIMB service worker — офлайн-оболонка й інсталяція PWA.
   Навігація → network-first з фолбеком на кеш. Свої статики → stale-while-revalidate.
   Чужі домени (Supabase, CDN, шрифти, погода) не перехоплюємо.
   Бампни NIMB_VERSION у version.js — старий кеш видалиться сам. */
importScripts("version.js");
const CACHE = "nimb-v" + NIMB_VERSION;
const SHELL = [".", "index.html", "style.css", "vendor/supabase.min.js", "version.js", "config.js", "store.js", "tags.js", "env.js", "charts.js", "pdf.js", "vendor/report-font.js", "app.js", "manifest.json", "favicon/icon.svg", "favicon/icon-192.png", "favicon/icon-512.png", "favicon/icon-maskable-512.png", "favicon/icon-180.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
/* ---------- сповіщення ---------- */
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  const opt = { body: d.body || "", tag: d.tag || "nimb", icon: "favicon/icon-192.png", lang: "uk", data: { url: d.url || "./", id: d.id } };
  // Кнопки показують Android і десктоп. На iPhone тап відкриває питання в застосунку.
  if (d.type === "relief") opt.actions = [{ action: "yes", title: "Так" }, { action: "no", title: "Ні" }];
  e.waitUntil(self.registration.showNotification(d.title || "NIMB", opt));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { url, id } = e.notification.data || {};
  const to = new URL((url || "./") + (id && e.action ? "&answer=" + e.action : ""), self.registration.scope);
  if (to.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const c = list.find((x) => x.url.startsWith(self.registration.scope));
    if (c) { c.postMessage({ nimb: "open", hash: to.hash }); return c.focus(); }
    return self.clients.openWindow(to.href);
  }));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => { caches.open(CACHE).then((c) => c.put("index.html", res.clone())); return res; })
      .catch(() => caches.match("index.html").then((r) => r || caches.match("."))));
    return;
  }
  e.respondWith(caches.match(req).then((cached) => {
    const net = fetch(req).then((res) => { caches.open(CACHE).then((c) => c.put(req, res.clone())); return res; }).catch(() => cached);
    return cached || net;
  }));
});
