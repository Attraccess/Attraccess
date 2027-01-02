import { cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { setupPrecaching } from './service-worker/caching';
import { clientsClaim } from 'workbox-core';
import { setupUpdateProgress } from './service-worker/progress';

declare let self: ServiceWorkerGlobalScope;

// An updated worker waits until a client sends SKIP_WAITING (see the message handler below),
// so the page can tell the user about the update instead of reloading under them.
clientsClaim();
cleanupOutdatedCaches();

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Workers released before the update prompt skipped waiting on their own, and their pages never send
// SKIP_WAITING. Replacing one of those must still skip waiting, or the update would wait until every tab
// is closed. Workers that know the prompt leave this marker behind when they activate.
const UPDATE_PROMPT_MARKER_CACHE = 'attraccess-sw-update-prompt-v1';
self.addEventListener('install', (event) => {
  if (!self.registration.active) return;
  event.waitUntil(
    caches
      .has(UPDATE_PROMPT_MARKER_CACHE)
      .then((hasMarker) => (hasMarker ? undefined : self.skipWaiting()))
      .catch(() => undefined),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.open(UPDATE_PROMPT_MARKER_CACHE).then(
      () => undefined,
      () => undefined,
    ),
  );
});

const wb_manifest = self.__WB_MANIFEST;
const precacheManifest = [...wb_manifest];

const ensurePrecached = (url: string) => {
  const alreadyIncluded = precacheManifest.some((entry) => {
    if (typeof entry === 'string') {
      return entry === url;
    }

    return entry.url === url;
  });

  if (!alreadyIncluded) {
    precacheManifest.push({ url, revision: null });
  }
};

ensurePrecached('index.html');
setupUpdateProgress(precacheManifest.map((entry) => (typeof entry === 'string' ? entry : entry.url)));
setupPrecaching(precacheManifest);

// Cache-first for pictures under /cdn/, and only when the page loads them as images: a document opened from /cdn
// must always come from the server with its current headers, never from this cache.
const CDN_IMAGE_CACHE = 'cdn-images-v2';
// Earlier workers cached every /cdn request, documents included, here. Drop it as soon as this worker installs, not
// only on activate: an older worker that waits for the update prompt keeps answering from it until then.
const LEGACY_CDN_CACHE = 'cdn-assets';
const dropLegacyCdnCache = (event: ExtendableEvent) => {
  event.waitUntil(
    Promise.resolve()
      .then(() => caches.delete(LEGACY_CDN_CACHE))
      .catch(() => false),
  );
};
self.addEventListener('install', dropLegacyCdnCache);
self.addEventListener('activate', dropLegacyCdnCache);
registerRoute(
  ({ url, request }) => url.pathname.startsWith('/cdn/') && request.destination === 'image',
  new CacheFirst({
    cacheName: CDN_IMAGE_CACHE,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 500,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

// A request marked `keepalive` is sent while its page goes away, such as the last save of a page that is reloaded.
// Left to the browser, Chromium passes it on from the page of a controlled client, which is gone by then, so the worker
// sends it itself. The routes here answer GET only, so none of them has answered it.
self.addEventListener('fetch', (event) => {
  if (event.request.keepalive && event.request.method !== 'GET')
    // eslint-disable-next-line no-restricted-syntax -- the request of the page is passed on as it is
    event.respondWith(fetch(event.request));
});

// Only handle navigation requests that aren't for API routes
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [
      /^\/api\/.*$/,
      /^\/api$/,
      /^\/docs\/.*$/,
      /^\/docs$/,
      /^\/cdn\/.*$/,
      /^\/_attractap_assets\/.*$/,
      /^\/_attractap_assets$/,
    ],
  }),
);

// Web Push: show incoming pushes as notifications.
// Payload shape (see api PushNotificationPayload): { title, body, url?, tag?, icon? }
interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  icon?: string;
}

self.addEventListener('push', (event) => {
  if (!event.data) {
    return;
  }

  let payload: PushPayload;
  try {
    payload = event.data.json() as PushPayload;
  } catch {
    payload = { body: event.data.text() };
  }

  event.waitUntil(
    self.registration.showNotification(payload.title ?? 'Attraccess', {
      body: payload.body,
      icon: payload.icon ?? '/icon-192.png',
      badge: '/badge-72.png',
      tag: payload.tag,
      data: { url: payload.url ?? '/' },
    }),
  );
});

// Clicking a notification focuses an existing app window (and navigates it) or opens a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const url = (event.notification.data as { url?: string } | undefined)?.url ?? '/';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

      const existingClient = windowClients.find((client) => 'focus' in client);
      if (existingClient) {
        await existingClient.focus();
        if ('navigate' in existingClient) {
          await existingClient.navigate(url);
        }
        return;
      }

      await self.clients.openWindow(url);
    })(),
  );
});
