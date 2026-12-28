/* Angaben der Pizzeria Italia: Öffnungszeiten, Lieferzeiten, Liefergebiet, Mindestbestellwert.
   Die Werte unten sind die Startwerte. Gepflegt werden sie im Admin-Panel unter „Restaurant-Einstellungen“;
   gespeicherte Einstellungen kommen über configure() dazu. Startseite, Infoseite, Admin-Panel und die
   Schnittstelle netlify/functions/restaurant-settings.mts nutzen dieselben Regeln von hier.
   Alle Beträge in Cent, alle Uhrzeiten in Minuten seit Mitternacht, immer deutsche Zeit. */
(root=>{
"use strict";
const h=n=>n*60;
const TZ="Europe/Berlin";
const DAYS=["Sonntag","Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag"];

const LEAD={open:30,delivery:45}; // Vorlauf für Bestellungen in Minuten

const DATA={
 phone:"04489 / 404 64 50",
 phoneHref:"tel:+4944894046450",
 address:"Hauptstraße 461, 26689 Augustfehn",
 // Index = Wochentag (0 = Sonntag), null = geschlossen bzw. keine Lieferung
 open:    [[h(12),h(22)],null,[h(16),h(22)],[h(16),h(22)],[h(16),h(22)],[h(16),h(22)],[h(12),h(22)]],
 delivery:[[h(12),h(22)],null,[h(17),h(22)],[h(17),h(22)],[h(17),h(22)],[h(17),h(22)],[h(12),h(22)]],
 holidayOpen:[h(12),h(22)],   // gilt an allen gesetzlichen Feiertagen, null = geschlossen
 holidayDelivery:"weekday",    // "weekday" = wie am Wochentag, null = keine Lieferung, sonst eigene Zeit
 holidays:{},                  // Ausnahmen je Feiertag: {"1. Weihnachtstag":null,"Silvester":[720,960]}
 override:null,                // von Hand: {mode:"open"|"closed",day:"2027-01-12"|null}, null = nach Plan
 closure:null,                 // vorübergehend zu: {from:"2027-01-03",to:"2027-01-10"|null,note:""}
 minOrder:1500,
 zones:[
  {name:"Augustfehn",plz:"26689",fee:200},
  {name:"Apen",plz:"26689",fee:200},
  {name:"Detern",plz:"26847",fee:250},
  {name:"Barßel",plz:"26676",fee:300},
  {name:"Westerstede",plz:"26655",fee:300},
  {name:"Uplengen",plz:"26670",fee:300},
  {name:"Ocholt",plz:"26655",fee:300},
  {name:"Godensholt",plz:"26689",fee:300}
 ]
};
const KEYS=["open","delivery","holidayOpen","holidayDelivery","holidays","override","closure","minOrder","zones"];
const DEFAULTS=JSON.parse(JSON.stringify(Object.fromEntries(KEYS.map(k=>[k,DATA[k]]))));
const HOLIDAYS=["Neujahr","Karfreitag","Ostermontag","Tag der Arbeit","Christi Himmelfahrt","Pfingstmontag",
 "Tag der Deutschen Einheit","Reformationstag","Heiligabend","1. Weihnachtstag","2. Weihnachtstag","Silvester"];

// ---- Datum ----
const fmt=new Intl.DateTimeFormat("en-GB",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function berlin(date){
 const p=Object.fromEntries(fmt.formatToParts(date).map(x=>[x.type,Number(x.value)]));
 return {y:p.year,m:p.month,d:p.day,min:p.hour*60+p.minute};
}
// Kalendertag als UTC-Datum: so verschiebt die Zeitumstellung keinen Tag
const day=(y,m,d)=>new Date(Date.UTC(y,m-1,d));
const plus=(dt,n)=>new Date(dt.getTime()+n*864e5);
const key=dt=>dt.toISOString().slice(0,10);

function easter(y){
 const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
 const k=(19*a+b-d-g+15)%30,i=Math.floor(c/4),l=(32+2*e+2*i-k-c%4)%7,n=Math.floor((a+11*k+22*l)/451);
 const x=k+l-7*n+114;
 return day(y,Math.floor(x/31),x%31+1);
}
// Gesetzliche Feiertage in Niedersachsen
function holiday(dt){
 const y=dt.getUTCFullYear(),e=easter(y);
 return {
  [key(day(y,1,1))]:"Neujahr",[key(plus(e,-2))]:"Karfreitag",[key(plus(e,1))]:"Ostermontag",
  [key(day(y,5,1))]:"Tag der Arbeit",[key(plus(e,39))]:"Christi Himmelfahrt",[key(plus(e,50))]:"Pfingstmontag",
  [key(day(y,10,3))]:"Tag der Deutschen Einheit",[key(day(y,10,31))]:"Reformationstag",
  [key(day(y,12,25))]:"1. Weihnachtstag",[key(day(y,12,26))]:"2. Weihnachtstag"
 }[key(dt)]||null;
}
// Keine gesetzlichen Feiertage: zählen nur, wenn dafür eigene Zeiten gespeichert sind
const eve=dt=>({"12-24":"Heiligabend","12-31":"Silvester"})[key(dt).slice(5)]||null;
const own=n=>!!n&&Object.prototype.hasOwnProperty.call(DATA.holidays,n);
const specialDay=dt=>holiday(dt)||(own(eve(dt))?eve(dt):null);

const manual=(mode,dt)=>{const o=DATA.override;return !!o&&o.mode===mode&&(!o.day||o.day===key(dt));};
const inClosure=dt=>{const c=DATA.closure,k=key(dt);return !!c&&k>=c.from&&(!c.to||k<=c.to);};

function openPlan(dt){
 const n=specialDay(dt);
 if(own(n))return DATA.holidays[n];
 return n?DATA.holidayOpen:DATA.open[dt.getUTCDay()];
}
// kind: "open" oder "delivery". Geliefert wird nur innerhalb der Öffnungszeit des Tages.
function hoursOn(dt,kind){
 if(manual("closed",dt)||(inClosure(dt)&&!manual("open",dt)))return null;
 const o=openPlan(dt);
 if(kind==="open"||!o)return o;
 const d=holiday(dt)&&DATA.holidayDelivery!=="weekday"?DATA.holidayDelivery:DATA.delivery[dt.getUTCDay()];
 if(!d)return null;
 const a=Math.max(o[0],d[0]),b=Math.min(o[1],d[1]);
 return a<b?[a,b]:null;
}

const time=m=>`${String(Math.floor(m/60)).padStart(2,"0")}:${String(m%60).padStart(2,"0")}`;

const short=dt=>`${dt.getUTCDate()}.${dt.getUTCMonth()+1}.`;
const today=now=>{const b=berlin(now);return day(b.y,b.m,b.d);};
// {on:true,until:"22:00"} oder {on:false,day:"heute"|"morgen"|Wochentag,from:"16:00"}.
// Von Hand geöffnet: until fehlt außerhalb der normalen Zeit. {on:false} allein = kein Termin bekannt.
function status(kind,now=new Date()){
 const min=berlin(now).min,t=today(now);
 if(kind==="open"&&manual("open",t)){
  const r=openPlan(t);
  return r&&min>=r[0]&&min<r[1]?{on:true,until:time(r[1])}:{on:true};
 }
 for(let i=0;i<=400;i++){
  const dt=plus(t,i),r=hoursOn(dt,kind);
  if(!r)continue;
  if(i===0&&min>=r[0]&&min<r[1])return {on:true,until:time(r[1])};
  if(i>0||min<r[0])return {on:false,day:["heute","morgen"][i]||(i<7?DAYS[dt.getUTCDay()]:`${DAYS[dt.getUTCDay()]}, ${short(dt)}`),from:time(r[0])};
 }
 return {on:false};
}
// Feiertage der nächsten n Tage mit ihren Öffnungszeiten (null = geschlossen)
function upcomingHolidays(now=new Date(),n=14){
 const t=today(now),out=[];
 for(let i=0;i<n;i++){
  const dt=plus(t,i),name=specialDay(dt);
  if(name&&!inClosure(dt))out.push({name,date:key(dt),weekday:DAYS[dt.getUTCDay()],in:i,hours:hoursOn(dt,"open")});
 }
 return out;
}
// Hinweis zur vorübergehenden Schließung: läuft gerade oder beginnt in den nächsten 14 Tagen
function closureNotice(now=new Date()){
 const c=DATA.closure,t=today(now),k=key(t);
 if(!c||(c.to&&c.to<k)||c.from>key(plus(t,14))||(c.from<=k&&manual("open",t)))return null;
 const f=x=>{const [y,m,d]=x.split("-").map(Number);return `${d}.${m}.${y}`;};
 const active=c.from<=k,one=c.to===c.from;
 const head=active?(one?"Heute vorübergehend geschlossen.":`Vorübergehend geschlossen ${c.to?`bis einschließlich ${f(c.to)}`:"bis auf Weiteres"}.`)
  :one?`Am ${f(c.from)} geschlossen.`:c.to?`Vom ${f(c.from)} bis ${f(c.to)} geschlossen.`:`Ab ${f(c.from)} bis auf Weiteres geschlossen.`;
 return {active,text:head+(c.note?" "+c.note:"")};
}
// Zeitpunkt aus deutschem Datum ("2026-12-29") und Minuten seit Mitternacht
function instant(date,min){
 const [y,m,d]=date.split("-").map(Number),want=Date.UTC(y,m-1,d,0,min);
 let t=want;
 for(let i=0;i<2;i++){const b=berlin(new Date(t));t+=want-Date.UTC(b.y,b.m-1,b.d,0,b.min);}
 return new Date(t);
}
// Wählbare Bestellzeiten für heute und die nächsten zwei Tage im Abstand von 15 Minuten.
// lead: Vorlauf in Minuten, auch nach der Öffnung. kind: "open" = Abholung, "delivery" = Lieferung.
function slots(kind,now=new Date(),lead=LEAD[kind]){
 const min=berlin(now).min,t=today(now),out=[];
 for(let i=0;i<3;i++){
  const dt=plus(t,i),r=hoursOn(dt,kind),o=hoursOn(dt,"open");
  if(!r)continue;
  const from=Math.max(r[0],o[0]+lead,i?0:min+lead),times=[];
  for(let m=Math.ceil(from/15)*15;m<=r[1];m+=15)times.push(m);
  if(times.length)out.push({date:key(dt),label:["Heute","Morgen"][i]||DAYS[dt.getUTCDay()],times});
 }
 return out;
}
const weekday=(now=new Date())=>today(now).getUTCDay();
const dateKey=(now=new Date())=>key(today(now));

// ---- Lieferung ----
const norm=s=>String(s).toLowerCase().replace(/ß/g,"ss").replace(/[^a-zäöü ]/g," ").replace(/\s+/g," ").trim();
// Ort und/oder Postleitzahl -> passende Liefergebiete. Bei 26689 mehrere, weil Godensholt mehr kostet.
function findZones(text){
 const plz=(String(text).match(/\b\d{5}\b/)||[])[0],n=norm(text);
 if(!plz&&n.length<3)return [];
 return DATA.zones.filter(z=>{
  const zn=norm(z.name);
  return (!plz||z.plz===plz)&&(!n||zn===n||zn.startsWith(n)||n.startsWith(zn+" "));
 });
}
// Warenwert in Cent -> Gebühr, Summe, Mindestbestellwert erfüllt? (Mindestbestellwert ohne Liefergebühr)
function quote(zoneName,goods){
 const z=DATA.zones.find(x=>x.name===zoneName);
 if(!z||!Number.isInteger(goods)||goods<0)return null;
 return {zone:z.name,fee:z.fee,goods,total:goods+z.fee,ok:goods>=DATA.minOrder,missing:Math.max(0,DATA.minOrder-goods)};
}

// ---- Gespeicherte Einstellungen ----
// Prüft Einstellungen vollständig und liefert eine bereinigte Kopie; sonst Fehler mit deutschem Text.
function check(raw){
 const fail=t=>{throw Object.assign(new Error(t),{code:"INVALID_SETTINGS"});};
 if(!raw||typeof raw!=="object"||Array.isArray(raw))fail("Die Einstellungen sind unvollständig.");
 const s={...DEFAULTS,...raw};
 const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
 const range=(r,l)=>{
  if(r===null)return null;
  if(!Array.isArray(r)||r.length!==2||!int(r[0],1440)||!int(r[1],1440))fail(`${l}: Bitte Beginn und Ende eintragen.`);
  if(r[0]>=r[1])fail(`${l}: Das Ende muss nach dem Beginn liegen.`);
  return [r[0],r[1]];
 };
 const inside=(d,o,l)=>{if(d&&o&&(d[0]<o[0]||d[1]>o[1]))fail(`${l}: Die Lieferzeit muss innerhalb der Öffnungszeit ${time(o[0])}–${time(o[1])} liegen.`);};
 const date=(v,l)=>{
  const d=typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+"T00:00:00Z"):null;
  if(!d||isNaN(d)||key(d)!==v)fail(`${l}: Bitte ein gültiges Datum eintragen.`);
  return v;
 };
 for(const k of ["open","delivery"])if(!Array.isArray(s[k])||s[k].length!==7)fail("Bitte Zeiten für alle sieben Wochentage angeben.");
 const open=s.open.map((r,i)=>range(r,DAYS[i]));
 const delivery=s.delivery.map((r,i)=>{if(!open[i])return null;const d=range(r,`Lieferung ${DAYS[i]}`);inside(d,open[i],DAYS[i]);return d;});
 const holidayOpen=range(s.holidayOpen,"Feiertage");
 const holidayDelivery=s.holidayDelivery==="weekday"?"weekday":range(s.holidayDelivery,"Lieferung an Feiertagen");
 if(holidayDelivery!=="weekday")inside(holidayDelivery,holidayOpen,"Feiertage");
 if(!s.holidays||typeof s.holidays!=="object"||Array.isArray(s.holidays))fail("Die Feiertage sind unvollständig.");
 const holidays={};
 for(const [n,r] of Object.entries(s.holidays)){if(!HOLIDAYS.includes(n))fail(`Unbekannter Feiertag: ${n}`);holidays[n]=range(r,n);}
 let override=null;
 if(s.override){
  if(!["open","closed"].includes(s.override.mode))fail("Bitte „Geöffnet“ oder „Geschlossen“ wählen.");
  override={mode:s.override.mode,day:s.override.day==null?null:date(s.override.day,"Manueller Status")};
 }
 let closure=null;
 if(s.closure){
  const from=date(s.closure.from,"Schließung von"),to=s.closure.to?date(s.closure.to,"Schließung bis"):null;
  if(to&&to<from)fail("Schließung: Das Ende muss nach dem Beginn liegen.");
  const note=String(s.closure.note||"").replace(/\s+/g," ").trim();
  if(note.length>140)fail("Der Hinweistext darf höchstens 140 Zeichen haben.");
  closure={from,to,note};
 }
 if(!int(s.minOrder,50000))fail("Mindestbestellwert: Bitte einen Betrag zwischen 0 und 500 € eintragen.");
 if(!Array.isArray(s.zones)||!s.zones.length||s.zones.length>40)fail("Bitte mindestens ein Liefergebiet (höchstens 40) angeben.");
 const seen=new Set();
 const zones=s.zones.map(z=>{
  const name=String(z?.name||"").replace(/\s+/g," ").trim(),plz=String(z?.plz||"").trim();
  if(name.length>40||norm(name).length<2)fail("Liefergebiet: Bitte einen Ortsnamen mit 2 bis 40 Zeichen eintragen.");
  if(!/^\d{5}$/.test(plz))fail(`${name}: Die Postleitzahl muss fünf Ziffern haben.`);
  if(!int(z.fee,5000))fail(`${name}: Bitte eine Liefergebühr zwischen 0 und 50 € eintragen.`);
  if(seen.has(norm(name)))fail(`${name} ist doppelt eingetragen.`);
  seen.add(norm(name));
  return {name,plz,fee:z.fee};
 });
 return {open,delivery,holidayOpen,holidayDelivery,holidays,override,closure,minOrder:s.minOrder,zones};
}
// Gespeicherte Einstellungen übernehmen (null = Startwerte). Ungültiges ändert nichts.
function configure(raw){
 try{Object.assign(DATA,check(raw||{}));return true;}catch{return false;}
}

const api={DATA,KEYS,DAYS,HOLIDAYS,TZ,time,status,holiday,upcomingHolidays,closureNotice,weekday,dateKey,instant,slots,LEAD,findZones,quote,check,configure};
root.PiRestaurant=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(globalThis);
