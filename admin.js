/* Pizzeria Italia – Management-Dashboard: Kern (Auth, Daten, Navigation, Hilfen)
   Alle Daten kommen aus den BESTEHENDEN Supabase-Funktionen mit serverseitiger
   Rechteprüfung. Es werden keine Daten simuliert. */
"use strict";

const SUPABASE_URL="https://mebwfbcreoaavwfeqhmg.supabase.co";
const SUPABASE_KEY="sb_publishable_dtahj85y1-jDsgAtLTOW9Q_2kAZcpeO"; // öffentlicher Publishable Key (wie index.html)
const PROMO_BUCKET="promotion-images";
const AVATAR_BUCKET="customer-avatars";
const STAMPS_REQUIRED=6;
const MIN_AMOUNT=30;
const SITE_URL="https://pizzeria-italia-treue.de/";
const BUSINESS={name:"Pizzeria Italia",street:"Hauptstraße 461",city:"26689 Augustfehn",phone:"04489 / 404 64 50",tel:"+4944894046450",web:"pizzeria-italia-treue.de"};

if(!window.supabase?.createClient){
 document.body.innerHTML='<div style="max-width:520px;margin:60px auto;padding:24px;font:16px system-ui;color:#f2ead8">Die Supabase-Bibliothek konnte nicht geladen werden. Bitte Internetverbindung prüfen und neu laden.</div>';
 throw new Error("Supabase-Bibliothek fehlt");
}
// Eigene, dauerhafte Sitzung für das Dashboard (getrennt von der Kunden-Treuekarte):
// An-/Abmelden auf der Treuekarte (z. B. mit einem Testkunden) beendet die
// Verwaltungs-Sitzung nicht mehr. Gespeichert wird nur das von Supabase ausgegebene,
// kurzlebige Zugriffstoken samt rotierendem Refresh-Token – nie das Passwort.
const AUTH_KEY="pi-admin-auth";
const EMAIL_KEY="pi-admin-email";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:AUTH_KEY}});

/* ---------------- Zustand ---------------- */
const S={
 user:null,dash:null,mgr:false,staff:false,
 customers:[],cmap:new Map(),custErr:null,
 promos:[],promoErr:null,
 act:null,actErr:null,actMissing:false,
 nstats:[],nstatsMissing:false,
 email:{status:null,log:null,err:null,logErr:null,loaded:false},
 avatar:{},log:[],latency:null,loadedAt:null,online:true,
 view:null,scanLog:[],
 report:{days:30,from:null,to:null,act:null,loading:false},
 notifPrev:null
};

/* ---------------- Hilfen ---------------- */
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ico=(n,c="i")=>`<svg class="${c}"><use href="#${n}"/></svg>`;
const DAY=864e5;
const pd=v=>{if(!v)return null;const d=new Date(String(v).length===10?v+"T12:00:00":v);return isNaN(d)?null:d;};
const fmtD=v=>{const d=pd(v);return d?d.toLocaleDateString("de-DE"):"–";};
const fmtDT=v=>{const d=pd(v);return d?d.toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"–";};
const fmtN=v=>Number(v||0).toLocaleString("de-DE",{maximumFractionDigits:1});
const eur=v=>v==null||v===""||isNaN(Number(v))?"–":Number(v).toLocaleString("de-DE",{style:"currency",currency:"EUR"});
const daysSince=v=>{const d=pd(v);return d?Math.floor((Date.now()-d)/DAY):null;};
const initials=n=>(String(n||"?").trim().split(/[\s@.]+/).filter(Boolean).map(w=>w[0]).join("").slice(0,2)||"?").toUpperCase();
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;};
const ago=v=>{const d=pd(v);if(!d)return "–";const s=(Date.now()-d)/1000;if(s<60)return "gerade eben";if(s<3600)return `vor ${Math.floor(s/60)} Min.`;if(s<86400)return `vor ${Math.floor(s/3600)} Std.`;if(s<7*86400)return `vor ${Math.floor(s/86400)} T.`;return fmtD(d);};
const cname=id=>{const c=S.cmap.get(String(id));return c?(c.name||c.email||"Kunde"):"Kunde";};
const sname=id=>{const s=(S.dash?.staff||[]).find(x=>String(x.user_id)===String(id));return s?(s.full_name||s.email):(String(id)===String(S.user?.id)?(S.user.email):null);};
const plural=(n,a,b)=>`${fmtN(n)} ${n===1?a:b}`;

function errText(e){
 const s=e?.message||String(e);
 const m={
  "Invalid login credentials":"E-Mail-Adresse oder Passwort ist falsch.",
  "Email not confirmed":"Bitte zuerst die E-Mail-Adresse bestätigen.",
  "STAFF_ACCESS_REQUIRED":"Keine Mitarbeiterberechtigung.",
  "MANAGER_ACCESS_REQUIRED":"Nur der Manager darf diese Aktion ausführen.",
  "USER_NOT_REGISTERED":"Dieses Konto muss sich zuerst auf der Treuekarte registrieren.",
  "INVOICE_ALREADY_USED":"Diese Rechnungsnummer wurde bereits verwendet.",
  "INVOICE_MUST_EXCEED_MINIMUM":"Der Betrag muss über 30,00 € liegen.",
  "NOT_ENOUGH_STAMPS":"Die Karte hat noch keine 6 Stempel.",
  "CARD_NOT_FOUND":"Kundenkarte nicht gefunden.",
  "INVOICE_NUMBER_REQUIRED":"Rechnungsnummer ist erforderlich.",
  "CANNOT_CHANGE_MANAGER":"Das Manager-Konto kann nicht geändert werden.",
  "REWARD_MUST_BE_REDEEMED_FIRST":"Die Karte ist voll (6 von 6). Bitte zuerst die Belohnung übergeben.",
  "IN_PERSON_ONLY":"Nur Einkäufe vor Ort sind gültig.",
  "LOGIN_REQUIRED":"Sitzung abgelaufen. Bitte neu anmelden.",
  "AUTH_REQUIRED":"Sitzung abgelaufen. Bitte neu anmelden.",
  "SHOP_NOT_FOUND":"Shop nicht gefunden – bitte Supabase prüfen.",
  "TITLE_REQUIRED":"Bitte einen Titel eingeben.",
  "PROMOTION_NOT_FOUND":"Angebot nicht gefunden.",
  "same_password":"Das neue Passwort muss sich vom alten unterscheiden.",
  "weak_password":"Das Passwort ist zu schwach.",
  "Payload too large":"Datei ist zu groß.",
  "mime type":"Dateityp nicht erlaubt.",
  "JWT expired":"Sitzung abgelaufen. Bitte neu anmelden."
 };
 if(/Failed to fetch|NetworkError|Load failed/i.test(s))return "Keine Verbindung zum Server. Bitte Internetverbindung prüfen.";
 if(e?.code==="same_password")return m.same_password;
 const k=Object.keys(m).find(x=>s.includes(x));
 return k?m[k]:s;
}
const missingFn=e=>!!e&&(e.code==="PGRST202"||e.code==="42883"||/Could not find the function/i.test(e.message||""));

/* Systemprotokoll dieser Sitzung (Fehler und Aktionen) */
const LOG_KEY="pi-admin-log";
try{S.log=JSON.parse(sessionStorage.getItem(LOG_KEY)||"[]");}catch{S.log=[];}
function logEv(level,scope,msg){
 S.log.unshift({at:new Date().toISOString(),level,scope,msg:String(msg).slice(0,300)});
 S.log=S.log.slice(0,80);
 try{sessionStorage.setItem(LOG_KEY,JSON.stringify(S.log));}catch{}
}
window.addEventListener("error",e=>logEv("error","Browser",e.message||"Skriptfehler"));
window.addEventListener("unhandledrejection",e=>logEv("error","Browser",e.reason?.message||String(e.reason)));
window.addEventListener("online",()=>{S.online=true;setLive();});
window.addEventListener("offline",()=>{S.online=false;setLive();});

async function rpc(name,args){
 const t=performance.now();
 const {data,error}=await db.rpc(name,args||{});
 S.latency=Math.round(performance.now()-t);
 if(error){error.fn=name;if(!missingFn(error))logEv("error",name,errText(error));throw error;}
 return data;
}

/* Toasts & Bestätigung */
function toast(text,type="ok"){
 const el=document.createElement("div");
 el.className="toast "+type;
 el.innerHTML=ico(type==="err"?"i-alert":type==="info"?"i-info":"i-check")+`<div>${esc(text)}</div>`;
 $("toasts").appendChild(el);
 setTimeout(()=>{el.style.transition="opacity .3s";el.style.opacity="0";setTimeout(()=>el.remove(),320);},type==="err"?6500:3800);
}
function ask(title,text,ok="Bestätigen",danger=false){
 return new Promise(res=>{
  const d=$("dlg");
  $("dlgT").textContent=title;$("dlgP").textContent=text;
  $("dlgYes").textContent=ok;$("dlgYes").className=danger?"danger":"";
  const done=v=>{d.close();res(v);};
  $("dlgYes").onclick=()=>done(true);$("dlgNo").onclick=()=>done(false);
  d.oncancel=e=>{e.preventDefault();done(false);};
  if(d.showModal)d.showModal();else res(confirm(title+"\n\n"+text));
 });
}
async function busy(btn,fn){
 if(!btn||btn.disabled)return;
 btn.disabled=true;
 try{await fn();}finally{btn.disabled=false;}
}

/* CSV-Export (Excel-kompatibel: Semikolon, BOM, Schutz vor Formel-Injektion) */
function downloadCSV(name,rows){
 const cell=v=>{let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[;"\n\r]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
 const csv="﻿"+rows.map(r=>r.map(cell).join(";")).join("\r\n");
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 a.download=`${name}-${today()}.csv`;
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 logEv("info","Export",`${name}.csv (${rows.length-1} Zeilen)`);
}

/* Avatare: kurzlebige signierte Links (bestehende Storage-Policy erlaubt Managern das Lesen) */
async function signAvatars(paths){
 const need=[...new Set(paths.filter(p=>p&&!S.avatar[p]))];
 for(let i=0;i<need.length;i+=100){
  try{
   const {data}=await db.storage.from(AVATAR_BUCKET).createSignedUrls(need.slice(i,i+100),3600);
   (data||[]).forEach(x=>{if(x.signedUrl&&x.path)S.avatar[x.path]=x.signedUrl;});
  }catch(e){logEv("warn","Storage","Profilfotos: "+errText(e));}
 }
}
function avatarHTML(c,cls="av"){
 const url=c?.avatar_path&&S.avatar[c.avatar_path];
 return url?`<span class="${cls}" style="background-image:url('${esc(url)}')"></span>`:`<span class="${cls}">${esc(initials(c?.name||c?.email))}</span>`;
}
const promoUrl=p=>p?db.storage.from(PROMO_BUCKET).getPublicUrl(p).data.publicUrl:"";

/* Bild prüfen, verkleinern und als JPEG liefern (wie in der Kunden-App) */
const IMG_TYPES=["image/jpeg","image/png","image/webp"];
async function shrink(file,max){
 if(!file||!IMG_TYPES.includes(file.type))throw new Error("Nur JPG, PNG oder WebP erlaubt.");
 if(file.size>8*1024*1024)throw new Error("Das Bild ist größer als 8 MB.");
 const bmp=await createImageBitmap(file);
 const sc=Math.min(1,max/Math.max(bmp.width,bmp.height));
 const c=document.createElement("canvas");
 c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);
 const x=c.getContext("2d");x.imageSmoothingEnabled=true;x.imageSmoothingQuality="high";
 x.drawImage(bmp,0,0,c.width,c.height);
 // Höchste Qualität, die in die bestehende 2-MB-Grenze passt
 let blob;
 for(const q of [.92,.85,.75]){blob=await new Promise(r=>c.toBlob(r,"image/jpeg",q));if(blob&&blob.size<=2*1024*1024)break;}
 if(!blob||blob.size>2*1024*1024)throw new Error("Bild konnte nicht ausreichend verkleinert werden.");
 return blob;
}

/* ---------------- Aktivitätsdaten ---------------- */
function normAct(d){
 if(!d)return null;
 const ev=(d.events||[]).map(e=>({...e,t:pd(e.at)?.getTime()})).filter(e=>e.t);
 const isAdd=e=>e.src===d.stamp_source&&!String(e.delta??"").trim().startsWith("-")&&!/redeem|reset|reward/i.test(e.type||"");
 return {
  src:d.stamp_source,from:pd(d.from)?.getTime(),to:pd(d.to)?.getTime(),limit:d.limit,all:ev,
  stamps:ev.filter(isAdd),redemptions:ev.filter(e=>e.src==="redemption"),ready:ev.filter(e=>e.src==="reward_ready"),
  truncated:ev.length>=(d.limit||Infinity),hasStaff:ev.some(e=>e.staff)
 };
}
async function fetchActivity(from,to){
 return normAct(await rpc("manager_activity",{p_from:new Date(from).toISOString(),p_to:new Date(to).toISOString(),p_limit:10000}));
}

/* ---------------- Laden ---------------- */
async function loadDash(){
 S.dash=await rpc("get_my_loyalty_dashboard")||{};
 // Treueregeln live aus der Tabelle shops (über die bestehende Dashboard-Funktion)
 const sh=S.dash.shop||{};
 S.rules={required:Number(sh.stamps_required)||STAMPS_REQUIRED,min:Number(sh.minimum_invoice_amount)||MIN_AMOUNT,reward:sh.reward_description||"1 Pizza nach Wahl + 1 Softdrink",shop:sh.name||BUSINESS.name,live:!!S.dash.shop};
 S.staff=!!S.dash.is_staff;
 S.mgr=!!(S.dash.is_staff&&S.dash.is_manager);
}
async function loadManagerData(){
 const now=Date.now();
 const [c,p,a,n]=await Promise.allSettled([
  rpc("manager_list_customers"),
  rpc("manager_list_promotions"),
  fetchActivity(now-90*DAY,now+60e3),
  rpc("manager_notification_stats",{})
 ]);
 if(c.status==="fulfilled"){S.customers=c.value||[];S.custErr=null;S.cmap=new Map(S.customers.map(x=>[String(x.customer_id),x]));}
 else S.custErr=c.reason;
 if(p.status==="fulfilled"){S.promos=p.value||[];S.promoErr=null;}else S.promoErr=p.reason;
 if(a.status==="fulfilled"){S.act=a.value;S.actErr=null;S.actMissing=false;}
 else{S.actErr=a.reason;S.actMissing=missingFn(a.reason);S.act=null;}
 if(n.status==="fulfilled"){S.nstats=n.value||[];S.nstatsMissing=false;}
 else{S.nstats=[];S.nstatsMissing=missingFn(n.reason);}
 signAvatars(S.customers.map(x=>x.avatar_path)).then(()=>{if(["customers","overview"].includes(S.view))render();});
}
async function refreshAll(silent){
 try{
  await loadDash();
  if(!S.staff){denyAccess("Ihr Zugang ist nicht (mehr) freigeschaltet.");return;}
  if(S.mgr){await loadManagerData();window.PiOrders?.revenue();window.PiReviews?.count();}
  S.loadedAt=Date.now();S.online=true;
  if(S.mgr&&!S.email.loaded)loadEmail();
 }catch(e){
  S.online=false;
  if(!silent)toast(errText(e),"err");
 }
 setLive();buildNav();notifyCheck();
 if(S.view)render(true);
}

/* E-Mail-Schnittstelle (Netlify Function, nutzt das bestehende Resend-Konto) */
async function emailApi(action,body){
 const {data:{session}}=await db.auth.getSession();
 if(!session)throw new Error("Sitzung abgelaufen. Bitte neu anmelden.");
 const res=await fetch("/api/admin/email/"+action,{
  method:body?"POST":"GET",
  headers:{authorization:"Bearer "+session.access_token,...(body?{"content-type":"application/json"}:{})},
  body:body?JSON.stringify(body):undefined
 });
 let data=null;try{data=await res.json();}catch{}
 if(!res.ok){const e=new Error(data?.message||`E-Mail-Dienst nicht erreichbar (${res.status}).`);e.status=res.status;e.data=data;throw e;}
 return data;
}
async function loadEmail(){
 S.email.loaded=true;
 try{S.email.status=await emailApi("status");S.email.err=null;}
 catch(e){S.email.status=null;S.email.err=e;logEv("warn","E-Mail",e.message);}
 if(S.email.status?.configured&&S.email.status?.ok){
  try{S.email.log=(await emailApi("log")).emails||[];S.email.logErr=null;}
  catch(e){S.email.log=null;S.email.logErr=e;logEv("warn","E-Mail-Protokoll",e.message);}
 }
 notifyCheck();buildNav();
 if(["email","overview","notifications","settings"].includes(S.view))render(true);
}
const emailReady=()=>!!(S.email.status?.configured&&S.email.status?.ok);

/* ---------------- Benachrichtigungen (abgeleitet aus echten Daten) ---------------- */
const NK=()=>"pi-admin-notif:"+(S.user?.id||"x");
function nState(){
 let s;try{s=JSON.parse(localStorage.getItem(NK())||"null");}catch{}
 if(!s){s={seenAt:new Date(Date.now()-7*DAY).toISOString(),read:[],prefs:{registration:true,reward:true,redemption:true,stamp:false,email:true,system:true},browser:false};
  try{localStorage.setItem(NK(),JSON.stringify(s));}catch{}}
 s.prefs={registration:true,reward:true,redemption:true,stamp:false,email:true,system:true,...(s.prefs||{})};
 return s;
}
function nSave(s){s.read=(s.read||[]).slice(-800);try{localStorage.setItem(NK(),JSON.stringify(s));}catch{}}
const FAIL_EVENTS=["bounced","failed","complained","suppressed","delivery_delayed","canceled"];
function buildNotifs(){
 if(!S.mgr)return [];
 const out=[];const lim=Date.now()-90*DAY;
 S.customers.forEach(c=>{const d=pd(c.registered_at);if(d&&d.getTime()>=lim)out.push({id:"reg:"+c.customer_id,kind:"registration",at:d.toISOString(),title:"Neue Registrierung",body:`${c.name||c.email||"Kunde"} hat sich für die Treuekarte registriert.`,cust:c.customer_id});});
 if(S.act){
  S.act.ready.forEach(e=>out.push({id:"rdy:"+e.customer_id+":"+e.t,kind:"reward",at:e.at,title:"Belohnung erreicht",body:`${cname(e.customer_id)} hat 6 von 6 Stempeln – Pizza + Softdrink verfügbar.`,cust:e.customer_id}));
  S.act.redemptions.forEach(e=>out.push({id:"red:"+e.customer_id+":"+e.t,kind:"redemption",at:e.at,title:"Belohnung eingelöst",body:`${cname(e.customer_id)}${sname(e.staff)?" · erfasst von "+sname(e.staff):""}`,cust:e.customer_id}));
  S.act.stamps.forEach(e=>out.push({id:"stp:"+e.customer_id+":"+e.t,kind:"stamp",at:e.at,title:"Stempel vergeben",body:`${cname(e.customer_id)}${e.invoice?" · Rechnung "+e.invoice:""}${e.amount?" · "+eur(e.amount):""}`,cust:e.customer_id}));
 }
 out.push(...(window.PiDrivers?.notifs()||[]));
 (S.email.log||[]).filter(m=>FAIL_EVENTS.includes(m.last_event)).forEach(m=>out.push({id:"mail:"+m.id,kind:"email",at:m.created_at,title:"E-Mail nicht zugestellt",body:`${(m.to||[]).join(", ")} · „${m.subject||"ohne Betreff"}“ · Status: ${mailStatus(m.last_event).t}`}));
 const now=new Date().toISOString();
 if(S.custErr&&!missingFn(S.custErr))out.push({id:"sys:cust",kind:"system",at:now,sys:true,level:"bad",title:"Kundendaten konnten nicht geladen werden",body:errText(S.custErr)});
 if(S.actMissing)out.push({id:"sys:migration-admin",kind:"system",at:now,sys:true,level:"warn",title:"Aktivitätsprotokoll noch nicht freigeschaltet",body:"Die Datei supabase/migration-admin.sql einmalig im Supabase SQL Editor ausführen (rein lesend, keine Datenänderung)."});
 if(S.email.loaded&&S.email.status&&!S.email.status.configured)out.push({id:"sys:email-key",kind:"system",at:now,sys:true,level:"warn",title:"E-Mail-Versand nicht verbunden",body:"Für Versand und Zustellprotokoll wird der bestehende Resend-API-Schlüssel in Netlify benötigt."});
 if(S.email.status?.configured&&!S.email.status.ok)out.push({id:"sys:email-err",kind:"system",at:now,sys:true,level:"bad",title:"Resend meldet einen Fehler",body:S.email.status.message||"Verbindung fehlgeschlagen."});
 const exp=S.promos.filter(p=>p.active&&p.ends_on&&p.ends_on<today());
 if(exp.length)out.push({id:"sys:promo-exp:"+exp.map(p=>p.id).join(","),kind:"system",at:now,sys:true,level:"info",title:`${exp.length} abgelaufene Aktion(en) noch aktiv geschaltet`,body:exp.map(p=>p.title).join(", ")});
 return out.sort((a,b)=>new Date(b.at)-new Date(a.at));
}
function visibleNotifs(){const st=nState();return buildNotifs().filter(n=>st.prefs[n.kind]!==false);}
function isUnread(n,st){return !st.read.includes(n.id)&&(n.sys||new Date(n.at)>new Date(st.seenAt));}
function unreadCount(){const st=nState();return visibleNotifs().filter(n=>isUnread(n,st)).length;}
function notifyCheck(){
 const n=S.mgr?unreadCount():0;
 $("bellDot").textContent=n>99?"99+":n;$("bellDot").classList.toggle("hidden",!n);
 $("bellBtn").classList.toggle("hidden",!S.mgr);
 document.querySelectorAll("[data-pill=notifications]").forEach(el=>{el.textContent=n;el.classList.toggle("hidden",!n);});
 // Browser-Benachrichtigung nur für wirklich neue Einträge und nur mit Erlaubnis
 const st=nState();const list=visibleNotifs().filter(x=>!x.sys&&isUnread(x,st));
 const ids=new Set(list.map(x=>x.id));
 if(S.notifPrev&&st.browser&&"Notification" in window&&Notification.permission==="granted"){
  list.filter(x=>!S.notifPrev.has(x.id)).slice(0,3).forEach(x=>{try{new Notification(x.title,{body:x.body,icon:"/icons/icon-192.png",tag:x.id});}catch{}});
 }
 S.notifPrev=ids;
}
function mailStatus(ev){
 const m={delivered:["Zugestellt","ok"],sent:["Gesendet","info"],opened:["Geöffnet","ok"],clicked:["Geklickt","ok"],queued:["In Warteschlange","mute"],scheduled:["Geplant","mute"],delivery_delayed:["Verzögert","warn"],bounced:["Unzustellbar","bad"],complained:["Als Spam gemeldet","bad"],failed:["Fehlgeschlagen","bad"],suppressed:["Unterdrückt","bad"],canceled:["Abgebrochen","warn"]};
 const r=m[ev]||[ev||"Unbekannt","mute"];return {t:r[0],c:r[1]};
}

/* ---------------- Diagramme (SVG, ohne Fremdbibliothek) ---------------- */
function niceMax(v){
 if(v<=0)return 2;
 if(v<=10)return v<=2?2:v<=4?4:v<=6?6:v<=8?8:10;
 const p=10**Math.floor(Math.log10(v));const m=v/p;
 return (m<=1?1:m<=2?2:m<=5?5:10)*p;
}
function roundTop(x,y,w,h,r){return `M${x},${y+h}V${y+r}Q${x},${y} ${x+r},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h}Z`;}
function barChart(el,pts,o={}){
 if(!el)return;
 const fmt=o.fmt||fmtN;
 const total=pts.reduce((a,p)=>a+(p.v||0),0);
 el.classList.add("chart");
 if(!pts.length||!total){el.innerHTML=`<div class="empty">${ico("i-chart")}<div>${esc(o.empty||"Im gewählten Zeitraum gibt es keine Einträge.")}</div></div>`;return;}
 const W=Math.max(260,el.clientWidth||600),H=o.h||200,pl=40,pr=6,pt=14,pb=26;
 const max=niceMax(Math.max(...pts.map(p=>p.v)));
 const iw=W-pl-pr,ih=H-pt-pb,n=pts.length,slot=iw/n,gap=Math.min(8,Math.max(2,slot*.28)),bw=Math.max(2,slot-gap);
 const y=v=>pt+ih-(v/max)*ih;
 const ax=o.axFmt||(v=>fmtN(v));
 let s=`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.label||"Diagramm")}">`;
 [0,.5,1].forEach(f=>{const yy=y(max*f);s+=`<line x1="${pl}" x2="${W-pr}" y1="${yy}" y2="${yy}" class="grid${f===0?" base":""}"/><text x="${pl-8}" y="${yy+3.5}" class="ax" text-anchor="end">${esc(ax(max*f))}</text>`;});
 const every=Math.ceil(n/Math.max(1,Math.floor(iw/54)));
 pts.forEach((p,i)=>{
  const x=pl+i*slot+gap/2,h=(p.v/max)*ih,top=pt+ih-h,r=Math.min(4,bw/2,h);
  if(p.v>0)s+=`<path d="${roundTop(x,top,bw,h,r)}" class="bar"/>`;
  s+=`<rect x="${pl+i*slot}" y="${pt}" width="${slot}" height="${ih}" class="hit" data-i="${i}"/>`;
  if(i%every===0)s+=`<text x="${x+bw/2}" y="${H-8}" class="ax" text-anchor="middle">${esc(p.l)}</text>`;
 });
 s+=`</svg><div class="tip hidden"></div>`;
 el.innerHTML=s;
 const tip=el.querySelector(".tip");
 el.querySelectorAll(".hit").forEach(r=>{
  const on=()=>{const p=pts[r.dataset.i];tip.innerHTML=`<b>${esc(fmt(p.v))}</b><span>${esc(p.tip||p.l)}</span>`;tip.classList.remove("hidden");
   const left=Number(r.getAttribute("x"))+slot/2;tip.style.left=Math.min(W-70,Math.max(70,left))+"px";
   el.querySelectorAll(".hit.on").forEach(x=>x.classList.remove("on"));r.classList.add("on");};
  r.addEventListener("pointerenter",on);r.addEventListener("pointerdown",on);
  r.addEventListener("pointerleave",()=>{tip.classList.add("hidden");r.classList.remove("on");});
 });
}
/* Zeitachsen-Buckets: Tag (≤35 T.), Woche (≤200 T.), sonst Monat */
function buckets(from,to){
 const span=(to-from)/DAY;const unit=span<=35?"day":span<=200?"week":"month";
 const start=d=>{d=new Date(d);d.setHours(0,0,0,0);if(unit==="week")d.setDate(d.getDate()-((d.getDay()+6)%7));if(unit==="month")d.setDate(1);return d;};
 const next=d=>{d=new Date(d);if(unit==="day")d.setDate(d.getDate()+1);else if(unit==="week")d.setDate(d.getDate()+7);else d.setMonth(d.getMonth()+1);return d;};
 const lab=d=>unit==="month"?d.toLocaleDateString("de-DE",{month:"short",year:"2-digit"}):d.toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"});
 const tipLab=d=>unit==="day"?d.toLocaleDateString("de-DE",{weekday:"short",day:"2-digit",month:"long"}):unit==="week"?"Woche ab "+d.toLocaleDateString("de-DE"):d.toLocaleDateString("de-DE",{month:"long",year:"numeric"});
 const out=[];let d=start(from);
 while(d.getTime()<=to&&out.length<400){const nx=next(d);out.push({s:d.getTime(),e:nx.getTime(),l:lab(d),tip:tipLab(d)});d=nx;}
 return {unit,out};
}
function series(bk,items,timeFn,valFn){
 const pts=bk.out.map(b=>({l:b.l,tip:b.tip,v:0,s:b.s,e:b.e}));
 items.forEach(it=>{const t=timeFn(it);if(t==null)return;const p=pts.find(b=>t>=b.s&&t<b.e);if(p)p.v+=valFn?Number(valFn(it))||0:1;});
 return pts;
}

/* ---------------- Navigation ---------------- */
const VIEWS=[
 {id:"overview",label:"Übersicht",icon:"i-home",mgr:true,sec:"Betrieb"},
 {id:"orders",label:"Bestellungen",icon:"i-bag",mgr:false},
 {id:"drivers",label:"Fahrer-Verwaltung",short:"Fahrer",icon:"i-truck",mgr:false},
 {id:"customers",label:"Kunden",icon:"i-users",mgr:true},
 {id:"loyalty",label:"Treue & Scanner",short:"Scanner",icon:"i-scan",mgr:false},
 {id:"reviews",label:"Bewertungen",icon:"i-star",mgr:true},
 {id:"promotions",label:"Aktionen",icon:"i-tag",mgr:true},
 {id:"menu",label:"Speisekarte",icon:"i-book",mgr:true},
 {id:"restaurant",label:"Restaurant-Einstellungen",icon:"i-clock",mgr:true},
 {id:"notifications",label:"Benachrichtigungen",short:"Hinweise",icon:"i-bell",mgr:true,sec:"Kommunikation"},
 {id:"email",label:"E-Mail",icon:"i-mail",mgr:true},
 {id:"invoices",label:"Rechnungen & Umsatz",icon:"i-euro",mgr:true,sec:"Verwaltung"},
 {id:"reports",label:"Berichte",icon:"i-chart",mgr:true},
 {id:"team",label:"Mitarbeiter",icon:"i-team",mgr:true},
 {id:"settings",label:"System",icon:"i-gear",mgr:false}
];
const allowed=v=>{const d=VIEWS.find(x=>x.id===v);return !!d&&(!d.mgr||S.mgr);};
function buildNav(){
 const vs=VIEWS.filter(v=>allowed(v.id));
 $("nav").innerHTML=vs.map(v=>`${v.sec&&S.mgr?`<div class="sec">${v.sec}</div>`:""}<a href="#${v.id}" data-v="${v.id}" class="${S.view===v.id?"on":""}">${ico(v.icon)}<span>${v.label}</span>${["notifications","orders","reviews","drivers"].includes(v.id)?`<span class="pill hidden" data-pill="${v.id}"></span>`:""}</a>`).join("");
 const quick=S.mgr?["overview","orders","loyalty","customers"]:["orders","loyalty","settings"];
 $("bottombar").innerHTML=quick.map(id=>{const v=VIEWS.find(x=>x.id===id);return `<a href="#${id}" data-v="${id}" class="${S.view===id?"on":""}">${ico(v.icon)}<span>${v.short||v.label}</span>${id==="orders"?`<span class="dot hidden" data-pill="orders"></span>`:""}</a>`;}).join("")+(S.mgr?`<a href="#" id="moreBtn">${ico("i-menu")}<span>Mehr</span></a>`:"");
 const mb=$("moreBtn");if(mb)mb.onclick=e=>{e.preventDefault();openMenu(true);};
 notifyCheckLite();
}
function notifyCheckLite(){const n=S.mgr?unreadCount():0;document.querySelectorAll("[data-pill=notifications]").forEach(el=>{el.textContent=n;el.classList.toggle("hidden",!n);});window.PiOrders?.pills();window.PiReviews?.pills();window.PiDrivers?.pills();}
function openMenu(on){$("sidebar").classList.toggle("open",on);$("scrim").classList.toggle("on",on);}
$("menuBtn").onclick=()=>openMenu(true);
$("scrim").onclick=()=>openMenu(false);
$("nav").addEventListener("click",()=>openMenu(false));
// Ansicht wechseln: Jeder Wechsel läuft über die Adresse und steht damit im Verlauf (nav.js)
function go(v){if(location.hash==="#"+v)show(v);else location.hash=v;}
function show(v){
 if(!allowed(v))v=S.mgr?"overview":"loyalty";
 if(S.view==="loyalty"&&v!=="loyalty"&&typeof stopScanner==="function")stopScanner();
 S.view=v;
 if(location.hash!=="#"+v)PiNav.mark("#"+v);
 drawBack();
 document.querySelectorAll("[data-v]").forEach(a=>a.classList.toggle("on",a.dataset.v===v));
 const d=VIEWS.find(x=>x.id===v);$("vTitle").textContent=d.label;document.title=`${d.label} · Pizzeria Italia Management`;
 render();window.scrollTo(0,0);
}
window.addEventListener("hashchange",()=>{const v=location.hash.slice(1);if(!S.user||!v)return;closeOverlays();if(v!==S.view)show(v);else drawBack();});

// ---- Zurück ----
const homeView=()=>S.mgr?"overview":"orders";
function drawBack(){
 const on=PiNav.can()||S.view!==homeView();
 $("backBtn").classList.toggle("hidden",!on);
 // Manager erreichen das Menü auf dem Handy auch über „Mehr“: dort ersetzt der Pfeil den Menüknopf
 $("menuBtn").classList.toggle("hidden",on&&S.mgr);
}
$("backBtn").onclick=()=>PiNav.back("#"+homeView());
const OVERLAYS=[
 ()=>$("dlg").open&&($("dlgNo").click(),true),
 ()=>$("drawer").classList.contains("open")&&(closeCustomer(),true),
 ()=>$("sidebar").classList.contains("open")&&(openMenu(false),true)
];
const closeOverlays=()=>OVERLAYS.forEach(f=>f());
PiNav.layers.push(...OVERLAYS);
// Ungespeicherte Eingaben: Ansichten melden sich hier an ({is,drop})
const unsaved=[];
const isUnsaved=()=>!!S.user&&unsaved.some(x=>x.is());
const askUnsaved=async()=>{const ok=await ask("Änderungen verwerfen?","Deine Eingaben auf dieser Seite sind noch nicht gespeichert.","Verwerfen",true);if(ok)unsaved.forEach(x=>x.drop());return ok;};
PiNav.guard({dirty:isUnsaved,ask:askUnsaved});
$("siteLink").onclick=async e=>{if(!isUnsaved())return;e.preventDefault();if(await askUnsaved())location.href="/";};
function render(soft){
 const fn=window.VIEW_RENDER?.[S.view];if(!fn)return;
 const y=window.scrollY;
 const el=$("content");
 el.classList.toggle("soft",!!soft);
 if(!soft)el.dataset.done="";
 fn(el,soft);
 if(soft)window.scrollTo(0,y);
}
function setLive(){
 const el=$("vSub");if(!el)return;
 el.classList.toggle("off",!S.online);
 $("liveTxt").textContent=S.online?(S.loadedAt?"Live · "+new Date(S.loadedAt).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):"Verbinde …"):"Offline";
}
$("refreshBtn").onclick=()=>busy($("refreshBtn"),async()=>{await refreshAll();S.email.loaded=false;if(S.mgr)await loadEmail();toast("Daten aktualisiert.","info");});
$("bellBtn").onclick=()=>go("notifications");
let resizeT;window.addEventListener("resize",()=>{clearTimeout(resizeT);resizeT=setTimeout(()=>{if(["overview","reports","loyalty"].includes(S.view))render(true);},200);});

/* ---------------- Anmeldung ---------------- */
function loginMsg(t,cls=""){const m=$("lMsg");m.textContent=t;m.className="note "+cls;m.classList.toggle("hidden",!t);}
$("loginForm").onsubmit=e=>{e.preventDefault();busy($("lBtn"),async()=>{
 loginMsg("");
 const email=$("lEmail").value.trim(),password=$("lPass").value;
 if(!email||!password){loginMsg("Bitte E-Mail und Passwort eingeben.","bad");return;}
 const {error}=await db.auth.signInWithPassword({email,password});
 if(error){loginMsg(errText(error),"bad");return;}
 $("lPass").value="";
 await boot();
});};
$("lForgot").onclick=()=>busy($("lForgot"),async()=>{
 const email=$("lEmail").value.trim();
 if(!email){loginMsg("Bitte zuerst die E-Mail-Adresse eingeben.","bad");return;}
 const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.protocol==="https:"?location.origin+"/":SITE_URL});
 loginMsg(error?errText(error):"Falls ein Konto existiert, wurde ein Link zum Zurücksetzen gesendet (bitte auch den Spam-Ordner prüfen).",error?"bad":"ok");
});
async function signOut(reason){
 if(typeof stopScanner==="function")await stopScanner();
 clearInterval(pollT);
 // Nur dieses Gerät abmelden (andere Geräte bleiben angemeldet; „Überall abmelden“ unter Einstellungen).
 try{await db.auth.signOut({scope:"local"});}catch{}
 S.user=null;S.dash=null;S.mgr=false;S.staff=false;S.view=null;
 showLogin();
 loginMsg(reason||"",reason?"bad":"");
}
$("logoutBtn").onclick=()=>signOut();
// Kein Zugang: nur die Dashboard-Sitzung dieses Geräts beenden. Die Treuekarte hat
// eine eigene Sitzung und bleibt auf diesem Gerät angemeldet.
function denyAccess(reason){
 if(typeof stopScanner==="function")stopScanner();
 clearInterval(pollT);
 S.user=null;S.dash=null;S.mgr=false;S.staff=false;S.view=null;
 db.auth.signOut({scope:"local"}).catch(()=>{});
 showLogin();
 loginMsg(reason,"bad");
}

// Anmeldemaske zeigen; zuletzt verwendete E-Mail vorausfüllen (nie das Passwort).
function showLogin(){
 $("app").classList.add("hidden");$("login").classList.remove("hidden");
 let m="";try{m=localStorage.getItem(EMAIL_KEY)||"";}catch{}
 const e=$("lEmail");if(m&&!e.value)e.value=m;
}
// Netzwerkfehler (offline, Funkloch) von einer wirklich ungültigen Sitzung unterscheiden
const isNetErr=e=>!!e&&(window.supabase.isAuthRetryableFetchError?.(e)||e.name==="AuthRetryableFetchError"||e.status===0||/fetch|network|load failed|offline/i.test(e.message||""));

let pollT=null,bootRetryT=null,bootTries=0;
function retryBoot(){
 clearTimeout(bootRetryT);
 bootRetryT=setTimeout(()=>{if(!S.user)boot();},Math.min(30000,2000*2**Math.min(bootTries++,4)));
}
window.addEventListener("online",()=>{if(!S.user&&bootTries)boot();});
async function boot(){
 // Gespeicherte Sitzung lokal lesen (wird bei Bedarf automatisch verlängert)
 const {data:{session}}=await db.auth.getSession().catch(e=>({data:{session:null},error:e}));
 if(!session){showLogin();return;}
 const {data:{user},error:uErr}=await db.auth.getUser().catch(e=>({data:{user:null},error:e}));
 if(!user){
  // Kurz offline: angemeldet bleiben und automatisch erneut versuchen statt neu anmelden zu lassen
  if(isNetErr(uErr)){showLogin();loginMsg("Keine Verbindung – Sie bleiben angemeldet. Neuer Versuch läuft automatisch …","");retryBoot();return;}
  showLogin();return;
 }
 S.user=user;
 try{await loadDash();}
 catch(e){
  S.user=null;showLogin();
  if(isNetErr(e)){loginMsg("Keine Verbindung – Sie bleiben angemeldet. Neuer Versuch läuft automatisch …","");retryBoot();}
  else loginMsg(errText(e),"bad");
  return;
 }
 bootTries=0;clearTimeout(bootRetryT);
 if(!S.staff){denyAccess(`Kein Zugang für ${user.email}: Dieses Konto ist kein freigeschalteter Mitarbeiter. Ihre Anmeldung in der Treuekarte bleibt bestehen – für die Verwaltung bitte mit einem Mitarbeiter-Konto anmelden.`);return;}
 try{if(user.email)localStorage.setItem(EMAIL_KEY,user.email);}catch{}
 logEv("info","Anmeldung",`${user.email} (${S.mgr?"Manager":"Mitarbeiter"})`);
 $("login").classList.add("hidden");$("app").classList.remove("hidden");
 $("meName").textContent=user.user_metadata?.full_name||user.email;
 $("meRole").textContent=S.mgr?"Manager":"Mitarbeiter";
 $("meAv").textContent=initials(user.user_metadata?.full_name||user.email);
 buildNav();notifyCheck();
 const first=location.hash.slice(1);
 S.view=allowed(first)?first:(S.mgr?"overview":"loyalty");
 show(S.view);
 window.PiOrders?.start();window.PiReviews?.count();window.PiDrivers?.start();
 if(S.mgr){await loadManagerData();S.loadedAt=Date.now();setLive();notifyCheck();render(true);loadEmail();}
 else{S.loadedAt=Date.now();setLive();}
 clearInterval(pollT);
 pollT=setInterval(()=>{if(!document.hidden&&S.user)refreshAll(true);},90000);
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&S.user&&S.loadedAt&&Date.now()-S.loadedAt>60000)refreshAll(true);});
db.auth.onAuthStateChange(ev=>{if(ev==="SIGNED_OUT"&&S.user){S.user=null;clearInterval(pollT);showLogin();}});
window.addEventListener("DOMContentLoaded",()=>boot());
