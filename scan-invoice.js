/* Kartenscan mit automatischer Rechnungsnummer, für den Mitarbeiterbereich (index.html) und das Admin-Panel.
   Nummer und Stempel entstehen zusammen auf dem Server (netlify/functions/invoices.mts). */
window.PiInvoice=(()=>{
"use strict";
let last=null; // Wiederholung nach Verbindungsabbruch: gleicher Vorgang, gleiche Nummer
async function call(db,method,path,body){
 const {data:{session}}=await db.auth.getSession();
 if(!session)throw new Error("LOGIN_REQUIRED");
 const r=await fetch("/api/invoices"+path,{method,cache:"no-store",headers:{authorization:"Bearer "+session.access_token,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 let d=null;try{d=await r.json();}catch{}
 if(!r.ok)throw Object.assign(new Error(d?.message||`Der Server ist nicht erreichbar (${r.status}).`),{status:r.status});
 return d;
}
async function stamp(db,{token,amount,orderId}){
 if(orderId)return call(db,"POST","/scan",{token,orderId});
 const cents=Math.round(amount*100),key=`${token}|${cents}`;
 if(last?.key!==key)last={key,id:crypto.randomUUID()};
 try{const r=await call(db,"POST","/scan",{token,amountCents:cents,requestId:last.id});last=null;return r;}
 catch(e){if(e.status&&e.status<500)last=null;throw e;}
}
// Auswahl der heutigen Online-Abholungen: Der Kauf hat dann schon eine Rechnung und zählt nicht doppelt
async function pickups(db,select,box){
 let list=[];
 try{list=(await call(db,"GET","/pickups")).pickups;}catch{}
 select.replaceChildren(new Option("Nein, normaler Einkauf",""),...list.map(o=>new Option(`Nr. ${o.id}, ${o.name}, ${window.PiMenu.euro(o.totalCents)}`,o.id)));
 box.classList.toggle("hidden",!list.length);
 select.dispatchEvent(new Event("change"));
}
return {call,stamp,pickups};
})();
