// Lets Stratum open without a connection.
// While online, every file still comes from the website, so a new version shows straight away. The copies
// kept here are used only when the website can't be reached. Papers are kept by app.js, not here, and requests
// to other services (Crossref, PLOS, Elsevier, cdnjs) are left alone.
const CACHE = "stratum-1";
const FILES = [
  "/", "/app.js", "/journals.js", "/styles.css", "/theme.js", "/privacy.html", "/stratum-logo.svg",
  "/fonts/atkinson-hyperlegible-400-latin.woff2", "/fonts/atkinson-hyperlegible-400-italic-latin.woff2",
  "/fonts/atkinson-hyperlegible-700-latin.woff2", "/fonts/ibm-plex-mono-400-latin.woff2",
  "/fonts/literata-500-600-latin.woff2"
];

// one name per page, whatever the address looks like: /?x=1 is /, and Netlify shortens /privacy.html to /privacy
function nameOf(url) {
  if (url.pathname === "/index.html") return "/";
  return url.pathname === "/privacy" ? "/privacy.html" : url.pathname;
}

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("stratum-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/.netlify/")) return;
  e.respondWith(answer(e, nameOf(url)));
});

async function answer(e, name) {
  const cache = await caches.open(CACHE);
  if (name.startsWith("/fonts/")) { // fonts never change
    const kept = await cache.match(name, { ignoreVary: true });
    if (kept) return kept;
  }
  try {
    const res = await fetch(e.request);
    if (res.ok && !res.redirected) e.waitUntil(cache.put(name, res.clone()));
    return res;
  } catch (err) {
    const kept = await cache.match(name, { ignoreVary: true });
    if (kept) return kept;
    throw err;
  }
}
