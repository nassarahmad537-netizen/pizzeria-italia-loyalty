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
let list=null,open=null,err=null,tab="new",busyIds=new Set(),lastUser=null;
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
 try{const d=await call("GET","/api/admin/orders");list=d.orders;open=d.open;err=null;}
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
PiNav.layers.push(()=>dlg.open&&(dlg.querySelector("[data-no]").click(),true));
function form(title,html,read,ok="Speichern"){
 return new Promise(res=>{
  dlg.innerHTML=`<form novalidate><h3>${title}</h3>${html}<p class="note bad hidden" data-err></p><div class="actions"><button type="button" class="ghost" data-no>Abbrechen</button><button type="submit">${ok}</button></div></form>`;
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
 },first?"Bestätigen":"Zeit speichern");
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
 if(S.view==="orders")V.orders($("content"),true);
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
// Aufbau der Karte nach Wichtigkeit in der Küche: wann und wie, für wen, was, Betrag, nächster Schritt.
const tel=p=>"tel:"+p.replace(/[^\d+]/g,"");
const mins=ms=>{const m=Math.max(1,Math.round(ms/6e4));return m<60?`${m} Min.`:m<1440?`${Math.floor(m/60)} Std.${m%60?` ${m%60} Min.`:""}`:`${Math.floor(m/1440)} ${m<2880?"Tag":"Tagen"}`;};
// Fertige Abholung: Das Restaurant ist nicht im Verzug, nur der Gast fehlt noch
const waiting=o=>o.status==="ready"&&o.mode==="pickup"&&!!o.readyAt&&new Date(o.readyAt)<Date.now();
const isLate=o=>O.ACTIVE.includes(o.status)&&!waiting(o)&&!!o.readyAt&&new Date(o.readyAt)<Date.now();
const kind=o=>`${ico(o.mode==="delivery"?"i-truck":"i-bag")}${o.mode==="delivery"?"Lieferung":"Abholung"}`;
// O.when() ohne Uhrzeit: leer, wenn es heute ist
const otherDay=d=>O.when(d).split(", ").slice(0,-1).join(", ");
function timing(o){
 const now=Date.now(),t=o.status==="new"?o.wantedAt:o.readyAt;
 if(o.status==="new"){
  const wait=`wartet seit ${mins(now-new Date(o.createdAt))}`;
  return t?[O.clock(t),`Wunschzeit${otherDay(t)?`, ${otherDay(t)}`:""}`,wait]:["Sofort","so schnell wie möglich",wait];
 }
 if(!t)return ["–","ohne Zeitangabe",""];
 const diff=new Date(t)-now;
 if(waiting(o))return [O.clock(t),"zugesagte Zeit","wartet auf Abholung"];
 return [O.clock(t),(o.mode==="delivery"?"beim Kunden":"abholbereit")+(otherDay(t)?`, ${otherDay(t)}`:""),diff<0?`${mins(-diff)} überfällig`:`in ${mins(diff)}`];
}
function band(o){
 const [big,label,rest]=timing(o),steps=["confirmed","preparing","ready",...(o.mode==="delivery"?["on_the_way"]:[])],at=steps.indexOf(o.status);
 return `<header class="oc-band"><div class="oc-line"><span class="oc-kind">${kind(o)}</span><span class="oc-no">Nr. ${o.id}</span></div>
<div class="oc-when"><b class="num">${esc(big)}</b><p><strong>${esc(rest)}</strong><span>${esc(label)}</span></p></div>
${at<0?"":`<div class="oc-steps" role="img" aria-label="Schritt ${at+1} von ${steps.length}: ${O.STATUS[o.status]}">${steps.map((s,i)=>`<i class="${i<=at?"on":""}"></i>`).join("")}</div><p class="oc-state">${O.STATUS[o.status]}</p>`}</header>`;
}
const item=x=>`<li><span class="oc-qty${x.qty>1?" many":""}">${x.qty}<small>×</small></span><div><b>${esc(M.plain(x.name))}</b><span class="oc-meta">${[x.number&&`Nr. ${x.number}`,x.size].filter(Boolean).map(esc).join(" · ")}</span>${x.extras.map(e=>`<span class="oc-extra">+ ${esc(O.extraText(e))}</span>`).join("")}${x.note?`<span class="oc-wish">${esc(x.note)}</span>`:""}</div><span class="num">${M.euro(x.cents)}</span></li>`;
function told(o){
 const last=o.events.filter(e=>e.notice!=="skip").at(-1)?.notice;
 const t={failed:["i-alert","Die letzte Nachricht kam nicht an. Bitte bei Bedarf anrufen."],none:["i-info","Kunde bekommt keine Nachrichten und sieht den Stand nur auf seiner Statusseite."],sent:["i-check","Kunde ist benachrichtigt."]}[last];
 return t?`<p class="oc-told ${last}">${ico(t[0])}${t[1]}</p>`:"";
}
function acts(o){
 const nx=O.next(o),wait=busyIds.has(o.id)?" disabled":"";
 if(!nx.length||(o.status==="completed"&&!S.mgr))return "";
 const btn=(to,cls,text)=>`<button type="button" class="${cls}" data-to="${to}"${wait}>${text}</button>`;
 const no=btn("cancelled","oc-no-btn",o.status==="new"?"Ablehnen":"Stornieren");
 if(o.status==="new")return `<footer class="oc-acts first">${no}${btn("confirmed","oc-go",DO.confirmed)}</footer>`;
 const [main,...more]=nx.filter(s=>s!=="cancelled");
 return `<footer class="oc-acts">${main?btn(main,"oc-go",DO[main]):""}<div>${more.map(s=>btn(s,"ghost",DO[s])).join("")}${O.ACTIVE.includes(o.status)?btn("time","ghost","Zeit ändern"):""}${no}</div></footer>`;
}
// flat: in einer aufgeklappten Zeile, die Nummer, Name und Status schon zeigt
function card(o,flat){
 const place=o.mode==="delivery"?`${o.street}, ${o.plz} ${o.zone}`:"";
 const facts=[["Art",o.mode==="delivery"?"Lieferung":"Abholung"],["Eingegangen",fmtDT(o.createdAt)],["Gewünscht",o.wantedAt?fmtDT(o.wantedAt):"so schnell wie möglich"],...(o.readyAt?[["Zugesagt",fmtDT(o.readyAt)]]:[])];
 return `<article class="ocard ${flat?"flat":isLate(o)?"late":o.status}" data-o="${o.id}" aria-label="Bestellung Nr. ${o.id}, ${esc(o.name)}">${flat?`<dl class="oc-facts">${facts.map(([a,b])=>`<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>`:band(o)}
<section class="oc-who"><div><h3>${esc(o.name)}</h3>${place?`<p>${esc(o.street)}<br>${esc(o.plz)} ${esc(o.zone)}</p>`:""}<p class="num">${esc(o.phone)}</p></div>
<a class="oc-round" href="${esc(tel(o.phone))}" aria-label="${esc(o.name)} anrufen">${ico("i-phone")}</a>${place?`<a class="oc-round" href="https://maps.google.com/?q=${encodeURIComponent(place)}" target="_blank" rel="noopener" aria-label="Route zu ${esc(place)}">${ico("i-route")}</a>`:""}</section>
${o.note?`<p class="oc-note"><b>Hinweis</b>${esc(o.note)}</p>`:""}${o.reason?`<p class="oc-note bad"><b>Grund der Absage</b>${esc(o.reason)}</p>`:""}
<ul class="oc-items">${o.items.map(item).join("")}</ul>
<div class="oc-sum"><div><span>Gesamt, bar</span><small>${[o.feeCents?`inkl. ${M.euro(o.feeCents)} Liefergebühr`:"",o.invoice?`Rechnung ${esc(o.invoice)}`:""].filter(Boolean).join("<br>")}</small></div><b class="num">${M.euro(o.totalCents)}</b></div>
${told(o)}${window.PiDrivers?.slot(o)||""}${acts(o)}</article>`;
}
// Erledigte Bestellungen als Zeile zum Aufklappen. Offene Zeilen bleiben beim Aktualisieren offen.
const opened=new Set();
const row=o=>`<details class="orow" data-r="${o.id}"><summary><span class="orow-ic">${ico(o.mode==="delivery"?"i-truck":"i-bag")}</span><span class="orow-who"><b>${esc(o.name)}</b><small>Nr. ${o.id} · ${esc(fmtDT(o.createdAt))}</small></span><span class="orow-sum"><b class="num">${M.euro(o.totalCents)}</b><small class="st ${CLS[o.status]}">${O.STATUS[o.status]}</small></span>${ico("i-chev","i orow-ch")}</summary>${card(o,true)}</details>`;
// Nur bei echten Änderungen neu zeichnen: Die Liste lädt alle 10 Sekunden, ein Tipp darf dabei nicht verloren gehen
const drawn=new WeakMap();
function put(el,html){if(drawn.get(el)===html&&el.firstChild)return;el.innerHTML=html;drawn.set(el,html);el.querySelectorAll("[data-r]").forEach(d=>{d.open=opened.has(Number(d.dataset.r));});}
const wait=n=>`<div class="ord-grid">${'<div class="ocard sk ocard-sk"></div>'.repeat(n)}</div>`;

const TABS=()=>[["new","Neu"],["active","Aktiv"],["done","Fertig"],...(S.mgr?[["history","Alle"]]:[])];
V.orders=(el,soft)=>{
 const groups={new:fresh(),active:(list||[]).filter(o=>O.ACTIVE.includes(o.status)&&o.status!=="new").sort((a,b)=>new Date(a.readyAt)-new Date(b.readyAt)),done:(list||[]).filter(o=>!O.ACTIVE.includes(o.status))};
 if(!soft&&tab==="new"&&list&&!groups.new.length&&groups.active.length)tab="active";
 if(!soft||el.dataset.v!=="orders"||!$("ordBody")){
  el.dataset.v="orders";
  el.innerHTML=`<div class="view orders"><h1 class="sr">Bestellungen</h1><div id="ordTop"></div><div class="otabs" id="ordTabs"></div><div id="ordBody"></div><section class="ord-push"><h3>Benachrichtigungen auf diesem Gerät</h3><div id="ordPush"></div></section></div>`;
  window.PiStaffPush?.mount($("ordPush"),{token:async()=>(await db.auth.getSession()).data.session?.access_token,cls:{main:"sm",ghost:"ghost sm",row:"actions",note:"small",bad:"small"}});
  $("ordTabs").onclick=e=>{const b=e.target.closest("[data-t]");if(!b)return;tab=b.dataset.t;if(tab==="history")history();V.orders(el,true);};
  $("ordBody").onclick=e=>{
   const b=e.target.closest("[data-to]"),c=e.target.closest("[data-o]");
   if(b&&c){const o=[...(list||[]),...(hist.rows||[])].find(x=>x.id===Number(c.dataset.o));if(o)step(o,b.dataset.to);}
   if(e.target.closest("#hMore"))history(true);
  };
  $("ordBody").addEventListener("toggle",e=>{const id=Number(e.target.dataset?.r);if(id)opened[e.target.open?"add":"delete"](id);},true);
  $("ordTop").onclick=e=>{const a=e.target.closest("[data-a]")?.dataset.a;if(a==="open")toggleOpen();if(a==="sound"){sound=!sound;try{localStorage.setItem("pi-order-sound",sound?"on":"off");}catch{}if(sound)beep();V.orders(el,true);}};
  $("ordBody").dataset.tab="";
 }
 put($("ordTop"),`<div class="ord-ctl">${open===null?"<span></span>":`<button type="button" class="oswitch" role="switch" aria-checked="${open}" data-a="open"><i></i><span><b>Bestellannahme</b><small>${open?"Kunden können bestellen":"Ausgeschaltet"}</small></span></button>`}<button type="button" class="osound${sound?" on":""}" data-a="sound" aria-pressed="${sound}" aria-label="Bestellton">${ico(sound?"i-sound":"i-mute")}<span>${sound?"Ton an":"Ton aus"}</span></button></div>
${err?`<div class="note bad">${esc(errText(err))} Neuer Versuch läuft.</div>`:""}${open===false?`<div class="note bad">Kunden sehen die Speisekarte, können aber nicht online bestellen.</div>`:""}${fresh().length&&muted()&&sound?`<div class="note">Der Browser spielt noch keinen Ton. Tippe einmal auf diese Seite.</div>`:""}`);
 put($("ordTabs"),TABS().map(([k,l])=>`<button type="button" data-t="${k}" class="${tab===k?"on":""}${k==="new"&&groups.new.length?" hot":""}" aria-pressed="${tab===k}">${l}${groups[k]?.length?`<i>${groups[k].length}</i>`:""}</button>`).join(""));
 const body=$("ordBody");
 if(tab==="history"){if(body.dataset.tab!=="history"){drawn.delete(body);body.innerHTML=`<label class="search ord-search">${ico("i-search")}<input id="hQ" type="search" placeholder="Name, Telefon oder Nummer" aria-label="Bestellungen suchen: Name, Telefon, Bestell- oder Rechnungsnummer" value="${esc(hist.q)}"></label><div id="hList"></div>`;let t;$("hQ").oninput=e=>{hist.q=e.target.value;clearTimeout(t);t=setTimeout(()=>history(),350);};}body.dataset.tab="history";drawHist();return;}
 body.dataset.tab=tab;
 const rows=groups[tab],none={new:"Keine neuen Bestellungen. Sie erscheinen hier von selbst und klingeln.",active:"Gerade ist nichts in Arbeit.",done:"Heute wurde noch keine Bestellung abgeschlossen."}[tab];
 put(body,!list?(err?"":wait(2)):!rows.length?emptyBox(none,"i-check"):tab==="done"?`<div class="orows">${rows.map(row).join("")}</div>`:`<div class="ord-grid">${rows.map(o=>card(o)).join("")}</div>`);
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
 put(el,hist.err?`<div class="note bad">${esc(errText(hist.err))}</div>`:!hist.rows?skel(2,60):hist.rows.length?`<div class="orows">${hist.rows.map(row).join("")}</div>${hist.more?`<button type="button" class="ghost ord-more" id="hMore">Weitere laden</button>`:""}`:emptyBox("Keine Bestellungen gefunden."));
}
async function toggleOpen(){
 const to=!open;
 if(!await ask(to?"Bestellannahme einschalten?":"Bestellannahme ausschalten?",to?"Kunden können ab sofort online bestellen. Diese Seite sollte während der Öffnungszeiten auf einem Gerät geöffnet sein.":"Kunden können dann nicht mehr online bestellen. Laufende Bestellungen bleiben bestehen.",to?"Einschalten":"Ausschalten",!to))return;
 try{open=(await call("PUT","/api/admin/orders/config",{open:to})).open;toast(open?"Bestellannahme ist an.":"Bestellannahme ist aus.");}catch(e){toast(errText(e),"err");}
 V.orders($("content"),true);
}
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
// Genau eine Bestellung unter „Alle“ aufgeklappt zeigen (Link aus „Bewertungen“)
function find(id){hist.q="#"+id;hist.rows=null;tab="history";opened.add(id);go("orders");history();}
return {call,form,find,pills,revenue,load,start(){load();revenue();}};
})();
