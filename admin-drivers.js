/* ================= Fahrer-Verwaltung =================
   Regeln: driver.js. Server: netlify/functions/admin-drivers.mts (nur Manager) und admin-deliveries.mts (auch Mitarbeiter).
   Bestellungen bleiben Sache von admin-orders.js: Dort zeigt slot() nur den Stand der Lieferung und den Knopf „Fahrer anfordern“. */
"use strict";
window.PiDrivers=(()=>{
const D=window.PiDriver,{call,form}=window.PiOrders;
const JOB={open:"warn",searching:"info",accepted:"info",picked_up:"ok",delivered:"mute",cancelled:"bad"};
const MAN={pending:"warn",active:"ok",inactive:"mute",rejected:"bad",erased:"mute"};
const OFFER={offered:"gefragt",accepted:"angenommen",declined:"abgelehnt",withdrawn:"zurückgezogen"};
let jobs=null,board=null,people=null,err=null,tab="jobs",detail=null,older=null,log=null,user=null,dirty=false;

// ---- Laden ----
async function load(){
 if(!S.user||!S.staff)return;
 if(user!==S.user.id){user=S.user.id;jobs=board=people=log=older=detail=null;tab="jobs";dirty=false;}
 try{take(await call("GET","/api/admin/deliveries"));err=null;}catch(e){err=e;}
 paint();
}
function take(d){board=d;jobs=d.deliveries;pills();}
async function loadPeople(){
 if(!S.mgr)return;
 try{people=await call("GET","/api/admin/drivers");err=null;}catch(e){err=e;}
 paint();
}
// Laufende Aufträge auch in der Bestellansicht aktuell halten
let turn=0;
setInterval(()=>{if(document.hidden||!S.user)return;if(["orders","drivers"].includes(S.view)||++turn%6===0)load();},10000);
function paint(){
 if(S.view==="orders")V.orders($("content"),true);
 if(S.view==="drivers")draw();
 notifyCheck();
}
const waiting=()=>(board?.applications||[]).filter(a=>a.status==="pending");
function pills(){const n=waiting().length;document.querySelectorAll("[data-pill=drivers]").forEach(e=>{e.textContent=n;e.classList.toggle("hidden",!n);});}
// Einträge für die Glocke und die Ansicht „Benachrichtigungen“
const notifs=()=>(board?.applications||[]).map(a=>({id:"drv:"+a.id,kind:"driver",at:a.at,title:"Neue Fahrerbewerbung",body:`${a.name}, ${D.DRIVER[a.status].toLowerCase()}`}));

// ---- Lieferaufträge ----
const name=j=>j.orderId?`Bestellung Nr. ${j.orderId}`:`Lieferauftrag L${j.id}`;
const jobOf=o=>(jobs||[]).find(j=>j.orderId===o.id&&j.status!=="cancelled");
const who=j=>j.driver?.name||(j.status==="searching"?asked(j):"Noch kein Fahrer");
const asked=j=>{const n=j.offers.filter(f=>f.status==="offered").length;return n?`${n} Fahrer gefragt`:j.offers.some(f=>f.status==="declined")?"Bisher nur Absagen":"Gerade ist kein Fahrer online";};
// In der Bestellkarte von admin-orders.js
function slot(o){
 if(o.mode!=="delivery"||!jobs)return "";
 const j=jobOf(o);
 if(j)return `<div class="drv-slot">${ico("i-truck")}<div><b>${esc(who(j))}</b><span class="badge ${JOB[j.status]}">${D.STATUS[j.status]}</span></div>${j.status==="open"?`<button type="button" class="ghost sm" data-drv="ask" data-id="${j.id}">Anfordern</button>`:`<button type="button" class="ghost sm" data-drv="see">Ansehen</button>`}</div>`;
 return ["confirmed","preparing","ready","on_the_way"].includes(o.status)?`<div class="drv-slot">${ico("i-truck")}<div><b>Lieferung</b></div><button type="button" class="ghost sm" data-drv="new" data-order="${o.id}">Fahrer anfordern</button></div>`:"";
}
const online=()=>(board?.drivers||[]).filter(d=>d.online);
function askFields(zone,j){
 const q=D.quote(board.pay,zone,j?.meters??null),cents=j?.payCents??q.cents,free=online();
 return `<div class="row g2 drv-two"><div><label class="f" for="dKm">Entfernung in km</label><input id="dKm" inputmode="decimal" autocomplete="off" value="${D.input(q.meters,1000)}"></div>
<div><label class="f" for="dPay">Vergütung in €</label><input id="dPay" inputmode="decimal" autocomplete="off" value="${D.input(cents,100)}"${S.mgr?"":" readonly"}></div></div>
<p class="small drv-hint"${cents===null?"":" hidden"}>${board.pay?"Für diesen Ort ist keine Vergütung eingestellt.":"Es ist noch keine Vergütung eingestellt."}${S.mgr?" Trage sie hier ein oder lege sie unter „Vergütung“ fest.":" Bitte den Manager fragen."}</p>
<label class="f">Wen fragen?</label><div class="drv-who"><label><input type="radio" name="to" value="all" checked><span><b>Alle verfügbaren Fahrer</b><small>${free.length?`${free.length} online`:"Gerade ist niemand online. Wer sich einschaltet, bekommt das Angebot."}</small></span></label>${free.map(d=>`<label><input type="radio" name="to" value="${d.id}"><span><b>${esc(d.name)}</b><small>${D.VEHICLE[d.vehicle]}${d.running?`, ${d.running} laufend`:""}</small></span></label>`).join("")}</div>`;
}
function readAsk(d){
 const meters=D.parseKm(d.querySelector("#dKm").value),payCents=D.parseEuro(d.querySelector("#dPay").value,"Vergütung"),to=d.querySelector("[name=to]:checked").value;
 if(to!=="none"){if(!meters)throw new Error("Bitte die Entfernung eintragen.");if(payCents===null)throw new Error("Bitte die Vergütung eintragen.");}
 return {meters,...(S.mgr?{payCents}:{}),to:to==="all"?"all":to==="none"?null:Number(to)};
}
// Betrag mitrechnen, bis er von Hand geändert wird
document.addEventListener("input",e=>{
 const box=e.target.closest(".odlg");if(!box)return;
 const pay=box.querySelector("#dPay"),km=box.querySelector("#dKm"),zone=box.querySelector("#mZone")?.value??box.querySelector("[data-zone]")?.dataset.zone;
 if(!pay||!board)return;
 const hint=()=>{box.querySelector(".drv-hint").hidden=!!pay.value.trim();};
 if(e.target===pay){pay.dataset.own="1";hint();return;}
 if(e.target.id==="mZone"){const z=board.zones.find(z=>z.name===zone);if(z){box.querySelector("#mPlz").value=z.plz;const q=D.quote(board.pay,zone);if(q.meters!==null)km.value=D.input(q.meters,1000);}}
 if(pay.dataset.own||(e.target!==km&&e.target.id!=="mZone"))return;
 try{const c=D.quote(board.pay,zone,D.parseKm(km.value)).cents;pay.value=c===null?"":D.input(c,100);hint();}catch{}
});
async function send(method,path,body,done){
 try{
  const d=await call(method,path,body);take(d);
  toast(typeof done==="function"?done(d):done);
  if(S.mgr&&people)loadPeople();
 }catch(e){toast(errText(e),"err");await load();}
 paint();
}
const told=d=>d.asked?`${d.asked} Fahrer gefragt.`:"Auftrag ist offen. Das Angebot erscheint, sobald ein Fahrer online geht.";
async function request(orderId,id){
 if(!board)await load();
 const j=id&&(jobs||[]).find(x=>x.id===id),o=orderId&&(await call("GET","/api/admin/orders").catch(()=>null))?.orders.find(x=>x.id===orderId);
 const zone=j?j.zone:o?.zone;
 if(!zone){toast("Der Auftrag ließ sich nicht laden. Bitte noch einmal versuchen.","err");return;}
 const r=await form(`Fahrer für ${j?name(j):`Bestellung Nr. ${orderId}`}`,`<p data-zone="${esc(zone)}">Lieferung nach ${esc(zone)}. Der Fahrer sieht Ort, Zeit, Entfernung und Vergütung, Kundendaten erst nach der Annahme.</p>${askFields(zone,j)}`,readAsk,"Anfragen");
 if(!r)return;
 await (j?send("PUT","/api/admin/deliveries/"+j.id,{action:"request",...r},told):send("POST","/api/admin/deliveries",{orderId,...r},told));
}
async function manual(){
 const r=await form("Lieferauftrag anlegen",`<p>Für telefonische Bestellungen. Online-Bestellungen übernimmst du direkt unter „Bestellungen“.</p>
<label class="f" for="mName">Name</label><input id="mName" maxlength="80" autocomplete="off"><label class="f" for="mTel">Telefon</label><input id="mTel" type="tel" maxlength="30" autocomplete="off"><label class="f" for="mStr">Straße und Hausnummer</label><input id="mStr" maxlength="100" autocomplete="off">
<div class="row g2 drv-two"><div><label class="f" for="mZone">Ort</label><input id="mZone" list="mZones" maxlength="60" autocomplete="off"><datalist id="mZones">${board.zones.map(z=>`<option value="${esc(z.name)}">`).join("")}</datalist></div><div><label class="f" for="mPlz">Postleitzahl</label><input id="mPlz" inputmode="numeric" maxlength="5" autocomplete="off"></div>
<div><label class="f" for="mCash">Bar zu kassieren in €</label><input id="mCash" inputmode="decimal" autocomplete="off"></div><div><label class="f" for="mDue">Lieferzeit</label><input id="mDue" type="datetime-local"></div></div>
<label class="f" for="mNote">Hinweis für den Fahrer</label><input id="mNote" maxlength="300" autocomplete="off">${askFields("").replace('<div class="drv-who">','<div class="drv-who"><label><input type="radio" name="to" value="none"><span><b>Noch niemanden</b><small>Auftrag nur speichern</small></span></label>')}`,d=>{
  const v=id=>d.querySelector("#"+id).value,m={name:v("mName"),phone:v("mTel"),street:v("mStr"),zone:v("mZone"),plz:v("mPlz"),note:v("mNote"),collectCents:D.parseEuro(v("mCash"),"Zu kassieren")??0,dueAt:v("mDue")?new Date(v("mDue")).toISOString():null};
  D.checkManual(m);return {manual:m,...readAsk(d)};
 },"Anlegen");
 if(r)await send("POST","/api/admin/deliveries",r,d=>r.to===null?"Lieferauftrag gespeichert.":told(d));
}
const when=d=>d?window.PiOrder.when(d):"so schnell wie möglich";
function jobCard(j){
 const c=j.customer||{},b=(a,t,cls="ghost")=>`<button type="button" class="${cls} sm" data-job="${a}">${t}</button>`;
 const acts={open:b("request","Fahrer anfordern",""),searching:b("request","Weiteren Fahrer fragen")+b("release","Suche beenden"),accepted:b("pickup","Abgeholt")+b("release","Fahrer abziehen"),picked_up:b("deliver","Zugestellt")}[j.status];
 return `<article class="card drv-job" data-id="${j.id}"><header><h3>${name(j)}</h3><span class="badge ${JOB[j.status]}">${D.STATUS[j.status]}</span></header>
<div class="drv-line">${ico("i-team")}<div><b>${esc(who(j))}</b>${j.driver?`<span>${esc(j.driver.phone)}</span>`:""}</div>${j.driver?.phone?`<a class="oc-round" href="tel:${esc(j.driver.phone.replace(/[^\d+]/g,""))}" aria-label="${esc(j.driver.name)} anrufen">${ico("i-phone")}</a>`:""}</div>
<div class="drv-line">${ico("i-route")}<div><b>${esc(c.name||"Kundendaten gelöscht")}</b><span>${[c.street,`${j.plz} ${j.zone}`.trim()].filter(Boolean).map(esc).join(", ")}</span></div></div>
<dl class="drv-facts"><div><dt>Beim Kunden</dt><dd>${esc(when(j.dueAt))}</dd></div><div><dt>Entfernung</dt><dd>${j.meters===null?"–":D.km(j.meters)}</dd></div><div><dt>Vergütung</dt><dd>${j.payCents===null?"–":D.euro(j.payCents)}</dd></div><div><dt>Kassieren</dt><dd>${D.euro(j.collectCents)}</dd></div></dl>
${j.offers.length&&D.ACTIVE.includes(j.status)?`<p class="small">${j.offers.map(f=>`${esc(f.name)}: ${OFFER[f.status]}`).join("<br>")}</p>`:""}${j.reason?`<p class="small">Grund: ${esc(j.reason)}</p>`:""}
${acts?`<div class="actions">${acts}${b("cancel","Stornieren","danger")}</div>`:""}${j.status==="delivered"&&j.orderId&&j.orderStatus!=="completed"&&j.orderStatus!=="cancelled"?`<p class="small">Bargeld entgegennehmen und die Bestellung unter „Bestellungen“ abschließen.</p>`:""}</article>`;
}
async function jobAct(id,a){
 const j=[...(jobs||[]),...(older?.rows||[])].find(x=>x.id===id);if(!j)return;
 if(a==="request")return request(null,id);
 let body={action:a};
 if(a==="cancel"){const r=await form(`${name(j)}: Lieferung stornieren`,`<p>${j.orderId?"Nur die Lieferung wird storniert, die Bestellung bleibt bestehen.":"Der Auftrag wird beendet."}</p><label class="f" for="cWhy">Grund</label><input id="cWhy" maxlength="200" autocomplete="off">`,d=>{const v=D.clean(d.querySelector("#cWhy").value);if(v.length<3)throw new Error("Bitte einen Grund angeben.");return v;},"Stornieren");if(!r)return;body.reason=r;}
 if(a==="release"&&j.driver&&!await ask("Fahrer abziehen?",`${j.driver.name} bekommt eine Nachricht. Danach kannst du einen anderen Fahrer anfragen.`,"Abziehen",true))return;
 if(["pickup","deliver"].includes(a)&&!await ask(`Als „${a==="pickup"?"Abgeholt":"Zugestellt"}“ markieren?`,"Normalerweise macht das der Fahrer selbst.","Markieren"))return;
 await send("PUT","/api/admin/deliveries/"+id,body,"Gespeichert.");
}
async function loadOlder(){
 try{const d=await call("GET",`/api/admin/deliveries?history=1${older?.rows.length?`&before=${older.rows.at(-1).id}`:""}`);older={rows:[...(older?.rows||[]),...d.deliveries],more:d.more};}catch(e){toast(errText(e),"err");}
 paint();
}
const grid=l=>`<div class="drv-grid">${l.map(jobCard).join("")}</div>`;

// ---- Bereiche ----
const TABS=()=>[["jobs","Lieferungen",(jobs||[]).filter(j=>D.ACTIVE.includes(j.status)).length],...(S.mgr?[["apply","Bewerbungen",waiting().length],["drivers","Fahrer"],["money","Abrechnung"],["pay","Vergütung"],["log","Protokoll"]]:[])];
const dot=p=>`<span class="badge ${p.online?"ok":"mute"}">${p.online?"Verfügbar":"Nicht verfügbar"}</span>`;
const person=p=>`<button type="button" class="drv-row" data-open="${p.id}"><span class="av">${esc(initials(p.name))}</span><span><b>${esc(p.name)}</b><small>${D.VEHICLE[p.vehicle]}${p.status==="active"?`, ${plural(p.done,"Lieferung","Lieferungen")}${p.running?`, ${p.running} laufend`:""}`:`, beworben am ${esc(fmtD(p.submittedAt))}`}</small></span>${p.status==="active"?dot(p):`<span class="badge ${MAN[p.status]}">${D.DRIVER[p.status]}</span>`}</button>`;
const section=(title,list,none)=>`<section class="card"><header><h3>${title}</h3></header>${list.length?list.map(person).join(""):emptyBox(none,"i-team")}</section>`;
const VIEW={
 jobs(){
  if(!jobs)return err?"":skel(2,220);
  const run=jobs.filter(j=>D.ACTIVE.includes(j.status)),done=jobs.filter(j=>!D.ACTIVE.includes(j.status)),free=online();
  return `<section class="card drv-bar"><div><b>${free.length?`${free.length} von ${board.drivers.length} Fahrern verfügbar`:board.drivers.length?"Gerade ist kein Fahrer verfügbar":"Noch keine zugelassenen Fahrer"}</b>${free.length?`<span>${free.map(d=>esc(d.name)).join(", ")}</span>`:""}</div><button type="button" class="sm" data-a="manual">Lieferauftrag anlegen</button></section>
${run.length?grid(run):emptyBox("Keine laufenden Lieferungen. Für Online-Bestellungen forderst du den Fahrer unter „Bestellungen“ an.","i-truck")}
${done.length?`<h2 class="drv-h">Heute abgeschlossen</h2>${grid(done)}`:""}
${older?`<h2 class="drv-h">Alle Lieferungen</h2>${grid(older.rows)}${older.more?`<button type="button" class="ghost ord-more" data-a="older">Weitere laden</button>`:""}`:`<button type="button" class="ghost ord-more" data-a="older">Alle Lieferungen anzeigen</button>`}`;
 },
 apply(){const l=people.drivers;return section("Ausstehend",l.filter(p=>p.status==="pending"),"Keine offenen Bewerbungen.")+section("Abgelehnt",l.filter(p=>p.status==="rejected"),"Keine abgelehnten Bewerbungen.");},
 drivers(){const l=people.drivers.filter(p=>p.status==="active").sort((a,b)=>b.online-a.online||a.name.localeCompare(b.name));return section("Zugelassene Fahrer",l,"Noch keine zugelassenen Fahrer.")+section("Deaktiviert",people.drivers.filter(p=>p.status==="inactive"),"Keine deaktivierten Fahrer.");},
 money(){
  const l=people.drivers.filter(p=>p.done||p.paidCents),sum=k=>l.reduce((a,p)=>a+p[k],0);
  return `<div class="kpis">${kpi("Offen",D.euro(sum("openCents")),plural(sum("openCount"),"Lieferung","Lieferungen"),"i-clock",true)}${kpi("Bezahlt",D.euro(sum("paidCents")),"dokumentierte Zahlungen","i-check")}${kpi("Zugestellt",fmtN(sum("done")),"Lieferungen insgesamt","i-truck")}</div>
<section class="card"><header><h3>Fahrer</h3></header>${l.length?l.map(p=>`<div class="drv-pay"><div><b>${esc(p.name)}</b><small>${D.euro(p.paidCents)} bezahlt</small></div><b class="num">${D.euro(p.openCents)}</b>${p.openCount?`<button type="button" class="sm" data-payout="${p.id}">Zahlung erfassen</button>`:`<span class="badge ok">Alles bezahlt</span>`}</div>`).join(""):emptyBox("Noch keine zugestellten Lieferungen.","i-euro")}</section>
<section class="card"><header><h3>Zahlungen</h3>${people.payouts.length?`<button type="button" class="ghost sm" data-a="csv">CSV-Export</button>`:""}</header>${people.payouts.length?people.payouts.map(x=>`<div class="drv-pay"><div><b>${esc(nameOf(x.driverId))}</b><small>${esc(fmtD(x.paidOn))}, ${D.METHOD[x.method]}${x.note?`, ${esc(x.note)}`:""}${x.voidedAt?`<br>Storniert: ${esc(x.voidReason)}`:""}</small></div><b class="num${x.voidedAt?" drv-void":""}">${D.euro(x.amountCents)}</b>${x.voidedAt?`<span class="badge bad">Storniert</span>`:`<button type="button" class="ghost sm" data-void="${x.id}">Stornieren</button>`}</div>`).join(""):emptyBox("Noch keine Zahlungen dokumentiert.","i-euro")}</section>`;
 },
 log(){
  if(!log){loadLog();return skel(3,60);}
  return `<section class="card">${log.rows.length?logList(log.rows,true):emptyBox("Noch keine Einträge.")}${log.more?`<button type="button" class="ghost ord-more" data-a="log">Weitere laden</button>`:""}</section>`;
 }
};
const nameOf=id=>people.drivers.find(p=>p.id===id)?.name||`Fahrer ${id}`;
const LOG={applied:"Bewerbung eingegangen",approved:"Fahrer angenommen",rejected:"Bewerbung abgelehnt",activated:"Fahrer aktiviert",deactivated:"Fahrer deaktiviert",invited:"Neuen Zugangslink angefordert",mail:"E-Mail",note:"Notiz geändert",erased:"Personenbezogene Daten gelöscht",viewed:"Dokument geöffnet",password:"Passwort festgelegt",locked:"Anmeldung gesperrt",online:"Online",offline:"Offline",created:"Lieferauftrag angelegt",searching:"Fahrer angefragt",accepted:"Lieferung angenommen",declined:"Lieferung abgelehnt",released:"Anfrage oder Fahrer zurückgenommen",open:"Wieder offen",picked_up:"Abgeholt",delivered:"Zugestellt",cancelled:"Lieferung storniert",paid:"Zahlung dokumentiert",unpaid:"Zahlung storniert",pay:"Vergütung geändert",terms:"Vertragsbedingungen geändert"};
const logList=(rows,full)=>`<ul class="drv-log">${rows.map(e=>`<li><time>${esc(fmtDT(e.at))}</time><div><b>${LOG[e.action]||esc(e.action)}</b><span>${[e.deliveryId&&`Auftrag L${e.deliveryId}`,full&&e.name,e.text,e.actor==="staff"&&`durch ${sname(e.staffId)||"Mitarbeiter"}`,e.actor==="system"&&"automatisch"].filter(Boolean).map(esc).join(" · ")}</span></div></li>`).join("")}</ul>`;
async function loadLog(more){
 try{const d=await call("GET","/api/admin/drivers/log"+(more?`?before=${log.rows.at(-1).id}`:""));log=more?{...d,rows:[...log.rows,...d.rows]}:d;}catch(e){toast(errText(e),"err");log??={rows:[]};}
 if(tab==="log")paint();
}

// ---- Bewerbung und Fahrer im Einzelnen ----
async function open(id){
 detail={id,data:null,shots:{}};draw(true);scrollTo(0,0);
 try{const d=await call("GET","/api/admin/drivers/"+id);if(detail?.id===id){detail.data=d;draw(true);}}catch(e){toast(errText(e),"err");}
}
function close(){if(!detail)return false;Object.values(detail.shots).forEach(u=>URL.revokeObjectURL(u.url));detail=null;draw(true);return true;}
PiNav.layers.push(()=>S.view==="drivers"&&close());
function detailView(){
 const p=people.drivers.find(x=>x.id===detail.id),d=detail.data;if(!p){detail=null;return VIEW[tab]();}
 const b=(a,t,cls="ghost")=>`<button type="button" class="${cls}" data-man="${a}">${t}</button>`;
 const acts={pending:b("approve","Annehmen","")+b("reject","Ablehnen","danger"),active:(p.hasLogin?b("invite","Neuen Zugangslink senden"):b("invite","Zugangslink erneut senden"))+b("deactivate","Deaktivieren","danger"),inactive:b("activate","Wieder aktivieren","")+b("erase","Daten löschen","danger"),rejected:b("erase","Daten löschen","danger")}[p.status]||"";
 return `<button type="button" class="ghost sm" data-a="close">Zurück zur Liste</button>
<section class="card" style="margin-top:12px"><header><h3>${esc(p.name)}</h3><span class="badge ${MAN[p.status]}">${D.DRIVER[p.status]}</span></header>
<dl class="drv-data"><div><dt>Telefon</dt><dd><a href="tel:${esc(p.phone.replace(/[^\d+]/g,""))}">${esc(p.phone)}</a></dd></div><div><dt>E-Mail</dt><dd><a href="mailto:${esc(p.email)}">${esc(p.email)}</a></dd></div><div><dt>Anschrift</dt><dd>${esc(p.street)}<br>${esc(p.plz)} ${esc(p.city)}</dd></div><div><dt>Fahrzeug</dt><dd>${D.VEHICLE[p.vehicle]}</dd></div><div><dt>Beworben</dt><dd>${esc(fmtDT(p.submittedAt))}</dd></div><div><dt>Zugestimmt</dt><dd>${esc(fmtDT(p.consentAt))}, Fassung ${esc(p.termsVersion)}</dd></div>${p.status==="active"?`<div><dt>Verfügbarkeit</dt><dd>${dot(p)}</dd></div><div><dt>Zuletzt aktiv</dt><dd>${p.lastSeenAt?esc(ago(p.lastSeenAt)):p.hasLogin?"–":"Passwort noch nicht festgelegt"}</dd></div>`:""}${p.done?`<div><dt>Lieferungen</dt><dd>${fmtN(p.done)}</dd></div><div><dt>Offen / bezahlt</dt><dd>${D.euro(p.openCents)} / ${D.euro(p.paidCents)}</dd></div>`:""}</dl>
${detail.link?`<div class="note"><b>${detail.mailed?"Der Zugangslink ist per E-Mail unterwegs.":"Die E-Mail konnte nicht zugestellt werden."}</b> Du kannst den Link auch selbst weitergeben. Er gilt sieben Tage und nur einmal.<div class="actions"><button type="button" class="ghost sm" data-a="copy">Link kopieren</button></div></div>`:""}
<div class="actions">${acts}</div></section>
<section class="card"><header><h3>Nachweise</h3></header>${!d?skel(2,80):d.docs.length?`<div class="drv-docs">${d.docs.map(x=>{const s=detail.shots[x.id];return `<div><b>${D.DOC[x.kind]}</b>${!s?`<button type="button" class="ghost sm" data-doc="${x.id}">Anzeigen</button>`:x.type==="application/pdf"?`<a class="btn ghost sm" href="${s.url}" target="_blank" rel="noopener">PDF öffnen</a>`:`<a href="${s.url}" target="_blank" rel="noopener"><img src="${s.url}" alt="${D.DOC[x.kind]}"></a>`}</div>`;}).join("")}</div><p class="small">Jeder Abruf steht im Protokoll.</p>`:`<p class="small">Keine Dokumente gespeichert.</p>`}</section>
<section class="card"><header><h3>Interne Notiz</h3></header><textarea id="dNote" maxlength="1000" aria-label="Interne Notiz">${esc(p.note)}</textarea><div class="actions">${b("note","Notiz speichern")}</div></section>
<section class="card"><header><h3>Verlauf</h3></header>${!d?skel(2,40):logList(d.events)}</section>`;
}
async function man(a){
 const p=people.drivers.find(x=>x.id===detail.id);let body={action:a};
 const Q={approve:["Fahrer annehmen?",`${p.name} bekommt eine E-Mail mit dem Link zum Fahrerbereich.`,"Annehmen"],deactivate:["Fahrer deaktivieren?",`${p.name} wird sofort abgemeldet und bekommt keine Angebote mehr. Lieferungen und Beträge bleiben erhalten.`,"Deaktivieren",true],erase:["Daten endgültig löschen?",`Name, Kontaktdaten und alle Dokumente von ${p.name} werden gelöscht. Das lässt sich nicht rückgängig machen. Lieferungen und Zahlungen bleiben ohne Namen erhalten.`,"Löschen",true]}[a];
 if(Q&&!await ask(...Q))return;
 if(a==="note")body.note=$("dNote").value;
 if(a==="reject"){const r=await form("Bewerbung ablehnen",`<p>${esc(p.name)} bekommt eine freundliche Absage per E-Mail.</p><label class="f" for="rWhy">Nachricht an den Bewerber (freiwillig)</label><input id="rWhy" maxlength="300" autocomplete="off">`,d=>({reason:d.querySelector("#rWhy").value}),"Ablehnen");if(!r)return;Object.assign(body,r);}
 try{
  const d=await call("PUT","/api/admin/drivers/"+p.id,body);people=d;log=null;
  logEv("info","Fahrer",`${p.id}: ${a}`);toast({approve:"Fahrer angenommen.",reject:"Bewerbung abgelehnt.",activate:"Fahrer aktiviert.",deactivate:"Fahrer deaktiviert.",invite:d.mailed?"Zugangslink gesendet.":"Zugangslink erstellt.",note:"Notiz gespeichert.",erase:"Daten gelöscht."}[a]);
  if(a==="erase"){close();}else{const shots=detail.shots;await open(p.id);Object.assign(detail,{shots,link:d.link,mailed:d.mailed});}
 }catch(e){toast(errText(e),"err");await loadPeople();}
 await load();draw(true);
}
async function shot(id){
 const {data:{session}}=await db.auth.getSession(),r=await fetch(`/api/admin/drivers/${detail.id}/documents/${id}`,{cache:"no-store",headers:{authorization:"Bearer "+session?.access_token}});
 if(!r.ok)throw new Error((await r.json().catch(()=>null))?.message||"Das Dokument ließ sich nicht laden.");
 detail.shots[id]={url:URL.createObjectURL(await r.blob())};draw(true);
}
async function payout(id){
 let d;try{d=await call("GET","/api/admin/drivers/"+id);}catch(e){toast(errText(e),"err");return;}
 const r=await form(`Zahlung an ${esc(nameOf(id))}`,`<p>Wähle die Lieferungen, die du bezahlt hast. Hier wird nur dokumentiert, es fließt kein Geld.</p><div class="drv-pick">${d.open.map(j=>`<label class="check"><input type="checkbox" value="${j.id}" checked><span>${esc(fmtDT(j.deliveredAt))}, ${esc(j.zone)}</span><b class="num">${D.euro(j.payCents)}</b></label>`).join("")}</div>
<p class="drv-total"><span>Summe</span><b class="num" id="pSum">${D.euro(d.open.reduce((a,j)=>a+j.payCents,0))}</b></p><div class="row g2 drv-two"><div><label class="f" for="pHow">Zahlungsart</label><select id="pHow">${Object.entries(D.METHOD).map(([k,l])=>`<option value="${k}">${l}</option>`).join("")}</select></div><div><label class="f" for="pDay">Bezahlt am</label><input id="pDay" type="date" value="${today()}"></div></div><label class="f" for="pNote">Notiz (freiwillig)</label><input id="pNote" maxlength="200" autocomplete="off">`,x=>{
  const ids=[...x.querySelectorAll(".drv-pick :checked")].map(i=>Number(i.value));if(!ids.length)throw new Error("Bitte mindestens eine Lieferung auswählen.");
  return {ids,amountCents:d.open.filter(j=>ids.includes(j.id)).reduce((a,j)=>a+j.payCents,0),method:x.querySelector("#pHow").value,paidOn:x.querySelector("#pDay").value,note:x.querySelector("#pNote").value};
 },"Zahlung speichern");
 if(!r)return;
 try{await call("POST",`/api/admin/drivers/${id}/payouts`,r);toast("Zahlung dokumentiert.");}catch(e){toast(errText(e),"err");}
 log=null;loadPeople();
}
document.addEventListener("change",e=>{const box=e.target.closest(".drv-pick");if(box)$("pSum").textContent=D.euro([...box.querySelectorAll(":checked")].reduce((a,i)=>a+D.parseEuro(i.parentElement.querySelector("b").textContent.replace(/\./g,"")),0));});

// ---- Vergütung und Vertragsbedingungen ----
function payView(){
 const p=people.pay||{mode:"zone",zones:{},tiers:[]},names=[...new Set([...(board?.zones||[]).map(z=>z.name),...Object.keys(p.zones)])];
 const tier=t=>`<div class="drv-tier"><span>bis</span><input data-tk inputmode="decimal" aria-label="Entfernung in km" value="${D.input(t?.meters,1000)}"><span>km</span><input data-tc inputmode="decimal" aria-label="Vergütung in Euro" value="${D.input(t?.cents,100)}"><span>€</span></div>`;
 return `<form id="payForm" class="card" novalidate><header><h3>Vergütung pro Lieferung</h3>${people.pay?"":`<span class="badge warn">Noch nicht eingestellt</span>`}</header>
<div class="drv-who drv-mode"><label><input type="radio" name="mode" value="zone"${p.mode==="zone"?" checked":""}><span><b>Nach Lieferort</b><small>Fester Betrag je Ort</small></span></label><label><input type="radio" name="mode" value="distance"${p.mode==="distance"?" checked":""}><span><b>Nach Entfernung</b><small>Staffel nach Kilometern</small></span></label></div>
<div class="drv-zones" data-mode="${p.mode}"><div class="drv-zone hd"><span>Ort</span><span>km</span><span class="z-pay">Vergütung €</span></div>${names.map(n=>`<div class="drv-zone" data-z="${esc(n)}"><b>${esc(n)}</b><input data-zk inputmode="decimal" aria-label="${esc(n)}: Entfernung in km" value="${D.input(p.zones[n]?.meters,1000)}"><input class="z-pay" data-zc inputmode="decimal" aria-label="${esc(n)}: Vergütung in Euro" value="${D.input(p.zones[n]?.cents,100)}"></div>`).join("")}</div>
<p class="small">Die Entfernung vom Restaurant trägst du einmal je Ort ein. Beim Anfordern eines Fahrers lässt sie sich noch anpassen.</p>
<div id="tiers"${p.mode==="distance"?"":" hidden"}><h3>Staffel</h3><div id="tierList">${(p.tiers.length?p.tiers:[null]).map(tier).join("")}</div><button type="button" class="ghost sm" id="tierAdd">Stufe hinzufügen</button></div>
<p class="note bad hidden" data-err></p><div class="actions"><button type="submit">Vergütung speichern</button></div><p class="small">Gilt für neue Anfragen. Bereits angenommene Lieferungen behalten ihren Betrag.</p></form>
<form id="termsForm" class="card"><header><h3>Vertragsbedingungen</h3></header><p class="small">Bewerber stimmen diesem Text zu. Lass ihn vor dem Start rechtlich prüfen und passe ihn an deine Verträge an.</p><textarea id="termsText" rows="14" maxlength="15000" aria-label="Vertragsbedingungen">${esc(people.terms)}</textarea><div class="actions"><button type="submit" class="ghost">Bedingungen speichern</button></div></form>`;
}
function wirePay(el){
 const f=el.querySelector("#payForm");
 el.oninput=()=>{dirty=true;};
 f.addEventListener("change",e=>{if(e.target.name!=="mode")return;f.querySelector(".drv-zones").dataset.mode=e.target.value;f.querySelector("#tiers").hidden=e.target.value!=="distance";});
 f.querySelector("#tierAdd").onclick=()=>{const r=f.querySelector(".drv-tier").cloneNode(true);r.querySelectorAll("input").forEach(i=>{i.value="";});f.querySelector("#tierList").append(r);r.querySelector("input").focus();};
 const save=(body,done)=>async()=>{people=await call("PUT","/api/admin/drivers/config",body);dirty=false;log=null;toast(done);draw(true);load();};
 f.onsubmit=e=>{e.preventDefault();const n=f.querySelector("[data-err]");n.classList.add("hidden");
  busy(f.querySelector("[type=submit]"),async()=>{try{
   const zones={},tiers=[];
   f.querySelectorAll("[data-z]").forEach(r=>{zones[r.dataset.z]={meters:D.parseKm(r.querySelector("[data-zk]").value,r.dataset.z),cents:D.parseEuro(r.querySelector("[data-zc]").value,r.dataset.z)};});
   f.querySelectorAll(".drv-tier").forEach(r=>{const meters=D.parseKm(r.querySelector("[data-tk]").value),cents=D.parseEuro(r.querySelector("[data-tc]").value);if(meters!==null||cents!==null)tiers.push({meters,cents});});
   await save({pay:D.checkPay({mode:f.mode.value,zones,tiers})},"Vergütung gespeichert.")();
  }catch(x){n.textContent=errText(x);n.classList.remove("hidden");}});};
 el.querySelector("#termsForm").onsubmit=e=>{e.preventDefault();busy(e.target.querySelector("[type=submit]"),()=>save({terms:$("termsText").value},"Bedingungen gespeichert.")().catch(x=>toast(errText(x),"err")));};
}
unsaved.push({is:()=>dirty,drop:()=>{dirty=false;}});

// ---- Aufbau ----
let drawn="",wired=false;
function draw(force){
 const body=$("drvBody");if(!body)return;
 const tabs=TABS().map(([k,l,n])=>`<button type="button" data-tab="${k}" class="${tab===k?"on":""}" aria-pressed="${tab===k}">${l}${n?`<i>${n}</i>`:""}</button>`).join("");
 if($("drvTabs").innerHTML!==tabs)$("drvTabs").innerHTML=tabs;
 $("drvErr").innerHTML=err?`<div class="note bad">${esc(errText(err))}</div>`:"";
 if(!force&&(tab==="pay"&&wired||detail&&drawn))return; // laufende Eingaben nicht überschreiben
 const html=tab==="jobs"?VIEW.jobs():!people?(err?"":skel(3,90)):detail?detailView():tab==="pay"?payView():VIEW[tab]();
 if(html===drawn&&!force)return;
 body.innerHTML=drawn=html;body.oninput=null;
 wired=tab==="pay"&&!!people;if(wired)wirePay(body);
}
V.drivers=(el,soft)=>{
 if(soft&&el.dataset.v==="drivers"&&$("drvBody")){draw();return;}
 el.dataset.v="drivers";drawn="";wired=false;dirty=false;detail=null;
 el.innerHTML=`<div class="view">${head("Lieferteam","Fahrer-Verwaltung","")}<div class="drv-tabs" id="drvTabs"></div><div id="drvErr"></div><div id="drvBody"></div></div>`;
 draw(true);load();loadPeople();
};
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b||!S.user)return;const d=b.dataset;
 if(d.drv==="see"){tab="jobs";go("drivers");}
 else if(d.drv==="new")await busy(b,()=>request(Number(d.order)));
 else if(d.drv==="ask")await busy(b,()=>request(null,Number(d.id)));
 if(!b.closest("#content")||S.view!=="drivers")return;
 if(d.tab){if(dirty&&!await askUnsaved())return;tab=d.tab;detail=null;older=null;if(tab==="log")log=null;draw(true);if(tab!=="jobs")loadPeople();}
 else if(d.job)await busy(b,()=>jobAct(Number(b.closest("[data-id]").dataset.id),d.job));
 else if(d.open)open(Number(d.open));
 else if(d.man)await busy(b,()=>man(d.man));
 else if(d.doc)await busy(b,()=>shot(Number(d.doc)).catch(x=>toast(errText(x),"err")));
 else if(d.payout)await busy(b,()=>payout(Number(d.payout)));
 else if(d.void){const r=await form("Zahlung stornieren",`<p>Die Lieferungen gelten danach wieder als offen.</p><label class="f" for="vWhy">Grund</label><input id="vWhy" maxlength="200" autocomplete="off">`,x=>{const v=D.clean(x.querySelector("#vWhy").value);if(v.length<3)throw new Error("Bitte einen Grund angeben.");return v;},"Stornieren");if(r){try{people=await call("PUT","/api/admin/drivers/payouts/"+d.void,{reason:r});log=null;toast("Zahlung storniert.");}catch(x){toast(errText(x),"err");}draw();}}
 else if(d.a==="manual")await busy(b,manual);
 else if(d.a==="older")await busy(b,loadOlder);
 else if(d.a==="log")await busy(b,()=>loadLog(true));
 else if(d.a==="close")close();
 else if(d.a==="copy")navigator.clipboard.writeText(detail.link).then(()=>toast("Link kopiert."),()=>prompt("Link kopieren:",detail.link));
 else if(d.a==="csv")downloadCSV("fahrer-zahlungen",[["Zahlung","Fahrer","Bezahlt am","Art","Betrag (EUR)","Status","Notiz"],...people.payouts.map(x=>[x.id,nameOf(x.driverId),fmtD(x.paidOn),D.METHOD[x.method],D.input(x.amountCents,100),x.voidedAt?`Storniert: ${x.voidReason}`:"Bezahlt",x.note])]);
});
return {slot,pills,notifs,start:load};
})();
