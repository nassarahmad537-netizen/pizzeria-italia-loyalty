const test=require("node:test"),assert=require("node:assert/strict");
const R=require("../restaurant.js"),O=require("../order.js");
const cats=[
 {id:1,name:"Pizza",sizes:[{id:1,label:"klein"},{id:2,label:"groß"}],extras:[{id:1,sizeId:1,perItem:true,label:"Extra Zutaten",cents:50},{id:2,sizeId:2,perItem:true,label:"Extra Zutaten",cents:100}],products:[{id:7,number:"2",name:"Pizza Salami[2,3]",prices:[{id:11,sizeId:1,cents:650},{id:12,sizeId:2,cents:850}]}]},
 {id:9,name:"Nudeln",sizes:[],extras:[{id:5,sizeId:null,perItem:false,label:"überbacken",cents:100}],products:[{id:8,number:"150",name:"Rigatoni",prices:[{id:20,sizeId:null,cents:900}]}]}];
const at=s=>new Date(s);
const open=at("2026-12-29T18:00:00Z"); // Dienstag 19:00 Uhr, geöffnet
const base={mode:"pickup",name:"Mia Muster",phone:"04489 123456",items:[{priceId:12,qty:2,extras:[{id:2,text:"Mais"},{id:2,text:"Ananas"}]}],time:null};
const code=c=>e=>e.code===c;

test("Preis: Grundpreis plus Extras mal Menge, Größe bestimmt den Extrapreis",()=>{
 const o=O.checkOrder(base,cats,open);
 assert.equal(o.items[0].unitCents,1050);assert.equal(o.totalCents,2100);assert.equal(o.items[0].size,"Groß – 30 cm");
 assert.equal(O.orderLine(cats,{priceId:11,qty:1,extras:[{id:1,text:"Mais"}]}).cents,700);
 assert.throws(()=>O.orderLine(cats,{priceId:11,qty:1,extras:[{id:2,text:"Mais"}]}),code("ITEM_GONE"));
});
test("Preise und Mengen aus dem Browser zählen nicht",()=>{
 assert.equal(O.orderLine(cats,{priceId:20,qty:1,cents:1,unitCents:1}).cents,900);
 for(const qty of [0,-1,1.5,"2",51])assert.throws(()=>O.orderLine(cats,{priceId:20,qty}),code("INVALID_ORDER"));
 assert.throws(()=>O.orderLine(cats,{priceId:20,qty:1,extras:[{id:5},{id:5}]}),code("INVALID_ORDER"));
 assert.throws(()=>O.orderLine(cats,{priceId:999,qty:1}),code("ITEM_GONE"));
});
test("Lieferung: Gebühr, Mindestbestellwert, Adresse",()=>{
 const d={...base,mode:"delivery",zone:"Barßel",street:"Hauptstraße 1"};
 const o=O.checkOrder(d,cats,open);
 assert.deepEqual([o.feeCents,o.totalCents,o.plz],[300,2400,"26676"]);
 assert.throws(()=>O.checkOrder({...d,items:[{priceId:20,qty:1}]},cats,open),/fehlen noch 6,00/);
 assert.throws(()=>O.checkOrder({...d,zone:"Berlin"},cats,open),/Ort/);
 assert.throws(()=>O.checkOrder({...d,street:"Hauptstraße"},cats,open),/Hausnummer/);
});
test("Zeiten: sofort nur geöffnet, sonst nur angebotene Zeiten",()=>{
 const mon=at("2026-12-28T18:00:00Z"); // Montag Ruhetag
 assert.throws(()=>O.checkOrder(base,cats,mon),code("TIME_GONE"));
 assert.equal(R.slots("open",mon)[0].label,"Morgen");
 assert.equal(R.slots("open",mon)[0].times[0],16*60+30);
 assert.equal(R.slots("delivery",mon)[0].times[0],17*60);
 const o=O.checkOrder({...base,time:{date:"2026-12-29",min:18*60}},cats,mon);
 assert.equal(o.wantedAt.toISOString(),"2026-12-29T17:00:00.000Z");
 assert.throws(()=>O.checkOrder({...base,time:{date:"2026-12-29",min:18*60+5}},cats,mon),code("TIME_GONE"));
 assert.equal(R.instant("2027-07-01",1080).toISOString(),"2027-07-01T16:00:00.000Z");
});
test("Kontakt wird geprüft",()=>{
 assert.throws(()=>O.checkOrder({...base,phone:"abc"},cats,open),/Telefonnummer/);
 assert.throws(()=>O.checkOrder({...base,name:" "},cats,open),/Name/);
 assert.throws(()=>O.checkOrder({...base,email:"x@y"},cats,open),/E-Mail/);
});
test("Statusfolge",()=>{
 assert.deepEqual(O.next({mode:"pickup",status:"ready"}),["completed","cancelled"]);
 assert.deepEqual(O.next({mode:"delivery",status:"ready"}),["on_the_way","cancelled"]);
 assert.deepEqual(O.next({status:"cancelled"}),[]);
});
test("Bewertung: Sterne, Kommentar und Name werden geprüft",()=>{
 assert.deepEqual(O.checkReview({stars:4,comment:"  Sehr\n gut ",name:" Mia "}),{stars:4,comment:"Sehr gut",name:"Mia"});
 assert.deepEqual(O.checkReview({stars:1}),{stars:1,comment:"",name:""});
 for(const stars of [0,6,2.5,"5",null,undefined])assert.throws(()=>O.checkReview({stars}),code("INVALID_REVIEW"));
 assert.throws(()=>O.checkReview({stars:5,comment:"x".repeat(501)}),code("INVALID_REVIEW"));
 for(const name of ["x".repeat(31),"mia@example.com","0171 2345","www.x"])assert.throws(()=>O.checkReview({stars:5,name}),code("INVALID_REVIEW"));
 assert.equal(O.starText(3),"★★★☆☆");
});
test("Bewerten nur nach Abschluss und nur einmal",()=>{
 for(const status of ["new","confirmed","preparing","ready","on_the_way","cancelled"])assert.equal(O.canReview({status}),false);
 assert.equal(O.canReview({status:"completed",review:null}),true);
 assert.equal(O.canReview({status:"completed",review:{stars:5}}),false);
});
