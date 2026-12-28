/* Startseite, Navigation und Restaurantinfos.
   Zeigt nur an: Anmeldung, Treuekarte, Stempel und QR-Code bleiben in index.html.
   index.html meldet den Stand über PiApp.update(); hier wird nichts gespeichert oder gesendet. */
window.PiApp=(()=>{
"use strict";
const R=window.PiRestaurant;
const $=id=>document.getElementById(id);
const all=s=>document.querySelectorAll(s);
const HASH={home:"#start",card:"#karte",info:"#info",account:"#konto"};
const fromHash=()=>Object.keys(HASH).find(k=>HASH[k]===location.hash)||"home";
const euro=c=>(c/100).toLocaleString("de-DE",{style:"currency",currency:"EUR"});

const S={view:null,staff:false,recovering:/type=recovery/.test(location.hash+location.search),card:null,name:"",unread:0};
let page=fromHash();

function apply(){
 const free=!S.recovering&&S.view!=="staffView";
 const p=free?page:null;
 const personal=p==="card"||p==="account";
 document.body.dataset.page=p||"none";
 $("homeView").classList.toggle("hidden",p!=="home");
 $("infoView").classList.toggle("hidden",p!=="info");
 $("boot").classList.toggle("hidden",!(personal&&!S.view));
 $("auth").classList.toggle("hidden",!(S.view==="auth"&&(S.recovering||personal)));
 $("auth").classList.toggle("recover",S.recovering);
 $("customerView").classList.toggle("hidden",!(S.view==="customerView"&&personal));
 all("[data-pane]").forEach(e=>e.classList.toggle("pane-off",e.dataset.pane!==p));
 // Kunden sehen E-Mail und Abmelden im Konto; die Leiste ist nur zum Wechseln für Mitarbeiter
 $("accountBar").classList.toggle("pane-off",!S.staff);
 $("tabbar").classList.toggle("hidden",!free);
 all("#tabbar a").forEach(a=>{if(a.dataset.page===p)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");});
 $("navBadge").classList.toggle("hidden",!S.unread);
 $("navBadge").textContent=S.unread>9?"9+":S.unread;
 $("navBadge").setAttribute("aria-label",S.unread+" ungelesene Nachrichten");
 loyalty();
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
 if(location.hash!==HASH[p])location.hash=HASH[p];
 apply();
 window.scrollTo(0,0);
}
window.addEventListener("hashchange",()=>{
 if(S.recovering)return; // Supabase räumt den Link aus der Passwort-E-Mail auf
 $("qrZoom").classList.add("hidden");
 page=fromHash();
 apply();
 window.scrollTo(0,0);
});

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
 const text=(s,on,off)=>s.on?`${on} bis ${s.until} Uhr`:`${off} ${s.day} ab ${s.from} Uhr`;
 all("[data-status=open]").forEach(e=>{e.textContent=text(o,"Jetzt geöffnet","Geschlossen, wieder");e.classList.toggle("on",o.on);});
 all("[data-status=delivery]").forEach(e=>{e.textContent=text(d,"Wir liefern gerade,","Lieferung wieder");e.classList.toggle("on",d.on);});
 all("[data-today=open]").forEach(e=>{e.textContent=o.on?`heute bis ${o.until}`:`${o.day} ab ${o.from}`;});
 all("[data-today=delivery]").forEach(e=>{e.textContent=d.on?`heute bis ${d.until}`:`${d.day} ab ${d.from}`;});
 const table=(el,kind,none,extra)=>{
  // gleiche aufeinanderfolgende Tage zusammenfassen
  const rows=[];
  ORDER.forEach(i=>{const r=range(R.DATA[kind][i]),l=rows[rows.length-1];if(l&&l.r===r)l.days.push(i);else rows.push({r,days:[i]});});
  el.innerHTML=rows.map(x=>{
   const a=R.DAYS[x.days[0]],z=R.DAYS[x.days[x.days.length-1]];
   const name=x.days.length===1?a:x.days.length===2?`${a} und ${z}`:`${a} bis ${z}`;
   return `<tr${x.days.includes(wd)?' class="now"':""}><th scope="row">${name}</th><td>${x.r||none}</td></tr>`;
  }).join("")+(extra?`<tr><th scope="row">Feiertage</th><td>${extra}</td></tr>`:"");
 };
 table($("hoursOpen"),"open","geschlossen",range(R.DATA.holidayOpen));
 table($("hoursDelivery"),"delivery","keine Lieferung");
 const hol=R.upcomingHolidays(now);
 $("holidayNote").classList.toggle("hidden",!hol.length);
 $("holidayNote").textContent=hol.map(x=>{const [,m,t]=x.date.split("-").map(Number);return `${x.weekday}, ${t}.${m}. (${x.name}): ${range(R.DATA.holidayOpen)} Uhr geöffnet.`;}).join(" ");
}

// ---- Liefergebiet und Gebühr ----
function renderFees(){
 const by=new Map();
 R.DATA.zones.forEach(z=>by.set(z.fee,[...(by.get(z.fee)||[]),z.name]));
 $("feeTable").innerHTML=[...by].map(([fee,n])=>`<tr><th scope="row">${n.join(", ")}</th><td>${euro(fee)}</td></tr>`).join("");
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

renderFees();renderTimes();
setInterval(renderTimes,30000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)renderTimes();});
apply();
return {update,go};
})();
