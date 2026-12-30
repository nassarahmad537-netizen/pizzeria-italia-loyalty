/* Fahrer- und Liefersystem: gemeinsame Regeln für Bewerbung (fahrer-werden.js), Fahrerbereich (fahrer.js),
   Admin-Panel (admin-drivers.js) und die Schnittstellen unter netlify/functions. Der Browser prüft damit vorab,
   verbindlich prüft der Server mit denselben Funktionen. Beträge in Cent, Entfernungen in Metern. */
(root=>{
"use strict";
const STATUS={open:"Offen",searching:"Fahrer gesucht",accepted:"Angenommen",picked_up:"Abgeholt",delivered:"Zugestellt",cancelled:"Storniert"};
const ACTIVE=["open","searching","accepted","picked_up"];
const DRIVER={pending:"Ausstehend",active:"Aktiv",inactive:"Deaktiviert",rejected:"Abgelehnt",erased:"Daten gelöscht"};
const VEHICLE={car:"Auto",scooter:"Roller oder Motorrad",bike:"Fahrrad oder E-Bike"};
const DOC={license_front:"Führerschein, Vorderseite",license_back:"Führerschein, Rückseite",vehicle:"Fahrzeugschein oder Betriebserlaubnis",insurance:"Versicherungsnachweis"};
// Für Fahrräder gibt es weder Führerschein noch Fahrzeugschein
const docsFor=v=>v==="bike"?["insurance"]:["license_front","license_back","vehicle","insurance"];
const METHOD={cash:"Bar",transfer:"Überweisung"};
const ONLINE_HOURS=12;            // danach gilt ein Fahrer von selbst als offline
const MAX_BYTES=4*1024*1024;      // größte Datei, die der Server annimmt
const MIN_PASSWORD=10;

// Ausgangstext, bis im Admin-Panel ein eigener gespeichert ist
const TERMS=`1. Freie Entscheidung
Du bestimmst selbst, wann du verfügbar bist. Jedes Lieferangebot kannst du annehmen oder ablehnen, ohne einen Grund zu nennen.

2. Vergütung
Vor der Annahme siehst du Entfernung und Vergütung. Es gilt der Betrag, der dir bei der Annahme angezeigt wurde. Zugestellte Lieferungen und Zahlungen siehst du in deiner Abrechnung.

3. Angenommene Lieferungen
Eine angenommene Lieferung holst du zügig ab und bringst sie direkt zum Kunden. Klappt das nicht, rufst du sofort im Restaurant an.

4. Fahrzeug und Nachweise
Du fährst nur mit gültiger Fahrerlaubnis und mit einem zugelassenen, verkehrssicheren und versicherten Fahrzeug. Ändert sich etwas daran, meldest du es sofort.

5. Bargeld
Was du beim Kunden kassierst, gehört dem Restaurant und wird vollständig abgegeben.

6. Kundendaten
Name, Adresse und Telefonnummer eines Kunden nutzt du nur für diese eine Lieferung. Du speicherst sie nicht und gibst sie nicht weiter.

7. Zusammenarbeit
Mit der Bewerbung entsteht noch kein Vertrag. Die Art der Zusammenarbeit vereinbaren wir vor deinem ersten Einsatz gesondert.`;

const fail=(t,field)=>{throw Object.assign(new Error(t),{code:"INVALID",field});};
const clean=v=>String(v??"").replace(/[\s\u0000-\u001f]+/g," ").trim();
function text(v,label,min,max,field){
 const s=clean(v);
 if(s.length<min)fail(`${label}: Bitte ausfüllen.`,field);
 if(s.length>max)fail(`${label}: Höchstens ${max} Zeichen.`,field);
 return s;
}
function phone(v,field="phone"){
 const s=text(v,"Telefonnummer",1,30,field);
 if(!/^\+?[\d\s\/().-]+$/.test(s)||s.replace(/\D/g,"").length<6)fail("Telefonnummer: Bitte eine gültige Nummer eintragen.",field);
 return s;
}
const email=v=>{const s=text(v,"E-Mail-Adresse",1,120,"email").toLowerCase();if(!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/.test(s))fail("E-Mail-Adresse: Bitte prüfen.","email");return s;};
function street(v,field="street"){
 const s=text(v,"Straße und Hausnummer",3,100,field);
 if(!/\d/.test(s))fail("Straße und Hausnummer: Bitte auch die Hausnummer eintragen.",field);
 return s;
}

function checkApplication(raw){
 const name=text(raw?.name,"Vor- und Nachname",3,80,"name");
 if(!/\S \S/.test(name))fail("Vor- und Nachname: Bitte beides eintragen.","name");
 const o={name,phone:phone(raw.phone),email:email(raw.email),street:street(raw.street),plz:clean(raw.plz),city:text(raw.city,"Ort",2,60,"city"),vehicle:raw.vehicle};
 if(!/^\d{5}$/.test(o.plz))fail("Postleitzahl: Bitte 5 Ziffern eintragen.","plz");
 if(!Object.hasOwn(VEHICLE,o.vehicle??""))fail("Bitte dein Fahrzeug auswählen.","vehicle");
 if(raw.privacy!==true)fail("Bitte bestätige die Datenschutzhinweise.","privacy");
 if(raw.terms!==true)fail("Bitte stimme den Vertragsbedingungen zu.","terms");
 return o;
}
function checkPassword(v){
 const s=String(v??"");
 if(s.length<MIN_PASSWORD)fail(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`,"password");
 if(s.length>200)fail("Das Passwort ist zu lang.","password");
 return s;
}

// ---- Vergütung ----
// {mode:"zone"|"distance", zones:{Ort:{meters,cents}}, tiers:[{meters,cents}]}
// zone: fester Betrag je Lieferort. distance: Staffel „bis x km“. Die Entfernung je Ort dient in beiden Fällen als Vorschlag.
const int=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
const MAX_METERS=100000,MAX_PAY=20000;
function checkPay(raw){
 if(!["zone","distance"].includes(raw?.mode))fail("Bitte wählen, wonach sich die Vergütung richtet.");
 const zones={};
 for(const [k,z] of Object.entries(raw.zones||{}).slice(0,100)){
  const n=text(k,"Ort",1,60),meters=z?.meters??null,cents=z?.cents??null;
  if(meters!==null&&!int(meters,100,MAX_METERS))fail(`${n}: Bitte eine Entfernung von 0,1 bis 100 km eintragen.`);
  if(cents!==null&&!int(cents,0,MAX_PAY))fail(`${n}: Bitte eine Vergütung bis 200 € eintragen.`);
  if(meters!==null||cents!==null)zones[n]={meters,cents};
 }
 const tiers=(Array.isArray(raw.tiers)?raw.tiers:[]).map(t=>{
  if(!int(t?.meters,100,MAX_METERS))fail("Staffel: Bitte jede Entfernung zwischen 0,1 und 100 km eintragen.");
  if(!int(t.cents,0,MAX_PAY))fail("Staffel: Bitte zu jeder Entfernung eine Vergütung bis 200 € eintragen.");
  return {meters:t.meters,cents:t.cents};
 }).sort((a,b)=>a.meters-b.meters);
 if(tiers.length>20)fail("Höchstens 20 Stufen.");
 if(tiers.some((t,i)=>i&&t.meters===tiers[i-1].meters))fail("Staffel: Eine Entfernung ist doppelt eingetragen.");
 if(raw.mode==="distance"&&!tiers.length)fail("Bitte mindestens eine Stufe eintragen.");
 if(raw.mode==="zone"&&!Object.values(zones).some(z=>z.cents!==null))fail("Bitte für mindestens einen Ort eine Vergütung eintragen.");
 return {mode:raw.mode,zones,tiers};
}
// Vorschlag für einen Auftrag. cents null = dafür ist nichts eingestellt
function quote(pay,zone,meters=null){
 const z=pay&&Object.hasOwn(pay.zones,zone)?pay.zones[zone]:null,m=meters??z?.meters??null;
 const cents=!pay?null:pay.mode==="zone"?z?.cents??null:m===null?null:pay.tiers.find(t=>m<=t.meters)?.cents??null;
 return {meters:m,cents};
}
// Von Hand angelegter Lieferauftrag
function checkManual(raw){
 const collectCents=raw?.collectCents??0;
 if(!int(collectCents,0,100000))fail("Zu kassieren: Bitte einen Betrag bis 1.000 € eintragen.");
 const dueAt=raw?.dueAt?new Date(raw.dueAt):null;
 if(dueAt&&!(Math.abs(dueAt-Date.now())<8*864e5))fail("Bitte eine gültige Lieferzeit wählen.");
 const plz=clean(raw?.plz);
 if(plz&&!/^\d{5}$/.test(plz))fail("Postleitzahl: Bitte 5 Ziffern eintragen.");
 return {contact:{name:text(raw?.name,"Name",2,80),phone:phone(raw?.phone),street:street(raw?.street),note:text(raw?.note,"Hinweis",0,300)},
  zone:text(raw?.zone,"Ort",2,60),plz,collectCents,dueAt};
}

// ---- Eingaben und Anzeige ----
const euro=c=>(c/100).toLocaleString("de-DE",{style:"currency",currency:"EUR"});
const km=m=>`${(m/1000).toLocaleString("de-DE",{maximumFractionDigits:1})} km`;
// "4,50" -> 450, leer -> null, sonst Fehler
function parse(v,label,unit){
 const s=String(v??"").replace(/\s|€|km/gi,"");
 if(!s)return null;
 if(!/^\d{1,4}([.,]\d{1,2})?$/.test(s))fail(`${label}: Bitte eine Zahl wie 4,50 eintragen.`);
 return Math.round(Number(s.replace(",","."))*unit);
}
const parseEuro=(v,label="Betrag")=>parse(v,label,100),parseKm=(v,label="Entfernung")=>parse(v,label,1000);
const input=(v,unit)=>v==null?"":(v/unit).toLocaleString("de-DE",{useGrouping:false,minimumFractionDigits:unit===100?2:0,maximumFractionDigits:2});
const route=(address,vehicle)=>`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=${vehicle==="bike"?"bicycling":"driving"}`;

const api={STATUS,ACTIVE,DRIVER,VEHICLE,DOC,METHOD,ONLINE_HOURS,MAX_BYTES,MIN_PASSWORD,TERMS,MAX_PAY,MAX_METERS,docsFor,clean,email,checkApplication,checkPassword,checkPay,quote,checkManual,euro,km,parseEuro,parseKm,input,route};
root.PiDriver=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(globalThis);
