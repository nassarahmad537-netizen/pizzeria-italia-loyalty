/* Feste Angaben der Pizzeria Italia: Öffnungszeiten, Lieferzeiten, Liefergebiet, Mindestbestellwert.
   Einzige Stelle für diese Werte – Startseite, Infoseite und später das Bestellsystem lesen von hier.
   Alle Beträge in Cent, alle Uhrzeiten in Minuten seit Mitternacht, immer deutsche Zeit. */
(root=>{
"use strict";
const h=n=>n*60;
const TZ="Europe/Berlin";
const DAYS=["Sonntag","Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag"];

const DATA={
 phone:"04489 / 404 64 50",
 phoneHref:"tel:+4944894046450",
 address:"Hauptstraße 461, 26689 Augustfehn",
 // Index = Wochentag (0 = Sonntag), null = geschlossen bzw. keine Lieferung
 open:    [[h(12),h(22)],null,[h(16),h(22)],[h(16),h(22)],[h(16),h(22)],[h(16),h(22)],[h(12),h(22)]],
 delivery:[[h(12),h(22)],null,[h(17),h(22)],[h(17),h(22)],[h(17),h(22)],[h(17),h(22)],[h(12),h(22)]],
 holidayOpen:[h(12),h(22)],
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
// kind: "open" oder "delivery". Für Feiertage sind nur Öffnungszeiten festgelegt;
// geliefert wird dann nach dem normalen Wochentag.
function hoursOn(dt,kind){
 if(kind==="open"&&holiday(dt))return DATA.holidayOpen;
 return DATA[kind][dt.getUTCDay()];
}

const time=m=>`${String(Math.floor(m/60)).padStart(2,"0")}:${String(m%60).padStart(2,"0")}`;

// {on:true,until:"22:00"} oder {on:false,day:"heute"|"morgen"|Wochentag,from:"16:00"}
function status(kind,now=new Date()){
 const b=berlin(now),t=day(b.y,b.m,b.d);
 for(let i=0;i<=7;i++){
  const dt=plus(t,i),r=hoursOn(dt,kind);
  if(!r)continue;
  if(i===0&&b.min>=r[0]&&b.min<r[1])return {on:true,until:time(r[1])};
  if(i>0||b.min<r[0])return {on:false,day:["heute","morgen"][i]||DAYS[dt.getUTCDay()],from:time(r[0])};
 }
 return {on:false};
}
// Feiertage der nächsten n Tage
function upcomingHolidays(now=new Date(),n=14){
 const b=berlin(now),t=day(b.y,b.m,b.d),out=[];
 for(let i=0;i<n;i++){const dt=plus(t,i),name=holiday(dt);if(name)out.push({name,date:key(dt),weekday:DAYS[dt.getUTCDay()]});}
 return out;
}
const weekday=(now=new Date())=>{const b=berlin(now);return day(b.y,b.m,b.d).getUTCDay();};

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

const api={DATA,DAYS,TZ,time,status,holiday,upcomingHolidays,weekday,findZones,quote};
root.PiRestaurant=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(globalThis);
