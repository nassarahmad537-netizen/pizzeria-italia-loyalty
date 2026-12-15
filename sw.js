/* Pizzeria Italia Loyalty – minimaler Service Worker.
   Speichert nur die App-Hülle (Seite, Logo, Icons) für den Start vom Home-Bildschirm.
   Anfragen an Supabase und andere Server werden nie zwischengespeichert. */
const CACHE="pi-loyalty-v1";
const SHELL=["/","/logo.svg","/logo.png","/manifest.webmanifest","/icons/icon-192.png","/icons/apple-touch-icon.png"];

self.addEventListener("install",e=>{
 e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));
});

self.addEventListener("activate",e=>{
 e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

self.addEventListener("fetch",e=>{
 const r=e.request;
 if(r.method!=="GET")return;
 const url=new URL(r.url);
 if(url.origin!==location.origin)return;
 if(r.mode==="navigate"){
  // Immer zuerst aktuelle Seite laden, nur offline auf die gespeicherte Version zurückfallen.
  e.respondWith(fetch(r).then(res=>{
   if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put("/",copy));}
   return res;
  }).catch(()=>caches.match("/")));
  return;
 }
 if(SHELL.includes(url.pathname)){
  e.respondWith(fetch(r).catch(()=>caches.match(url.pathname)));
 }
});
