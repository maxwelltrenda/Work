// Service worker: only shows push notifications (no offline caching).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Inventory', {
    body: d.body || '',
    tag: d.tag,
    icon: '/app-icon-192.png',
    badge: '/app-icon-192.png',
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  // Stay on this app's own address.
  const target = url.origin === self.location.origin ? url : new URL('/' + url.hash, self.location.origin);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
    const same = list.filter((c) => new URL(c.url).origin === self.location.origin);
    // The app is already open on the same app (same path): bring it forward and tell it which page to show.
    // (Navigating an open window doesn't work on every phone, so the page changes its own address.)
    const open = same.find((c) => new URL(c.url).pathname === target.pathname);
    if (open) {
      await open.focus().catch(() => null);
      open.postMessage({ type: 'open', hash: target.hash || '#/' });
      return;
    }
    // Open on another app at this address (e.g. the Sunday app): try moving it there.
    for (const c of same) {
      try { const w = await c.navigate(target.href); if (w) return w.focus(); } catch { /* not allowed here */ }
    }
    return self.clients.openWindow(target.href);
  }));
});
