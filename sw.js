// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
/* Build-time placeholders are replaced after Vite writes the complete dist directory. */
const entries = {"assets/App-DNYph020.css":"b0b13b9e1d74f2adf8dd58b2688937bbf99e87a61d7b30ff11a511285a67a671","assets/App-LadYHV5u.js":"a8129b7fec6845231960aedc26d35ead7340da1bb16219ad249f045a0481a165","assets/FormulaView-CY-A_P0p.js":"7cf87e7d394a5a46f02ef15ca3ead36f821e3220043befa3bb0dcc55a00e5abc","assets/VolumePanel-7PIjVURr.js":"6ca9c902df6a9f8889dd1ce0375f63a594d3765427200b228f1a5e99d4f2880a","assets/codemirror-CvjOI1JR.js":"b370f05f3f5413124fca5529fdf0a444de46f08963ee33d46bc10004fe118bf0","assets/defaults-DU_1UNEk.js":"6fa5389d98c8476a758e94ec57b4686e6b2e60fd2943f36db9ed9c5d1980fecd","assets/exchange-MuyBSlNb.js":"4f9425623661a09156c0356168ae04bbd02a0f2dadb39aa50b3ed84dfc0d7853","assets/exhibits-BeLPGkyW.js":"0ddc77f11757365494d0e3c8c450e2bb5e3e85cf678690b57dcc53b9554f7bba","assets/film.worker-DNjqmZRq.js":"c55f5ac5f9e7a4e2ec24c67e56ff436556b8c84d796b2387e4ff38ff95adc8a7","assets/index-CVJp0PYT.js":"14193ea792d21b8c63a6a0643f2d6c0bd94a196e0a7851d70f778b5274e764d2","assets/index-DVFDdg7j.css":"229af5785347ef3e9890af2f82fd981b5ca587d6242f12536e3bd59ef9d541ba","assets/mathlive-ugD_SII4.js":"2ee7dedfebe26dbef540d5c63d30be055b63294be7bb1cfc5718416945b04968","assets/motion.worker-C6F25YKf.js":"563c0dbc5f40c273a8d1008d491b1586df117aa5f45d99c7dab66ff333e20c2e","assets/presets-CBIEB95H.js":"6746e03b86b3962d506eb60dacc33bf333d6e807267ebdc4083e4d908a48152e","assets/sample.worker-DCinrzVG.js":"754fbbbdc20b8f5cfb056e679e087c676fc9d767cc82beeffffdf4e55e820c02","assets/sequence.worker-CoPArx2R.js":"c7e34cde4cd119f6c1e4d529a5106b964960e6942de5d1561114709c4c929461","assets/share-B2UHN0YL.js":"190017fb0e74a707cd1b2ff2b6d63443b0165b771baefca7812c157bb9adcd22","assets/three-Bk2gipt2.js":"b57601e9e7f7d5426c2697af8f56af4230a6e1debe8a68a9757bf09f6d7610bd","assets/updateRecovery-BEq6dtDD.js":"aa30f0cbd9015485e0b62f97647b2b7a9b207648c4f5c1acd15dd298ca6229b9","favicon.svg":"41c59c3ec17e5e6e87fa59c063b3ee790cd7c12fb77762aff426e2af82222d31","icon-192.png":"5f7385c13afcffe5039242b6220aab3c6f6563b96630b33b26a251b69ab1b768","icon-512.png":"6164c709ee667c092c43f015a918f2124d75881aace90164632f4a7379af4edc","index.html":"24b2eecf700b813796a2ee4c7274b7b438caa68eed62eb8ac1dd6132d0540649","legal.html":"8b95f50a3627fe7f24720e9fd18162a4bfc4a47cb6e1703a33ae8b8e80a3b0af","manifest.webmanifest":"b9066511271a4699b615d8addc0c8a3fb0e1b5861377e46f0db80f38b81f7b8a","vendor/mathlive/KaTeX_AMS-Regular.woff2":"0cdd387c9590a1a9f9794560022dbb59654a7d86f187aa0c81495ad42d3a7308","vendor/mathlive/KaTeX_Caligraphic-Bold.woff2":"de7701e42cf1f4cf0b766c03fb27977207eee2f4fd5d76fa82188406da43ea4c","vendor/mathlive/KaTeX_Caligraphic-Regular.woff2":"5d53e70ad607c2352162dec9e0923fb54ecdafaccbf604cd8dcf7d00facb989b","vendor/mathlive/KaTeX_Fraktur-Bold.woff2":"74444efd593c005e3f4573b44524704c0af0a937fe911cca9e94068d0d140d3f","vendor/mathlive/KaTeX_Fraktur-Regular.woff2":"51814d270d06ff0255dba0799994fa4d8c84d11f09951d47595f4abb1f3602dc","vendor/mathlive/KaTeX_Main-Bold.woff2":"0f60d1b897938ec918c8ce073092411baf9438f6739465693ff18b0f9d20b021","vendor/mathlive/KaTeX_Main-BoldItalic.woff2":"99cd42a3c072d918f2f44984a807cf7aa16e13545fd0875fc07c6c65f99e715b","vendor/mathlive/KaTeX_Main-Italic.woff2":"97479ca6cce906abc961ecac96faa5f9ca2e61b8e7670d475826bcdee9a7c267","vendor/mathlive/KaTeX_Main-Regular.woff2":"c2342cd8b869e01752a9321dc17213fc40d4d04c79688c1d43f2cf316abd7866","vendor/mathlive/KaTeX_Math-BoldItalic.woff2":"dc47344dbb6cb5b655c8460d561f4df5f501b90c804ad3c6cec65fe322351ab1","vendor/mathlive/KaTeX_Math-Italic.woff2":"7af58c5ec8f132a2ddde9027c6d7814decce4d3b822a11192a42a20e2e973264","vendor/mathlive/KaTeX_SansSerif-Bold.woff2":"e99ae51144bf1232efcc1bfe5add36262c6866b0faab24fa75740e1b98577a62","vendor/mathlive/KaTeX_SansSerif-Italic.woff2":"00b26ac825e2095056396e0553b8ac26d3f8ad158c3826e28b4c45b385c4714a","vendor/mathlive/KaTeX_SansSerif-Regular.woff2":"68e8c73ef42afd3ccec58bf0fba302cce448938e7fc020a5e31f8a952eee1342","vendor/mathlive/KaTeX_Script-Regular.woff2":"036d4e95149b69ff9bcc0cd55771efeb25ffa3947293e69acd78d5ac328c684b","vendor/mathlive/KaTeX_Size1-Regular.woff2":"6b47c40166b6dbe21a5dfca7718413f2147fd2399be1ba605d8ad39cedf25dfe","vendor/mathlive/KaTeX_Size2-Regular.woff2":"d04c54219f9eaec6d4d4fd42dfb28785975a4794d6b2fc71e566b9cd6db842dd","vendor/mathlive/KaTeX_Size3-Regular.woff2":"73d591271b1604960cb10bb90fee021670af7297017e0e98480b332d11f51995","vendor/mathlive/KaTeX_Size4-Regular.woff2":"a4af7d414440a1c1790825cfb700cf9cf43b0f2c4b04f0ebc523011ad9853ec0","vendor/mathlive/KaTeX_Typewriter-Regular.woff2":"71d517d67827787cfabdf186914cc3358eda539e37931941f2b2fd4a21f68c0b","vendor/mathlive/LICENSE.txt":"3caebd18611959ca725ab976a004d408017eb1d7093d6c9b9b09c5a4790eaff8","vendor/mathlive/static.css":"e2414338f77ec8c7c1a6395ddfb0f9946e50a01a5227e8e628ee6bb5f880f0bf"}
const prefix = 'vector-field:' + self.registration.scope + ':'
const name = prefix + '6eea6550a972fe996584'
const absolute = path => new URL(path, self.registration.scope).href
const urls = new Set(Object.keys(entries).map(absolute))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name)
    // No new requests after a failure. Drain outstanding writes before the
    // failed version is deleted, leaving the active version untouched.
    const queue = Object.entries(entries)
    let next = 0, failure
    async function fill() {
      while (!failure && next < queue.length) {
        const [path, expected] = queue[next++]
        const url = absolute(path)
        const hashed = /^assets\/.+-[\w-]{8,}\.[\w.]+$/.test(path)
        try {
          // A cached content-addressed chunk is still subject to the same digest.
          for (const mode of hashed ? ['force-cache', 'reload'] : ['no-cache']) {
            const response = await fetch(url, {cache:mode, priority:'low'})
            if (response.ok) {
              const bytes = await response.clone().arrayBuffer()
              const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
              const actual = Array.from(hash, byte => byte.toString(16).padStart(2,'0')).join('')
              if (actual === expected) {
                await cache.put(url,response)
                break
              }
            }
            if (mode !== 'force-cache') throw new Error('Precache content mismatch: ' + path)
          }
        } catch (error) { failure = error }
      }
    }
    await Promise.all(Array.from({length:6}, fill))
    if (failure) throw failure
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
