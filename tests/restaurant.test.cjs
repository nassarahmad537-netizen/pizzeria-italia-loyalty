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
