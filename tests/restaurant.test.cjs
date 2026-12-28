// Ausführen: node --test tests/restaurant.test.cjs
const test=require("node:test"),a=require("node:assert/strict");
const R=require("../restaurant.js");
const at=s=>new Date(s);

test("Öffnungszeiten je Wochentag",()=>{
 a.deepEqual(R.status("open",at("2027-01-11T18:00+01:00")),{on:false,day:"morgen",from:"16:00"}); // Montag
 a.deepEqual(R.status("open",at("2027-01-12T15:59+01:00")),{on:false,day:"heute",from:"16:00"});
 a.deepEqual(R.status("open",at("2027-01-12T16:00+01:00")),{on:true,until:"22:00"});
 a.deepEqual(R.status("open",at("2027-01-12T22:00+01:00")),{on:false,day:"morgen",from:"16:00"});
 a.deepEqual(R.status("open",at("2027-01-16T12:00+01:00")),{on:true,until:"22:00"}); // Samstag
 a.deepEqual(R.status("open",at("2027-01-17T22:30+01:00")),{on:false,day:"Dienstag",from:"16:00"}); // Sonntagabend
});
test("Lieferzeiten beginnen werktags erst um 17 Uhr",()=>{
 a.equal(R.status("delivery",at("2027-01-12T16:30+01:00")).from,"17:00");
 a.equal(R.status("delivery",at("2027-01-12T17:00+01:00")).on,true);
 a.equal(R.status("delivery",at("2027-01-16T12:00+01:00")).on,true);
});
test("Feiertage öffnen um 12 Uhr, auch montags",()=>{
 a.equal(R.status("open",at("2027-01-01T12:30+01:00")).on,true);  // Neujahr, Freitag
 a.equal(R.status("open",at("2027-03-29T13:00+02:00")).on,true);  // Ostermontag
 a.equal(R.status("delivery",at("2027-03-29T13:00+02:00")).on,false);
 a.equal(R.holiday(new Date("2027-05-06T00:00Z")),"Christi Himmelfahrt");
 a.equal(R.holiday(new Date("2027-05-17T00:00Z")),"Pfingstmontag");
 a.equal(R.holiday(new Date("2027-10-31T00:00Z")),"Reformationstag");
});
test("Deutsche Zeit gilt auch auf Geräten im Ausland und im Sommer",()=>{
 a.equal(R.status("open",at("2027-07-13T14:00:00Z")).on,true);
 a.equal(R.status("open",at("2027-07-13T13:59:00Z")).on,false);
});
test("Liefergebiet",()=>{
 const n=t=>R.findZones(t).map(z=>z.name);
 a.deepEqual(n("26689"),["Augustfehn","Apen","Godensholt"]);
 a.deepEqual(n("26689 Augustfehn II"),["Augustfehn"]);
 a.deepEqual(n("barssel"),["Barßel"]);
 a.deepEqual(n("BARSSEL"),["Barßel"]);
 a.deepEqual(n("Barßel"),["Barßel"]);
 a.deepEqual(n("26847"),["Detern"]);
 a.deepEqual(n("26689 Detern"),[]);
 a.deepEqual(n("Oldenburg"),[]);
 a.deepEqual(n("26121"),[]);
 a.deepEqual(n("ap"),[]);
});
test("Gebühr und Mindestbestellwert",()=>{
 a.deepEqual(R.DATA.zones.map(z=>z.fee),[200,200,250,300,300,300,300,300]);
 a.deepEqual(R.quote("Detern",1499),{zone:"Detern",fee:250,goods:1499,total:1749,ok:false,missing:1});
 a.equal(R.quote("Augustfehn",1500).ok,true);
 a.equal(R.quote("Augustfehn",1500).total,1700);
 a.equal(R.quote("Oldenburg",3000),null);
});

// ---- Einstellungen aus dem Admin-Panel ----
const h=n=>n*60;
const withSettings=(s,fn)=>{try{a.equal(R.configure(s),true);fn();}finally{R.configure(null);}};
test("Wochentage, Ruhetage und Lieferzeiten sind änderbar",()=>withSettings({
 open:[null,[h(11),h(24)],[h(17),h(21)],null,null,null,null],delivery:[null,[h(12),h(20)],null,null,null,null,null]
},()=>{
 a.deepEqual(R.status("open",at("2027-01-11T23:30+01:00")),{on:true,until:"24:00"});
 a.deepEqual(R.status("open",at("2027-01-12T21:00+01:00")),{on:false,day:"Montag",from:"11:00"});
 a.deepEqual(R.status("delivery",at("2027-01-12T18:00+01:00")),{on:false,day:"Montag",from:"12:00"});
}));
test("Feiertage: allgemein, einzeln und mit eigener Lieferzeit",()=>withSettings({
 holidayOpen:[h(13),h(20)],holidayDelivery:[h(14),h(19)],holidays:{"1. Weihnachtstag":null,"Heiligabend":[h(12),h(15)]}
},()=>{
 a.equal(R.status("open",at("2027-03-29T12:30+02:00")).from,"13:00");
 a.equal(R.status("delivery",at("2027-03-29T14:00+02:00")).on,true); // Ostermontag, trotz Ruhetag am Montag
 a.deepEqual(R.status("open",at("2027-12-24T12:30+01:00")),{on:true,until:"15:00"});
 a.deepEqual(R.status("delivery",at("2027-12-24T12:30+01:00")),{on:false,day:"Sonntag",from:"14:00"});
 a.equal(R.status("open",at("2027-12-25T14:00+01:00")).on,false);
 a.deepEqual(R.upcomingHolidays(at("2027-12-23T10:00+01:00"),5).map(x=>[x.name,x.hours]),
  [["Heiligabend",[h(12),h(15)]],["1. Weihnachtstag",null],["2. Weihnachtstag",[h(13),h(20)]]]);
}));
test("Von Hand geschlossen oder geöffnet",()=>{
 const di="2027-01-12T18:00+01:00",mo="2027-01-11T18:00+01:00";
 withSettings({override:{mode:"closed",day:"2027-01-12"}},()=>{
  a.deepEqual(R.status("open",at(di)),{on:false,day:"morgen",from:"16:00"});
  a.equal(R.status("delivery",at(di)).on,false);
  a.equal(R.status("open",at("2027-01-13T18:00+01:00")).on,true); // gilt nur für diesen Tag
 });
 withSettings({override:{mode:"closed",day:null}},()=>a.deepEqual(R.status("open",at(di)),{on:false}));
 withSettings({override:{mode:"open",day:"2027-01-11"}},()=>{
  a.deepEqual(R.status("open",at(mo)),{on:true});
  a.equal(R.status("delivery",at(mo)).on,false);
  a.equal(R.status("open",at("2027-01-12T15:00+01:00")).on,false);
 });
});
test("Vorübergehende Schließung",()=>{
 withSettings({closure:{from:"2027-01-12",to:"2027-01-31",note:"Betriebsferien."}},()=>{
  a.deepEqual(R.status("open",at("2027-01-12T18:00+01:00")),{on:false,day:"Dienstag, 2.2.",from:"16:00"});
  a.equal(R.status("delivery",at("2027-01-20T18:00+01:00")).on,false);
  a.equal(R.closureNotice(at("2027-01-12T18:00+01:00")).text,"Vorübergehend geschlossen bis einschließlich 31.1.2027. Betriebsferien.");
  a.equal(R.closureNotice(at("2027-01-05T18:00+01:00")).active,false);
  a.equal(R.closureNotice(at("2026-12-01T18:00+01:00")),null);
  a.equal(R.closureNotice(at("2027-02-01T00:10+01:00")),null);
 });
 withSettings({closure:{from:"2027-01-12",to:null}},()=>a.deepEqual(R.status("open",at("2027-01-12T18:00+01:00")),{on:false}));
});
test("Ungültige Einstellungen werden abgelehnt und ändern nichts",()=>{
 const z={name:"Apen",plz:"26689",fee:200};
 for(const s of [
  {open:[1,2]},{open:Array(7).fill([h(20),h(10)])},{open:Array(7).fill([NaN,h(10)])},
  {delivery:Array(7).fill([h(8),h(22)])},{minOrder:-1},{minOrder:NaN},{zones:[]},{zones:[z,{...z,name:"apen "}]},
  {zones:[{...z,plz:"123"}]},{zones:[{...z,fee:1.5}]},{zones:[{...z,name:""}]},{holidays:{Ostern:null}},
  {closure:{from:"2027-02-31"}},{closure:{from:"2027-02-10",to:"2027-02-01"}},{override:{mode:"x"}},{holidayDelivery:"nie"}
 ]){a.throws(()=>R.check(s),{code:"INVALID_SETTINGS"},JSON.stringify(s));a.equal(R.configure(s),false);}
 a.equal(R.DATA.minOrder,1500);
 a.equal(R.check({zones:[z,{name:"Neuer Ort",plz:"26000",fee:0}],minOrder:2000}).zones.length,2);
});
