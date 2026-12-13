// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
/* Build-time placeholders are replaced after Vite writes the complete dist directory. */
const entries = __PRECACHE_FILES__
const prefix = 'vector-field:' + self.registration.scope + ':'
const name = prefix + '__PRECACHE_VERSION__'
const absolute = path => new URL(path, self.registration.scope).href
const urls = new Set(Object.keys(entries).map(absolute))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name)
    // A 200 HTML fallback for a missing chunk must also fail installation.
    for (const [path, expected] of Object.entries(entries)) {
      const url = absolute(path)
      const response = await fetch(url, {cache:'reload'})
      if (!response.ok) throw new Error('Precache failed: ' + path)
      const bytes = await response.clone().arrayBuffer()
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
      const actual = Array.from(hash, byte => byte.toString(16).padStart(2,'0')).join('')
      if (actual !== expected) throw new Error('Precache content mismatch: ' + path)
      await cache.put(url,response)
    }
  })().catch(async error => { await caches.delete(name); throw error }))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const openPages = await self.clients.matchAll({type:'window',includeUncontrolled:true})
    for (const key of openPages.length > 1 ? [] : await caches.keys()) {
      if (key.startsWith(prefix) && key !== name) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') { event.waitUntil(self.skipWaiting()); return }
  if (event.data !== 'check-cache' || !event.ports[0]) return
  event.waitUntil((async () => {
    const cache = await caches.open(name)
    const present = new Set((await cache.keys()).map(req => req.url))
    event.ports[0].postMessage([...urls].every(url => present.has(url)))
  })())
})
self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return
  let url = req.url
  if (req.mode === 'navigate') {
    // Hash routes and language queries resolve to the application or legal page.
    // Leave unrelated pages served under the same scope untouched.
    const entry = new URL(url)
    entry.search = ''
    entry.hash = ''
    if (entry.href === self.registration.scope || entry.href === absolute('index.html'))
      url = absolute('index.html')
    else if (entry.href === absolute('legal.html')) url = entry.href
    else return
  }
  if (!urls.has(url)) {
    if (new URL(url).pathname.includes('/assets/')) event.respondWith((async () => {
      for (const key of await caches.keys()) {
        if (!key.startsWith(prefix) || key === name) continue
        const old = await (await caches.open(key)).match(req)
        if (old) return old
      }
      return fetch(req)
    })())
    return
  }
  event.respondWith(caches.open(name).then(async cache => (await cache.match(url)) || fetch(req)))
})
