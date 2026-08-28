// Minimal app-shell service worker for the Smart Drainage System PWA.
// Caches the core static files so the dashboard shell loads even offline
// (live sensor data still needs a connection, of course).

const CACHE_NAME = "drainage-system-shell-v1";
const APP_SHELL = [
    "./index.html",
    "./place.html",
    "./alerts.html",
    "./report.html",
    "./style.css",
    "./script.js",
    "./manifest.json",
    "./icon.svg"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
    );
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (event) => {
    // Network-first for API calls (always want fresh data), cache-first for the app shell
    if (event.request.url.includes("/api/")) return;

    event.respondWith(
        caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
});