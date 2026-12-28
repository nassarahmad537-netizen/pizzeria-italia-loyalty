/* Pizzeria Italia Loyalty – minimaler Service Worker.
   Speichert nur die App-Hülle (Seite, Logo, Icons) für den Start vom Home-Bildschirm.
   Anfragen an Supabase und andere Server werden nie zwischengespeichert. */
const CACHE="pi-loyalty-v3";
const SHELL=["/","/app.css","/app.js","/restaurant.js","/scan-app.js","/fonts/cormorant-600.woff2","/fonts/manrope.woff2","/img/card-oven.jpg","/img/card-basil.jpg","/logo.svg","/logo.png","/manifest.webmanifest","/icons/icon-192.png","/icons/icon-512.png","/icons/apple-touch-icon.png"];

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
   // Nur die Startseite (Treuekarte) als Offline-Hülle speichern – nie /admin o. Ä.
   if(res.ok&&url.pathname==="/"){const copy=res.clone();caches.open(CACHE).then(c=>c.put("/",copy));}
   return res;
  }).catch(()=>caches.match("/")));
  return;
 }
 if(SHELL.includes(url.pathname)){
  e.respondWith(fetch(r).catch(()=>caches.match(url.pathname)));
 }
});

// Klick auf eine (lokal angezeigte) Benachrichtigung öffnet die App
self.addEventListener("notificationclick",e=>{
 e.notification.close();
 e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
  const c=list.find(w=>new URL(w.url).origin===location.origin);
  return c?c.focus():self.clients.openWindow("/");
 }));
});
