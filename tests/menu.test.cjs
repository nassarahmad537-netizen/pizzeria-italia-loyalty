const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const M=require("../menu.js");
const throwsMsg=(f,re)=>assert.throws(f,e=>e.code==="INVALID_MENU"&&re.test(e.message));

test("Kennzeichen werden vom Text getrennt",()=>{
 assert.deepEqual(M.parts("Rind[2,3,4,7]- und Mais"),[{text:"Rind"},{codes:["2","3","4","7"]},{text:"- und Mais"}]);
 assert.equal(M.plain("Formvorderschinken[2,3,7,f,i]-Käse[1,g]-Röllchen"),"Formvorderschinken-Käse-Röllchen");
 assert.deepEqual(M.parts(""),[]);
});
test("Reihenfolge wie auf der Karte",()=>{
 const l=["100","","10a","9","10"].map((number,id)=>({id,number}));
 assert.deepEqual(l.sort(M.byNumber).map(x=>x.number),["9","10","10a","100",""]);
});
test("Produkt mit zwei Größen braucht zwei Preise",()=>{
 const sizes=[{id:1,label:"klein"},{id:2,label:"groß"}],p={number:" 2 ",name:" Pizza  Salami ",description:"mit Salami[2,3,4]",prices:[{sizeId:2,cents:800},{sizeId:1,cents:600}]};
 assert.deepEqual(M.checkProduct(p,sizes),{number:"2",name:"Pizza Salami",description:"mit Salami[2,3,4]",active:true,prices:[{sizeId:1,cents:600},{sizeId:2,cents:800}]});
 throwsMsg(()=>M.checkProduct({...p,prices:[p.prices[0]]},sizes),/Preis klein/);
});
test("Pizza Klein und Pizza Groß sind für Kunden eigene Kategorien",()=>{
 const cats=[{id:1,name:"Pizza",subtitle:"",note:"",sizes:[{id:1,label:"klein"},{id:2,label:"groß"}],extras:[{id:1,sizeId:1,cents:50},{id:2,sizeId:2,cents:100}],
   products:[{id:9,number:"2",prices:[{id:3,sizeId:1,cents:600},{id:4,sizeId:2,cents:800}]}]},
  {id:2,name:"Familienpizza",subtitle:"(ca. 40 cm)",note:"",sizes:[],extras:[],products:[{id:10,number:"60",prices:[{id:5,sizeId:null,cents:1400}]}]},
  {id:3,name:"Leer",subtitle:"",note:"",sizes:[],extras:[],products:[]}];
 const s=M.sections(cats);
 assert.deepEqual(s.map(x=>x.name),["Pizza Klein – 24 cm","Pizza Groß – 30 cm","Familienpizza"]);
 assert.deepEqual(s.map(x=>x.products.map(p=>[p.id,p.prices.map(r=>[r.id,r.cents])])),[[[9,[[3,600]]]],[[9,[[4,800]]]],[[10,[[5,1400]]]]]);
 assert.deepEqual(s.map(x=>x.extras.map(e=>e.cents)),[[50],[100],[]]);
});
test("Ungültige Angaben werden abgelehnt",()=>{
 const p={number:"1",name:"Pizza",prices:[{sizeId:null,cents:550}]};
 assert.equal(M.checkProduct(p,[]).prices[0].cents,550);
 for(const cents of [NaN,-1,5.5,"550",60000,undefined])throwsMsg(()=>M.checkProduct({...p,prices:[{sizeId:null,cents}]},[]),/Preis/);
 throwsMsg(()=>M.checkProduct({...p,name:"  "},[]),/Name/);
 throwsMsg(()=>M.checkProduct({...p,number:"abc"},[]),/Nummer/);
 throwsMsg(()=>M.checkProduct({...p,description:"Käse[1,z]"},[]),/„z“/);
 throwsMsg(()=>M.checkProduct({...p,description:"Käse[1,g"},[]),/Klammer/);
});
test("Startbestand: 137 Produkte, nur bekannte Kennzeichen",()=>{
 const dir=path.join(__dirname,"../netlify/database/migrations"),sql=fs.readFileSync(path.join(dir,fs.readdirSync(dir).find(d=>d.endsWith("_seed_menu")),"migration.sql"),"utf8");
 const rows=[...sql.split("INSERT INTO menu_products")[1].split("INSERT INTO menu_prices")[0].matchAll(/^  \('([^']+)', '(\d+)', '([^']+)', '([^']*)'\)/gm)];
 assert.equal(rows.length,137);
 for(const [,,number,name,description] of rows)assert.doesNotThrow(()=>M.checkProduct({number,name,description,prices:[{sizeId:null,cents:0}]},[]),number);
 const prices=[...sql.split("INSERT INTO menu_prices")[1].matchAll(/\('(\d+)', ('klein'|'groß'|NULL), (\d+)\)/g)];
 assert.equal(prices.length,41*2+96);
});
test("Extra-Preise je Kategorie laut Betreiber",()=>{
 const dir=path.join(__dirname,"../netlify/database/migrations"),sql=fs.readFileSync(path.join(dir,fs.readdirSync(dir).find(d=>d.endsWith("_add_extra_prices")),"migration.sql"),"utf8");
 const got={};for(const [,c,l,n] of sql.matchAll(/^  \('([^']+)', '([^']+)', (\d+), \d\)/gm))(got[c]??={})[l]=Number(n);
 const one={"Extra Zutaten":100},meat={...one,"Extra Zutaten: Fleisch":200};
 assert.deepEqual(got,{"Pizza Calzone":meat,Rollos:meat,Kebab:{"Extra Zutaten":50},"Italia Grill-Spezialitäten":one,Schnitzel:one,Baguettes:one,Nudelgerichte:one,"XL-Burger":one,"Italia Spezial":one,Salate:one,Beilagen:one,"Für den kleinen Hunger":one});
});
