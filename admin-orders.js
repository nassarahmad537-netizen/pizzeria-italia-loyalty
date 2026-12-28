/* ================= Bestellungen und Rechnungen =================
   Regeln und Statusfolge: order.js. Server: netlify/functions/admin-orders.mts und invoices.mts.
   Neue Bestellungen werden alle 10 Sekunden abgeholt, auch wenn eine andere Ansicht offen ist, und klingeln,
   bis sie bestätigt oder abgelehnt sind. Kundennachrichten verschickt der Server, nicht diese Seite. */
"use strict";
window.PiOrders=(()=>{
const M=window.PiMenu,O=window.PiOrder;
const CLS={new:"warn",confirmed:"info",preparing:"info",ready:"ok",on_the_way:"ok",completed:"mute",cancelled:"bad"};
const DO={confirmed:"Bestätigen",preparing:"Zubereitung starten",ready:"Fertig",on_the_way:"Unterwegs",completed:"Abgeschlossen, bar bezahlt"};
const REASONS=["Zutaten ausverkauft","Zu viele Bestellungen","Außerhalb des Liefergebiets","Kunde nicht erreichbar","Kunde hat abgesagt"];
let list=null,open=null,devices=0,pushKey=null,err=null,tab="new",busyIds=new Set(),lastUser=null;
let hist={q:"",rows:null,more:false,err:null},inv={from:"",to:"",data:null,err:null,old:null,filter:"all"};

async function call(method,path,body){
 const {data:{session}}=await db.auth.getSession();
 if(!session)throw new Error("Sitzung abgelaufen. Bitte neu anmelden.");
 const r=await fetch(path,{method,cache:"no-store",headers:{authorization:"Bearer "+session.access_token,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 let d=null;try{d=await r.json();}catch{}
 if(!r.ok||!d)throw Object.assign(new Error(d?.message||`Der Server ist nicht erreichbar (${r.status}).`),{code:d?.error});
 return d;
}

// ---- Abholen und klingeln ----
const fresh=()=>(list||[]).filter(o=>o.status==="new");
let loading=false;
async function load(){
 if(loading||!S.user||!S.staff)return;
 if(lastUser!==S.user.id){lastUser=S.user.id;list=null;hist.rows=null;inv.data=null;}
 loading=true;
 try{const d=await call("GET","/api/admin/orders");list=d.orders;open=d.open;pushKey=d.pushKey;devices=d.devices;err=null;}
 catch(e){err=e;}
 loading=false;
 pills();ring();
 if(S.view==="orders"&&tab!=="history")V.orders($("content"),true);
}
let ctx=null,sound=true;
try{sound=localStorage.getItem("pi-order-sound")!=="off";}catch{}
function beep(){
 try{
  ctx??=new (window.AudioContext||window.webkitAudioContext)();
  if(ctx.state==="suspended")ctx.resume();
  if(ctx.state!=="running")return;
  [[880,0],[1175,.18],[880,.36],[1175,.54]].forEach(([f,t])=>{
   const o=ctx.createOscillator(),g=ctx.createGain(),a=ctx.currentTime+t;
   o.type="triangle";o.frequency.value=f;g.gain.setValueAtTime(.0001,a);g.gain.exponentialRampToValueAtTime(.6,a+.02);g.gain.exponentialRampToValueAtTime(.0001,a+.16);
   o.connect(g).connect(ctx.destination);o.start(a);o.stop(a+.17);
  });
 }catch{}
}
// Browser erlauben Ton erst nach einer Berührung der Seite
["pointerdown","keydown"].forEach(e=>document.addEventListener(e,()=>{try{ctx??=new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==="suspended")ctx.resume().then(()=>{if(S.view==="orders")V.orders($("content"),true);});}catch{}},{passive:true}));
const muted=()=>!sound||!ctx||ctx.state!=="running";
let ringT=null;
function ring(){
 const n=S.user?fresh().length:0;
 document.title=document.title.replace(/^\(\d+\) Neue Bestellung · /,"");
 if(n)document.title=`(${n}) Neue Bestellung · `+document.title;
 if(n&&!ringT){if(sound)beep();ringT=setInterval(()=>{if(!S.user||!fresh().length){clearInterval(ringT);ringT=null;return;}if(sound)beep();},5000);}
 if(!n&&ringT){clearInterval(ringT);ringT=null;}
}
function pills(){const n=fresh().length;document.querySelectorAll("[data-pill=orders]").forEach(e=>{e.textContent=n;e.classList.toggle("hidden",!n);});}
setInterval(load,10000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)load();});

// ---- Eingabefenster (bleibt beim Aktualisieren der Liste erhalten) ----
const dlg=document.createElement("dialog");dlg.className="odlg";document.body.append(dlg);
function form(title,html,read){
 return new Promise(res=>{
  dlg.innerHTML=`<form novalidate><h3>${title}</h3>${html}<p class="note bad hidden" data-err></p><div class="actions"><button type="submit">Speichern</button><button type="button" class="ghost" data-no>Abbrechen</button></div></form>`;
  const done=v=>{dlg.close();res(v);};
  dlg.querySelector("[data-no]").onclick=()=>done(null);dlg.oncancel=e=>{e.preventDefault();done(null);};
  dlg.querySelector("form").onsubmit=e=>{e.preventDefault();try{done(read(dlg));}catch(x){const n=dlg.querySelector("[data-err]");n.textContent=x.message;n.classList.remove("hidden");}};
  dlg.showModal();
 });
}
function askTime(o,first){
 const opts=[...(o.wantedAt?[["wish",`Wunschzeit ${O.when(o.wantedAt)}`]]:[]),...[15,20,30,45,60,90].map(m=>[m,`${m} Min.`])],def=o.wantedAt&&first?"wish":first?30:"";
 return form(first?`Bestellung Nr. ${o.id} bestätigen`:`Neue Zeit für Nr. ${o.id}`,`<p>${o.mode==="delivery"?"Wann ist die Lieferung voraussichtlich beim Kunden?":"Wann ist die Bestellung voraussichtlich fertig?"}</p>
<div class="ochips">${opts.map(([v,l])=>`<label><input type="radio" name="t" value="${v}"${v===def?" checked":""}><span>${esc(l)}</span></label>`).join("")}</div>
<label class="f" for="oMin">Oder Minuten ab jetzt</label><input id="oMin" type="number" inputmode="numeric" min="5" max="300">`,d=>{
  const own=d.querySelector("#oMin").value,t=own||d.querySelector("[name=t]:checked")?.value;
  if(!t)throw new Error("Bitte eine Zeit wählen.");
  if(t==="wish")return {readyAt:o.wantedAt};
  const m=Number(t);if(!Number.isInteger(m)||m<5||m>300)throw new Error("Bitte 5 bis 300 Minuten eintragen.");
  return {minutes:m};
 });
}
const askReason=(title,list)=>form(title,`<label class="f" for="oWhy">Grund (der Kunde sieht ihn)</label><input id="oWhy" maxlength="200" list="oWhyL" autocomplete="off"><datalist id="oWhyL">${list.map(r=>`<option value="${r}">`).join("")}</datalist><div class="ochips">${list.map(r=>`<button type="button" class="ghost sm" onclick="this.form.querySelector('#oWhy').value=this.textContent">${r}</button>`).join("")}</div>`,d=>{
 const r=O.clean(d.querySelector("#oWhy").value);if(r.length<3)throw new Error("Bitte einen Grund angeben.");return r;});

async function step(o,to){
 let body={from:o.status};
 if(to==="confirmed"||to==="time"){const t=await askTime(o,to==="confirmed");if(!t)return;Object.assign(body,t);}
 if(to==="cancelled"){const r=await askReason(o.status==="new"?`Bestellung Nr. ${o.id} ablehnen`:`Bestellung Nr. ${o.id} stornieren`,REASONS);if(!r)return;body.reason=r;}
 if(to!=="time")body.status=to;
 if(busyIds.has(o.id))return;
 busyIds.add(o.id);
 try{
  const d=await call("PUT","/api/admin/orders/"+o.id,body);
  for(const l of [list,hist.rows]){const i=l?.findIndex(x=>x.id===o.id)??-1;if(i>=0)l[i]=d.order;}
  logEv("info","Bestellung",`Nr. ${o.id}: ${to==="time"?"neue Zeit":O.STATUS[to]}`);
  if(to==="confirmed"&&tab==="new"&&!fresh().length)tab="active";
 }catch(e){toast(errText(e),"err");}
 busyIds.delete(o.id);
 revenue();await load();
 if(S.view==="orders")V.orders($("content"),true);
}

// ---- Bestellungen ----
function card(o){
 const late=O.ACTIVE.includes(o.status)&&o.readyAt&&new Date(o.readyAt)<Date.now(),nx=O.next(o),ev=o.events.filter(e=>["failed","none"].includes(e.notice)).at(-1),last=o.events.filter(e=>e.notice!=="skip").at(-1);
 const can=o.status!=="completed"||S.mgr;
 return `<article class="card ord ${o.status}" data-o="${o.id}"><header><h3>Nr. ${o.id} · ${esc(o.name)}</h3><span class="badge ${CLS[o.status]}">${O.STATUS[o.status]}</span></header>
<p class="ord-top"><b>${o.mode==="delivery"?"Lieferung":"Abholung"}</b>, ${o.wantedAt?`gewünscht ${esc(O.when(o.wantedAt))}`:"so schnell wie möglich"}<br><span class="muted">Eingegangen ${esc(O.when(o.createdAt))}</span></p>
${o.readyAt&&o.status!=="cancelled"?`<p class="ord-eta${late?" late":""}">${o.mode==="delivery"?"Beim Kunden":"Fertig"}: ${esc(O.when(o.readyAt))}${late?" (überfällig)":""}</p>`:""}
<p><a href="tel:${esc(o.phone.replace(/[^\d+]/g,""))}">${esc(o.phone)}</a>${o.mode==="delivery"?`<br><a href="https://maps.google.com/?q=${encodeURIComponent(`${o.street}, ${o.plz} ${o.zone}`)}" target="_blank" rel="noopener">${esc(o.street)}, ${esc(o.plz)} ${esc(o.zone)}</a>`:""}</p>
<ul class="ord-items">${o.items.map(x=>`<li><b>${x.qty} ×</b><div><b>${esc(x.number)} ${esc(M.plain(x.name))}</b>${x.size?` ${esc(x.size)}`:""}${x.extras.map(e=>`<br>+ ${esc(O.extraText(e))}`).join("")}${x.note?`<br><em>${esc(x.note)}</em>`:""}</div><span class="num">${M.euro(x.cents)}</span></li>`).join("")}</ul>
${o.note?`<p class="note">${esc(o.note)}</p>`:""}
<p class="ord-sum">${o.feeCents?`<span>Liefergebühr</span><span class="num">${M.euro(o.feeCents)}</span>`:""}<b>Gesamt, bar</b><b class="num">${M.euro(o.totalCents)}</b>${o.invoice?`<span class="muted">Rechnung</span><span class="muted">${esc(o.invoice)}</span>`:""}</p>
${o.reason?`<p class="note bad">Grund: ${esc(o.reason)}</p>`:""}
${ev&&ev===last?`<p class="small">${ev.notice==="failed"?"Die letzte Nachricht kam beim Kunden nicht an. Bitte bei Bedarf anrufen.":"Kunde hat keine Benachrichtigung eingeschaltet und sieht den Stand nur auf seiner Statusseite."}</p>`:last?.notice==="sent"?`<p class="small">Kunde wurde benachrichtigt.</p>`:""}
${can&&nx.length?`<div class="actions">${nx.map((s,i)=>s==="cancelled"?`<button class="danger sm" data-to="cancelled">${o.status==="new"?"Ablehnen":"Stornieren"}</button>`:`<button class="${i?"ghost ":""}sm" data-to="${s}">${DO[s]}</button>`).join("")}${O.ACTIVE.includes(o.status)&&o.status!=="new"?`<button class="ghost sm" data-to="time">Zeit ändern</button>`:""}</div>`:""}</article>`;
}
const TABS=()=>[["new","Neu"],["active","Aktiv"],["done","Heute fertig"],...(S.mgr?[["history","Alle"]]:[])];
V.orders=(el,soft)=>{
 const groups={new:fresh(),active:(list||[]).filter(o=>O.ACTIVE.includes(o.status)&&o.status!=="new").sort((a,b)=>new Date(a.readyAt)-new Date(b.readyAt)),done:(list||[]).filter(o=>!O.ACTIVE.includes(o.status))};
 if(!soft&&tab==="new"&&list&&!groups.new.length&&groups.active.length)tab="active";
 if(!soft||el.dataset.v!=="orders"||!$("ordBody")){
  el.dataset.v="orders";
  el.innerHTML=`<div class="view">${head("Online-Bestellungen","Bestellungen","Neue Bestellungen erscheinen von selbst und klingeln, bis du sie bestätigst oder ablehnst.")}<div id="ordTop"></div><div class="seg" id="ordTabs"></div><div id="ordBody"></div></div>`;
  $("ordTabs").onclick=e=>{const b=e.target.closest("[data-t]");if(!b)return;tab=b.dataset.t;if(tab==="history")history();V.orders(el,true);};
  $("ordBody").onclick=e=>{
   const b=e.target.closest("[data-to]"),c=e.target.closest("[data-o]");
   if(b&&c){const o=[...(list||[]),...(hist.rows||[])].find(x=>x.id===Number(c.dataset.o));if(o)step(o,b.dataset.to);}
   if(e.target.closest("#hMore"))history(true);
  };
  $("ordTop").onclick=e=>{const a=e.target.closest("[data-a]")?.dataset.a;if(a==="open")toggleOpen();if(a==="sound"){sound=!sound;try{localStorage.setItem("pi-order-sound",sound?"on":"off");}catch{}if(sound)beep();V.orders(el,true);}if(a==="device")device(e.target.closest("button"));};
  $("ordBody").dataset.tab="";
 }
 const canPush=!!pushKey&&"serviceWorker" in navigator&&"PushManager" in window&&window.Notification?.permission!=="denied";
 let here=false;try{here=localStorage.getItem("pi-order-device")==="1"&&window.Notification?.permission==="granted";}catch{}
 $("ordTop").innerHTML=`${err?`<div class="note bad">${esc(errText(err))} Neuer Versuch läuft.</div>`:""}${open===false?`<div class="note bad">Die Bestellannahme ist aus. Kunden sehen die Speisekarte, können aber nicht online bestellen.</div>`:""}${fresh().length&&muted()&&sound?`<div class="note">Der Browser spielt noch keinen Ton. Tippe einmal auf diese Seite.</div>`:""}
<div class="actions" style="margin:0 0 14px">${open===null?"":`<button class="${open?"ghost ":""}sm" data-a="open">${open?"Bestellannahme ausschalten":"Bestellannahme einschalten"}</button>`}<button class="ghost sm" data-a="sound">${sound?"Ton ist an":"Ton ist aus"}</button>${here?`<span class="small">Dieses Gerät meldet neue Bestellungen auch bei geschlossener Seite.</span>`:canPush?`<button class="ghost sm" data-a="device">Dieses Gerät auch bei geschlossener Seite benachrichtigen</button>`:""}</div>`;
 $("ordTabs").innerHTML=TABS().map(([k,l])=>`<button type="button" data-t="${k}" class="${tab===k?"on":""}">${l}${groups[k]?.length?` (${groups[k].length})`:""}</button>`).join("");
 const body=$("ordBody");
 if(tab==="history"){if(body.dataset.tab!=="history"){body.innerHTML=`<input id="hQ" type="search" placeholder="Name, Telefon, Bestell- oder Rechnungsnummer" aria-label="Bestellungen suchen" value="${esc(hist.q)}" style="margin:14px 0"><div id="hList"></div>`;let t;$("hQ").oninput=e=>{hist.q=e.target.value;clearTimeout(t);t=setTimeout(()=>history(),350);};}body.dataset.tab="history";drawHist();return;}
 body.dataset.tab=tab;
 const rows=groups[tab],none={new:"Keine neuen Bestellungen.",active:"Gerade ist nichts in Arbeit.",done:"Heute wurde noch keine Bestellung abgeschlossen."}[tab];
 body.innerHTML=!list?(err?"":skel(2,220)):rows.length?`<div class="ord-grid">${rows.map(card).join("")}</div>`:emptyBox(none,"i-check");
};
async function history(more){
 const q=hist.q;
 try{
  const d=await call("GET",`/api/admin/orders?history=1&q=${encodeURIComponent(q)}${more&&hist.rows?.length?`&before=${hist.rows.at(-1).id}`:""}`);
  if(q!==hist.q)return;
  hist.rows=more?[...hist.rows,...d.orders]:d.orders;hist.more=d.more;hist.err=null;
 }catch(e){hist.err=e;}
 drawHist();
}
function drawHist(){
 const el=$("hList");if(!el||tab!=="history")return;
 el.innerHTML=hist.err?`<div class="note bad">${esc(errText(hist.err))}</div>`:!hist.rows?skel(2,60):hist.rows.length?`${hist.rows.map(o=>`<details class="ohist"><summary><b>Nr. ${o.id}</b><span>${esc(fmtDT(o.createdAt))}<br>${esc(o.name)}</span><span class="num">${M.euro(o.totalCents)}<br><small>${esc(o.invoice||"ohne Rechnung")}</small></span><span class="badge ${CLS[o.status]}">${O.STATUS[o.status]}</span></summary>${card(o)}</details>`).join("")}${hist.more?`<button class="ghost" id="hMore">Weitere laden</button>`:""}`:emptyBox("Keine Bestellungen gefunden.");
}
async function toggleOpen(){
 const to=!open;
 if(!await ask(to?"Bestellannahme einschalten?":"Bestellannahme ausschalten?",to?"Kunden können ab sofort online bestellen. Diese Seite sollte während der Öffnungszeiten auf einem Gerät geöffnet sein.":"Kunden können dann nicht mehr online bestellen. Laufende Bestellungen bleiben bestehen.",to?"Einschalten":"Ausschalten",!to))return;
 try{open=(await call("PUT","/api/admin/orders/config",{open:to})).open;toast(open?"Bestellannahme ist an.":"Bestellannahme ist aus.");}catch(e){toast(errText(e),"err");}
 V.orders($("content"),true);
}
const device=b=>busy(b,async()=>{
 try{
  if(await Notification.requestPermission()!=="granted")throw new Error("Bitte Benachrichtigungen für diese Seite im Browser erlauben.");
  await navigator.serviceWorker.register("/sw.js");
  const reg=await navigator.serviceWorker.ready,key=Uint8Array.from(atob(pushKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
  let s=await reg.pushManager.getSubscription();
  if(s&&String(new Uint8Array(s.options.applicationServerKey||[]))!==String(key)){await s.unsubscribe();s=null;}
  s??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  await call("PUT","/api/admin/orders/device",{subscription:s.toJSON()});
  try{localStorage.setItem("pi-order-device","1");}catch{}
  toast("Dieses Gerät wird bei neuen Bestellungen benachrichtigt.");
 }catch(e){toast(errText(e),"err");}
 V.orders($("content"),true);
});

// ---- Rechnungen und Umsatz ----
// Letzte Rechnung der alten Zählung (587 €). Sie bleibt in Supabase und wird hier nur angezeigt.
const OLD_END=Date.parse("2026-12-28T18:57:00Z");
async function revenue(){
 if(!S.mgr)return;
 try{S.rev=await call("GET","/api/invoices?summary=1");}catch{S.rev=null;}
 if(S.view==="overview")render(true);
}
async function loadInv(){
 const p=new URLSearchParams();if(inv.from)p.set("from",inv.from);if(inv.to)p.set("to",inv.to);
 const [a,b]=await Promise.allSettled([call("GET","/api/invoices?"+p),inv.old||fetchActivity(Date.parse("2026-01-01"),Date.now()+6e4)]);
 if(a.status==="fulfilled"){inv.data=a.value;inv.err=null;}else inv.err=a.reason;
 if(b.status==="fulfilled")inv.old=b.value;
 if(S.view==="invoices")drawInv();
}
V.invoices=(el,soft)=>{
 if(soft&&el.dataset.v==="invoices"&&$("invBody"))return;
 el.dataset.v="invoices";inv.old=null;
 el.innerHTML=`<div class="view">${head("Auswertung ab 28.12.2026","Rechnungen &amp; Umsatz","Jeder Kartenscan und jede bestätigte Online-Bestellung bekommt automatisch eine eigene Rechnungsnummer. Als Umsatz zählt nur, was bezahlt ist.")}
<section class="card noprint"><div class="inv-range"><div><label class="f" for="iFrom" style="margin-top:0">Von</label><input id="iFrom" type="date" min="2026-12-28" value="${esc(inv.from||"2026-12-28")}"></div><div><label class="f" for="iTo" style="margin-top:0">Bis</label><input id="iTo" type="date" min="2026-12-28" value="${esc(inv.to)}"></div><button class="sm" id="iGo">Anwenden</button></div></section><div id="invBody" style="margin-top:14px">${skel(4,110)}</div></div>`;
 $("iGo").onclick=()=>{const f=$("iFrom").value,t=$("iTo").value;if(t&&f&&t<f){toast("Das Ende muss nach dem Beginn liegen.","err");return;}inv.from=f;inv.to=t;loadInv();};
 $("invBody").onclick=async e=>{
  const c=e.target.closest("[data-void]"),f=e.target.closest("[data-f]");
  if(f){inv.filter=f.dataset.f;drawInv();}
  if(c){const r=await askReason(`Rechnung ${c.dataset.no} stornieren`,["Falscher Betrag","Doppelt erfasst","Kauf rückgängig gemacht"]);if(!r)return;
   try{await call("PUT","/api/invoices/"+c.dataset.void,{reason:r});toast("Rechnung storniert.");}catch(x){toast(errText(x),"err");}revenue();loadInv();}
  if(e.target.closest("#iCsv"))downloadCSV("rechnungen",[["Rechnungsnummer","Erstellt","Bezahlt","Herkunft","Betrag (EUR)","Status","Grund"],...inv.data.invoices.map(i=>[i.number,fmtDT(i.createdAt),i.confirmedAt?fmtDT(i.confirmedAt):"",i.orderId?`Online-Bestellung ${i.orderId}`:"Kartenscan",(i.amountCents/100).toFixed(2).replace(".",","),IST[i.status][0],i.reason])]);
 };
 loadInv();
};
const IST={open:["Offen","warn"],confirmed:["Bezahlt","ok"],cancelled:["Storniert","bad"],rejected:["Nicht gebucht","mute"]};
function drawInv(){
 const el=$("invBody");if(!el)return;
 if(inv.err&&!inv.data){el.innerHTML=`<div class="note bad">${esc(errText(inv.err))}</div>`;return;}
 const d=inv.data,ok=d.confirmed,ours=e=>/^(PI|TEST)-/.test(e.invoice||""),sum=l=>l.reduce((a,e)=>a+(Number(e.amount)||0),0);
 const before=inv.old?inv.old.stamps.filter(e=>e.t<=OLD_END):null,hand=inv.old?inv.old.stamps.filter(e=>e.t>OLD_END&&!ours(e)):[];
 const rows=d.invoices.filter(i=>inv.filter==="all"?i.status!=="rejected":i.status===inv.filter);
 el.innerHTML=`<div class="kpis">${kpi("Rechnungsumsatz",M.euro(ok.cents),"nur bezahlte Rechnungen","i-euro",true)}${kpi("Rechnungen",fmtN(ok.n),ok.n?`im Schnitt ${M.euro(Math.round(ok.cents/ok.n))}`:"noch keine","i-check")}${kpi("Noch offen",M.euro(d.open.cents),plural(d.open.n,"Rechnung","Rechnungen"),"i-clock")}${kpi("Storniert",fmtN(d.cancelled.n),`${M.euro(d.cancelled.cents)}, nicht im Umsatz`,"i-x")}</div>
${hand.length?`<div class="note">Dazu kommen ${eur(sum(hand))} aus ${plural(hand.length,"Kauf","Käufen")} seit dem 28.12.2026, bei denen die Nummer noch in der alten Version von Hand eingetragen wurde.</div>`:""}
<section class="card" style="margin-top:14px"><header><h3>${ico("i-chart")}Umsatz pro Tag</h3></header><div id="invCh"></div></section>
<section class="card" style="margin-top:14px"><header><h3>Rechnungen</h3><button class="ghost sm" id="iCsv">CSV-Export</button></header><div class="seg">${[["all","Alle"],["confirmed","Bezahlt"],["open","Offen"],["cancelled","Storniert"],["rejected","Nicht gebucht"]].map(([k,l])=>`<button type="button" data-f="${k}" class="${inv.filter===k?"on":""}">${l}</button>`).join("")}</div>
${rows.length?rows.map(i=>`<div class="inv"><div><b>${esc(i.number)}</b><span>${esc(fmtDT(i.confirmedAt||i.createdAt))}, ${i.orderId?`Online-Bestellung Nr. ${i.orderId}`:"Kartenscan"}${i.stamped?", mit Stempel":""}${i.reason&&i.status!=="confirmed"?`<br>Grund: ${esc(errText({message:i.reason}))}`:""}</span></div><b class="num">${M.euro(i.amountCents)}</b><span class="badge ${IST[i.status][1]}">${IST[i.status][0]}</span>${i.source==="scan"&&["open","confirmed"].includes(i.status)?`<button class="ghost sm" data-void="${i.id}" data-no="${esc(i.number)}">Stornieren</button>`:""}</div>`).join(""):emptyBox("Keine Rechnungen in dieser Auswahl.")}
<p class="small">Beim Stornieren bleibt der Stempel auf der Kundenkarte erhalten. Online-Bestellungen stornierst du unter „Bestellungen“.</p></section>
<section class="card" style="margin-top:14px"><header><h3>Frühere Zählung</h3><span class="badge mute plain">abgeschlossen</span></header>${before?`<p><b>${eur(sum(before))}</b> aus ${plural(before.length,"Rechnung","Rechnungen")} bis zum Start der neuen Auswertung. Diese Daten sind vollständig gespeichert und zählen oben nicht mit. Einzelheiten stehen in den Kundenprofilen und unter „Berichte“.</p>`:`<p class="small">Die früheren Rechnungen konnten gerade nicht geladen werden. Sie bleiben gespeichert.</p>`}</section>`;
 const from=Date.parse(d.from+"T12:00:00"),to=Math.max(from,Math.min(d.to?Date.parse(d.to+"T12:00:00"):Infinity,Date.now()));
 barChart($("invCh"),series(buckets(from,to),d.days,x=>Date.parse(x.day+"T12:00:00"),x=>x.cents/100),{label:"Umsatz",fmt:eur,empty:"Noch kein Umsatz in diesem Zeitraum."});
}
return {pills,revenue,load,start(){load();revenue();}};
})();
