const test=require("node:test"),assert=require("node:assert/strict");
const now=Date.parse("2026-12-29T12:00:00Z"),ago=h=>new Date(now-h*36e5).toISOString();
const load=()=>import("../netlify/lib/new-customer.mts");

test("Neuer Kunde: bestätigtes, frisches Konto wird gemeldet",async()=>{
 const {isNewCustomer}=await load();
 assert.equal(isNewCustomer({id:"a",created_at:ago(1),email_confirmed_at:ago(0.1)},now),true);
 assert.equal(isNewCustomer({id:"a",created_at:ago(72),email_confirmed_at:ago(2)},now),true);
});
test("Unbestätigte, alte und unlesbare Konten lösen keine Meldung aus",async()=>{
 const {isNewCustomer}=await load();
 for(const u of [null,{},{id:"a",created_at:ago(1)},{id:"a",created_at:ago(1),email_confirmed_at:null},{id:"a",created_at:ago(48),email_confirmed_at:ago(47)},{id:"a",created_at:ago(24*30),email_confirmed_at:ago(1)},{created_at:ago(1),email_confirmed_at:ago(1)}])assert.equal(isNewCustomer(u,now),false);
});
