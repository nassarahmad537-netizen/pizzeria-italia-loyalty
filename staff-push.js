/* Benachrichtigungen für das Restaurant auf diesem Gerät: einschalten, testen, ausschalten.
   Genutzt im Mitarbeiterbereich der App (index.html) und im Admin-Panel (admin-orders.js).
   iPhone und iPad erlauben Push nur in der App vom Home-Bildschirm und nur nach einem Tipp auf den Knopf.
   Server: PUT /api/admin/orders/device in netlify/functions/admin-orders.mts. */
window.PiStaffPush=(()=>{
"use strict";
const FLAG="pi-order-device",APP="Pizzeria Italia Loyalty";
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const installed=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
const supported=()=>"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
const flag=v=>{try{if(v===undefined)return localStorage.getItem(FLAG)==="1";if(v)localStorage.setItem(FLAG,"1");else localStorage.removeItem(FLAG);}catch{}return false;};
const bytes=k=>Uint8Array.from(atob(k.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));

async function serverKey(){
 const r=await fetch("/api/order-config",{cache:"no-store"}),d=await r.json().catch(()=>null);
 if(!r.ok||!d?.pushKey)throw new Error("Der Server ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.");
 return d.pushKey;
}
async function current(){return (await navigator.serviceWorker.ready).pushManager.getSubscription();}
async function subscribe(){
 await navigator.serviceWorker.register("/sw.js");
 const key=bytes(await serverKey()),reg=await navigator.serviceWorker.ready;
 let s=await reg.pushManager.getSubscription();
 if(s&&String(new Uint8Array(s.options.applicationServerKey||[]))!==String(key)){await s.unsubscribe();s=null;}
 return s||reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
}

// opts: token() liefert das Zugangstoken der angemeldeten Person, cls: Klassen für Knöpfe und Hinweise der jeweiligen Seite
function mount(el,{token,cls={}}){
 let state="load",note="",bad=false;
 async function send(body){
  const t=await token();
  if(!t)throw new Error("Sitzung abgelaufen. Bitte neu anmelden.");
  const r=await fetch("/api/admin/orders/device",{method:"PUT",headers:{authorization:"Bearer "+t,"content-type":"application/json"},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>null);
  if(!r.ok||!d)throw Object.assign(new Error(d?.message||`Der Server ist nicht erreichbar (${r.status}).`),{code:d?.error});
  return d;
 }
 function draw(){
  const TEXT={
   load:"Wird geprüft …",
   install:"Auf dem iPhone geht das nur in der installierten App: Öffne das Symbol auf dem Home-Bildschirm, melde dich dort an und schalte die Benachrichtigungen hier ein.",
   none:isIOS?"Dieses iPhone unterstützt keine Push-Nachrichten. Nötig ist iOS 16.4 oder neuer.":"Dieser Browser unterstützt keine Push-Nachrichten.",
   denied:isIOS?`Benachrichtigungen sind für diese App gesperrt. Öffne auf dem iPhone Einstellungen, Mitteilungen, „${APP}“ und erlaube Mitteilungen und Töne. Öffne die App danach neu.`:"Benachrichtigungen sind für diese Seite im Browser gesperrt. Bitte dort erlauben und die Seite neu laden.",
   off:"Dieses Gerät bekommt noch keine Nachrichten.",
   on:"Dieses Gerät ist angemeldet und meldet jede neue Bestellung und jeden neuen Kunden einmal, auch bei geschlossener App.",
   check:"Dieses Gerät ist eingeschaltet, die Anmeldung ließ sich gerade aber nicht prüfen."};
  const b=(a,t,c)=>`<button type="button" data-p="${a}" class="${c||""}">${t}</button>`;
  el.innerHTML=`<p class="small">${TEXT[state]}</p>${
   state==="off"?b("on","Benachrichtigungen einschalten",cls.main)
   :state==="on"||state==="check"?`<div class="${cls.row||""}">${b("test","Testnachricht senden",cls.main)}${b("off","Auf diesem Gerät ausschalten",cls.ghost)}</div>`:""}<p class="${bad?cls.bad||cls.note||"":cls.note||""}" role="status"${note?"":" hidden"}></p>`;
  el.querySelector("[role=status]").textContent=note;
 }
 const say=(t,b=false)=>{note=t;bad=b;};

 // Anmeldung bei jedem Öffnen auffrischen: So zeigt die Seite nie „angemeldet“, wenn der Server das Gerät nicht kennt
 async function check(){
  if(!supported())state=isIOS&&!installed()?"install":"none";
  else if(Notification.permission==="denied")state="denied";
  else if(Notification.permission!=="granted"||!flag())state="off";
  else try{await send({subscription:(await subscribe()).toJSON()});state="on";}
  catch(e){state=e.code||e instanceof TypeError||/Server|Sitzung/.test(e.message)?"check":"off";say(e.message,true);}
  draw();
 }
 const ACT={
  async on(){
   // Muss direkt auf den Tipp folgen, sonst fragt das iPhone nicht nach
   const p=await Notification.requestPermission();
   if(p==="denied"){state="denied";return;}
   if(p!=="granted")throw new Error("Bitte im Fenster des Geräts auf „Erlauben“ tippen.");
   await send({subscription:(await subscribe()).toJSON()});
   flag(true);state="on";say("Eingeschaltet. Tippe zum Prüfen auf „Testnachricht senden“.");
  },
  async test(){
   await send({subscription:(await subscribe()).toJSON(),test:true});
   state="on";say("Die Testnachricht ist unterwegs. Kommt sie ohne Ton, prüfe Stummschalter, Fokus und die Töne in den Mitteilungs-Einstellungen.");
  },
  // Die Push-Anmeldung des Browsers bleibt: Sie kann auch zu einer eigenen Bestellung auf diesem Gerät gehören
  async off(){
   const s=await current();
   if(s)await send({endpoint:s.endpoint,off:true});
   flag(false);state="off";say("Ausgeschaltet.");
  }};
 el.onclick=async e=>{
  const b=e.target.closest("[data-p]");if(!b)return;
  el.querySelectorAll("button").forEach(x=>{x.disabled=true;});say("");
  try{await ACT[b.dataset.p]();}catch(x){if(x.code==="GONE"){flag(false);state="off";}say(x.message||"Das hat nicht geklappt.",true);}
  draw();
 };
 draw();return check();
}
return {mount};
})();
