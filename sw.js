// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
/* Build-time placeholders are replaced after Vite writes the complete dist directory. */
const entries = {"assets/App-DNYph020.css":"b0b13b9e1d74f2adf8dd58b2688937bbf99e87a61d7b30ff11a511285a67a671","assets/App-DiqiQyry.js":"587b1b340b55aa996050be4707632cf57d6af72f36b1edd8994a9583c5c68d94","assets/FormulaView-BmKYqfCJ.js":"efdb634b17297d5dd8ca3e96c086bfe15f3248213cf60ec7f53bf965347d7968","assets/VolumePanel-DDSVHT4x.js":"5b09f3f224aaa9b9580be603624739481d9a356721d538e59e59518127360bcd","assets/codemirror-CvjOI1JR.js":"b370f05f3f5413124fca5529fdf0a444de46f08963ee33d46bc10004fe118bf0","assets/defaults-C4o3su-f.js":"94b28cf0cbaf18fd005e85ce4fa67dc05261c05cb21b2cef894da51ed115caa1","assets/exchange-CnZ5o8nE.js":"10803999b5a9cb8e878bbf33b48cfcdfd5cb21b8ec0c1138be8c2540fc10cd66","assets/exhibits-BkVCBo-f.js":"445383af2bc0acb92a8d27a6509ede1f8b35fd0b7f168bd574a50f59fbfb6b30","assets/film.worker-DNjqmZRq.js":"c55f5ac5f9e7a4e2ec24c67e56ff436556b8c84d796b2387e4ff38ff95adc8a7","assets/index-BjNIoGio.js":"2bb222f08f679d95d2b69d2cdcafbd6c5d9ca8c19762bda6d7a7f4f2a32c3c03","assets/index-eRGBqHx2.css":"724a92f5a2602a0036c421ab3b2397405d7645a5fbef4319397f06a4fcbcde07","assets/mathlive-ugD_SII4.js":"2ee7dedfebe26dbef540d5c63d30be055b63294be7bb1cfc5718416945b04968","assets/motion.worker-C6F25YKf.js":"563c0dbc5f40c273a8d1008d491b1586df117aa5f45d99c7dab66ff333e20c2e","assets/presets-CAAlVVwH.js":"a88bea8fdb5991f5d6a176d519dc217f6ccc21175d9f54cc9e5b204bb582033c","assets/sample.worker-Gnn9aPA7.js":"bf3b74a71946f0848a16070d87c404b7e449e6660fa76df9139cd9ae52f8463c","assets/sequence.worker-IZT5MyWu.js":"09f2789f2d19f3a88d41b117f54ffe785e1c220efecc5018ae6f0cb11bf782f7","assets/share-DDz4UGXt.js":"41d3b47a2f95b6bb8c30ecc11d3ff5ced4bd9945494e80b704f5705ff9635e5a","assets/three-B19TmXwu.js":"b821a2315fbdeeb4256bee3076d070f23b67cf9ac725ce1dc5e1379ff8333867","assets/updateRecovery-BpeNdKgZ.js":"08db0eace9a20cc85af52f944615d1d76ec28c757f787b70304d95c87fd41e45","favicon.svg":"41c59c3ec17e5e6e87fa59c063b3ee790cd7c12fb77762aff426e2af82222d31","icon-192.png":"5f7385c13afcffe5039242b6220aab3c6f6563b96630b33b26a251b69ab1b768","icon-512.png":"6164c709ee667c092c43f015a918f2124d75881aace90164632f4a7379af4edc","index.html":"ee2ef0dfa7e317914b14ea74ee11ec8c5a6badcf1d69160590b6ba9bb707359a","legal.html":"aca98e70059e287717dbcf7a79f128d2442f7a75ba7f0155141b076ca4a75abe","manifest.webmanifest":"b9066511271a4699b615d8addc0c8a3fb0e1b5861377e46f0db80f38b81f7b8a","vendor/mathlive/KaTeX_AMS-Regular.woff2":"0cdd387c9590a1a9f9794560022dbb59654a7d86f187aa0c81495ad42d3a7308","vendor/mathlive/KaTeX_Caligraphic-Bold.woff2":"de7701e42cf1f4cf0b766c03fb27977207eee2f4fd5d76fa82188406da43ea4c","vendor/mathlive/KaTeX_Caligraphic-Regular.woff2":"5d53e70ad607c2352162dec9e0923fb54ecdafaccbf604cd8dcf7d00facb989b","vendor/mathlive/KaTeX_Fraktur-Bold.woff2":"74444efd593c005e3f4573b44524704c0af0a937fe911cca9e94068d0d140d3f","vendor/mathlive/KaTeX_Fraktur-Regular.woff2":"51814d270d06ff0255dba0799994fa4d8c84d11f09951d47595f4abb1f3602dc","vendor/mathlive/KaTeX_Main-Bold.woff2":"0f60d1b897938ec918c8ce073092411baf9438f6739465693ff18b0f9d20b021","vendor/mathlive/KaTeX_Main-BoldItalic.woff2":"99cd42a3c072d918f2f44984a807cf7aa16e13545fd0875fc07c6c65f99e715b","vendor/mathlive/KaTeX_Main-Italic.woff2":"97479ca6cce906abc961ecac96faa5f9ca2e61b8e7670d475826bcdee9a7c267","vendor/mathlive/KaTeX_Main-Regular.woff2":"c2342cd8b869e01752a9321dc17213fc40d4d04c79688c1d43f2cf316abd7866","vendor/mathlive/KaTeX_Math-BoldItalic.woff2":"dc47344dbb6cb5b655c8460d561f4df5f501b90c804ad3c6cec65fe322351ab1","vendor/mathlive/KaTeX_Math-Italic.woff2":"7af58c5ec8f132a2ddde9027c6d7814decce4d3b822a11192a42a20e2e973264","vendor/mathlive/KaTeX_SansSerif-Bold.woff2":"e99ae51144bf1232efcc1bfe5add36262c6866b0faab24fa75740e1b98577a62","vendor/mathlive/KaTeX_SansSerif-Italic.woff2":"00b26ac825e2095056396e0553b8ac26d3f8ad158c3826e28b4c45b385c4714a","vendor/mathlive/KaTeX_SansSerif-Regular.woff2":"68e8c73ef42afd3ccec58bf0fba302cce448938e7fc020a5e31f8a952eee1342","vendor/mathlive/KaTeX_Script-Regular.woff2":"036d4e95149b69ff9bcc0cd55771efeb25ffa3947293e69acd78d5ac328c684b","vendor/mathlive/KaTeX_Size1-Regular.woff2":"6b47c40166b6dbe21a5dfca7718413f2147fd2399be1ba605d8ad39cedf25dfe","vendor/mathlive/KaTeX_Size2-Regular.woff2":"d04c54219f9eaec6d4d4fd42dfb28785975a4794d6b2fc71e566b9cd6db842dd","vendor/mathlive/KaTeX_Size3-Regular.woff2":"73d591271b1604960cb10bb90fee021670af7297017e0e98480b332d11f51995","vendor/mathlive/KaTeX_Size4-Regular.woff2":"a4af7d414440a1c1790825cfb700cf9cf43b0f2c4b04f0ebc523011ad9853ec0","vendor/mathlive/KaTeX_Typewriter-Regular.woff2":"71d517d67827787cfabdf186914cc3358eda539e37931941f2b2fd4a21f68c0b","vendor/mathlive/LICENSE.txt":"3caebd18611959ca725ab976a004d408017eb1d7093d6c9b9b09c5a4790eaff8","vendor/mathlive/static.css":"e2414338f77ec8c7c1a6395ddfb0f9946e50a01a5227e8e628ee6bb5f880f0bf"}
const prefix = 'vector-field:' + self.registration.scope + ':'
const name = prefix + 'b3781b32e87c99a21ab9'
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
