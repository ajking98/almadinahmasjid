// Saves the site for offline use. Online visitors always get the newest version first.
const C="masjid-v1", FILES=["./","times.csv","building.webp","mark.png","icon-192.png","marcellus.woff2","figtree.woff2","arabic.woff2","manifest.json"];
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)))});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  const r=e.request;
  if(r.method!=="GET"||new URL(r.url).origin!==location.origin)return;
  const saved=()=>caches.match(r,{ignoreSearch:true}).then(x=>x||(r.mode==="navigate"?caches.match("./"):undefined));
  const live=fetch(r,{cache:"no-cache"}).then(x=>{if(x.ok){const y=x.clone();e.waitUntil(caches.open(C).then(c=>c.put(r.url.split(/[?#]/)[0],y)))}return x});
  const slow=new Promise(ok=>setTimeout(ok,4000)).then(saved).then(x=>x||live);
  e.respondWith(Promise.race([live,slow]).catch(()=>saved().then(x=>x||Response.error())));
});
