// Service worker: lets the site be added to the home screen and shows daily notifications. It does not cache pages.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'Divine Astroo', body: e.data ? e.data.text() : '' }; }
  const title = String(d.title || 'Divine Astroo').slice(0, 120);
  const opts = {
    body: String(d.body || '').slice(0, 300),
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || 'divine-astroo',
    data: { url: d.url || 'index.html' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const raw = (e.notification.data && e.notification.data.url) || 'index.html';
  let target;
  try { target = new URL(raw, self.registration.scope); } catch (x) { target = new URL('index.html', self.registration.scope); }
  // only open pages of this site
  if (target.origin !== self.location.origin) target = new URL('index.html', self.registration.scope);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if (c.url.split('#')[0] === target.href.split('#')[0] && 'focus' in c) { if ('navigate' in c) c.navigate(target.href); return c.focus(); }
    }
    return self.clients.openWindow(target.href);
  }));
});
