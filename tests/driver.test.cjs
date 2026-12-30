const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const D=require("../driver.js");
const person={name:"Maria Muster",phone:"0170 5551234",email:"Maria@Example.de",street:"Weg 1",plz:"26689",city:"Apen",vehicle:"car",privacy:true,terms:true};
const bad=(f,re)=>assert.throws(f,e=>e.code==="INVALID"&&re.test(e.message));

test("Bewerbung: vollständige Angaben, beide Zustimmungen",()=>{
 assert.equal(D.checkApplication(person).email,"maria@example.de");
 bad(()=>D.checkApplication({...person,name:"Maria"}),/Nachname/);
 bad(()=>D.checkApplication({...person,street:"Weg"}),/Hausnummer/);
 bad(()=>D.checkApplication({...person,plz:"2668"}),/Postleitzahl/);
 bad(()=>D.checkApplication({...person,vehicle:"toString"}),/Fahrzeug/);
 bad(()=>D.checkApplication({...person,privacy:"true"}),/Datenschutz/);
 bad(()=>D.checkApplication({...person,terms:false}),/Vertragsbedingungen/);
 bad(()=>D.checkApplication(null),/Nachname/);
});
test("Nachweise je Fahrzeug",()=>{
 assert.deepEqual(D.docsFor("bike"),["insurance"]);
 assert.equal(D.docsFor("car").length,4);assert.equal(D.docsFor("scooter").length,4);
});
test("Ohne Einstellung gibt es keine Vergütung",()=>assert.deepEqual(D.quote(null,"Apen",3000),{meters:3000,cents:null}));
test("Vergütung nach Lieferort",()=>{
 const p=D.checkPay({mode:"zone",zones:{Apen:{meters:4000,cents:450},Detern:{meters:9000,cents:null}},tiers:[]});
 assert.deepEqual(D.quote(p,"Apen"),{meters:4000,cents:450});
 assert.deepEqual(D.quote(p,"Apen",7000),{meters:7000,cents:450});
 assert.equal(D.quote(p,"Detern").cents,null);
 assert.deepEqual(D.quote(p,"constructor"),{meters:null,cents:null});
});
test("Vergütung nach Entfernung: Grenze gehört zur Stufe, darüber nichts",()=>{
 const p=D.checkPay({mode:"distance",zones:{Apen:{meters:3000,cents:null}},tiers:[{meters:8000,cents:700},{meters:3000,cents:400}]});
 assert.equal(D.quote(p,"Apen").cents,400);assert.equal(D.quote(p,"Apen",3001).cents,700);assert.equal(D.quote(p,"Apen",8001).cents,null);
});
test("Ungültige Vergütung wird abgelehnt",()=>{
 bad(()=>D.checkPay({mode:"x"}),/wonach/);bad(()=>D.checkPay({mode:"distance",tiers:[]}),/Stufe/);bad(()=>D.checkPay({mode:"zone",zones:{}}),/mindestens einen Ort/);
 bad(()=>D.checkPay({mode:"zone",zones:{Apen:{cents:-1}}}),/Vergütung/);
 bad(()=>D.checkPay({mode:"distance",tiers:[{meters:3000,cents:1},{meters:3000,cents:2}]}),/doppelt/);
});
test("Eingaben: Kilometer und Beträge",()=>{
 assert.equal(D.parseEuro("4,50 €"),450);assert.equal(D.parseEuro("4.5"),450);assert.equal(D.parseEuro(""),null);assert.equal(D.parseKm("1,25"),1250);
 bad(()=>D.parseEuro("-3"),/Zahl/);bad(()=>D.parseEuro("abc"),/Zahl/);
 assert.equal(D.input(450,100),"4,50");assert.equal(D.input(1500,1000),"1,5");assert.equal(D.input(null,100),"");
});
test("Auftrag von Hand",()=>{
 const m={name:"Hans",phone:"04489 12345",street:"Weg 8",zone:"Apen",plz:"26689",note:"",collectCents:2450,dueAt:null};
 assert.equal(D.checkManual(m).contact.street,"Weg 8");
 bad(()=>D.checkManual({...m,collectCents:-1}),/kassieren/);bad(()=>D.checkManual({...m,dueAt:"2001-01-01"}),/Lieferzeit/);
});
test("Navigation: Adresse ist kodiert",()=>assert.match(D.route("Weg 8 & 9, Apen","bike"),/Weg%208%20%26%209%2C%20Apen&travelmode=bicycling$/));
test("Bestehendes bleibt unberührt: Migration legt nur eigene Tabellen an, Fahrercode schreibt keine Bestellungen",()=>{
 const root=path.join(__dirname,".."),own=/^(drivers|driver_\w+|deliveries|delivery_offers)$/;
 const sql=fs.readFileSync(path.join(root,"netlify/database/migrations/20261230024216_create_driver_system/migration.sql"),"utf8");
 for(const [,,t] of sql.matchAll(/(CREATE TABLE|ALTER TABLE|REFERENCES|INDEX "\w+" ON) "(\w+)"/g))assert.match(t,own);
 assert.doesNotMatch(sql,/\b(DROP|TRUNCATE|DELETE FROM|UPDATE "|INSERT INTO)/i);
 for(const f of ["functions/driver-apply","functions/driver-login","functions/driver-app","functions/driver-cleanup","functions/admin-drivers","functions/admin-deliveries","lib/drivers"])
  assert.doesNotMatch(fs.readFileSync(path.join(root,"netlify",f+".mts"),"utf8"),/\.(insert|update|delete)\((orders|orderEvents|invoices|orderOwners|reviews|orderConfig|staffDevices)\)|(update|insert into|delete from) (orders|order_|invoices|reviews)/);
});
