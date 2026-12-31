// Keeps a copy of the site on the device, so it opens fast and works without internet.
const CACHE = 'blunderwise-1'
const FILES = [
  '/openings.json', '/icon.svg', '/logo-for-dark.svg', '/logo-for-light.svg',
  '/engine/stockfish-19-lite-single.js', '/engine/stockfish-19-lite-single.wasm',
]

// Saves the page together with the exact code it needs, and drops code from older versions.
async function savePage(response) {
  const html = await response.clone().text()
  const code = [...html.matchAll(/assets\/[\w.-]+\.(?:js|css)/g)].map((m) => '/' + m[0])
  if (!code.length) return
  const cache = await caches.open(CACHE)
  for (const file of code) if (!(await cache.match(file))) await cache.add(file)
  await cache.put('/', response)
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url)
    if (/^\/assets\/.*\.(js|css)$/.test(pathname) && !code.includes(pathname)) await cache.delete(url)
  }
}

async function fetchAndSave(request) {
  const response = await fetch(request)
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone())
  return response
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil((async () => {
    await (await caches.open(CACHE)).addAll(FILES)
    await savePage(await fetch('/', { cache: 'no-cache' }))
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  // Lists of games, signing in and the visitor counter always need the internet.
  if (request.method !== 'GET' || origin !== location.origin || /^\/(api|_vercel|__)\//.test(pathname)) return

  if (request.mode === 'navigate') {
    if (pathname !== '/') return
    // The newest version when online, the saved one when not.
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) event.waitUntil(savePage(response.clone()))
      return response
    }).catch(() => caches.match('/')))
  } else if (/^\/(assets|engine)\//.test(pathname)) {
    // These never change under the same name.
    event.respondWith(caches.match(request).then((saved) => saved || fetchAndSave(request)))
  } else {
    event.respondWith(fetchAndSave(request).catch(async () => (await caches.match(request)) || Response.error()))
  }
})