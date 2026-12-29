/* Pizzeria Italia – Management-Dashboard: Ansichten */
"use strict";

const V={};
const R=()=>S.rules||{required:STAMPS_REQUIRED,min:MIN_AMOUNT,reward:"1 Pizza nach Wahl + 1 Softdrink"};
window.VIEW_RENDER=V;

/* ---------- gemeinsame Bausteine ---------- */
const skel=(n=3,h=96)=>`<div class="kpis">${Array.from({length:n},()=>`<div class="sk" style="height:${h}px"></div>`).join("")}</div>`;
const emptyBox=(t,icon="i-info")=>`<div class="empty">${ico(icon)}<div>${t}</div></div>`;
const kpi=(k,v,s,icon,lead)=>`<div class="kpi${lead?" lead":""}"><div class="k">${ico(icon)}${esc(k)}</div><div class="v num">${v}</div><div class="s">${s||"&nbsp;"}</div></div>`;
const head=(eyebrow,title,sub,right="")=>`<div class="vhead"><div><div class="eyebrow">${eyebrow}</div><h1 style="margin-top:10px">${title}</h1>${sub?`<p>${sub}</p>`:""}</div><div class="actions noprint" style="margin:0">${right}</div></div>`;
const migNote=()=>`<div class="note">Für Aktivitätsprotokoll, Berichte und Kampagnen-Statistik bitte einmalig <b>supabase/migration-admin.sql</b> im Supabase SQL Editor ausführen. Die Datei ist rein lesend und ändert keine Daten.</div>`;
const stampBar=n=>`<div class="stamps">${[0,1,2,3,4,5].map(i=>`<i class="${i<n?"on":""}"></i>`).join("")}</div>`;
const mailBadge=ev=>{const s=mailStatus(ev);return `<span class="badge ${s.c}">${esc(s.t)}</span>`;};
const custStats=()=>{
 const c=S.customers;
 const within=(v,d)=>{const x=daysSince(v);return x!=null&&x<d;};
 return {
  total:c.length,reg7:c.filter(x=>within(x.registered_at,7)).length,reg30:c.filter(x=>within(x.registered_at,30)).length,
  active30:c.filter(x=>{const d=daysSince(x.last_visit);return d!=null&&d<=30;}).length,
  inactive:c.filter(x=>{const d=daysSince(x.last_visit);return d==null?daysSince(x.registered_at)>30:d>30;}).length,
  ready:c.filter(x=>x.stamp_count>=STAMPS_REQUIRED).length,close:c.filter(x=>x.stamp_count>=4&&x.stamp_count<STAMPS_REQUIRED).length,
  redeemed:c.reduce((a,x)=>a+(Number(x.redeemed)||0),0),visits:c.reduce((a,x)=>a+(Number(x.visits)||0),0),
  consent:c.filter(x=>x.marketing_consent).length
 };
};
function nextBirthday(b){
 if(!b)return null;
 const [y,m,d]=String(b).split("-").map(Number);const now=new Date();now.setHours(0,0,0,0);
 let n=new Date(now.getFullYear(),m-1,d);if(n<now)n=new Date(now.getFullYear()+1,m-1,d);
 return {days:Math.round((n-now)/DAY),date:n,age:n.getFullYear()-y};
}
const KIND={registration:["i-users","ok","Registrierung"],reward:["i-gift","warn","Belohnung"],redemption:["i-check","info","Einlösung"],stamp:["i-star","","Stempel"],email:["i-mail","bad","E-Mail"],system:["i-alert","warn","System"]};
function notifLI(n,st,click=true){
 const k=KIND[n.kind]||KIND.system;const lvl=n.sys?(n.level||"warn"):k[1];
 return `<div class="li${click?" click":""}${st&&isUnread(n,st)?" unread":""}" data-nid="${esc(n.id)}"${n.cust?` data-cust="${esc(n.cust)}"`:""}><span class="ic ${lvl}">${ico(n.sys?(lvl==="bad"?"i-alert":"i-info"):k[0])}</span><div class="tx"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></div><time title="${esc(fmtDT(n.at))}">${n.sys?"aktuell":esc(ago(n.at))}</time></div>`;
}

/* ================= Übersicht ================= */
V.overview=el=>{
 el.dataset.v="overview";
 const greet=(h=>h<11?"Guten Morgen":h<17?"Guten Tag":"Guten Abend")(new Date().getHours());
 const dateStr=new Date().toLocaleDateString("de-DE",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
 if(!S.loadedAt){el.innerHTML=`<div class="view">${head(esc(dateStr),greet)}${skel(6,118)}<div class="grid g2"><div class="sk" style="height:280px"></div><div class="sk" style="height:280px"></div></div></div>`;return;}
 if(S.custErr){el.innerHTML=`<div class="view">${head(esc(dateStr),greet)}<div class="note bad">Kundendaten konnten nicht geladen werden: ${esc(errText(S.custErr))}${missingFn(S.custErr)?"<br>Die CRM-Funktionen (supabase/migration-crm.sql) fehlen in Supabase.":""}</div></div>`;return;}
 const cs=custStats(),st=S.dash?.stats||{},now=Date.now(),a=S.act;
 const s30=a?a.stamps.filter(e=>e.t>=now-30*DAY):null;
 const red30=a?a.redemptions.filter(e=>e.t>=now-30*DAY).length:null;
 const bk=buckets(now-29*DAY,now);
 const st0=nState();
 const feed=buildNotifs().filter(n=>!n.sys&&n.kind!=="email").slice(0,9);
 const sys=buildNotifs().filter(n=>n.sys);
 const bdays=S.customers.map(c=>({c,nb:nextBirthday(c.birthday)})).filter(o=>o.nb&&o.nb.days<=7).sort((x,y)=>x.nb.days-y.nb.days);
 const hints=[];
 if(cs.ready)hints.push(`<div class="li click" data-go="customers" data-filter="ready"><span class="ic warn">${ico("i-gift")}</span><div class="tx"><b>${plural(cs.ready,"Kunde hat","Kunden haben")} eine Belohnung offen</b><span>6 von 6 Stempeln – beim nächsten Besuch einlösbar.</span></div></div>`);
 if(cs.close)hints.push(`<div class="li click" data-go="customers" data-filter="close"><span class="ic">${ico("i-star")}</span><div class="tx"><b>${plural(cs.close,"Kunde ist","Kunden sind")} kurz vor der Belohnung</b><span>4–5 Stempel gesammelt.</span></div></div>`);
 bdays.slice(0,3).forEach(o=>hints.push(`<div class="li click" data-cust="${esc(o.c.customer_id)}"><span class="ic ok">${ico("i-cake")}</span><div class="tx"><b>Geburtstag: ${esc(o.c.name||o.c.email)}</b><span>${o.nb.days===0?"Heute":"in "+o.nb.days+" Tagen"} · ${o.c.marketing_consent?"Werbe-Einwilligung vorhanden":"keine Werbe-Einwilligung"}</span></div></div>`));
 if(cs.inactive)hints.push(`<div class="li click" data-go="customers" data-filter="inactive"><span class="ic info">${ico("i-users")}</span><div class="tx"><b>${plural(cs.inactive,"Kunde","Kunden")} seit 30+ Tagen nicht da</b><span>Gute Zielgruppe für eine Aktion.</span></div></div>`);
 sys.forEach(n=>hints.push(notifLI(n,null,false)));
 el.innerHTML=`<div class="view">
 ${head(esc(dateStr),greet+(S.user?.user_metadata?.full_name?", "+esc(String(S.user.user_metadata.full_name).split(" ")[0]):""),"Live-Überblick über Kunden, Treueprogramm und Betrieb. Alle Werte stammen direkt aus der Datenbank.",`<button class="ghost sm" data-go="loyalty">${ico("i-scan")}Scanner öffnen</button><button class="sm" data-go="reports">${ico("i-chart")}Berichte</button>`)}
 <div class="kpis six stagger">
  ${kpi("Kunden gesamt",fmtN(cs.total),`<b>+${cs.reg7}</b> in 7 Tagen`,"i-users",true)}
  ${kpi("Neue Kunden · 30 T.",fmtN(cs.reg30),`${cs.total?Math.round(cs.reg30/cs.total*100):0} % des Bestands`,"i-users")}
  ${kpi("Stempel gesamt",fmtN(st.stamps??cs.visits),s30?`<b>${s30.length}</b> in 30 Tagen`:`Rechnungen: ${fmtN(st.invoices)}`,"i-star")}
  ${kpi("Belohnungen eingelöst",fmtN(cs.redeemed),`<b>${cs.ready}</b> offen${red30!=null?` · ${red30} in 30 T.`:""}`,"i-gift")}
  ${kpi("Aktive Kunden · 30 T.",fmtN(cs.active30),`${cs.total?Math.round(cs.active30/cs.total*100):0} % mit Besuch`,"i-check")}
  ${kpi("Rechnungsumsatz seit 28.12.",S.rev?eur(S.rev.confirmed.cents/100):"–",S.rev?`aus ${plural(S.rev.confirmed.n,"bezahlter Rechnung","bezahlten Rechnungen")}`:"wird geladen","i-euro")}
 </div>
 ${S.actMissing?migNote():""}
 <div class="grid g2 stagger" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-users")}Neue Registrierungen</h3><span class="badge mute plain">30 Tage</span></header><div id="chReg"></div></section>
  <section class="card"><header><h3>${ico("i-star")}Vergebene Stempel</h3><span class="badge mute plain">30 Tage</span></header><div id="chStamp"></div></section>
 </div>
 <div class="grid g3 stagger" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-bell")}Letzte Aktivitäten</h3><button class="ghost sm" data-go="notifications">Alle</button></header><div class="list" id="ovFeed">${feed.length?feed.map(n=>notifLI(n,st0)).join(""):emptyBox("Noch keine Aktivitäten erfasst.")}</div></section>
  <section class="card"><header><h3>${ico("i-alert")}Wichtige Hinweise</h3></header><div class="list">${hints.length?hints.join(""):emptyBox("Alles im grünen Bereich.","i-check")}</div></section>
  <section class="card"><header><h3>${ico("i-db")}Systemstatus</h3><button class="ghost sm" data-go="settings">Details</button></header><div>${statusRows(true)}</div></section>
 </div></div>`;
 barChart($("chReg"),series(bk,S.customers,c=>pd(c.registered_at)?.getTime()),{label:"Neue Registrierungen pro Tag",empty:"In den letzten 30 Tagen hat sich niemand neu registriert."});
 if(a)barChart($("chStamp"),series(bk,a.stamps,e=>e.t),{label:"Vergebene Stempel pro Tag",empty:"In den letzten 30 Tagen wurden keine Stempel vergeben."});
 else $("chStamp").innerHTML=emptyBox(S.actMissing?"Benötigt supabase/migration-admin.sql (Aktivitätsprotokoll).":"Aktivitätsdaten nicht verfügbar: "+esc(errText(S.actErr)));
};
function statusRows(compact){
 const rows=[];
 const r=(ok,title,txt)=>rows.push(`<div class="sys"><span class="badge ${ok===true?"ok":ok===false?"bad":"warn"}">${ok===true?"OK":ok===false?"Fehler":"Hinweis"}</span><div class="tx"><b>${title}</b><span>${txt}</span></div></div>`);
 r(S.online&&!!S.dash,"Supabase-Datenbank",S.online?`verbunden${S.latency!=null?` · ${S.latency} ms`:""}`:"keine Verbindung");
 r(S.custErr?false:true,"Kunden & Treuekarten",S.custErr?esc(errText(S.custErr)):`${fmtN(S.customers.length)} Karten geladen`);
 r(S.act?true:S.actMissing?null:false,"Aktivitätsprotokoll",S.act?`${fmtN(S.act.all.length)} Ereignisse (90 Tage)`:S.actMissing?"Migration ausstehend":esc(errText(S.actErr)));
 const es=S.email.status;
 r(!S.email.loaded?null:es?.configured&&es.ok?true:es?.configured?false:null,"E-Mail (Resend)",!S.email.loaded?"wird geprüft …":es?.configured?(es.ok?`verbunden · Absender ${esc(es.from||"automatisch")}`:esc(es.message||"Fehler")):S.email.err?esc(S.email.err.message):"API-Schlüssel fehlt – Auth-E-Mails laufen weiter über Supabase");
 if(!compact){
  r(!!window.Html5Qrcode||null,"QR-Scanner",window.Html5Qrcode?"Bibliothek geladen":"Bibliothek nicht geladen");
 }
 return rows.join("");
}

/* ================= Kunden ================= */
S.cf={q:"",f:"all",sort:"last",limit:60};
const CFILTERS=[["all","Alle Kunden"],["new30","Neu (30 Tage)"],["active","Aktiv (30 Tage)"],["inactive","30+ Tage nicht da"],["close","Kurz vor Belohnung (4–5)"],["ready","Belohnung bereit"],["birthday","Geburtstag in 30 Tagen"],["consent","Mit Werbe-Einwilligung"],["noconsent","Ohne Werbe-Einwilligung"]];
function custFiltered(){
 const {q,f,sort}=S.cf;const qq=q.trim().toLowerCase();
 let l=S.customers.filter(c=>!qq||(c.name||"").toLowerCase().includes(qq)||(c.email||"").toLowerCase().includes(qq));
 l=l.filter(c=>{
  const ds=daysSince(c.last_visit);
  if(f==="new30"){const r=daysSince(c.registered_at);return r!=null&&r<30;}
  if(f==="active")return ds!=null&&ds<=30;
  if(f==="inactive")return ds==null?daysSince(c.registered_at)>30:ds>30;
  if(f==="close")return c.stamp_count>=4&&c.stamp_count<STAMPS_REQUIRED;
  if(f==="ready")return c.stamp_count>=STAMPS_REQUIRED;
  if(f==="birthday"){const nb=nextBirthday(c.birthday);return nb&&nb.days<=30;}
  if(f==="consent")return !!c.marketing_consent;
  if(f==="noconsent")return !c.marketing_consent;
  return true;
 });
 const t=v=>pd(v)?.getTime()||0;
 const cmp={last:(a,b)=>t(b.last_visit)-t(a.last_visit),visits:(a,b)=>(b.visits_90d-a.visits_90d)||(b.visits-a.visits),stamps:(a,b)=>b.stamp_count-a.stamp_count,new:(a,b)=>t(b.registered_at)-t(a.registered_at),old:(a,b)=>t(a.registered_at)-t(b.registered_at),name:(a,b)=>(a.name||"").localeCompare(b.name||"","de")}[sort];
 return l.sort(cmp);
}
V.customers=(el,soft)=>{
 if(soft&&el.dataset.v==="customers"&&$("custList")){renderCustList();return;}
 el.dataset.v="customers";
 el.innerHTML=`<div class="view">
 ${head("Kundenverwaltung","Kunden","Vollständige Kundendatenbank mit Treuekarten-Status, Verlauf und Einwilligungen.",`<button class="ghost sm" id="cExport">${ico("i-down")}CSV exportieren</button>`)}
 <section class="card">
  <div class="toolbar">
   <div class="search">${ico("i-search")}<input id="cQ" type="search" placeholder="Name oder E-Mail suchen" value="${esc(S.cf.q)}" aria-label="Suche"></div>
   <select id="cF" aria-label="Filter">${CFILTERS.map(([v,l])=>`<option value="${v}"${S.cf.f===v?" selected":""}>${l}</option>`).join("")}</select>
   <select id="cS" aria-label="Sortierung">${[["last","Letzter Besuch"],["visits","Aktivität (90 T.)"],["stamps","Stempel"],["new","Neueste zuerst"],["old","Älteste zuerst"],["name","Name A–Z"]].map(([v,l])=>`<option value="${v}"${S.cf.sort===v?" selected":""}>${l}</option>`).join("")}</select>
   <div id="cInfo" class="small" style="align-self:center;white-space:nowrap"></div>
  </div>
  <div class="ctable">
   <div class="chead"><span></span><span>Kunde</span><span>Treuekarte</span><span>Besuche</span><span>Letzter Besuch</span><span>Registriert</span><span>Werbung</span></div>
   <div id="custList"></div>
  </div>
  <div class="actions" style="justify-content:center"><button id="cMore" class="ghost hidden">Weitere Kunden anzeigen</button></div>
 </section></div>`;
 $("cQ").oninput=e=>{S.cf.q=e.target.value;S.cf.limit=60;renderCustList();};
 $("cF").onchange=e=>{S.cf.f=e.target.value;S.cf.limit=60;renderCustList();};
 $("cS").onchange=e=>{S.cf.sort=e.target.value;renderCustList();};
 $("cMore").onclick=()=>{S.cf.limit+=100;renderCustList();};
 $("cExport").onclick=()=>{
  const l=custFiltered();
  downloadCSV("kunden",[["Name","E-Mail","Registriert","Stempel","Besuche gesamt","Besuche 90 Tage","Letzter Besuch","Eingelöste Belohnungen","Geburtstag","Werbe-Einwilligung","Einwilligung seit"],
   ...l.map(c=>[c.name||"",c.email||"",fmtD(c.registered_at),c.stamp_count,c.visits,c.visits_90d,c.last_visit?fmtD(c.last_visit):"",c.redeemed,c.birthday?fmtD(c.birthday):"",c.marketing_consent?"ja":"nein",c.marketing_consent_at?fmtD(c.marketing_consent_at):""])]);
 };
 renderCustList();
};
function renderCustList(){
 const box=$("custList");if(!box)return;
 if(!S.loadedAt){box.innerHTML=Array.from({length:6},()=>`<div class="sk" style="height:56px;margin:8px 0"></div>`).join("");return;}
 if(S.custErr){box.innerHTML=`<div class="note bad">${esc(errText(S.custErr))}</div>`;return;}
 const l=custFiltered();
 $("cInfo").textContent=`${fmtN(l.length)} von ${fmtN(S.customers.length)} Kunden`;
 box.innerHTML=l.length?l.slice(0,S.cf.limit).map(c=>`<button class="crow" data-cust="${esc(c.customer_id)}">
  ${avatarHTML(c)}
  <span class="nm"><b>${esc(c.name||"Ohne Namen")}</b><span>${esc(c.email||"")}</span></span>
  <span class="st">${c.stamp_count>=STAMPS_REQUIRED?`<span class="badge warn">Belohnung bereit</span>`:`<b>${c.stamp_count} / ${STAMPS_REQUIRED}</b>`}${stampBar(c.stamp_count)}</span>
  <span class="col num">${fmtN(c.visits)}<br><small class="muted">${fmtN(c.visits_90d)} in 90 T.</small></span>
  <span class="col">${c.last_visit?fmtD(c.last_visit):"noch keiner"}</span>
  <span class="col">${fmtD(c.registered_at)}</span>
  <span class="col">${c.marketing_consent?`<span class="badge ok">Ja</span>`:`<span class="badge mute">Nein</span>`}</span>
 </button>`).join(""):emptyBox("Keine Kunden passen zu Suche und Filter.","i-search");
 $("cMore").classList.toggle("hidden",l.length<=S.cf.limit);
}

/* Kundenprofil (Drawer) */
function renderHistory(h){
 const inv=h.filter(x=>x.src==="invoice"),ev=h.filter(x=>x.src==="event"),rd=h.filter(x=>x.src==="redemption");
 const purchases=inv.length?inv:ev.filter(x=>!/redeem|reset|reward/i.test(x.type||""));
 let s=`<div class="mini">Einkäufe &amp; Stempel (${purchases.length})</div>`;
 s+=purchases.length?`<div class="tscroll"><table class="tbl"><tr><th>Datum</th><th>Rechnung</th><th class="r">Betrag</th><th class="r">Stempel</th></tr>${purchases.map(x=>`<tr><td>${fmtDT(x.at)}</td><td>${esc(x.invoice||"–")}</td><td class="r num">${eur(x.amount)}</td><td class="r">${x.delta&&String(x.delta).startsWith("-")?esc(x.delta):"+1"}</td></tr>`).join("")}</table></div>`:`<p class="small">Noch keine Einkäufe erfasst.</p>`;
 s+=`<div class="mini">Eingelöste Belohnungen (${rd.length})</div>`;
 s+=rd.length?`<div class="tscroll"><table class="tbl"><tr><th>Eingelöst am</th><th>Belohnung</th></tr>${rd.map(x=>`<tr><td>${fmtDT(x.at)}</td><td>Pizza nach Wahl + Softdrink</td></tr>`).join("")}</table></div>`:`<p class="small">Noch keine Belohnung eingelöst.</p>`;
 if(inv.length&&ev.length)s+=`<details style="margin-top:12px"><summary class="small" style="cursor:pointer">Alle Kartenereignisse (${ev.length})</summary><div class="tscroll"><table class="tbl">${ev.map(x=>`<tr><td>${fmtDT(x.at)}</td><td>${esc(x.type||"Ereignis")}</td><td class="r">${esc(x.delta||"")}</td></tr>`).join("")}</table></div></details>`;
 return s;
}
function mailtoLink(c,promo){
 const subj=encodeURIComponent(promo?"Pizzeria Italia – Ein Angebot für dich":"Pizzeria Italia – Deine Treuekarte");
 const body=encodeURIComponent(`Hallo ${c.name||""},\n\n\n\nViele Grüße\nPizzeria Italia\n${BUSINESS.street}, ${BUSINESS.city}\nTel. ${BUSINESS.phone}`);
 return `mailto:${encodeURIComponent(c.email||"")}?subject=${subj}&body=${body}`;
}
async function openCustomer(id){
 $("drawer").classList.add("open");$("dScrim").classList.add("on");document.body.style.overflow="hidden";
 $("dTitle").textContent=cname(id);
 $("dBody").innerHTML=`<div class="sk" style="height:90px"></div><div class="sk" style="height:180px;margin-top:14px"></div>`;
 let c;
 try{c=await rpc("manager_get_customer",{p_customer_id:String(id)});}
 catch(e){$("dBody").innerHTML=`<div class="note bad">${esc(errText(e))}</div>`;return;}
 const base=S.cmap.get(String(id))||{};
 await signAvatars([c.avatar_path]);
 const nb=nextBirthday(c.birthday);const h=c.history||[];
 const sc=Math.max(0,Math.min(STAMPS_REQUIRED,Number(c.stamp_count)||0));
 const can=emailReady();
 $("dTitle").textContent=c.name||"Ohne Namen";
 $("dBody").innerHTML=`
 <div style="display:flex;gap:16px;align-items:center">${avatarHTML(c,"av big")}<div style="min-width:0"><h2 style="overflow-wrap:anywhere">${esc(c.name||"Ohne Namen")}</h2><div class="small" style="overflow-wrap:anywhere">${esc(c.email||"")}</div><div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">${sc>=STAMPS_REQUIRED?`<span class="badge warn">Belohnung bereit</span>`:""}${c.marketing_consent?`<span class="badge ok">Werbe-Einwilligung</span>`:`<span class="badge mute">Nur Service-E-Mails</span>`}</div></div></div>
 <div class="loyal"><div class="top"><span>ITALIA REWARDS</span><span>${sc} / ${STAMPS_REQUIRED}</span></div><div class="stamps lg">${Array.from({length:STAMPS_REQUIRED},(_,i)=>`<i class="${i<sc?"on":""}">★</i>`).join("")}</div>
 <div class="kv" style="margin:0"><span>Verfügbare Belohnungen</span><b>${sc>=STAMPS_REQUIRED?"1 (Pizza + Softdrink)":"0"}</b><span>Eingelöste Belohnungen</span><b>${h.filter(x=>x.src==="redemption").length}</b><span>Besuche gesamt / 90 Tage</span><b>${fmtN(base.visits)} / ${fmtN(base.visits_90d)}</b><span>Letzter Besuch</span><b>${base.last_visit?fmtDT(base.last_visit):"noch keiner"}</b></div></div>
 <div class="mini">Registrierung &amp; Profil</div>
 <div class="kv"><span>Registriert</span><b>${fmtDT(c.registered_at)}</b><span>Geburtstag</span><b>${c.birthday?fmtD(c.birthday)+(nb&&nb.days<=30?` (in ${nb.days} T.)`:""):"nicht angegeben"}</b><span>Werbung</span><b>${c.marketing_consent?"Einwilligung seit "+fmtD(c.marketing_consent_at):"keine Einwilligung"}</b><span>Benachrichtigungen</span><b>Stempel ${c.notify_stamps!==false?"an":"aus"} · Belohnung ${c.notify_rewards!==false?"an":"aus"}</b></div>
 <div class="mini">Kontakt</div>
 <div class="actions" style="margin-top:0">
  ${can?`<button class="sm" id="dSvc">${ico("i-mail")}Service-E-Mail senden</button>${c.marketing_consent?`<button class="ghost sm" id="dPromo">${ico("i-tag")}Angebot senden</button>`:""}`:""}
  <a class="btn ghost sm" href="${mailtoLink(c)}">${ico("i-mail")}Im E-Mail-Programm</a>
 </div>
 <div id="dMail" class="hidden" style="margin-top:12px">
  <label class="f" for="dSub">Betreff</label><input id="dSub" maxlength="150">
  <label class="f" for="dMsg">Nachricht</label><textarea id="dMsg" maxlength="5000"></textarea>
  <div class="actions"><button id="dSend" class="sm">${ico("i-send")}Senden</button><button id="dCancel" class="ghost sm">Abbrechen</button></div>
  <p class="small" id="dMailNote"></p>
 </div>
 <p class="small" style="margin-top:10px">${c.marketing_consent?"Werbung nur, solange die Einwilligung besteht.":"Ohne Werbe-Einwilligung sind nur Service-Nachrichten zu Konto und Treuekarte erlaubt."}</p>
 ${renderHistory(h)}`;
 let promoMode=false;
 const openMail=p=>{promoMode=p;$("dMail").classList.remove("hidden");$("dSub").value=p?"Ein Angebot für dich – Pizzeria Italia":"Deine Treuekarte bei Pizzeria Italia";$("dMsg").value="";$("dMailNote").textContent=p?"Werbe-E-Mail – wird nur mit gültiger Einwilligung versendet (serverseitig geprüft).":"Service-E-Mail zu Konto oder Treuekarte.";$("dMsg").focus();};
 if($("dSvc"))$("dSvc").onclick=()=>openMail(false);
 if($("dPromo"))$("dPromo").onclick=()=>openMail(true);
 if($("dCancel"))$("dCancel").onclick=()=>$("dMail").classList.add("hidden");
 if($("dSend"))$("dSend").onclick=()=>busy($("dSend"),async()=>{
  try{
   const r=await emailApi("send",{mode:"customer",customer_id:String(id),marketing:promoMode,subject:$("dSub").value,message:$("dMsg").value,request_id:"c-"+Date.now()});
   toast(r.sent?"E-Mail wurde an Resend übergeben.":"E-Mail konnte nicht gesendet werden.",r.sent?"ok":"err");
   logEv(r.sent?"info":"error","E-Mail",`An Kunde ${c.email}: ${r.sent?"gesendet":r.errors?.join(", ")}`);
   if(r.sent){$("dMail").classList.add("hidden");setTimeout(()=>{S.email.loaded=false;loadEmail();},4000);}
  }catch(e){toast(e.message,"err");logEv("error","E-Mail",e.message);}
 });
}
// Restaurant-Einstellungen: „Noch nicht gespeichert“ steht an mindestens einer Karte
unsaved.push({is:()=>S.view==="restaurant"&&!!document.querySelector(".rdirty:not(.hidden)"),drop(){document.querySelectorAll(".rdirty").forEach(e=>e.classList.add("hidden"));}});
function closeCustomer(){$("drawer").classList.remove("open");$("dScrim").classList.remove("on");document.body.style.overflow="";}
$("dClose").onclick=closeCustomer;$("dScrim").onclick=closeCustomer;
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("drawer").classList.contains("open"))closeCustomer();});

/* Globale Klicks: data-go / data-cust / data-nid */
$("content").addEventListener("click",e=>{
 const n=e.target.closest("[data-nid]");
 if(n&&n.classList.contains("click")){const st=nState();if(!st.read.includes(n.dataset.nid)){st.read.push(n.dataset.nid);nSave(st);n.classList.remove("unread");notifyCheck();}}
 const g=e.target.closest("[data-go]");
 if(g){e.preventDefault();if(g.dataset.filter){S.cf.f=g.dataset.filter;S.cf.q="";S.cf.limit=60;}go(g.dataset.go);return;}
 const c=e.target.closest("[data-cust]");
 if(c&&S.mgr){e.preventDefault();openCustomer(c.dataset.cust);}
});

/* ================= Treue & Scanner ================= */
let scanner=null;
async function stopScanner(){
 const s=scanner;scanner=null;
 if(s){try{await s.stop();}catch{}try{s.clear();}catch{}}
 const r=$("reader");if(r){r.replaceChildren();r.classList.remove("live");}
 if($("scanStart")){$("scanStart").classList.remove("hidden");$("scanStop").classList.add("hidden");$("scanIdle").classList.remove("hidden");}
}
function scanMsg(t,cls=""){const m=$("scanMsg");if(!m)return;m.textContent=t;m.className="note "+cls;m.classList.toggle("hidden",!t);}
const maskTok=t=>{t=String(t||"");return t.length>6?"…"+t.slice(-4):"…";};
V.loyalty=(el,soft)=>{
 if(soft&&el.dataset.v==="loyalty"&&$("scanCard")){renderLoyMgr();return;}
 el.dataset.v="loyalty";
 el.innerHTML=`<div class="view">
 ${head("Treueprogramm","Treue &amp; Scanner","QR-Code der Kundenkarte scannen, Stempel vergeben und Belohnungen einlösen. Die Regeln prüft der Server bei jedem Vorgang.")}
 <div class="grid g-wide">
  <section class="card" id="scanCard">
   <header><h3>${ico("i-scan")}QR-Code scannen</h3><span class="badge mute plain">${S.mgr?"Manager":"Mitarbeiter"}</span></header>
   <div id="scanIdle" class="scanframe"><div>${ico("i-scan")}<div>Kamera starten und die Treuekarte des Kunden scannen</div></div></div>
   <div id="reader"></div>
   <div class="actions"><button id="scanStart">${ico("i-scan")}Kamera starten</button><button id="scanStop" class="ghost hidden">Kamera schließen</button></div>
   <label class="f" for="tok">QR-Token</label><input id="tok" autocomplete="off" placeholder="Wird nach dem Scan automatisch eingetragen">
   <div id="pickBox" class="hidden"><label class="f" for="pick">Gehört zu einer Online-Bestellung?</label><select id="pick"></select></div>
   <label class="f" for="amt">Betrag (€)</label><input id="amt" type="number" inputmode="decimal" step="0.01" min="30.01" placeholder="z. B. 35,50">
   <p class="small">Die Rechnungsnummer wird automatisch vergeben.</p>
   <div class="actions"><button id="addStamp">${ico("i-star")}Stempel hinzufügen</button><button id="redeem" class="ghost">${ico("i-gift")}Belohnung übergeben</button></div>
   <div id="scanMsg" class="note hidden" role="status"></div>
   <div class="mini">Vorgänge dieser Sitzung</div><div id="scanLog" class="list"></div>
  </section>
  <section class="card">
   <header><h3>${ico("i-info")}Treueregeln</h3><span class="badge ${S.rules?.live?"ok":"plain"}">${S.rules?.live?"live aus Datenbank":"serverseitig"}</span></header>
   <div class="kv" style="margin-top:0"><span>Stempel bis zur Belohnung</span><b>${R().required}</b><span>Mindestbetrag je Rechnung</span><b>über ${eur(R().min)}</b><span>Rechnungsnummer</span><b>automatisch, jede nur einmal</b><span>Belohnung</span><b>${esc(R().reward)}</b><span>Nach Einlösung</span><b>Karte startet bei 0 / ${R().required}</b><span>Einkaufsart</span><b>nur vor Ort</b></div>
   <p class="small">Die Werte stammen aus der bestehenden Shop-Einstellung in Supabase und werden von <i>staff_add_loyalty_stamp</i> und <i>staff_redeem_loyalty_reward</i> bei jedem Vorgang serverseitig geprüft – identisch für die Kunden-App. Sie werden hier angezeigt, aber bewusst nicht geändert, damit die laufende Treuekarte unverändert bleibt.</p>
  </section>
 </div>
 <div id="loyMgr"></div></div>`;
 $("scanStart").onclick=startScan;$("scanStop").onclick=stopScanner;
 $("addStamp").onclick=()=>busy($("addStamp"),addStamp);
 $("redeem").onclick=()=>busy($("redeem"),redeemReward);
 $("pick").onchange=()=>{$("amt").disabled=!!$("pick").value;};
 PiInvoice.pickups(db,$("pick"),$("pickBox"));
 renderScanLog();renderLoyMgr();
};
async function startScan(){
 try{
  if(!window.Html5Qrcode)throw new Error("QR-Scanner-Bibliothek konnte nicht geladen werden.");
  await stopScanner();scanMsg("");
  // Erst den Scan-Bereich sichtbar machen, dann die Bibliothek starten – sie misst dabei die Breite (iOS Safari: sonst 0 px Video).
  $("scanIdle").classList.add("hidden");$("reader").classList.add("live");
  const s=new Html5Qrcode("reader",window.PiScan?.options);scanner=s;let handled=false;
  const onText=async text=>{if(handled)return;handled=true;$("tok").value=String(text).trim();await stopScanner();scanMsg("QR-Code erkannt. Jetzt Betrag eintragen und Stempel hinzufügen – oder Belohnung übergeben.","ok");$("amt").focus();};
  const kick=setInterval(iosVideoFix,400);
  try{await s.start({facingMode:"environment"},{fps:10,qrbox:(w,h)=>{const q=Math.max(150,Math.min(240,Math.floor(Math.min(w,h)*.8)));return {width:q,height:q};}},
   onText,()=>{});
  }finally{clearInterval(kick);}
  iosVideoFix();
  $("scanStart").classList.add("hidden");$("scanStop").classList.remove("hidden");
  window.PiScan?.assist(s,()=>scanner===s&&!handled,onText);
 }catch(e){await stopScanner();scanMsg("Kamera konnte nicht starten: "+errText(e),"bad");logEv("error","Scanner",errText(e));}
}
// iOS Safari spielt Kamera-Videos nur inline und stumm zuverlässig ab – Attribute explizit setzen und Wiedergabe anstoßen.
function iosVideoFix(){
 const v=$("reader")?.querySelector("video");if(!v)return;
 v.setAttribute("playsinline","");v.setAttribute("webkit-playsinline","");v.setAttribute("muted","");v.setAttribute("autoplay","");
 v.muted=true;v.playsInline=true;
 if(v.paused){const p=v.play();if(p&&p.catch)p.catch(()=>{});}
}
async function addStamp(){
 scanMsg("");
 const token=$("tok").value.trim(),raw=$("amt").value.trim().replace(",","."),amount=Number(raw),orderId=Number($("pick").value)||null;
 if(!token||(!orderId&&(!raw||!Number.isFinite(amount)))){scanMsg("QR-Code und Betrag ausfüllen.","bad");return;}
 if(!orderId&&amount<=R().min){scanMsg(`Der Rechnungsbetrag muss über ${eur(R().min)} liegen.`,"bad");return;}
 try{
  // Rechnungsnummer und Stempel in einem Schritt (scan-invoice.js)
  const {number,amountCents,card:r}=await PiInvoice.stamp(db,{token,amount,orderId});const total=r?.stamps_required??STAMPS_REQUIRED;
  const t=r?.stamp_count!=null?`Stempel hinzugefügt: ${r.stamp_count} von ${total}.${r.reward_ready?" Belohnung ist verfügbar!":""}`:"Stempel hinzugefügt.";
  scanMsg(`Rechnung ${number} gespeichert. ${t}`,"ok");toast(t);
  S.scanLog.unshift({at:new Date().toISOString(),ok:true,kind:"stamp",text:`${t} · Rechnung ${number} · ${eur(amountCents/100)} · Karte ${maskTok(token)}`});
  logEv("info","Stempel",`Rechnung ${number}, ${eur(amountCents/100)}`);
  $("amt").value="";PiInvoice.pickups(db,$("pick"),$("pickBox"));
  if(S.mgr)setTimeout(()=>refreshAll(true),700);
 }catch(e){const m=errText(e);scanMsg(m,"bad");S.scanLog.unshift({at:new Date().toISOString(),ok:false,kind:"stamp",text:`Fehler: ${m}${amount?` · ${eur(amount)}`:""}`});}
 renderScanLog();
}
async function redeemReward(){
 scanMsg("");
 const token=$("tok").value.trim();
 if(!token){scanMsg("Zuerst den Kunden-QR scannen oder den Token eingeben.","bad");return;}
 if(!await ask("Belohnung übergeben?","Nur bestätigen, wenn Pizza und Softdrink tatsächlich übergeben wurden. Die Karte wird danach auf 0 von 6 zurückgesetzt.","Ja, übergeben"))return;
 try{
  await rpc("staff_redeem_loyalty_reward",{p_qr_token:token});
  const t="Belohnung erfasst. Karte auf 0 von 6 zurückgesetzt.";
  scanMsg(t,"ok");toast(t);
  S.scanLog.unshift({at:new Date().toISOString(),ok:true,kind:"redeem",text:`${t} · Karte ${maskTok(token)}`});
  logEv("info","Einlösung",`Karte ${maskTok(token)}`);
  $("tok").value="";
  if(S.mgr)setTimeout(()=>refreshAll(true),700);
 }catch(e){const m=errText(e);scanMsg(m,"bad");S.scanLog.unshift({at:new Date().toISOString(),ok:false,kind:"redeem",text:"Fehler: "+m});}
 renderScanLog();
}
function renderScanLog(){
 const b=$("scanLog");if(!b)return;
 b.innerHTML=S.scanLog.length?S.scanLog.slice(0,8).map(x=>`<div class="li"><span class="ic ${x.ok?"ok":"bad"}">${ico(x.ok?(x.kind==="redeem"?"i-gift":"i-star"):"i-alert")}</span><div class="tx"><span>${esc(x.text)}</span></div><time>${esc(new Date(x.at).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}))}</time></div>`).join(""):`<p class="small">Noch keine Vorgänge in dieser Sitzung.</p>`;
}
function renderLoyMgr(){
 const box=$("loyMgr");if(!box)return;
 if(!S.mgr){box.innerHTML="";return;}
 if(!S.loadedAt){box.innerHTML=`<div style="margin-top:14px">${skel(4,110)}</div>`;return;}
 const cs=custStats(),a=S.act,now=Date.now();
 const dist=Array.from({length:STAMPS_REQUIRED+1},(_,i)=>({l:String(i),tip:i===STAMPS_REQUIRED?"Belohnung bereit (6 Stempel)":`${i} Stempel`,v:S.customers.filter(c=>Math.min(STAMPS_REQUIRED,c.stamp_count)===i).length}));
 const ready=S.customers.filter(c=>c.stamp_count>=STAMPS_REQUIRED).sort((x,y)=>(pd(y.last_visit)||0)-(pd(x.last_visit)||0));
 const reds=a?a.redemptions.slice(0,25):[];
 box.innerHTML=`
 <div class="kpis stagger" style="margin-top:14px">
  ${kpi("Belohnung bereit",fmtN(cs.ready),"Karten mit 6 von 6 Stempeln","i-gift",true)}
  ${kpi("Kurz vor Belohnung",fmtN(cs.close),"4–5 Stempel","i-star")}
  ${kpi("Eingelöst gesamt",fmtN(cs.redeemed),a?`${a.redemptions.filter(e=>e.t>=now-30*DAY).length} in den letzten 30 Tagen`:"seit Start","i-check")}
  ${kpi("Belohnungen erreicht",fmtN(cs.redeemed+cs.ready),"eingelöst + offen","i-gift")}
 </div>
 <div class="grid g2" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-chart")}Stempelstand aller Karten</h3><span class="badge mute plain">${fmtN(cs.total)} Karten</span></header><div id="chDist"></div><p class="small" style="margin-top:8px">Anzahl Kunden je aktuellem Stempelstand (0 bis 6).</p></section>
  <section class="card"><header><h3>${ico("i-gift")}Offene Belohnungen</h3><button class="ghost sm" data-go="customers" data-filter="ready">Alle</button></header><div class="list">${ready.length?ready.slice(0,8).map(c=>`<div class="li click" data-cust="${esc(c.customer_id)}">${avatarHTML(c)}<div class="tx"><b>${esc(c.name||c.email)}</b><span>Letzter Besuch: ${c.last_visit?fmtD(c.last_visit):"–"}</span></div><span class="badge warn">6 / 6</span></div>`).join(""):emptyBox("Aktuell hat keine Karte 6 Stempel.","i-gift")}</div></section>
 </div>
 <section class="card" style="margin-top:14px"><header><h3>${ico("i-check")}Einlösungen</h3><span class="badge mute plain">letzte 90 Tage</span></header>
  ${a?(reds.length?`<div class="tscroll"><table class="tbl"><tr><th>Datum</th><th>Kunde</th><th>Belohnung</th>${a.hasStaff?"<th>Erfasst von</th>":""}</tr>${reds.map(e=>`<tr><td>${fmtDT(e.at)}</td><td><a href="#" data-cust="${esc(e.customer_id)}">${esc(cname(e.customer_id))}</a></td><td>Pizza + Softdrink</td>${a.hasStaff?`<td>${esc(sname(e.staff)||"–")}</td>`:""}</tr>`).join("")}</table></div>`:emptyBox("In den letzten 90 Tagen wurde keine Belohnung eingelöst.","i-gift")):(S.actMissing?migNote():`<div class="note bad">${esc(errText(S.actErr))}</div>`)}
 </section>`;
 barChart($("chDist"),dist,{label:"Kunden je Stempelstand",empty:"Noch keine Treuekarten vorhanden.",fmt:v=>plural(v,"Kunde","Kunden")});
}

/* ================= Aktionen ================= */
S.pf={edit:null,img:{path:null,file:null}};
function promoState(p){
 const t=today();
 if(p.ends_on&&p.ends_on<t)return ["Abgelaufen","mute"];
 if(!p.active)return ["Inaktiv","mute"];
 if(p.starts_on&&p.starts_on>t)return ["Geplant","warn"];
 return ["Aktiv","ok"];
}
const promoStats=p=>S.nstats.find(n=>n.kind==="offer"&&n.title==="Neues Angebot: "+p.title);
V.promotions=(el,soft)=>{
 if(soft&&el.dataset.v==="promotions"&&$("pList")){renderPromoList();return;}
 el.dataset.v="promotions";
 el.innerHTML=`<div class="view">
 ${head("Marketing","Aktionen &amp; Angebote","Angebote erstellen, Bilder hochladen, Laufzeiten planen und aktivieren. Aktive Angebote erscheinen sofort in der Kunden-App.")}
 <div class="grid g-wide">
  <div><div id="pList" class="grid g2"></div>
   <div class="actions"><button id="pCleanup" class="danger sm hidden">Abgelaufene Angebote entfernen</button></div></div>
  <section class="card" id="pForm" style="align-self:start">
   <header><h3 id="pFormT">${ico("i-tag")}Neues Angebot</h3></header>
   <label class="f" for="pTitle">Titel</label><input id="pTitle" maxlength="120" placeholder="z. B. Pizza-Woche">
   <label class="f" for="pDesc">Beschreibung</label><textarea id="pDesc" maxlength="1000" placeholder="Was erhält der Kunde?"></textarea>
   <div class="row" style="grid-template-columns:1fr 1fr">
    <div><label class="f" for="pStart">Start</label><input id="pStart" type="date"></div>
    <div><label class="f" for="pEnd">Ende</label><input id="pEnd" type="date"></div>
   </div>
   <label class="f">Bild (optional, JPG/PNG/WebP bis 8 MB)</label>
   <input id="pFile" type="file" accept="image/jpeg,image/png,image/webp" class="hidden">
   <div id="pPrev" class="imgprev hidden"></div>
   <div class="actions" style="margin-top:8px"><button id="pPick" class="ghost sm">${ico("i-image")}Bild wählen</button><button id="pImgDel" class="ghost sm hidden">Bild entfernen</button></div>
   <label class="check"><input id="pActive" type="checkbox" checked><span>Aktiv – im Zeitraum für Kunden sichtbar</span></label>
   <p class="small">Beim Aktivieren erhalten nur Kunden mit Werbe-Einwilligung eine In-App-Nachricht. E-Mails werden nur über „Per E-Mail senden“ verschickt.</p>
   <div class="actions"><button id="pSave">Angebot speichern</button><button id="pCancel" class="ghost hidden">Abbrechen</button></div>
  </section>
 </div></div>`;
 $("pPick").onclick=()=>$("pFile").click();
 $("pFile").onchange=()=>{const f=$("pFile").files[0];$("pFile").value="";if(!f)return;
  if(!IMG_TYPES.includes(f.type)||f.size>8*1024*1024){toast("Bitte JPG, PNG oder WebP bis 8 MB wählen.","err");return;}
  S.pf.img.file=f;showPromoImg();};
 $("pImgDel").onclick=()=>{S.pf.img={path:null,file:null};showPromoImg();};
 $("pCancel").onclick=resetPromoForm;
 $("pSave").onclick=()=>busy($("pSave"),savePromoForm);
 $("pCleanup").onclick=()=>busy($("pCleanup"),cleanupPromos);
 $("pList").onclick=promoListClick;
 if(S.pf.edit)fillPromoForm(S.pf.edit);else resetPromoForm();
 renderPromoList();
};
function renderPromoList(){
 const b=$("pList");if(!b)return;
 if(!S.loadedAt){b.innerHTML=`<div class="sk" style="height:260px"></div><div class="sk" style="height:260px"></div>`;return;}
 if(S.promoErr){b.innerHTML=`<div class="note bad">${esc(errText(S.promoErr))}</div>`;return;}
 b.innerHTML=S.promos.length?S.promos.map(p=>{
  const [st,cls]=promoState(p);const ns=promoStats(p);
  return `<article class="card promo"><div class="ph">${p.image_path?`<img src="${esc(promoUrl(p.image_path))}" alt="" loading="lazy">`:ico("i-image")}</div>
  <div class="pb"><span class="badge ${cls}">${st}</span><h3>${esc(p.title)}</h3>
  <div class="small">${p.starts_on?fmtD(p.starts_on):"sofort"} – ${p.ends_on?fmtD(p.ends_on):"unbegrenzt"}</div>
  ${p.description?`<p class="small" style="margin-top:6px">${esc(p.description)}</p>`:""}
  <div class="metric">${ns?`<div><b>${fmtN(ns.sent)}</b>benachrichtigt</div><div><b>${fmtN(ns.read)}</b>gelesen</div><div><b>${ns.sent?Math.round(ns.read/ns.sent*100):0} %</b>Leserate</div>`:`<span>${S.nstatsMissing?"Statistik nach migration-admin.sql verfügbar":"Noch keine In-App-Nachrichten zu diesem Angebot"}</span>`}</div>
  <div class="actions" style="margin-top:6px"><button class="ghost sm" data-edit="${p.id}">Bearbeiten</button><button class="${p.active?"ghost":"green"} sm" data-toggle="${p.id}">${p.active?"Deaktivieren":"Aktivieren"}</button><button class="ghost sm" data-mail="${p.id}">${ico("i-mail")}Per E-Mail</button><button class="danger sm" data-del="${p.id}">Löschen</button></div>
  </div></article>`;}).join(""):`<div style="grid-column:1/-1">${emptyBox("Noch keine Angebote. Rechts das erste Angebot anlegen.","i-tag")}</div>`;
 $("pCleanup").classList.toggle("hidden",!S.promos.some(p=>promoState(p)[0]==="Abgelaufen"));
}
function showPromoImg(){
 const im=S.pf.img;const src=im.file?URL.createObjectURL(im.file):promoUrl(im.path);
 $("pPrev").innerHTML=src?`<img src="${esc(src)}" alt="Vorschau">`:"";
 $("pPrev").classList.toggle("hidden",!src);$("pImgDel").classList.toggle("hidden",!src);
}
function resetPromoForm(){
 S.pf={edit:null,img:{path:null,file:null}};
 ["pTitle","pDesc","pStart","pEnd"].forEach(id=>$(id).value="");
 $("pActive").checked=true;$("pCancel").classList.add("hidden");$("pSave").textContent="Angebot speichern";
 $("pFormT").innerHTML=ico("i-tag")+"Neues Angebot";showPromoImg();
}
function fillPromoForm(p){
 S.pf={edit:p,img:{path:p.image_path||null,file:null}};
 $("pTitle").value=p.title||"";$("pDesc").value=p.description||"";$("pStart").value=p.starts_on||"";$("pEnd").value=p.ends_on||"";$("pActive").checked=!!p.active;
 $("pCancel").classList.remove("hidden");$("pSave").textContent="Änderungen speichern";$("pFormT").innerHTML=ico("i-tag")+"Angebot bearbeiten";showPromoImg();
}
const savePromo=(p,o)=>{const v={...p,...o};return rpc("manager_save_promotion",{p_id:v.id||null,p_title:v.title,p_description:v.description||null,p_image_path:v.image_path||null,p_starts_on:v.starts_on||null,p_ends_on:v.ends_on||null,p_active:!!v.active});};
async function reloadPromos(){try{S.promos=await rpc("manager_list_promotions")||[];S.promoErr=null;}catch(e){S.promoErr=e;}renderPromoList();}
async function savePromoForm(){
 const title=$("pTitle").value.trim();
 if(!title){toast("Bitte einen Titel eingeben.","err");return;}
 if($("pStart").value&&$("pEnd").value&&$("pEnd").value<$("pStart").value){toast("Das Enddatum liegt vor dem Startdatum.","err");return;}
 try{
  const old=S.pf.edit?.image_path||null;let path=S.pf.img.path;
  if(S.pf.img.file){
   const blob=await shrink(S.pf.img.file,1600);
   path=`promo-${Date.now()}.jpg`;
   const {error}=await db.storage.from(PROMO_BUCKET).upload(path,blob,{contentType:"image/jpeg",upsert:false});
   if(error)throw error;
  }
  await savePromo(S.pf.edit||{},{title,description:$("pDesc").value.trim(),image_path:path,starts_on:$("pStart").value,ends_on:$("pEnd").value,active:$("pActive").checked});
  if(old&&old!==path)db.storage.from(PROMO_BUCKET).remove([old]).catch(()=>{});
  logEv("info","Aktion",`${S.pf.edit?"Geändert":"Erstellt"}: ${title}`);
  resetPromoForm();toast("Angebot gespeichert.");
  await reloadPromos();notifyCheck();
 }catch(e){toast(errText(e),"err");}
}
function promoListClick(e){
 const b=e.target.closest("button");if(!b)return;
 const id=b.dataset.edit||b.dataset.toggle||b.dataset.del||b.dataset.mail;
 const p=S.promos.find(x=>x.id===id);if(!p)return;
 if(b.dataset.edit){fillPromoForm(p);$("pForm").scrollIntoView({behavior:"smooth",block:"start"});return;}
 if(b.dataset.mail){S.ef={promotion_id:p.id,subject:p.title+" – Pizzeria Italia",message:p.description||""};go("email");return;}
 busy(b,async()=>{
  try{
   if(b.dataset.toggle){await savePromo(p,{active:!p.active});toast(p.active?"Angebot deaktiviert.":"Angebot aktiviert.");logEv("info","Aktion",`${p.active?"Deaktiviert":"Aktiviert"}: ${p.title}`);}
   else{
    if(!await ask("Angebot löschen?",`„${p.title}“ wird endgültig entfernt.`,"Löschen",true))return;
    await rpc("manager_delete_promotion",{p_id:p.id});
    if(p.image_path)db.storage.from(PROMO_BUCKET).remove([p.image_path]).catch(()=>{});
    if(S.pf.edit?.id===p.id)resetPromoForm();
    toast("Angebot gelöscht.");logEv("info","Aktion",`Gelöscht: ${p.title}`);
   }
   await reloadPromos();
  }catch(err){toast(errText(err),"err");}
 });
}
async function cleanupPromos(){
 const exp=S.promos.filter(p=>promoState(p)[0]==="Abgelaufen");
 if(!exp.length||!await ask("Abgelaufene Angebote entfernen?",`${exp.length} abgelaufene(s) Angebot(e) werden gelöscht.`,"Entfernen",true))return;
 try{
  const n=await rpc("manager_delete_expired_promotions");
  const imgs=exp.map(p=>p.image_path).filter(Boolean);
  if(imgs.length)db.storage.from(PROMO_BUCKET).remove(imgs).catch(()=>{});
  toast(`${n} abgelaufene(s) Angebot(e) entfernt.`);await reloadPromos();
 }catch(e){toast(errText(e),"err");}
}

/* ================= Benachrichtigungen ================= */
S.nf="all";
V.notifications=el=>{
 el.dataset.v="notifications";
 const st=nState();const all=visibleNotifs();
 const f=S.nf;
 const list=all.filter(n=>f==="all"||(f==="unread"?isUnread(n,st):n.kind===f));
 const counts=k=>all.filter(n=>n.kind===k).length;
 const offer=S.nstats.filter(x=>x.kind!=="offer");
 el.innerHTML=`<div class="view">
 ${head("Kommunikation","Benachrichtigungen","Neue Registrierungen, erreichte und eingelöste Belohnungen, Zustellfehler und Systemhinweise – aus echten Datenbank- und Versanddaten.",`<button class="sm" id="nAll">${ico("i-check")}Alle als gelesen markieren</button>`)}
 ${S.actMissing?migNote():""}
 <div class="grid g-wide" style="margin-top:14px">
  <section class="card">
   <div class="seg" id="nSeg" style="margin-bottom:12px">${[["all","Alle"],["unread","Ungelesen"],["registration","Registrierungen"],["reward","Belohnungen"],["redemption","Einlösungen"],["stamp","Stempel"],["email","E-Mail"],["system","System"]].filter(([k])=>["all","unread"].includes(k)||st.prefs[k]!==false).map(([k,l])=>`<button data-nf="${k}" class="${f===k?"on":""}">${l}${!["all","unread"].includes(k)?` <span class="muted">${counts(k)}</span>`:` <span class="muted">${k==="unread"?all.filter(n=>isUnread(n,st)).length:all.length}</span>`}</button>`).join("")}</div>
   <div class="list">${!S.loadedAt?Array.from({length:5},()=>`<div class="sk" style="height:54px;margin:8px 0"></div>`).join(""):list.length?list.slice(0,150).map(n=>notifLI(n,st)).join(""):emptyBox("Keine Benachrichtigungen in dieser Ansicht.","i-bell")}</div>
   ${list.length>150?`<p class="small">Es werden die neuesten 150 von ${list.length} Einträgen angezeigt (Verlauf: 90 Tage).</p>`:`<p class="small" style="margin-top:10px">Verlauf der letzten 90 Tage. Lesestatus wird für Ihr Konto auf diesem Gerät gespeichert.</p>`}
  </section>
  <div class="grid" style="align-content:start">
   <section class="card"><header><h3>${ico("i-gear")}Einstellungen</h3></header>
    ${[["registration","Neue Registrierungen"],["reward","Belohnung erreicht"],["redemption","Belohnung eingelöst"],["stamp","Jeder vergebene Stempel"],["email","E-Mail-Zustellfehler"],["system","Systemhinweise"]].map(([k,l])=>`<label class="check"><input type="checkbox" data-pref="${k}"${st.prefs[k]!==false?" checked":""}><span>${l}</span></label>`).join("")}
    <label class="check"><input type="checkbox" id="nBrowser"${st.browser?" checked":""}${!("Notification" in window)?" disabled":""}><span>Browser-Benachrichtigung bei neuen Einträgen, solange das Dashboard geöffnet ist${"Notification" in window&&Notification.permission==="denied"?" <span class='muted'>(im Browser blockiert)</span>":""}</span></label>
   </section>
   <section class="card"><header><h3>${ico("i-bell")}Nachrichten an Kunden</h3></header>
    ${S.nstatsMissing?migNote():offer.length?`<div class="tscroll"><table class="tbl"><tr><th>Nachricht</th><th class="r">Gesendet</th><th class="r">Gelesen</th></tr>${offer.slice(0,8).map(x=>`<tr><td>${esc(x.title)}<br><small class="muted">zuletzt ${esc(fmtD(x.last_at))}</small></td><td class="r num">${fmtN(x.sent)}</td><td class="r num">${fmtN(x.read)}</td></tr>`).join("")}</table></div>`:emptyBox("Noch keine In-App-Nachrichten an Kunden.")}
    <p class="small" style="margin-top:8px">Automatische In-App-Nachrichten der Kunden-App (Stempel, Belohnung, Einlösung). Angebote siehe „Aktionen“.</p>
   </section>
  </div>
 </div></div>`;
 $("nSeg").onclick=e=>{const b=e.target.closest("[data-nf]");if(b){S.nf=b.dataset.nf;render();}};
 $("nAll").onclick=()=>{const s=nState();s.seenAt=new Date().toISOString();s.read=[...new Set([...s.read,...all.filter(n=>n.sys).map(n=>n.id)])];nSave(s);notifyCheck();render();toast("Alle Benachrichtigungen als gelesen markiert.","info");};
 el.querySelectorAll("[data-pref]").forEach(i=>i.onchange=()=>{const s=nState();s.prefs[i.dataset.pref]=i.checked;nSave(s);notifyCheck();render();});
 $("nBrowser").onchange=async e=>{
  const s=nState();
  if(e.target.checked&&"Notification" in window&&Notification.permission!=="granted"){const r=await Notification.requestPermission().catch(()=>"denied");if(r!=="granted"){e.target.checked=false;toast("Der Browser hat Benachrichtigungen nicht erlaubt.","err");return;}}
  s.browser=e.target.checked;nSave(s);toast(s.browser?"Browser-Benachrichtigungen aktiv.":"Browser-Benachrichtigungen aus.","info");
 };
};

/* ================= E-Mail ================= */
S.ef={promotion_id:"",subject:"",message:""};S.emF="all";
V.email=(el,soft)=>{
 if(soft&&el.dataset.v==="email"&&$("emStatus")){renderEmailData();return;}
 el.dataset.v="email";
 const cs=custStats();
 el.innerHTML=`<div class="view">
 ${head("Kommunikation","E-Mail","Bestehender Versand über Resend: automatische Konto-E-Mails von Supabase sowie Kampagnen und Service-E-Mails aus dem Dashboard – mit Zustellprotokoll.",`<button class="ghost sm" id="emReload">${ico("i-refresh")}Protokoll aktualisieren</button>`)}
 <div class="grid g3" id="emStatus"></div>
 <div class="grid g-wide" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-mail")}Zustellprotokoll</h3><div class="seg" id="emSeg"><button data-f="all" class="${S.emF==="all"?"on":""}">Alle</button><button data-f="fail" class="${S.emF==="fail"?"on":""}">Probleme</button></div></header><div id="emLog"></div></section>
  <section class="card" style="align-self:start"><header><h3>${ico("i-send")}Kampagne senden</h3></header>
   <div id="emCompose">
    <label class="f" for="emPromo">Angebot anhängen (optional)</label>
    <select id="emPromo"><option value="">– ohne Angebot –</option>${S.promos.map(p=>`<option value="${p.id}"${S.ef.promotion_id===p.id?" selected":""}>${esc(p.title)} (${promoState(p)[0]})</option>`).join("")}</select>
    <label class="f" for="emSub">Betreff</label><input id="emSub" maxlength="150" value="${esc(S.ef.subject)}" placeholder="z. B. Pizza-Woche bei Pizzeria Italia">
    <label class="f" for="emMsg">Nachricht</label><textarea id="emMsg" maxlength="5000" placeholder="Text der E-Mail">${esc(S.ef.message)}</textarea>
    <div class="note" id="emAud">Empfänger: <b>${fmtN(cs.consent)}</b> Kunden mit Werbe-Einwilligung (serverseitig ermittelt). Jeder erhält eine eigene E-Mail mit Abmeldehinweis.</div>
    <div class="actions"><button class="ghost" id="emTest">Testmail an mich</button><button id="emSend">${ico("i-send")}An ${fmtN(cs.consent)} Kunden senden</button></div>
    <p class="small" style="margin-top:10px">Hinweis: Der kostenlose Resend-Tarif erlaubt 100 E-Mails pro Tag und 3.000 pro Monat. Das Dashboard verursacht keine zusätzlichen Kosten.</p>
   </div>
  </section>
 </div>
 <section class="card" style="margin-top:14px"><header><h3>${ico("i-info")}Automatische Konto-E-Mails (Supabase Auth)</h3><span class="badge ok">aktiv · unverändert</span></header>
  <div class="tscroll"><table class="tbl"><tr><th>Vorlage</th><th>Wann</th><th>Betreff</th></tr>
  ${[["Confirm signup","Registrierung","Pizzeria Italia – Bitte bestätige deine E-Mail"],["Reset password","Passwort vergessen","Pizzeria Italia – Passwort zurücksetzen"],["Magic link","Anmeldelink","Pizzeria Italia – Dein Anmeldelink"],["Change email address","E-Mail-Änderung","Pizzeria Italia – E-Mail-Änderung bestätigen"],["Invite user","Einladung","Pizzeria Italia – Einladung zur Treuekarte"]].map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</table></div>
  <p class="small" style="margin-top:10px">Diese E-Mails versendet Supabase automatisch über den bestehenden Resend-SMTP-Zugang mit den Vorlagen aus <i>email-templates/</i>. Ihr Zustellstatus erscheint im Protokoll oben, sobald Resend verbunden ist.</p>
 </section></div>`;
 $("emReload").onclick=()=>busy($("emReload"),async()=>{S.email.loaded=false;await loadEmail();renderEmailData();});
 $("emSeg").onclick=e=>{const b=e.target.closest("[data-f]");if(!b)return;S.emF=b.dataset.f;$("emSeg").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));renderEmailData();};
 ["emPromo","emSub","emMsg"].forEach(id=>$(id).addEventListener("input",()=>{S.ef={promotion_id:$("emPromo").value,subject:$("emSub").value,message:$("emMsg").value};}));
 $("emPromo").onchange=()=>{const p=S.promos.find(x=>x.id===$("emPromo").value);S.ef.promotion_id=$("emPromo").value;if(p){if(!$("emSub").value)$("emSub").value=p.title+" – Pizzeria Italia";if(!$("emMsg").value)$("emMsg").value=p.description||"";S.ef.subject=$("emSub").value;S.ef.message=$("emMsg").value;}};
 const send=async mode=>{
  const subject=$("emSub").value.trim(),message=$("emMsg").value.trim();
  if(subject.length<2||message.length<2){toast("Bitte Betreff und Nachricht eingeben.","err");return;}
  const count=custStats().consent;
  if(mode==="campaign"){
   if(!count){toast("Kein Kunde hat der Werbung zugestimmt.","err");return;}
   if(!await ask("Kampagne senden?",`„${subject}“ wird an ${count} Kunden mit Werbe-Einwilligung gesendet.\nEine Testmail vorab wird empfohlen.`,"Jetzt senden"))return;
  }
  try{
   const r=await emailApi("send",{mode,marketing:mode!=="test"?undefined:true,subject,message,promotion_id:$("emPromo").value||null,expected_count:mode==="campaign"?count:undefined,request_id:mode+"-"+Date.now()});
   const ok=r.sent>0;
   toast(mode==="test"?(ok?"Testmail an Ihre Adresse übergeben.":"Testmail fehlgeschlagen."):`${r.sent} von ${r.recipients} E-Mails übergeben${r.failed?`, ${r.failed} fehlgeschlagen`:""}.`,r.failed?"err":"ok");
   if(r.errors?.length)logEv("error","E-Mail",r.errors.join(" | "));
   logEv("info","E-Mail",`${mode==="test"?"Testmail":"Kampagne"} „${subject}“: ${r.sent} gesendet, ${r.failed} fehlgeschlagen`);
   setTimeout(()=>{S.email.loaded=false;loadEmail().then(renderEmailData);},4000);
  }catch(e){toast(e.message,"err");logEv("error","E-Mail",e.message);}
 };
 $("emTest").onclick=()=>busy($("emTest"),()=>send("test"));
 $("emSend").onclick=()=>busy($("emSend"),()=>send("campaign"));
 renderEmailData();
};
function renderEmailData(){
 const st=$("emStatus");if(!st)return;
 // Empfängerzahl nachziehen: Beim direkten Öffnen der Ansicht sind die Kunden noch nicht geladen
 const n=fmtN(custStats().consent);
 $("emAud").querySelector("b").textContent=n;
 $("emSend").innerHTML=`${ico("i-send")}An ${n} Kunden senden`;
 const es=S.email.status,log=S.email.log||[];
 const fails=log.filter(m=>FAIL_EVENTS.includes(m.last_event));
 const delivered=log.filter(m=>["delivered","opened","clicked"].includes(m.last_event)).length;
 const ready=emailReady();
 st.innerHTML=!S.email.loaded?`<div class="sk" style="height:110px"></div><div class="sk" style="height:110px"></div><div class="sk" style="height:110px"></div>`:
  kpi("Verbindung",ready?"Aktiv":es?.configured?"Fehler":"Offen",ready?`Absender: ${esc(es.from||"automatisch")}`:es?.configured?esc(es.message||"Resend-Fehler"):S.email.err?esc(S.email.err.message):"Resend-API-Schlüssel fehlt","i-mail",true)+
  kpi("Zugestellt",ready?fmtN(delivered):"–",ready?`von ${fmtN(log.length)} letzten E-Mails`:"Protokoll nicht verbunden","i-check")+
  kpi("Probleme",ready?fmtN(fails.length):"–",ready?(fails.length?"unzustellbar, Spam oder verzögert":"keine Zustellfehler"):"Protokoll nicht verbunden","i-alert");
 const lg=$("emLog");
 if(!ready){
  lg.innerHTML=`<div class="note">${es?.configured?`Resend antwortet mit einem Fehler: ${esc(es.message||"")}. Bitte einen Resend-API-Schlüssel mit <b>Full access</b> verwenden.`:`Versand aus dem Dashboard und Zustellprotokoll sind noch nicht verbunden. Benötigt wird nur ein API-Schlüssel des <b>bestehenden</b> Resend-Kontos als Netlify-Umgebungsvariable <b>RESEND_API_KEY</b> – kein neuer Anbieter, keine Zusatzkosten.`}<br><br>Die automatischen Konto-E-Mails (Registrierung, Passwort) funktionieren davon unabhängig weiter.</div>`;
  const compose=$("emCompose");if(compose)compose.querySelectorAll("button,input,select,textarea").forEach(x=>x.disabled=true);
  return;
 }
 const compose=$("emCompose");if(compose)compose.querySelectorAll("button,input,select,textarea").forEach(x=>x.disabled=false);
 if(S.email.logErr){lg.innerHTML=`<div class="note bad">${esc(S.email.logErr.message)}</div>`;return;}
 const rows=S.emF==="fail"?fails:log;
 lg.innerHTML=rows.length?`<div class="tscroll"><table class="tbl"><tr><th>Zeit</th><th>Empfänger</th><th>Betreff</th><th>Status</th></tr>${rows.slice(0,100).map(m=>`<tr><td>${fmtDT(m.created_at)}</td><td>${esc((m.to||[]).join(", "))}</td><td>${esc(m.subject||"–")}</td><td>${mailBadge(m.last_event)}</td></tr>`).join("")}</table></div><p class="small" style="margin-top:8px">Die letzten ${fmtN(log.length)} E-Mails des Resend-Kontos (inkl. Supabase-Konto-E-Mails).</p>`:emptyBox(S.emF==="fail"?"Keine Zustellprobleme.":"Noch keine E-Mails im Protokoll.","i-mail");
}

/* ================= Berichte ================= */
function reportRange(){
 const r=S.report;const now=Date.now();
 if(r.days)return {from:new Date(new Date(now-(r.days-1)*DAY).setHours(0,0,0,0)).getTime(),to:now};
 const f=pd(r.from),t=pd(r.to);
 return {from:f?new Date(f.setHours(0,0,0,0)).getTime():now-29*DAY,to:t?new Date(t.setHours(23,59,59,999)).getTime():now};
}
async function reportAct(){
 const {from,to}=reportRange();
 if(S.act&&from>=S.act.from)return S.act;
 const key=from+"-"+to;
 if(S.report.act&&S.report.key===key)return S.report.act;
 S.report.loading=true;
 try{S.report.act=await fetchActivity(from,to);S.report.key=key;}
 finally{S.report.loading=false;}
 return S.report.act;
}
V.reports=async(el,soft)=>{
 if(soft&&el.dataset.v==="reports"&&el.dataset.done==="1")return;
 el.dataset.v="reports";el.dataset.done="";
 const r=S.report;const {from,to}=reportRange();
 const presets=[[7,"7 Tage"],[30,"30 Tage"],[90,"90 Tage"],[365,"12 Monate"]];
 el.innerHTML=`<div class="view">
 ${head("Auswertung","Berichte",`Zeitraum: ${fmtD(from)} – ${fmtD(to)}`,`<button class="ghost sm" id="rPrint">${ico("i-down")}Drucken / PDF</button>`)}
 <section class="card noprint" style="margin-bottom:14px"><div style="display:flex;flex-wrap:wrap;gap:12px;align-items:end">
  <div class="seg" id="rSeg">${presets.map(([d,l])=>`<button data-d="${d}" class="${r.days===d?"on":""}">${l}</button>`).join("")}<button data-d="0" class="${!r.days?"on":""}">Eigener Zeitraum</button></div>
  <div id="rCustom" class="row ${r.days?"hidden":""}" style="grid-template-columns:1fr 1fr auto;align-items:end;flex:1;min-width:260px">
   <div><label class="f" for="rFrom" style="margin-top:0">Von</label><input id="rFrom" type="date" value="${esc(r.from||"")}" max="${today()}"></div>
   <div><label class="f" for="rTo" style="margin-top:0">Bis</label><input id="rTo" type="date" value="${esc(r.to||"")}" max="${today()}"></div>
   <button id="rApply" class="sm">Anwenden</button>
  </div>
 </div></section>
 <div id="rBody">${skel(6,110)}</div></div>`;
 $("rSeg").onclick=e=>{const b=e.target.closest("[data-d]");if(!b)return;const d=Number(b.dataset.d);
  if(!d){r.days=0;if(!r.from){r.from=new Date(Date.now()-29*DAY).toISOString().slice(0,10);r.to=today();}}else r.days=d;render();};
 $("rApply").onclick=()=>{const f=$("rFrom").value,t=$("rTo").value;if(!f||!t||t<f){toast("Bitte einen gültigen Zeitraum wählen.","err");return;}r.from=f;r.to=t;r.days=0;render();};
 $("rPrint").onclick=()=>window.print();
 if(!S.loadedAt)return;
 let a=null,aErr=null;
 try{a=await reportAct();}catch(e){aErr=e;}
 if(S.view!=="reports")return;
 const body=$("rBody");if(!body)return;
 el.dataset.done="1";
 const inR=t=>t!=null&&t>=from&&t<=to;
 const regs=S.customers.filter(c=>inR(pd(c.registered_at)?.getTime()));
 const stamps=a?a.stamps.filter(e=>inR(e.t)):[],reds=a?a.redemptions.filter(e=>inR(e.t)):[],ready=a?a.ready.filter(e=>inR(e.t)):[];
 const rev=stamps.reduce((x,e)=>x+(Number(e.amount)||0),0);const withAmt=stamps.filter(e=>e.amount!=null&&e.amount!=="").length;
 const activeC=new Set(stamps.map(e=>e.customer_id)).size;
 const bk=buckets(from,to);const unitTxt={day:"pro Tag",week:"pro Woche",month:"pro Monat"}[bk.unit];
 const top=[...stamps.reduce((m,e)=>m.set(e.customer_id,(m.get(e.customer_id)||0)+1),new Map())].sort((x,y)=>y[1]-x[1]).slice(0,10);
 const offers=S.nstats.filter(x=>x.kind==="offer");
 body.innerHTML=`
 <div class="kpis six stagger">
  ${kpi("Neue Kunden",fmtN(regs.length),`Bestand gesamt: ${fmtN(S.customers.length)}`,"i-users",true)}
  ${kpi("Vergebene Stempel",a?fmtN(stamps.length):"–",a?`${fmtN(activeC)} verschiedene Kunden`:"Aktivitätsprotokoll nötig","i-star")}
  ${kpi("Belohnungen erreicht",a?fmtN(ready.length):"–",a?"6 von 6 Stempeln":"–","i-gift")}
  ${kpi("Belohnungen eingelöst",a?fmtN(reds.length):"–",a?"Pizza + Softdrink":"–","i-check")}
  ${kpi("Käufe mit Treuekarte",a?eur(rev):"–",a?`${fmtN(withAmt)} Käufe, auch vor dem 28.12.2026`:"–","i-euro")}
  ${kpi("Ø Kauf",a&&withAmt?eur(rev/withAmt):"–",a?"je gestempeltem Kauf":"–","i-euro")}
 </div>
 ${aErr?(missingFn(aErr)?migNote():`<div class="note bad">${esc(errText(aErr))}</div>`):""}
 ${a?.truncated?`<div class="note">Der Zeitraum enthält sehr viele Ereignisse; es wurden die neuesten ${fmtN(a.limit)} ausgewertet.</div>`:""}
 <div class="grid g2" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-users")}Kundenwachstum</h3><span class="badge mute plain">${unitTxt}</span></header><div id="rc1"></div></section>
  <section class="card"><header><h3>${ico("i-star")}Stempel</h3><span class="badge mute plain">${unitTxt}</span></header><div id="rc2"></div></section>
  <section class="card"><header><h3>${ico("i-gift")}Eingelöste Belohnungen</h3><span class="badge mute plain">${unitTxt}</span></header><div id="rc3"></div></section>
  <section class="card"><header><h3>${ico("i-euro")}Käufe mit Treuekarte</h3><span class="badge mute plain">${unitTxt}</span></header><div id="rc4"></div></section>
 </div>
 <div class="grid g2" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-users")}Aktivste Kunden im Zeitraum</h3></header>${a?(top.length?`<div class="tscroll"><table class="tbl"><tr><th>#</th><th>Kunde</th><th class="r">Stempel</th><th class="r">Aktuell</th></tr>${top.map(([id,n],i)=>`<tr><td>${i+1}</td><td><a href="#" data-cust="${esc(id)}">${esc(cname(id))}</a></td><td class="r num">${n}</td><td class="r num">${S.cmap.get(String(id))?.stamp_count??"–"} / ${STAMPS_REQUIRED}</td></tr>`).join("")}</table></div>`:emptyBox("Keine Stempel im Zeitraum.")):emptyBox("Aktivitätsprotokoll erforderlich.")}</section>
  <section class="card"><header><h3>${ico("i-tag")}Kampagnen (In-App-Angebote)</h3></header>${S.nstatsMissing?migNote():offers.length?`<div class="tscroll"><table class="tbl"><tr><th>Angebot</th><th class="r">Benachrichtigt</th><th class="r">Gelesen</th><th class="r">Leserate</th></tr>${offers.map(x=>`<tr><td>${esc(String(x.title).replace(/^Neues Angebot: /,""))}<br><small class="muted">${fmtD(x.first_at)}</small></td><td class="r num">${fmtN(x.sent)}</td><td class="r num">${fmtN(x.read)}</td><td class="r num">${x.sent?Math.round(x.read/x.sent*100):0} %</td></tr>`).join("")}</table></div><p class="small" style="margin-top:8px">Gesamtwerte seit Start je Angebot. E-Mail-Kampagnen: siehe Zustellprotokoll unter „E-Mail“.</p>`:emptyBox("Noch keine Angebots-Nachrichten versendet.")}</section>
 </div>
 <section class="card noprint" style="margin-top:14px"><header><h3>${ico("i-down")}Export</h3></header>
  <div class="actions" style="margin-top:0"><button class="ghost sm" id="x1">${ico("i-down")}Zusammenfassung (CSV)</button><button class="ghost sm" id="x2"${a?"":" disabled"}>${ico("i-down")}Aktivitäten (CSV)</button><button class="ghost sm" id="x3">${ico("i-down")}Neue Kunden (CSV)</button></div>
  <p class="small" style="margin-top:10px">CSV-Dateien öffnen direkt in Excel oder Numbers. Exporte enthalten personenbezogene Daten – bitte vertraulich behandeln.</p>
 </section>`;
 const s1=series(bk,regs,c=>pd(c.registered_at)?.getTime());
 barChart($("rc1"),s1,{label:"Neue Kunden",empty:"Keine neuen Registrierungen im Zeitraum."});
 const s2=a?series(bk,stamps,e=>e.t):[],s3=a?series(bk,reds,e=>e.t):[],s4=a?series(bk,stamps,e=>e.t,e=>e.amount):[];
 if(a){barChart($("rc2"),s2,{label:"Stempel"});barChart($("rc3"),s3,{label:"Einlösungen"});barChart($("rc4"),s4,{label:"Umsatz",fmt:eur,axFmt:v=>v>=1000?fmtN(v/1000)+"k":fmtN(v)});}
 else ["rc2","rc3","rc4"].forEach(id=>$(id).innerHTML=emptyBox("Aktivitätsprotokoll erforderlich (supabase/migration-admin.sql)."));
 $("x1").onclick=()=>downloadCSV("bericht-zusammenfassung",[["Zeitraum ab","Neue Kunden","Stempel","Belohnungen eingelöst","Rechnungsumsatz (EUR)"],...bk.out.map((b,i)=>[new Date(b.s).toLocaleDateString("de-DE"),s1[i].v,a?s2[i].v:"",a?s3[i].v:"",a?s4[i].v.toFixed(2).replace(".",","):""])]);
 $("x2").onclick=()=>downloadCSV("bericht-aktivitaeten",[["Zeit","Art","Kunde","E-Mail","Rechnung","Betrag (EUR)","Mitarbeiter"],...[...stamps,...reds,...ready].sort((x,y)=>y.t-x.t).map(e=>[fmtDT(e.at),e.src==="redemption"?"Einlösung":e.src==="reward_ready"?"Belohnung erreicht":"Stempel",cname(e.customer_id),S.cmap.get(String(e.customer_id))?.email||"",e.invoice||"",e.amount!=null&&e.amount!==""?String(e.amount).replace(".",","):"",sname(e.staff)||""])]);
 $("x3").onclick=()=>downloadCSV("bericht-neue-kunden",[["Name","E-Mail","Registriert","Stempel","Werbe-Einwilligung"],...regs.map(c=>[c.name||"",c.email||"",fmtDT(c.registered_at),c.stamp_count,c.marketing_consent?"ja":"nein"])]);
};

/* ================= Mitarbeiter ================= */
V.team=(el,soft)=>{
 if(soft&&el.dataset.v==="team"&&$("tList")){renderTeam();return;}
 el.dataset.v="team";
 el.innerHTML=`<div class="view">
 ${head("Verwaltung","Mitarbeiter","Mitarbeiterkonten freischalten und sperren. Berechtigungen prüft Supabase bei jeder Aktion serverseitig.")}
 <div class="grid g-wide">
  <section class="card"><header><h3>${ico("i-team")}Team</h3><span id="tCount" class="badge mute plain"></span></header><div id="tList" class="list"></div></section>
  <div class="grid" style="align-content:start">
   <section class="card"><header><h3>${ico("i-users")}Mitarbeiter freischalten</h3></header>
    <p class="small">Der Mitarbeiter registriert sich zuerst ganz normal auf der Treuekarte (${esc(BUSINESS.web)}) und wird dann hier mit seiner E-Mail-Adresse freigeschaltet.</p>
    <label class="f" for="tEmail">E-Mail-Adresse</label><input id="tEmail" type="email" placeholder="mitarbeiter@beispiel.de">
    <div class="actions"><button id="tAdd">Mitarbeiter aktivieren</button></div>
   </section>
   <section class="card"><header><h3>${ico("i-info")}Rollen &amp; Rechte</h3></header>
    <div class="tscroll"><table class="tbl"><tr><th>Funktion</th><th>Mitarbeiter</th><th>Manager</th></tr>
    ${[["QR scannen, Stempel vergeben","✓","✓"],["Belohnung einlösen","✓","✓"],["Online-Bestellungen bearbeiten","✓","✓"],["Bestellhistorie, Rechnungen, Umsatz","–","✓"],["Kunden, Verlauf, Berichte","–","✓"],["Aktionen &amp; E-Mails","–","✓"],["Speisekarte und Preise","–","✓"],["Restaurant-Einstellungen","–","✓"],["Mitarbeiter verwalten","–","✓"]].map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</table></div>
    <p class="small" style="margin-top:10px">Die Rolle „Manager“ ist im System festgelegt und kann nicht über das Dashboard vergeben oder entzogen werden.</p>
   </section>
  </div>
 </div></div>`;
 $("tAdd").onclick=()=>busy($("tAdd"),async()=>{
  const email=$("tEmail").value.trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){toast("Bitte eine gültige E-Mail-Adresse eingeben.","err");return;}
  if(await manageStaff(email,true))$("tEmail").value="";
 });
 $("tList").onclick=e=>{const b=e.target.closest("[data-staff]");if(!b)return;
  busy(b,async()=>{const on=b.dataset.on==="1";
   if(!on&&!await ask("Mitarbeiter deaktivieren?",`${b.dataset.staff} kann danach keine Stempel mehr vergeben.`,"Deaktivieren",true))return;
   await manageStaff(b.dataset.staff,on);});};
 renderTeam();
};
async function manageStaff(email,active){
 try{
  await rpc("admin_manage_staff",{p_email:email,p_active:active});
  toast(active?"Mitarbeiter aktiviert.":"Mitarbeiter deaktiviert.");
  logEv("info","Team",`${email} ${active?"aktiviert":"deaktiviert"}`);
  await loadDash();renderTeam();return true;
 }catch(e){toast(errText(e),"err");return false;}
}
function renderTeam(){
 const b=$("tList");if(!b)return;
 const list=S.dash?.staff||[];const a=S.act;const since=Date.now()-30*DAY;
 $("tCount").textContent=`${list.filter(s=>s.active).length} aktiv · ${list.length} gesamt`;
 b.innerHTML=list.length?list.map(s=>{
  const isMgr=s.is_manager||s.role==="manager"||String(s.user_id)===String(S.user?.id)&&S.mgr;
  const n=a?.hasStaff?a.all.filter(e=>String(e.staff)===String(s.user_id)&&e.t>=since&&e.src!=="reward_ready").length:null;
  return `<div class="li"><span class="av">${esc(initials(s.full_name||s.email))}</span><div class="tx"><b>${esc(s.full_name||s.email||s.user_id)}</b><span>${esc(s.email||"")}${n!=null?` · ${n} Vorgänge in 30 Tagen`:""}</span></div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end">${isMgr?`<span class="badge">Manager</span>`:`<span class="badge ${s.active?"ok":"mute"}">${s.active?"Aktiv":"Inaktiv"}</span>${s.email?`<button class="${s.active?"danger":"green"} sm" data-staff="${esc(s.email)}" data-on="${s.active?"0":"1"}">${s.active?"Deaktivieren":"Aktivieren"}</button>`:""}`}</div></div>`;}).join(""):emptyBox("Noch keine Mitarbeiter freigeschaltet.","i-team");
}

/* ================= System ================= */
V.settings=(el,soft)=>{
 if(soft&&el.dataset.v==="settings"&&$("sysStatus")){renderSysData();return;}
 el.dataset.v="settings";
 const u=S.user||{};
 el.innerHTML=`<div class="view">
 ${head("Einstellungen","System","Betriebsdaten, Admin-Profil, Verbindungen und Systemprotokoll.")}
 <div class="grid g2">
  <section class="card"><header><h3>${ico("i-home")}Betrieb</h3></header>
   <div class="kv" style="margin-top:0"><span>Name</span><b>${esc(BUSINESS.name)}</b><span>Adresse</span><b>${esc(BUSINESS.street)}, ${esc(BUSINESS.city)}</b><span>Telefon</span><b><a href="tel:${BUSINESS.tel}">${esc(BUSINESS.phone)}</a></b><span>Treuekarte</span><b><a href="${SITE_URL}" target="_blank" rel="noopener">${esc(BUSINESS.web)}</a></b></div>
   <p class="small">Diese Angaben erscheinen in der Kunden-App und in den E-Mail-Vorlagen. Es gibt dafür keine Datenbank-Tabelle; Änderungen erfolgen in index.html und email-templates/.</p>
  </section>
  <section class="card"><header><h3>${ico("i-users")}Mein Profil</h3><span class="badge">${S.mgr?"Manager":"Mitarbeiter"}</span></header>
   <div class="kv" style="margin-top:0"><span>E-Mail</span><b>${esc(u.email||"")}</b><span>Name</span><b>${esc(u.user_metadata?.full_name||"–")}</b><span>Letzte Anmeldung</span><b>${fmtDT(u.last_sign_in_at)}</b><span>Konto seit</span><b>${fmtD(u.created_at)}</b></div>
   <label class="f" for="np1">Neues Passwort</label><input id="np1" type="password" autocomplete="new-password" minlength="8">
   <label class="f" for="np2">Passwort wiederholen</label><input id="np2" type="password" autocomplete="new-password">
   <div class="actions"><button id="npSave" class="sm">Passwort ändern</button><button id="soAll" class="ghost sm">Auf allen Geräten abmelden</button></div>
  </section>
 </div>
 <section class="card" style="margin-top:14px"><header><h3>${ico("i-db")}Integrationen &amp; Verbindungen</h3><button id="sysCheck" class="ghost sm">${ico("i-refresh")}Erneut prüfen</button></header><div id="sysStatus"></div></section>
 <div class="grid g2" style="margin-top:14px">
  <section class="card"><header><h3>${ico("i-alert")}Systemprotokoll &amp; Fehler</h3><button id="logClear" class="ghost sm">Leeren</button></header><div id="sysLog"></div>
   <p class="small" style="margin-top:8px">Fehler und Aktionen dieser Browsersitzung. Ein serverseitiges Audit-Log gibt es im bestehenden System nicht; Datenbank- und Auth-Protokolle stehen im Supabase-Dashboard unter „Logs“.</p></section>
  <section class="card"><header><h3>${ico("i-check")}Datenschutz &amp; Sicherheit</h3></header>
   <div class="list">
    ${[["Rechteprüfung serverseitig","Jede Managerfunktion prüft die Rolle in Supabase; das Dashboard blendet nur aus."],["Kein Service-Role-Key im Browser","Es wird ausschließlich der öffentliche Publishable Key mit der Sitzung des Nutzers verwendet."],["Row Level Security unverändert","Keine Policy wurde gelockert; anonyme Zugriffe bleiben gesperrt."],["Profilfotos privat","Nur kurzlebige signierte Links (1 Stunde)."],["Werbung nur mit Einwilligung","Empfänger von Kampagnen ermittelt der Server anhand der Einwilligung."]].map(r=>`<div class="li"><span class="ic ok">${ico("i-check")}</span><div class="tx"><b>${r[0]}</b><span>${r[1]}</span></div></div>`).join("")}
   </div></section>
 </div></div>`;
 $("npSave").onclick=()=>busy($("npSave"),async()=>{
  const p1=$("np1").value,p2=$("np2").value;
  if(p1.length<8){toast("Das Passwort muss mindestens 8 Zeichen haben.","err");return;}
  if(p1!==p2){toast("Die Passwörter stimmen nicht überein.","err");return;}
  const {error}=await db.auth.updateUser({password:p1});
  if(error){toast(errText(error),"err");return;}
  $("np1").value="";$("np2").value="";toast("Passwort geändert.");logEv("info","Profil","Passwort geändert");
 });
 $("soAll").onclick=()=>busy($("soAll"),async()=>{
  if(!await ask("Überall abmelden?","Sie werden auf allen Geräten abgemeldet – auch in der Treuekarten-App.","Abmelden",true))return;
  try{await db.auth.signOut({scope:"global"});}catch{}
  signOut();
 });
 $("sysCheck").onclick=()=>busy($("sysCheck"),async()=>{await runChecks(true);});
 $("logClear").onclick=()=>{S.log=[];try{sessionStorage.removeItem(LOG_KEY);}catch{}renderSysData();};
 runChecks(false);
};
S.checks=null;
async function runChecks(force){
 if(S.checks&&!force){renderSysData();return;}
 S.checks={running:true};renderSysData();
 const c={};
 const t0=performance.now();
 try{await db.rpc("get_my_loyalty_dashboard");c.db={ok:true,txt:`erreichbar · ${Math.round(performance.now()-t0)} ms`};}catch(e){c.db={ok:false,txt:errText(e)};}
 const {data:{session}}=await db.auth.getSession();
 c.auth={ok:!!session,txt:session?`Sitzung gültig bis ${new Date(session.expires_at*1000).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})} (wird automatisch verlängert)`:"keine Sitzung"};
 if(S.mgr){
  const img=S.promos.find(p=>p.image_path);
  if(img){try{const r=await fetch(promoUrl(img.image_path),{method:"HEAD",cache:"no-store"});c.promo={ok:r.ok,txt:r.ok?"öffentlich lesbar, Upload nur für Manager":"Bild nicht abrufbar ("+r.status+")"};}catch(e){c.promo={ok:false,txt:errText(e)};}}
  else c.promo={ok:null,txt:"noch kein Angebotsbild zum Prüfen vorhanden"};
  const av=S.customers.find(x=>x.avatar_path);
  c.avatar=av?{ok:!!S.avatar[av.avatar_path],txt:S.avatar[av.avatar_path]?"privat, signierte Links funktionieren":"signierter Link konnte nicht erstellt werden"}:{ok:null,txt:"noch kein Profilfoto vorhanden"};
  if(force){S.email.loaded=false;await loadEmail();}
 }
 S.checks=c;renderSysData();
}
function renderSysData(){
 const b=$("sysStatus");if(!b)return;
 const c=S.checks||{};
 const row=(ok,t,txt)=>`<div class="sys"><span class="badge ${ok===true?"ok":ok===false?"bad":"warn"}">${ok===true?"OK":ok===false?"Fehler":c.running?"Prüfe …":"Hinweis"}</span><div class="tx"><b>${t}</b><span>${txt}</span></div></div>`;
 const es=S.email.status;
 b.innerHTML=[
  row(c.db?.ok??null,"Supabase-Datenbank",esc(c.db?.txt||"wird geprüft …")),
  row(c.auth?.ok??null,"Supabase Auth (Anmeldung)",esc(c.auth?.txt||"wird geprüft …")),
  ...(S.mgr?[
   row(S.custErr?false:true,"CRM-Funktionen (migration-crm.sql)",S.custErr?esc(errText(S.custErr)):`aktiv · ${fmtN(S.customers.length)} Karten, ${fmtN(S.promos.length)} Angebote`),
   row(S.act?true:S.actMissing?null:false,"Verwaltungs-Erweiterung (migration-admin.sql)",S.act?"aktiv · Aktivitätsprotokoll und Berichte verfügbar":S.actMissing?"noch nicht ausgeführt – Datei einmalig im Supabase SQL Editor ausführen":esc(errText(S.actErr))),
   row(c.promo?.ok??null,"Storage: promotion-images",esc(c.promo?.txt||"wird geprüft …")),
   row(c.avatar?.ok??null,"Storage: customer-avatars",esc(c.avatar?.txt||"wird geprüft …")),
   row(!S.email.loaded?null:S.email.err?false:true,"Netlify Function (E-Mail-Schnittstelle)",!S.email.loaded?"wird geprüft …":S.email.err?esc(S.email.err.message):"erreichbar · Managerrolle wird serverseitig geprüft"),
   row(!S.email.loaded?null:es?.configured?(es.ok?true:false):null,"Resend (E-Mail-Versand)",!S.email.loaded?"wird geprüft …":es?.configured?(es.ok?`verbunden · Domains: ${esc((es.domains||[]).map(d=>`${d.name} (${d.status})`).join(", ")||"–")}`:esc(es.message||"Fehler")):"RESEND_API_KEY nicht gesetzt – Konto-E-Mails laufen weiter über Supabase SMTP")
  ]:[]),
  row(window.Html5Qrcode?true:false,"QR-Scanner (html5-qrcode)",window.Html5Qrcode?"geladen":"nicht geladen – Internetverbindung prüfen"),
  row(S.online,"Netzwerk",S.online?"online":"offline")
 ].join("");
 const l=$("sysLog");
 if(l)l.innerHTML=S.log.length?`<div class="list">${S.log.slice(0,40).map(x=>`<div class="li"><span class="ic ${x.level==="error"?"bad":x.level==="warn"?"warn":"ok"}">${ico(x.level==="error"?"i-alert":x.level==="warn"?"i-info":"i-check")}</span><div class="tx"><b>${esc(x.scope)}</b><span>${esc(x.msg)}</span></div><time>${esc(new Date(x.at).toLocaleTimeString("de-DE"))}</time></div>`).join("")}</div>`:emptyBox("Keine Einträge in dieser Sitzung.","i-check");
}

/* ================= Restaurant-Einstellungen =================
   Zeiten, Liefergebiete und Schließungen. Prüfregeln und Startwerte: restaurant.js.
   Gespeichert wird über netlify/functions/restaurant-settings.mts (Managerrolle wird dort geprüft).
   Jede Karte speichert nur ihren eigenen Bereich. */
const PR=window.PiRestaurant;
const WEEK=[1,2,3,4,5,6,0];
const cents=c=>(c/100).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2});
function toCents(v){const s=String(v).replace(/[\s€]/g,"");return /^\d{1,4}([.,]\d{1,2})?$/.test(s)?Math.round(Number(s.replace(",","."))*100):NaN;}
const readRange=(b,k)=>[1,2].map(n=>Number(b.querySelector(`[data-t="${k}${n}"]`).value));
// Auswahl in Viertelstunden, immer im 24-Stunden-Format (Zeitfelder des Browsers zeigen je nach Sprache AM/PM)
const timeSel=(k,v,label)=>{const l=Array.from({length:97},(_,i)=>i*15);if(!l.includes(v))l.push(v);
 return `<select data-t="${k}" aria-label="${esc(label)}">${l.sort((a,b)=>a-b).map(m=>`<option value="${m}"${m===v?" selected":""}>${PR.time(m)}</option>`).join("")}</select>`;};
const timePair=(k,r,label)=>`<span class="tp" data-tp="${k}">${timeSel(k+1,r[0],label+" von")}<i>–</i>${timeSel(k+2,r[1],label+" bis")}</span>`;
async function restApi(patch){
 const o={cache:"no-store"};
 if(patch){
  const {data:{session}}=await db.auth.getSession();
  if(!session)throw new Error("Sitzung abgelaufen. Bitte neu anmelden.");
  Object.assign(o,{method:"PUT",headers:{authorization:"Bearer "+session.access_token,"content-type":"application/json"},body:JSON.stringify(patch)});
 }
 const res=await fetch("/api/restaurant-settings",o);
 let d=null;try{d=await res.json();}catch{}
 if(!res.ok||!d||d.settings===undefined)throw new Error(d?.message||`Die Einstellungen sind nicht erreichbar (${res.status}).`);
 if(!PR.configure(d.settings))throw new Error("Die gespeicherten Einstellungen sind nicht lesbar.");
 S.restAt=d.updated_at;
 return d;
}
function renderRestLive(){
 const b=$("rLive");if(!b)return;
 const o=PR.status("open"),d=PR.status("delivery"),c=PR.closureNotice();
 const t=(s,on,off)=>s.on?on+(s.until?` bis ${s.until} Uhr`:""):off+(s.day?`, wieder ${s.day} ab ${s.from} Uhr`:"");
 b.innerHTML=`<span class="badge ${o.on?"ok":"bad"}">${esc(t(o,"Geöffnet","Geschlossen"))}</span><span class="badge ${d.on?"ok":"mute"}">${esc(t(d,"Lieferung","Keine Lieferung"))}</span>${c?`<p class="small">${esc(c.text)}</p>`:""}<p class="small">So sehen es die Kunden gerade.${S.restAt?` Zuletzt gespeichert: ${esc(fmtDT(S.restAt))}.`:""}</p>`;
}
const zoneRow=z=>`<div class="zrow"><input data-z="name" maxlength="40" value="${esc(z.name)}" aria-label="Ort" placeholder="Ort"><input data-z="plz" inputmode="numeric" maxlength="5" value="${esc(z.plz)}" aria-label="Postleitzahl" placeholder="PLZ"><input data-z="fee" inputmode="decimal" maxlength="6" value="${z.fee==null?"":cents(z.fee)}" aria-label="Liefergebühr in Euro" placeholder="0,00"><button type="button" class="icon" data-zdel aria-label="${esc(z.name||"Gebiet")} entfernen">${ico("i-x")}</button></div>`;

V.restaurant=async(el,soft)=>{
 if(soft&&el.dataset.v==="restaurant"&&$("rLive")){renderRestLive();return;}
 el.dataset.v="restaurant";
 const top=head("Betrieb","Restaurant-Einstellungen","Änderungen erscheinen nach dem Speichern automatisch auf der Startseite und im Lieferbereich.");
 el.innerHTML=`<div class="view">${top}<div class="sk" style="height:220px"></div></div>`;
 const here=()=>S.view==="restaurant"&&el.dataset.v==="restaurant";
 try{await restApi();}
 catch(e){
  if(!here())return;
  el.innerHTML=`<div class="view">${top}<div class="note bad">${esc(errText(e))}</div><div class="actions"><button id="rRetry" class="ghost">${ico("i-refresh")}Erneut laden</button></div></div>`;
  $("rRetry").onclick=()=>V.restaurant(el);
  return;
 }
 if(!here())return;
 const D=PR.DATA,day=PR.dateKey();
 const ov=D.override&&(!D.override.day||D.override.day===day)?D.override:null;
 const cl=D.closure&&(!D.closure.to||D.closure.to>=day)?D.closure:null;
 const save=(id,hint="")=>`<div class="actions rsave"><button id="${id}">Speichern</button><span class="small rdirty hidden">Noch nicht gespeichert</span>${hint}</div>`;
 el.innerHTML=`<div class="view">${top}
 <div class="grid g2 rest">
  <section class="card" id="rStatus"><header><h3>${ico("i-home")}Geöffnet oder geschlossen</h3></header>
   <div id="rLive" class="rlive"></div>
   <div class="mini">Von Hand umschalten</div>
   <div class="seg" id="rMode" role="group" aria-label="Status">${[["auto","Nach Plan"],["open","Geöffnet"],["closed","Geschlossen"]].map(([v,t])=>`<button type="button" data-m="${v}" class="${(ov?.mode||"auto")===v?"on":""}" aria-pressed="${(ov?.mode||"auto")===v}">${t}</button>`).join("")}</div>
   <div id="rForBox" class="${ov?"":"hidden"}"><label class="f" for="rFor">Gilt</label><select id="rFor"><option value="day">nur heute</option><option value="keep"${ov&&!ov.day?" selected":""}>bis ich es wieder ändere</option></select><p class="small" id="rForTxt"></p></div>
   <div class="mini">Vorübergehende Schließung</div>
   <label class="check"><input type="checkbox" id="rClOn"${cl?" checked":""}><span>Schließung eintragen, zum Beispiel Betriebsferien</span></label>
   <div id="rClBox" class="${cl?"":"hidden"}">
    <div class="row two"><div><label class="f" for="rClFrom">Erster Tag</label><input type="date" id="rClFrom" value="${esc(cl?.from||day)}"></div><div><label class="f" for="rClTo">Letzter Tag</label><input type="date" id="rClTo" value="${esc(cl?.to||"")}"></div></div>
    <p class="small">Ohne letzten Tag bleibt bis auf Weiteres geschlossen.</p>
    <label class="f" for="rClNote">Hinweis für Kunden (freiwillig)</label><input id="rClNote" maxlength="140" value="${esc(cl?.note||"")}" placeholder="z. B. Wir machen Betriebsferien.">
   </div>${save("rSaveStatus")}
  </section>

  <section class="card" id="rFees"><header><h3>${ico("i-euro")}Liefergebiete und Mindestbestellwert</h3></header>
   <label class="f" for="rMin" style="margin-top:0">Mindestbestellwert in €</label><input id="rMin" inputmode="decimal" maxlength="7" value="${cents(D.minOrder)}">
   <div class="zrow zhead"><span>Ort</span><span>PLZ</span><span>Gebühr €</span><span></span></div>
   <div id="rZones">${D.zones.map(zoneRow).join("")}</div>
   <button type="button" id="rZoneAdd" class="ghost sm">Gebiet hinzufügen</button>${save("rSaveFees")}
  </section>

  <section class="card" id="rHours"><header><h3>${ico("i-clock")}Öffnungs- und Lieferzeiten</h3></header>
   ${WEEK.map(i=>{const o=D.open[i],d=D.delivery[i],n=PR.DAYS[i];return `<div class="drow" data-day="${i}"><b>${n}</b>
    <label class="check"><input type="checkbox" data-c="rest"${o?"":" checked"}><span>Ruhetag</span></label>
    <div class="dl" data-line="o"><span>Geöffnet</span>${timePair("o",o||[960,1320],n+" geöffnet")}</div>
    <div class="dl" data-line="d"><label class="check"><input type="checkbox" data-c="del"${d||!o?" checked":""}><span>Lieferung</span></label>${timePair("d",d||(o||[1020,1320]),n+" Lieferung")}</div></div>`;}).join("")}
   ${save("rSaveHours")}
  </section>

  <section class="card" id="rHol"><header><h3>${ico("i-star")}Feiertage</h3></header>
   <div class="drow" id="rHolAll"><b>Alle Feiertage</b>
    <label class="check"><input type="checkbox" data-c="rest"${D.holidayOpen?"":" checked"}><span>Geschlossen</span></label>
    <div class="dl" data-line="o"><span>Geöffnet</span>${timePair("o",D.holidayOpen||[720,1320],"Feiertage geöffnet")}</div>
    <div class="dl" data-line="d"><select data-c="hdel" aria-label="Lieferung an Feiertagen">${[["weekday","Lieferung wie am Wochentag"],["own","Lieferung zu eigenen Zeiten"],["none","Keine Lieferung"]].map(([v,t])=>`<option value="${v}"${(D.holidayDelivery==="weekday"?"weekday":D.holidayDelivery?"own":"none")===v?" selected":""}>${t}</option>`).join("")}</select>${timePair("d",Array.isArray(D.holidayDelivery)?D.holidayDelivery:(D.holidayOpen||[720,1320]),"Feiertage Lieferung")}</div></div>
   <details class="hdays"${Object.keys(D.holidays).length?" open":""}><summary>Einzelne Feiertage anders einstellen</summary>
   ${PR.HOLIDAYS.map(n=>{const has=n in D.holidays,r=D.holidays[n],eve=n==="Heiligabend"||n==="Silvester";return `<div class="hrow" data-hol="${esc(n)}"><b>${esc(n)}</b><select aria-label="${esc(n)}"><option value="std">${eve?"Wie Wochentag":"Wie alle Feiertage"}</option><option value="own"${has&&r?" selected":""}>Eigene Zeiten</option><option value="closed"${has&&!r?" selected":""}>Geschlossen</option></select>${timePair("o",r||[720,1320],n)}</div>`;}).join("")}</details>
   ${save("rSaveHol")}
  </section>
 </div></div>`;

 // Nur zeigen, was gerade gilt
 let mode=ov?.mode||"auto";
 const vis=(e,on)=>e.classList.toggle("hidden",!on);
 const refresh=()=>{
  vis($("rForBox"),mode!=="auto");vis($("rClBox"),$("rClOn").checked);
  $("rForTxt").textContent=mode==="open"?"Lieferung läuft weiter nach den eingetragenen Lieferzeiten.":"Auch die Lieferung ist dann geschlossen.";
  document.querySelectorAll("#rMode button").forEach(b=>{const on=b.dataset.m===mode;b.classList.toggle("on",on);b.setAttribute("aria-pressed",String(on));});
  document.querySelectorAll("#rHours .drow").forEach(b=>{const rest=b.querySelector("[data-c=rest]").checked;b.querySelectorAll(".dl").forEach(l=>vis(l,!rest));vis(b.querySelector("[data-tp=d]"),b.querySelector("[data-c=del]").checked);});
  const h=$("rHolAll"),rest=h.querySelector("[data-c=rest]").checked;
  h.querySelectorAll(".dl").forEach(l=>vis(l,!rest));vis(h.querySelector("[data-tp=d]"),h.querySelector("[data-c=hdel]").value==="own");
  document.querySelectorAll("#rHol .hrow").forEach(b=>vis(b.querySelector(".tp"),b.querySelector("select").value==="own"));
 };
 const dirty=(e,on=true)=>{const c=e.closest(".card");if(c)c.querySelector(".rdirty").classList.toggle("hidden",!on);};
 const root=el.querySelector(".rest");
 root.addEventListener("input",e=>{dirty(e.target);refresh();});
 root.addEventListener("change",refresh);
 $("rMode").onclick=e=>{const b=e.target.closest("[data-m]");if(!b)return;mode=b.dataset.m;dirty(b);refresh();};
 $("rZoneAdd").onclick=()=>{$("rZones").insertAdjacentHTML("beforeend",zoneRow({name:"",plz:"",fee:null}));dirty($("rZones"));$("rZones").lastElementChild.querySelector("input").focus();};
 $("rZones").onclick=e=>{const b=e.target.closest("[data-zdel]");if(!b)return;b.closest(".zrow").remove();dirty($("rZones"));};
 refresh();renderRestLive();

 const bind=(id,what,read)=>{$(id).onclick=()=>busy($(id),async()=>{
  try{
   const patch=read();
   PR.check({...PR.DATA,...patch}); // gleiche Prüfung wie auf dem Server, sofortige Rückmeldung
   await restApi(patch);
   logEv("info","Restaurant",what+" gespeichert");toast(what+" gespeichert. Kunden sehen die Änderung automatisch.");
   if($(id))dirty($(id),false);
   renderRestLive();
  }catch(e){toast(errText(e),"err");if(e?.code!=="INVALID_SETTINGS")logEv("error","Restaurant",errText(e));}
 });};
 bind("rSaveStatus","Status",()=>({
  override:mode==="auto"?null:{mode,day:$("rFor").value==="day"?PR.dateKey():null},
  closure:$("rClOn").checked?{from:$("rClFrom").value,to:$("rClTo").value||null,note:$("rClNote").value}:null
 }));
 bind("rSaveHours","Öffnungs- und Lieferzeiten",()=>{
  const open=Array(7).fill(null),delivery=Array(7).fill(null);
  document.querySelectorAll("#rHours .drow").forEach(b=>{
   if(b.querySelector("[data-c=rest]").checked)return;
   open[b.dataset.day]=readRange(b,"o");
   if(b.querySelector("[data-c=del]").checked)delivery[b.dataset.day]=readRange(b,"d");
  });
  return {open,delivery};
 });
 bind("rSaveHol","Feiertage",()=>{
  const h=$("rHolAll"),rest=h.querySelector("[data-c=rest]").checked,m=h.querySelector("[data-c=hdel]").value,holidays={};
  document.querySelectorAll("#rHol .hrow").forEach(b=>{const v=b.querySelector("select").value;if(v!=="std")holidays[b.dataset.hol]=v==="own"?readRange(b,"o"):null;});
  return {holidayOpen:rest?null:readRange(h,"o"),holidayDelivery:rest||m==="weekday"?"weekday":m==="own"?readRange(h,"d"):null,holidays};
 });
 bind("rSaveFees","Liefergebiete und Mindestbestellwert",()=>({
  minOrder:toCents($("rMin").value),
  zones:[...document.querySelectorAll("#rZones .zrow")].map(b=>{const g=k=>b.querySelector(`[data-z=${k}]`).value;return {name:g("name"),plz:g("plz"),fee:toCents(g("fee"))};})
 }));
};
