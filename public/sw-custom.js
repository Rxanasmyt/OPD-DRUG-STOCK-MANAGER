// Pulled into the auto-generated service worker via workbox.importScripts (see vite.config.ts)
// — vite-plugin-pwa's generateSW mode doesn't let you edit sw.js's own source, but importScripts
// runs this in the same worker context, so it can add event listeners generateSW itself has no
// hook for.
//
// Without this, tapping the "ยาใกล้หมดอายุ" notification (see src/utils/notify.ts) would do
// nothing but dismiss it in most browsers — no default "open the app" behavior exists unless a
// notificationclick listener explicitly asks for it. That's exactly the class of "I tapped it
// and nothing happened" bug this whole app has spent a long time hunting down elsewhere.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(self.registration.scope);
      return undefined;
    })
  );
});

// "แชร์" from LINE or the file manager to the installed app (share_target in the manifest): the files are parked for the page, which opens them as soon as
// somebody is signed in and takes each one out when it is done with it (src/utils/sharedFiles.ts). What an earlier share left waiting stays. Nothing leaves the phone.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'POST' || new URL(event.request.url).pathname !== new URL('share-target', self.registration.scope).pathname) return;
  event.respondWith((async () => {
    try {
      const files = (await event.request.formData()).getAll('files').filter((f) => typeof f !== 'string');
      const box = await caches.open('shared-files'), at = Date.now();
      await Promise.all(files.map((f, i) => box.put('shared-' + at + '-' + String(i).padStart(3, '0'), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name), 'x-at': String(at) } }))));
    } catch (e) { /* the app opens anyway; the file can still be attached by hand */ }
    return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
  })());
});
