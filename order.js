/* Bestellungen: gemeinsame Regeln für Warenkorb (warenkorb.js), Admin-Panel (admin-orders.js) und die
   Schnittstellen unter netlify/functions. Der Browser zeigt damit Preise an; verbindlich rechnet der Server
   mit denselben Funktionen und den Preisen aus der Datenbank. Alle Beträge in Cent. */
(root=>{
"use strict";
const node=typeof module!=="undefined"&&module.exports;
const M=node?require("./menu.js"):root.PiMenu,R=node?require("./restaurant.js"):root.PiRestaurant;

const STATUS={new:"Neu",confirmed:"Bestätigt",preparing:"In Zubereitung",ready:"Bereit",on_the_way:"Unterwegs",completed:"Abgeschlossen",cancelled:"Storniert"};
const ACTIVE=["new","confirmed","preparing","ready","on_the_way"];
const MAX_LINES=40,MAX_QTY=50,MAX_COMMENT=500;

// Erlaubte nächste Schritte, der übliche zuerst
function next(o){
 return {new:["confirmed","cancelled"],confirmed:["preparing","ready","cancelled"],preparing:["ready","cancelled"],
  ready:o.mode==="delivery"?["on_the_way","cancelled"]:["completed","cancelled"],on_the_way:["completed","cancelled"],completed:["cancelled"],cancelled:[]}[o.status]||[];
}

const fail=(t,code="INVALID_ORDER")=>{throw Object.assign(new Error(t),{code});};
const clean=v=>String(v??"").replace(/[\s\u0000-\u001f]+/g," ").trim();
function text(v,label,min,max){
 const s=clean(v);
 if(s.length<min)fail(`${label}: Bitte ausfüllen.`);
 if(s.length>max)fail(`${label}: Höchstens ${max} Zeichen.`);
 return s;
}

function find(cats,priceId){
 for(const c of cats)for(const p of c.products)for(const r of p.prices)if(r.id===priceId)return {c,p,r};
 return null;
}
const extrasFor=(c,sizeId)=>c.extras.filter(e=>e.sizeId===null||e.sizeId===sizeId);

// {priceId,qty,extras:[{id,text}],note} -> geprüfte Position mit Namen und Preisen aus der Speisekarte
function orderLine(cats,raw){
 const hit=find(cats,raw?.priceId);
 if(!hit)fail("Ein Gericht in deinem Warenkorb gibt es nicht mehr. Bitte entferne es.","ITEM_GONE");
 const {c,p,r}=hit,size=c.sizes.find(s=>s.id===r.sizeId),once=new Set(),name=M.plain(p.name);
 if(!Number.isInteger(raw.qty)||raw.qty<1||raw.qty>MAX_QTY)fail(`${name}: Bitte eine Menge von 1 bis ${MAX_QTY} wählen.`);
 const list=Array.isArray(raw.extras)?raw.extras:[];
 if(list.length>15)fail(`${name}: Höchstens 15 Extras.`);
 const extras=list.map(e=>{
  const x=extrasFor(c,r.sizeId).find(x=>x.id===e?.id);
  if(!x)fail(`${name}: Ein Extra gibt es nicht mehr. Bitte bearbeite das Gericht.`,"ITEM_GONE");
  if(!x.perItem){if(once.has(x.id))fail(`${name}: Ein Extra ist doppelt gewählt.`);once.add(x.id);}
  return {id:x.id,label:x.label,cents:x.cents,text:x.perItem?text(e.text,`${name}, Extra-Zutat`,2,40):""};
 });
 const unit=r.cents+extras.reduce((a,e)=>a+e.cents,0);
 return {priceId:r.id,productId:p.id,number:p.number,name:p.name,category:c.name,size:size?M.sizeName(size.label):/\d ?cm/.test(c.subtitle)?`${c.name} ${M.plain(c.subtitle)}`:"",
  baseCents:r.cents,extras,note:text(raw.note,`${name}, Wunsch`,0,140),qty:raw.qty,unitCents:unit,cents:unit*raw.qty};
}
const extraText=e=>e.text?`${e.text} (${M.plain(e.label)})`:M.plain(e.label).replace(/^Auf Wunsch (auch )?/,"");

// Vollständige Bestellung prüfen. R muss vorher mit den gespeicherten Einstellungen konfiguriert sein.
function checkOrder(raw,cats,now=new Date()){
 const list=Array.isArray(raw?.items)?raw.items:[];
 if(!list.length)fail("Dein Warenkorb ist leer.");
 if(list.length>MAX_LINES)fail(`Höchstens ${MAX_LINES} verschiedene Positionen. Bitte ruf uns für große Bestellungen an.`);
 const items=list.map(x=>orderLine(cats,x)),goodsCents=items.reduce((a,x)=>a+x.cents,0);
 const mode=raw.mode;
 if(!["pickup","delivery"].includes(mode))fail("Bitte Abholung oder Lieferung wählen.");
 const name=text(raw.name,"Name",2,80),phone=text(raw.phone,"Telefonnummer",1,30),email=text(raw.email,"E-Mail-Adresse",0,120).toLowerCase();
 if(!/^\+?[\d\s\/().-]+$/.test(phone)||phone.replace(/\D/g,"").length<6)fail("Telefonnummer: Bitte eine gültige Nummer eintragen, damit wir dich erreichen.");
 if(email&&!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/.test(email))fail("E-Mail-Adresse: Bitte prüfen oder leer lassen.");
 const note=text(raw.note,"Hinweis",0,300);
 let street="",zone="",plz="",feeCents=0;
 if(mode==="delivery"){
  const q=R.quote(raw.zone,goodsCents);
  if(!q)fail("Bitte deinen Ort auswählen.");
  if(!q.ok)fail(`Für die Lieferung fehlen noch ${M.euro(q.missing)}. Der Mindestbestellwert ist ${M.euro(R.DATA.minOrder)}.`);
  street=text(raw.street,"Straße und Hausnummer",3,100);
  if(!/\d/.test(street))fail("Straße und Hausnummer: Bitte auch die Hausnummer eintragen.");
  zone=q.zone;plz=R.DATA.zones.find(z=>z.name===zone).plz;feeCents=q.fee;
 }
 const kind=mode==="delivery"?"delivery":"open";
 let wantedAt=null;
 if(raw.time==null){
  if(!R.status(kind,now).on)fail(mode==="delivery"?"Gerade liefern wir nicht. Bitte wähle eine spätere Zeit.":"Wir haben gerade geschlossen. Bitte wähle eine spätere Zeit.","TIME_GONE");
 }else{
  // Etwas Luft, falls das Ausfüllen gedauert hat
  const day=R.slots(kind,now,R.LEAD[kind]-15).find(d=>d.date===raw.time.date);
  if(!day||!day.times.includes(raw.time.min))fail("Diese Zeit ist nicht mehr möglich. Bitte wähle eine andere.","TIME_GONE");
  wantedAt=R.instant(raw.time.date,raw.time.min);
 }
 const totalCents=goodsCents+feeCents;
 if(totalCents>100000)fail("Bestellungen über 1.000 € nehmen wir gern telefonisch an.");
 return {mode,name,phone,email,street,zone,plz,note,items,goodsCents,feeCents,totalCents,wantedAt};
}

const clock=d=>new Intl.DateTimeFormat("de-DE",{timeZone:R.TZ,hour:"2-digit",minute:"2-digit"}).format(new Date(d));
const dayOf=d=>R.dateKey(new Date(d));
// "18:30 Uhr", an anderen Tagen mit Datum
function when(d,now=new Date()){
 const x=`${clock(d)} Uhr`;
 return dayOf(d)===dayOf(now)?x:`${new Intl.DateTimeFormat("de-DE",{timeZone:R.TZ,weekday:"long",day:"numeric",month:"numeric"}).format(new Date(d))}, ${x}`;
}
// Nachricht an den Kunden; null = für diesen Schritt keine. rejected: abgelehnt, bevor sie bestätigt war.
function notice(o,kind){
 const eta=o.readyAt?`${o.mode==="delivery"?"Voraussichtlich bei dir":"Voraussichtlich fertig"}: ${when(o.readyAt)}.`:"";
 return {
  new:{title:"Bestellung eingegangen",body:"Wir prüfen deine Bestellung und melden uns gleich mit der Bestätigung."},
  confirmed:{title:"Bestellung bestätigt",body:eta},
  time:{title:"Neue Zeit für deine Bestellung",body:eta},
  ready:o.mode==="pickup"?{title:"Deine Bestellung ist abholbereit",body:`Bitte bar bezahlen: ${M.euro(o.totalCents)}.`}:null,
  on_the_way:{title:"Deine Bestellung ist unterwegs",body:`${eta} Bitte halte ${M.euro(o.totalCents)} bar bereit.`.trim()},
  cancelled:{title:"Deine Bestellung wurde storniert",body:o.reason?`Grund: ${o.reason}`:""},
  rejected:{title:"Wir können deine Bestellung leider nicht annehmen",body:o.reason?`Grund: ${o.reason}`:""}
 }[kind]||null;
}

// Bewertung: 1 bis 5 Sterne, Kommentar freiwillig, Name leer = Anonym
const canReview=o=>o.status==="completed"&&!o.review;
function checkReview(raw){
 const stars=raw?.stars;
 if(!Number.isInteger(stars)||stars<1||stars>5)fail("Bitte 1 bis 5 Sterne wählen.","INVALID_REVIEW");
 const comment=clean(raw.comment),name=clean(raw.name);
 if(comment.length>MAX_COMMENT)fail(`Kommentar: Höchstens ${MAX_COMMENT} Zeichen.`,"INVALID_REVIEW");
 if(name.length>30)fail("Name: Höchstens 30 Zeichen.","INVALID_REVIEW");
 if(/[@\d]|https?:|www\./i.test(name))fail("Name: Bitte nur einen Vornamen eintragen.","INVALID_REVIEW");
 return {stars,comment,name};
}
const starText=n=>"★★★★★☆☆☆☆☆".slice(5-n,10-n);

const api={canReview,checkReview,starText,MAX_COMMENT,STATUS,ACTIVE,MAX_QTY,next,find,extrasFor,orderLine,extraText,checkOrder,clock,when,notice,clean};
root.PiOrder=api;
if(node)module.exports=api;
})(globalThis);
