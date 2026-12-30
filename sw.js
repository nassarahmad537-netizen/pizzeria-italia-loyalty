/* Pizzeria Italia Loyalty – minimaler Service Worker.
   Speichert nur die App-Hülle (Seite, Logo, Icons) für den Start vom Home-Bildschirm.
   Anfragen an Supabase und andere Server werden nie zwischengespeichert. */
const CACHE="pi-loyalty-v16";
const SHELL=["/","/app.css","/fahrer-banner.css","/app.js","/kein-zoom.js","/nav.js","/restaurant.js","/menu.js","/order.js","/speisekarte.js","/warenkorb.js","/bestellungen.js","/scan-invoice.js","/scan-app.js","/staff-push.js","/fonts/cormorant-600.woff2","/fonts/manrope.woff2","/img/fahrer.webp","/img/card-oven.jpg","/img/card-basil.jpg","/logo.svg","/logo-small.svg","/logo.png","/manifest.webmanifest","/icons/icon-192.png","/icons/icon-512.png","/icons/apple-touch-icon.png"];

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

// Push-Nachricht vom Server (netlify/lib/notify.mts): Bestellstatus für Kunden, neue Bestellungen und neue Kunden für das Restaurant
self.addEventListener("push",e=>{
 let d={};try{d=e.data.json();}catch{}
 e.waitUntil(self.registration.showNotification(d.title||"Pizzeria Italia",{body:d.body||"",icon:"/icons/icon-192.png",badge:"/icons/icon-192.png",tag:d.tag,renotify:!!d.tag,requireInteraction:!!d.stay,data:{url:d.url}}));
});

// Klick auf eine Benachrichtigung öffnet die App, bei Bestellungen direkt die passende Seite
self.addEventListener("notificationclick",e=>{
 e.notification.close();
 let u=null;try{u=new URL(e.notification.data?.url);}catch{}
 if(u&&u.origin!==location.origin)u=null;
 const area=p=>["/admin","/fahrer"].find(x=>p.startsWith(x))||""; // Kundenseite, Admin-Panel und Fahrerbereich getrennt halten
 e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
  const c=list.find(w=>{const x=new URL(w.url);return x.origin===location.origin&&(!u||area(x.pathname)===area(u.pathname));});
  if(!c)return self.clients.openWindow(u?u.href:"/");
  if(u&&c.url!==u.href)return c.navigate(u.href).then(w=>(w||c).focus()).catch(()=>self.clients.openWindow(u.href));
  return c.focus();
 }));
});
