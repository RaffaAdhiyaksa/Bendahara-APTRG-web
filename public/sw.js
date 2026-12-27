// Hanya untuk notifikasi. Tidak menyimpan halaman atau data apa pun di perangkat.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* Browser tetap mewajibkan satu notifikasi. */ }
  e.waitUntil(self.registration.showNotification(d.title || "APTRG Finance", { body: d.body || "Ada kabar baru. Buka aplikasinya.", tag: d.tag, icon: "/images/ikon-192.png", badge: "/images/lencana-96.png", lang: "id", data: { url: d.url } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // Hanya alamat di situs ini.
  const url = new URL(e.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => new URL(c.url).pathname === url.pathname);
    // Halamannya mengambil data terbaru sendiri begitu tampil lagi (RefreshOnReturn).
    return open ? open.focus() : self.clients.openWindow(url.href);
  })());
});
