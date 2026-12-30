/* Fahrerbereich. Regeln: driver.js. Server: netlify/functions/driver-login.mts und driver-app.mts.
   Die Sitzung ist ein HttpOnly-Cookie, das dieses Skript nicht lesen kann. Der Standort wird nirgends abgefragt. */
(()=>{
"use strict";
const D=window.PiDriver,page=document.getElementById("page");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ICON={bag:'<path d="M5 8h14l1 12.5H4L5 8Z"/><path d="M8.5 10.500V7a3.5 3.5 0 0 1 7 0v3.5"/>',nav:'<path d="M20.5 3.5 3.5 10.700l7.3 2.5 2.5 7.300z"/>',tel:'<path d="M6.2 3.500h3l1.6 4.4-2 1.500a12 12 0 0 0 5.8 5.800l1.5-2 4.4 1.600v3a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 4.2 5.700a2 2 0 0 1 2-2.200z"/>',moon:'<path d="M20 14.200A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.200Z"/>'};
const svg=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const fmt=(o,d)=>new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",...o}).format(new Date(d));
const clock=d=>fmt({hour:"2-digit",minute:"2-digit"},d),day=d=>fmt({weekday:"short",day:"2-digit",month:"2-digit"},d);
const due=d=>!d?"sofort":day(d)===day(Date.now())?clock(d):`${day(d)} ${clock(d)}`;
const SUPPORT='<a href="tel:+4944894046450">04489 / 404 64 50</a>';

let me=null,hist=null,tab="jobs",busy=false,offline=false,known=null,note="",drawn="";
let token=/^#passwort=([\w-]{43})$/.exec(location.hash)?.[1]??null;
if(token)history.replaceState(null,"",location.pathname); // Einmal-Link nicht im Verlauf stehen lassen

async function call(method,path,body){
 let r,d=null;
 try{r=await fetch("/api/driver/"+path,{method,cache:"no-store",headers:body?{"content-type":"application/json"}:{},body:body?JSON.stringify(body):undefined});}
 catch{throw Object.assign(new Error("Keine Verbindung. Bitte prüfe dein Internet."),{net:true});}
 try{d=await r.json();}catch{}
 if(!r.ok||!d)throw Object.assign(new Error(d?.message||(r.status===429?"Zu viele Versuche. Bitte warte eine Minute.":"Der Server ist gerade nicht erreichbar.")),{code:d?.error,net:r.status>=500});
 return d;
}

// ---- Anmelden ----
function show(html){drawn="";page.innerHTML=html;}
function authForm(html,run){
 show(`<form novalidate>${html}<p class="msg bad" role="alert"></p></form>`);
 const f=page.querySelector("form"),m=f.querySelector(".msg"),b=f.querySelector("[type=submit]");
 f.onsubmit=async e=>{e.preventDefault();if(b.disabled)return;b.disabled=true;m.textContent="";try{await run(f,m);}catch(x){m.className="msg bad";m.textContent=x.message;}b.disabled=false;};
 return f;
}
function login(text=""){
 const f=authForm(`<h1>Fahrer-Login</h1><p class="soft">${esc(text)||"Nur für zugelassene Fahrer. Dein Treuekarten-Konto gilt hier nicht."}</p>
<label>E-Mail-Adresse<input name="email" type="email" autocomplete="username" required></label><label>Passwort<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit" style="margin-top:20px">Anmelden</button><button type="button" class="link" data-forgot>Passwort vergessen?</button><p class="small">Noch nicht dabei? <a href="/fahrer-werden">Jetzt als Fahrer bewerben</a></p>`,
 async f=>{await call("POST","session",{email:f.email.value,password:f.password.value});await start();});
 f.querySelector("[data-forgot]").onclick=()=>forgot(f.email.value);
}
function forgot(mail){
 const f=authForm(`<h1>Passwort vergessen</h1><p class="soft">Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.</p><label>E-Mail-Adresse<input name="email" type="email" autocomplete="username"></label><button type="submit" style="margin-top:20px">Link senden</button><button type="button" class="link" data-back>Zurück zum Login</button>`,
 async(f,m)=>{D.email(f.email.value);await call("POST","forgot",{email:f.email.value});m.className="msg";m.textContent="Gibt es zu dieser Adresse einen Fahrerzugang, ist der Link unterwegs. Er gilt eine Stunde. Sieh auch im Spam-Ordner nach.";});
 f.email.value=mail;f.querySelector("[data-back]").onclick=()=>login();
}
function choose(){
 authForm(`<h1>Passwort festlegen</h1><p class="soft">Mindestens ${D.MIN_PASSWORD} Zeichen. Am einfachsten sind drei oder vier Wörter hintereinander.</p><input type="text" autocomplete="username" class="hidden"><label>Neues Passwort<input name="a" type="password" autocomplete="new-password"></label><label>Passwort wiederholen<input name="b" type="password" autocomplete="new-password"></label><button type="submit" style="margin-top:20px">Speichern und anmelden</button>`,
 async f=>{
  D.checkPassword(f.a.value);
  if(f.a.value!==f.b.value)throw new Error("Die Passwörter sind nicht gleich.");
  try{await call("POST","password",{token,password:f.a.value});}catch(e){if(e.code==="LINK_EXPIRED"){token=null;login(e.message);return;}throw e;}
  token=null;await start();
 });
}

// ---- Laden ----
let timer=null;
const plan=()=>{clearTimeout(timer);if(me)timer=setTimeout(load,me.driver.online||me.active.length?8000:30000);};
function take(d){
 me=d;offline=false;
 const ids=d.offers.map(o=>o.id);
 if(known&&ids.some(i=>!known.includes(i)))ring();
 known=ids;
}
async function load(){
 if(busy||document.hidden||!me){plan();return;}
 try{const d=await call("GET","me");if(!busy)take(d);}
 catch(e){if(e.code==="SESSION_REQUIRED"){me=null;login("Bitte melde dich neu an.");return;}offline=true;}
 draw();plan();
}
async function start(){
 try{known=null;take(await call("GET","me"));tab="jobs";hist=null;note="";draw();plan();refreshPush();}
 catch(e){if(e.code==="SESSION_REQUIRED")login();else{show(`<div class="none"><p>${esc(e.message)}</p><button type="button" data-a="retry">Erneut versuchen</button></div>`);}}
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&me)load();});
let ctx=null;
document.addEventListener("pointerdown",()=>{try{ctx??=new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==="suspended")ctx.resume();}catch{}},{passive:true});
function ring(){
 try{navigator.vibrate?.([200,100,200]);}catch{}
 try{if(ctx?.state!=="running")return;[[880,0],[1175,.18],[880,.36],[1175,.54]].forEach(([f,t])=>{const o=ctx.createOscillator(),g=ctx.createGain(),a=ctx.currentTime+t;o.type="triangle";o.frequency.value=f;g.gain.setValueAtTime(.0001,a);g.gain.exponentialRampToValueAtTime(.6,a+.02);g.gain.exponentialRampToValueAtTime(.0001,a+.16);o.connect(g).connect(ctx.destination);o.start(a);o.stop(a+.17);});}catch{}
}

// ---- Ansicht ----
const facts=o=>`<dl class="facts"><div><dt>Entfernung</dt><dd>${D.km(o.meters)}</dd></div><div><dt>Beim Kunden</dt><dd>${esc(due(o.dueAt))}</dd></div><div class="pay"><dt>Vergütung</dt><dd>${D.euro(o.payCents)}</dd></div></dl>`;
const off=()=>busy?" disabled":"";
const offer=o=>`<article class="job offer" data-id="${o.id}"><header><span>Neues Angebot</span><span>L${o.id}</span></header><div class="job-in"><h2>Nach ${esc(o.zone)}</h2>${facts(o)}<div class="acts"><button type="button" class="ghost" data-a="decline"${off()}>Ablehnen</button><button type="button" data-a="accept"${off()}>Annehmen</button></div></div></article>`;
function active(j){
 const c=j.customer||{},place=`${c.street}, ${j.plz} ${j.zone}`,picked=j.status==="picked_up";
 return `<article class="job" data-id="${j.id}"><header><span>${picked?"Unterwegs zum Kunden":"Im Restaurant abholen"}</span><span>${j.orderId?`Bestellung ${j.orderId}`:`L${j.id}`}</span></header><div class="job-in">
<h2>${esc(c.name)}</h2><p>${esc(c.street)}<br>${esc(j.plz)} ${esc(j.zone)}</p>${c.note?`<p class="hint">${esc(c.note)}</p>`:""}${facts(j)}
<div class="cash"><span>Beim Kunden kassieren</span><b class="num">${j.collectCents?D.euro(j.collectCents):"nichts"}</b></div>
<div class="acts"><a class="btn ghost" href="tel:${esc(String(c.phone).replace(/[^\d+]/g,""))}">${svg("tel")}Anrufen</a><a class="btn ghost" href="${esc(D.route(place,me.driver.vehicle))}" target="_blank" rel="noopener">${svg("nav")}Navigation</a>
<button type="button" class="wide" data-a="${picked?"deliver":"pickup"}"${off()}>${picked?"Zugestellt":"Abgeholt"}</button></div></div></article>`;
}
const VIEW={
 jobs(){
  const {offers,active:a,driver:d}=me;
  return a.map(active).join("")+offers.map(offer).join("")+(a.length||offers.length?"":`<div class="none">${svg(d.online?"bag":"moon")}<p>${d.online?"Gerade gibt es kein Angebot. Neue Angebote erscheinen hier von selbst.":"Du bist offline und bekommst keine Angebote."}</p></div>`);
 },
 money(){
  const s=me.sum;
  return `<div class="sums"><div class="wide"><span>Noch offen</span><b>${D.euro(s.open)}</b></div><div><span>Ausgezahlt</span><b>${D.euro(s.paid)}</b></div><div><span>Gesamtverdienst</span><b>${D.euro(s.open+s.paid)}</b></div></div>
<h2>Lieferungen</h2>${!hist?`<p class="soft">Wird geladen …</p>`:!hist.rows.length?`<p class="soft">Noch keine abgeschlossene Lieferung.</p>`:`<ul class="rows">${hist.rows.map(r=>`<li><div><b>${esc(r.zone)}</b><small>${esc(day(r.at))} ${clock(r.at)}, ${D.km(r.meters)}</small></div><div><b class="num">${r.status==="cancelled"?"–":D.euro(r.payCents)}</b><small>${r.status==="cancelled"?"Storniert":r.paid?"Bezahlt":"Offen"}</small></div></li>`).join("")}</ul>${hist.more?`<button type="button" class="ghost" data-a="more">Weitere laden</button>`:""}`}
${hist?.payouts.length?`<h2 style="margin-top:24px">Zahlungen</h2><ul class="rows">${hist.payouts.map(p=>`<li><div><b>${esc(fmt({dateStyle:"medium"},p.paidOn+"T12:00:00Z"))}</b><small>${D.METHOD[p.method]}</small></div><b class="num">${D.euro(p.amountCents)}</b></li>`).join("")}</ul>`:""}`;
 },
 account:()=>`<h2>${esc(me.driver.name)}</h2><p class="soft">${D.VEHICLE[me.driver.vehicle]}. Hat sich etwas geändert? Ruf uns an: ${SUPPORT}</p><section class="block"><h3>Benachrichtigungen</h3>${pushView()}</section><section class="block"><button type="button" class="ghost" data-a="logout">Abmelden</button><p class="small"><a href="/fahrer-datenschutz">Datenschutzhinweise für Fahrer</a></p></section>`
};
// Nur bei Änderungen neu zeichnen, damit beim Aktualisieren kein Tipp verloren geht
function draw(){
 if(!me)return;
 const d=me.driver,n=me.offers.length+me.active.length;
 const html=`<button type="button" class="switch" role="switch" aria-checked="${d.online}" data-a="online"${off()}><i></i><span><b>${d.online?"Online":"Offline"}</b><small>${d.online?`Du bekommst Angebote bis ${clock(d.until)} Uhr`:"Tippe, um Angebote zu bekommen"}</small></span></button>
<nav class="tabs" aria-label="Bereiche">${[["jobs","Aufträge"+(n?` (${n})`:"")],["money","Verdienst"],["account","Profil"]].map(([k,l])=>`<button type="button" data-tab="${k}" aria-pressed="${tab===k}">${l}</button>`).join("")}</nav>
<p class="msg bad" role="alert" style="margin:0 0 14px">${esc(note||(offline?"Keine Verbindung. Die Anzeige ist vielleicht nicht aktuell.":""))}</p>${VIEW[tab]()}`;
 if(html!==drawn){page.innerHTML=html;drawn=html;}
}
async function history_(more){
 try{const d=await call("GET","history"+(more?`?before=${hist.rows.at(-1).id}`:""));hist=more?{...d,rows:[...hist.rows,...d.rows]}:d;}catch(e){note=e.message;}
 draw();
}

// ---- Benachrichtigungen auf diesem Gerät ----
const FLAG="pi-driver-device",isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const flag=v=>{try{if(v===undefined)return localStorage.getItem(FLAG)==="1";v?localStorage.setItem(FLAG,"1"):localStorage.removeItem(FLAG);}catch{}return false;};
const can=()=>"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
const pushOn=()=>can()&&Notification.permission==="granted"&&flag();
function pushView(){
 if(!can())return `<p class="soft">${isIOS?"Auf dem iPhone geht das nur als App: Tippe in Safari auf „Teilen“ und „Zum Home-Bildschirm“, öffne dann das neue Symbol und melde dich dort an.":"Dieser Browser unterstützt keine Push-Nachrichten."} Bis dahin schicken wir dir Angebote per E-Mail.</p>`;
 if(Notification.permission==="denied")return `<p class="soft">Benachrichtigungen sind für diese Seite gesperrt. Erlaube sie in den Einstellungen des Geräts. Bis dahin schicken wir dir Angebote per E-Mail.</p>`;
 return pushOn()?`<p class="soft">Dieses Gerät meldet neue Angebote, auch wenn die Seite geschlossen ist.</p><button type="button" class="ghost" data-a="pushOff"${off()}>Auf diesem Gerät ausschalten</button>`:`<p class="soft">Schalte sie ein, damit du kein Angebot verpasst. Bis dahin schicken wir dir Angebote per E-Mail.</p><button type="button" data-a="pushOn"${off()}>Benachrichtigungen einschalten</button>`;
}
async function subscribe(){
 await navigator.serviceWorker.register("/sw.js");
 const reg=await navigator.serviceWorker.ready,key=Uint8Array.from(atob(me.pushKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
 let s=await reg.pushManager.getSubscription();
 if(s&&String(new Uint8Array(s.options.applicationServerKey||[]))!==String(key)){await s.unsubscribe();s=null;}
 s??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 await call("PUT","device",{subscription:s.toJSON()});
}
const refreshPush=()=>{if(pushOn())subscribe().catch(()=>{});};
async function pushOff(){
 const s=await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
 if(s)await call("PUT","device",{endpoint:s.endpoint,off:true});
 flag(false);
}

// ---- Bedienung ----
const ACT={
 online:()=>call("PUT","online",{online:!me.driver.online}).then(take),
 async pushOn(){const p=await Notification.requestPermission();if(p!=="granted")throw new Error("Bitte im Fenster des Geräts auf „Erlauben“ tippen.");await subscribe();flag(true);},
 pushOff,
 async logout(){if(pushOn())await pushOff().catch(()=>{});await call("DELETE","session");me=null;clearTimeout(timer);login("Du bist abgemeldet.");}
};
page.addEventListener("click",async e=>{
 const t=e.target.closest("[data-tab]"),b=e.target.closest("[data-a]");
 if(t){tab=t.dataset.tab;note="";if(tab==="money"){hist=null;history_();}draw();return;}
 if(!b||busy)return;
 const a=b.dataset.a;
 if(a==="retry")return start();
 if(a==="more"){b.disabled=true;return history_(true);}
 const id=Number(b.closest("[data-id]")?.dataset.id),job=me.offers.find(o=>o.id===id);
 // Zustellen lässt sich nicht zurücknehmen und löst die Vergütung aus
 if(a==="deliver"&&!confirm("Ist die Bestellung beim Kunden angekommen?"))return;
 busy=true;note="";draw();
 try{
  if(id)take(await call("PUT","jobs/"+id,{action:a,...(a==="accept"?{payCents:job.payCents}:{})}));
  else await ACT[a]();
 }catch(x){
  if(x.code==="SESSION_REQUIRED"){me=null;busy=false;login("Bitte melde dich neu an.");return;}
  note=x.message;
  if(id)await call("GET","me").then(take).catch(()=>{});
 }
 busy=false;draw();plan();
});
token?choose():start();
})();
