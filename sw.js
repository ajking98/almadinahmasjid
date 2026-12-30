// Saves the site for offline use and fast repeat visits.
const C="masjid-v4", FILES=["./","times.csv","data/site.json","cms-model.js","site-content.js","building-s.webp","manifest.json"];
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)))});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  const r=e.request,u=r.url.split(/[?#]/)[0];
  // Never cache admin sessions, API responses or unpublished preview windows.
  if(new URL(u).pathname.includes("/admin/") || new URL(r.url).searchParams.has("admin-preview"))return;
  if(r.method!=="GET"||new URL(u).origin!==location.origin)return;
  const saved=()=>caches.match(u).then(x=>x||(r.mode==="navigate"?caches.match("./"):undefined));
  const live=fetch(r,{cache:"no-cache"}).then(x=>{if(x.ok){const y=x.clone();e.waitUntil(caches.open(C).then(c=>c.put(u,y)))}return x});
  e.waitUntil(live.catch(()=>{}));
  // Pictures and fonts: saved copy at once, refreshed in the background.
  if(/\.(webp|png|jpg|woff2)$/.test(u)){e.respondWith(saved().then(x=>x||live));return}
  // Page and prayer times: newest first; saved copy if the network is slow or gone.
  const slow=new Promise(ok=>setTimeout(ok,2500)).then(saved).then(x=>x||live);
  e.respondWith(Promise.race([live,slow]).catch(()=>saved().then(x=>x||Response.error())));
});
