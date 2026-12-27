/* Wardrobe AI service worker — app-shell caching for a fast, installable PWA. */
const CACHE = "wardrobe-ai-v4";
const LOADING = "/static/loading.html";
const SHELL = [
  "/static/icons/icon.svg",
  "/static/manifest.webmanifest",
  LOADING,
];

const LOADING_FALLBACK = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Wardrobe AI</title>
<style>
  body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;
       background:#F4EFE8;color:#1C1917;font-family:system-ui,sans-serif;text-align:center;padding:24px}
  p{color:#78716C}
</style>
</head><body>
<main>
  <h1>Wardrobe AI</h1>
  <p>Waking up your closet. This can take about a minute.</p>
</main>
<script>
async function ready(){
  try{
    const res=await fetch("/health",{cache:"no-store",headers:{Accept:"application/json"}});
    if(!res.ok) return false;
    const data=await res.json();
    return data && data.status==="ok";
  }catch(e){ return false; }
}
(async function wait(){
  while(!(await ready())) await new Promise(r=>setTimeout(r,2000));
  location.reload();
})();
</script>
</body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

function isNavigate(req) {
  return req.mode === "navigate" || req.destination === "document";
}

function isWakeResponse(res) {
  if (!res) return true;
  if (res.status === 502 || res.status === 503 || res.status === 504) return true;
  const routing = (res.headers.get("X-Render-Routing") || "").toLowerCase();
  return routing.includes("hibernate") || routing.includes("wake") || routing.includes("pending");
}

async function loadingPage() {
  const cached = await caches.match(LOADING);
  if (cached) return cached;
  return new Response(LOADING_FALLBACK, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function openPage(req) {
  try {
    const res = await fetch(req);
    if (isWakeResponse(res)) return loadingPage();
    return res;
  } catch (e) {
    return loadingPage();
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Browser extensions cannot be written to Cache Storage.
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  if (url.origin === location.origin && isNavigate(req) && url.pathname !== LOADING) {
    event.respondWith(openPage(req));
    return;
  }

  // Always hit the network for pages, API, and app JS/CSS so tab navigation
  // does not serve a stale wardrobe.html / app.js (which broke delete + modal).
  const isAppAsset =
    url.origin === location.origin &&
    (url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/static/js/") ||
      url.pathname.startsWith("/static/css/") ||
      req.mode === "navigate" ||
      req.destination === "document");

  if (isAppAsset || url.origin !== location.origin) return;

  const isStatic =
    url.origin === location.origin && url.pathname.startsWith("/static/");

  if (isStatic) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
            return res;
          })
      )
    );
  }
});
