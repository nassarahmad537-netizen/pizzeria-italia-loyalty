/* Startseite, Navigation und Restaurantinfos.
   Zeigt nur an: Anmeldung, Treuekarte, Stempel und QR-Code bleiben in index.html.
   index.html meldet den Stand über PiApp.update(); hier wird nichts gesendet.
   Zeiten, Gebühren und Schließungen pflegt der Manager im Admin-Panel (Restaurant-Einstellungen). */
window.PiApp=(()=>{
"use strict";
const R=window.PiRestaurant;
const N=window.PiNav;
const $=id=>document.getElementById(id);
const all=s=>document.querySelectorAll(s);
const HASH={home:"#start",menu:"#speisekarte",cart:"#warenkorb",order:"#bestellung",orders:"#bestellungen",card:"#karte",info:"#info",account:"#konto"};
// "#bestellung=…" trägt den geheimen Schlüssel aus dem Link in der Nachricht (siehe warenkorb.js)
const fromHash=()=>Object.keys(HASH).find(k=>HASH[k]===location.hash.split("=")[0])||"home";
const euro=c=>(c/100).toLocaleString("de-DE",{style:"currency",currency:"EUR"});

const S={view:null,staff:false,recovering:/type=recovery/.test(location.hash+location.search),card:null,name:"",unread:0};
let page=fromHash();
const PARENT={order:"orders",cart:"menu"}; // sonst Start, „Meine Bestellungen“ angemeldet zum Konto

function apply(){
 const free=!S.recovering&&S.view!=="staffView";
 const p=free?page:null;
 const personal=p==="card"||p==="account";
 document.body.dataset.page=p||"none";
 // Auf der Startseite nur, wenn es eine vorherige Seite gibt; im Mitarbeiterbereich zurück zur Kundenansicht
 $("backBtn").classList.toggle("hidden",S.recovering||(free&&p==="home"&&!N.can()));
 $("homeView").classList.toggle("hidden",p!=="home");
 $("menuView").classList.toggle("hidden",p!=="menu");
 $("cartView").classList.toggle("hidden",p!=="cart");
 $("orderView").classList.toggle("hidden",p!=="order");
 $("ordersView").classList.toggle("hidden",p!=="orders");
 $("infoView").classList.toggle("hidden",p!=="info");
 $("boot").classList.toggle("hidden",!(personal&&!S.view));
 $("auth").classList.toggle("hidden",!(S.view==="auth"&&(S.recovering||personal)));
 $("auth").classList.toggle("recover",S.recovering);
 $("customerView").classList.toggle("hidden",!(S.view==="customerView"&&personal));
 all("[data-pane]").forEach(e=>e.classList.toggle("pane-off",e.dataset.pane!==p));
 // Kunden sehen E-Mail und Abmelden im Konto; die Leiste ist nur zum Wechseln für Mitarbeiter
 $("accountBar").classList.toggle("pane-off",!S.staff);
 $("tabbar").classList.toggle("hidden",!free);
 all("#tabbar a").forEach(a=>{if(a.dataset.page===({cart:"menu",order:"account",orders:"account"}[p]||p))a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");});
 $("navBadge").classList.toggle("hidden",!S.unread);
 $("navBadge").textContent=S.unread>9?"9+":S.unread;
 $("navBadge").setAttribute("aria-label",S.unread+" ungelesene Nachrichten");
 loyalty();
 if(p==="menu"||p==="cart")window.PiMenuPage?.open();
 window.PiCart?.show(p);
 window.PiMyOrders?.show(p,S.view);
 // Die QR-Größe lässt sich nur bei sichtbarer Karte messen
 if(p==="card"&&typeof fitQr==="function")fitQr();
}

function loyalty(){
 const state=S.view==="customerView"?"member":S.view?"guest":"wait";
 all("[data-loy]").forEach(e=>e.classList.toggle("hidden",e.dataset.loy!==state));
 if(state!=="member")return;
 const n=S.card?.count||0,left=6-n,first=S.name.trim().split(/\s+/)[0];
 $("homeHello").textContent=first?`Hallo ${first}`:"Deine Treuekarte";
 $("homeStamps").replaceChildren(...Array.from({length:6},(_,i)=>{const e=document.createElement("i");e.className=i<n?"on":"";e.textContent="★";return e;}));
 $("homeStamps").setAttribute("aria-label",`${n} von 6 Stempeln`);
 $("homeCount").textContent=n>=6?"Deine Prämie ist da: 1 Pizza nach Wahl und 1 Softdrink gratis. Zeig an der Kasse deinen QR-Code."
  :`${n} von 6 Stempeln. Noch ${left} bis zu Pizza und Softdrink gratis.`;
 $("homeLoyalty").classList.toggle("ready",n>=6);
 $("homeQr").classList.toggle("hidden",!S.card?.qr);
}

function update(patch){Object.assign(S,patch);apply();}
function go(p){
 page=p;
 if(location.hash.split("=")[0]!==HASH[p])location.hash=HASH[p];
 apply();
 window.scrollTo(0,0);
}
$("backBtn").onclick=()=>{
 if(S.view==="staffView"&&!S.recovering)$("switchView").click();
 else N.back(HASH[page==="orders"&&S.view==="customerView"?"account":PARENT[page]||"home"]);
};
N.layers.push(()=>!$("qrZoom").classList.contains("hidden")&&($("qrZoom").classList.add("hidden"),true));
window.addEventListener("hashchange",()=>{
 if(S.recovering)return; // Supabase räumt den Link aus der Passwort-E-Mail auf
 $("qrZoom").classList.add("hidden");
 page=fromHash();
 apply();
 window.scrollTo(0,0);
});

// ---- Seitenmenü der Startseite ----
const side=$("sideMenu");
const themeHint=()=>{$("sideThemeHint").textContent=$("themeBtn").title;};
$("sideBtn").onclick=()=>{themeHint();side.showModal();};
$("sideClose").onclick=()=>side.close();
// Tipp neben das Menü oder auf einen Punkt schließt es; die Bildschirmfarbe wechselt bei offenem Menü
side.addEventListener("click",e=>{if(e.target===side||e.target.closest("a"))side.close();});
$("sideTheme").onclick=()=>{$("themeBtn").click();themeHint();};
N.layers.push(()=>side.open&&(side.close(),true));

// ---- Anmelden / Konto erstellen ----
function mode(signup){
 $("modeLogin").setAttribute("aria-pressed",String(!signup));
 $("modeSignup").setAttribute("aria-pressed",String(signup));
 $("name").classList.toggle("hidden",!signup);
 $("signup").classList.toggle("hidden",!signup);
 $("login").classList.toggle("hidden",signup);
 $("forgot").classList.toggle("hidden",signup);
 $("password").autocomplete=signup?"new-password":"current-password";
 $("password").placeholder=signup?"Passwort (mind. 6 Zeichen)":"Passwort";
 $("authIntro").textContent=signup?"Mit deinem Konto bekommst du deine digitale Treuekarte.":"Melde dich an, um deine Treuekarte zu öffnen. Dein bestehendes Konto gilt weiter.";
 $("authmsg").classList.add("hidden");
}
$("modeLogin").onclick=()=>mode(false);
$("modeSignup").onclick=()=>mode(true);
$("homeLogin").onclick=()=>{mode(false);go("card");};
$("homeSignup").onclick=()=>{mode(true);go("card");};
["name","email","password"].forEach(id=>$(id).addEventListener("keydown",e=>{
 if(e.key==="Enter")$($("signup").classList.contains("hidden")?"login":"signup").click();
}));
$("homeQr").onclick=()=>$("qr").click();
mode(false);

// ---- Zeiten ----
const range=r=>r?`${R.time(r[0])}–${R.time(r[1])}`:null;
const ORDER=[1,2,3,4,5,6,0];
function renderTimes(){
 const now=new Date(),wd=R.weekday(now);
 const o=R.status("open",now),d=R.status("delivery",now);
 const text=(s,on,off,none)=>s.on?(s.until?`${on} bis ${s.until} Uhr`:on):s.day?`${off} ${s.day} ab ${s.from} Uhr`:none;
 const brief=s=>s.on?(s.until?`heute bis ${s.until}`:"jetzt"):s.day?`${s.day} ab ${s.from}`:"zurzeit nicht";
 all("[data-status=open]").forEach(e=>{e.textContent=text(o,"Jetzt geöffnet","Geschlossen, wieder","Zurzeit geschlossen");e.classList.toggle("on",o.on);});
 all("[data-status=delivery]").forEach(e=>{e.textContent=text(d,"Wir liefern gerade,","Lieferung wieder","Zurzeit keine Lieferung");e.classList.toggle("on",d.on);});
 all("[data-today=open]").forEach(e=>{e.textContent=brief(o);});
 all("[data-today=delivery]").forEach(e=>{e.textContent=brief(d);});
 const table=(el,kind,none,extra)=>{
  // gleiche aufeinanderfolgende Tage zusammenfassen
  const rows=[];
  ORDER.forEach(i=>{const r=range(R.DATA[kind][i]),l=rows[rows.length-1];if(l&&l.r===r)l.days.push(i);else rows.push({r,days:[i]});});
  el.innerHTML=rows.map(x=>{
   const a=R.DAYS[x.days[0]],z=R.DAYS[x.days[x.days.length-1]];
   const name=x.days.length===1?a:x.days.length===2?`${a} und ${z}`:`${a} bis ${z}`;
   return `<tr${x.days.includes(wd)?' class="now"':""}><th scope="row">${name}</th><td>${x.r||none}</td></tr>`;
  }).join("")+(extra||[]).map(([n,r])=>`<tr><th scope="row">${n}</th><td>${r||none}</td></tr>`).join("");
 };
 const H=R.DATA.holidays,own=R.HOLIDAYS.filter(n=>n in H).map(n=>[n,range(H[n])]);
 table($("hoursOpen"),"open","geschlossen",[["Feiertage",range(R.DATA.holidayOpen)],...own]);
 table($("hoursDelivery"),"delivery","keine Lieferung",R.DATA.holidayDelivery==="weekday"?[]:[["Feiertage",range(R.DATA.holidayOpen&&R.DATA.holidayDelivery)]]);
 const line=x=>{const [,m,t]=x.date.split("-").map(Number);return `${x.weekday}, ${t}.${m}. (${x.name}): ${x.hours?`${range(x.hours)} Uhr geöffnet`:"geschlossen"}.`;};
 const hol=R.upcomingHolidays(now),off=R.closureNotice(now);
 $("holidayNote").classList.toggle("hidden",!hol.length);
 $("holidayNote").textContent=hol.map(line).join(" ");
 // Schließung überall zeigen, auf der Startseite zusätzlich Feiertage der nächsten 7 Tage
 all("[data-notice]").forEach(e=>{
  const t=[off?.text,...(e.dataset.notice==="home"?hol.filter(x=>x.in<7).map(line):[])].filter(Boolean).join(" ");
  e.textContent=t;e.classList.toggle("hidden",!t);e.classList.toggle("closed",!!off?.active);
 });
}

// ---- Liefergebiet und Gebühr ----
function renderFees(){
 const by=new Map();
 R.DATA.zones.forEach(z=>by.set(z.fee,[...(by.get(z.fee)||[]),z.name]));
 const fees=[...by].sort((a,b)=>a[0]-b[0]);
 // Ortsnamen kommen aus dem Admin-Panel: nur als Text einsetzen
 $("feeTable").replaceChildren(...fees.map(([fee,n])=>{
  const tr=document.createElement("tr"),th=document.createElement("th"),td=document.createElement("td");
  th.scope="row";th.textContent=n.join(", ");td.textContent=fee?euro(fee):"kostenlos";tr.append(th,td);return tr;
 }));
 const lo=fees[0][0],hi=fees[fees.length-1][0];
 $("homeFees").textContent=`Mindestens ${euro(R.DATA.minOrder)}, Gebühr ${lo===hi?euro(lo):`${euro(lo)} bis ${euro(hi)}`}`;
 $("minOrder").textContent=euro(R.DATA.minOrder);
}
let picked=null;
function goods(){
 const s=$("calcGoods").value.trim().replace(/\s|€/g,"");
 if(!s)return null;
 return /^\d{1,4}([.,]\d{1,2})?$/.test(s)?Math.round(Number(s.replace(",","."))*100):NaN;
}
function calc(){
 const text=$("calcPlace").value.trim(),out=$("calcOut"),zs=R.findZones(text);
 const zone=zs.length===1?zs[0]:zs.find(z=>z.name===picked)||null;
 const ch=$("calcChoice");
 ch.classList.toggle("hidden",zs.length<2);
 ch.replaceChildren(...(zs.length<2?[]:zs).map(z=>{
  const b=document.createElement("button");b.type="button";b.textContent=z.name;b.setAttribute("aria-pressed",String(z===zone));
  b.onclick=()=>{picked=z.name;calc();};return b;
 }));
 out.className="calc-out";out.replaceChildren();
 const line=(t,cls)=>{const p=document.createElement("p");p.textContent=t;if(cls)p.className=cls;out.append(p);};
 if(text.length<3)return;
 if(!zs.length){
  // Postleitzahl noch nicht zu Ende getippt
  if(/^\d{1,4}$/.test(text))return;
  out.classList.add("no");
  line(`„${text}“ gehört nicht zu unserem Liefergebiet.`,"big");
  line("Abholen geht immer. Bei Fragen ruf uns an: "+R.DATA.phone+".");
  return;
 }
 if(!zone){line("Bitte wähle deinen Ort aus.");return;}
 const g=goods();
 if(g===null){
  out.classList.add("yes");
  line(`Ja, wir liefern nach ${zone.name}.`,"big");
  line(`Liefergebühr ${euro(zone.fee)}, Mindestbestellwert ${euro(R.DATA.minOrder)}.`);
  return;
 }
 if(Number.isNaN(g)){line("Bitte den Bestellwert so eingeben: 24,50");return;}
 const q=R.quote(zone.name,g);
 out.classList.add(q.ok?"yes":"no");
 if(q.ok){line(`Gesamt ${euro(q.total)}`,"big");line(`${euro(q.goods)} Bestellung und ${euro(q.fee)} Liefergebühr nach ${zone.name}.`);}
 else{line(`Es fehlen noch ${euro(q.missing)}.`,"big");line(`Der Mindestbestellwert für Lieferung ist ${euro(R.DATA.minOrder)}. Die Liefergebühr nach ${zone.name} beträgt ${euro(q.fee)}.`);}
}
$("calcPlace").oninput=()=>{picked=null;calc();};
$("calcGoods").oninput=calc;
$("calcForm").onsubmit=e=>{e.preventDefault();document.activeElement?.blur();calc();};

// ---- Einstellungen aus dem Admin-Panel ----
// Der letzte Stand liegt im Browser, damit beim Start (auch offline) sofort die richtigen Zeiten stehen.
const CACHE="pi-restaurant";
let shown=null,drawn=false; // zuletzt übernommener Stand als Text; schon etwas angezeigt?
function draw(){drawn=true;renderFees();renderTimes();calc();window.PiCart?.rules();}
function take(settings){
 const t=JSON.stringify(settings);
 if(t===shown||!R.configure(settings))return;
 shown=t;draw();
}
async function sync(){
 try{
  const r=await fetch("/api/restaurant-settings",{cache:"no-store",signal:AbortSignal.timeout?.(8000)});
  if(!r.ok)return;
  const {settings}=await r.json();
  if(settings===undefined)return;
  take(settings);
  try{localStorage.setItem(CACHE,JSON.stringify(settings));}catch{}
 }catch{}
}
let known=null;
try{known=JSON.parse(localStorage.getItem(CACHE));}catch{}
if(known)take(known);
// Erster Besuch: kurz auf den aktuellen Stand warten, statt womöglich falsche Zeiten aufblitzen zu lassen
const start=()=>{if(!drawn)draw();};
sync().then(start);
setTimeout(start,2000);
setInterval(()=>{if(drawn)renderTimes();},30000);
setInterval(()=>{if(!document.hidden)sync();},60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){if(drawn)renderTimes();sync();}});
apply();
return {update,go};
})();
