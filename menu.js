/* Speisekarte: gemeinsame Regeln für Kundenansicht (speisekarte.js), Admin-Panel (admin-menu.js)
   und die Schnittstelle netlify/functions/menu.mts. Die Produkte selbst stehen in der Datenbank (db/schema.ts).
   Alle Beträge in Cent. Zusatzstoffe und Allergene stehen im Text in eckigen Klammern: Salami[2,3,4]. */
(root=>{
"use strict";
// Wortlaut der gedruckten Speisekarte
const ADDITIVES={1:"Mit Farbstoff",2:"Mit Konservierungsstoff",3:"mit Antioxidationsmittel",4:"Mit Geschmacksverstärker",5:"Geschwefelt",6:"Geschwärzt",7:"Gewachst",8:"Mit Phosphat",9:"Mit Süßungsmittel(n)",10:"Enthält eine Phenylalaninquelle",11:"Mit Süßungsmittel (mehr als 1000 g/kg/kann bei übermäßigem Verzehr abführend wirken)",12:"Mit Farbstoff (Kann Aktivität und Aufmerksamkeit bei Kindern beeinträchtigen)",13:"Koffeinhaltig",14:"Erhöhter Koffeingehalt",15:"Chininhaltig",16:"Mit Milcheiweiß",17:"Genetisch verändert"};
const ALLERGENS={a:"Glutenhaltig / enthält Weizen",b:"Krebstiere",c:"Eier",d:"Fische",e:"Erdnüsse",f:"Sojabohnen",g:"Milch/Laktose",h:"Schalenfrüchte",i:"Sellerie",j:"Senf",k:"Sesamsamen",l:"Schwefeldioxid/Sulphit",m:"Lupinen",n:"Weichtiere"};
const codeName=c=>ADDITIVES[c]||ALLERGENS[c]||null;

// "Salami[2,3,4] und Mais" -> [{text:"Salami"},{codes:["2","3","4"]},{text:" und Mais"}]
function parts(s){
 return String(s||"").split(/(\[[^\[\]]*\])/).filter(Boolean).map(x=>x[0]==="["&&x.endsWith("]")?{codes:x.slice(1,-1).split(",").map(c=>c.trim())}:{text:x});
}
const plain=s=>parts(s).map(p=>p.text||"").join("");
const euro=c=>(c/100).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";
// Reihenfolge wie auf der Karte: 9 vor 10, 10 vor 10a, ohne Nummer ans Ende
function byNumber(a,b){
 const n=x=>/^\d/.test(x.number)?parseInt(x.number,10):Infinity;
 const x=n(a),y=n(b);
 return x===y?a.number.localeCompare(b.number,"de")||a.id-b.id:x<y?-1:1;
}

// Durchmesser laut Betreiber; auf der gedruckten Karte steht nur „klein“ und „groß“
const SIZE_NAMES={klein:"Klein – 24 cm","groß":"Groß – 30 cm"};
const sizeName=l=>SIZE_NAMES[l]||l;
// Kategorien für Kunden: je Größe eine eigene („Pizza Klein – 24 cm“). Gespeichert bleibt jede Pizza
// ein einziges Produkt mit einem Preis je Größe, die IDs für den Warenkorb ändern sich nicht.
function sections(cats){
 return cats.flatMap(c=>(c.sizes.length?c.sizes:[null]).map(s=>{
  const id=s?s.id:null;
  return {key:s?`${c.id}-${s.id}`:String(c.id),name:s?`${c.name} ${sizeName(s.label)}`:c.name,subtitle:c.subtitle,note:c.note,
   extras:c.extras.filter(e=>e.sizeId===null||e.sizeId===id),
   products:c.products.map(p=>({...p,prices:p.prices.filter(r=>r.sizeId===id)})).filter(p=>p.prices.length)};
 })).filter(x=>x.products.length);
}

// ---- Prüfung vor dem Speichern (Admin-Panel und Server gleich) ----
const fail=t=>{throw Object.assign(new Error(t),{code:"INVALID_MENU"});};
function text(v,label,max,required){
 const s=String(v??"").replace(/\s+/g," ").trim();
 if(required&&!plain(s).trim())fail(`${label}: Bitte ausfüllen.`);
 if(s.length>max)fail(`${label}: Höchstens ${max} Zeichen.`);
 for(const p of parts(s)){
  if(p.text&&/[\[\]]/.test(p.text))fail(`${label}: Eine eckige Klammer ist nicht geschlossen.`);
  const bad=p.codes?.find(c=>!codeName(c));
  if(bad!==undefined)fail(`${label}: Das Kennzeichen „${bad}“ gibt es nicht. Erlaubt sind 1 bis 17 und a bis n, zum Beispiel Salami[2,3,4].`);
 }
 return s;
}
function price(v,label="Preis"){
 if(!Number.isInteger(v)||v<0||v>50000)fail(`${label}: Bitte einen Betrag zwischen 0 und 500 € eintragen.`);
 return v;
}
// sizes: Größen der Kategorie. Jede Größe braucht genau einen Preis, ohne Größen genau einer mit sizeId null.
function checkProduct(raw,sizes){
 const number=String(raw?.number??"").trim();
 if(number&&!/^\d{1,4}[a-z]?$/.test(number))fail("Nummer: Bitte eine Zahl eintragen, zum Beispiel 42 oder 42a.");
 const want=sizes.length?sizes:[{id:null,label:""}],given=Array.isArray(raw?.prices)?raw.prices:[];
 return {number,name:text(raw?.name,"Name",80,true),description:text(raw?.description,"Beschreibung",400),active:raw?.active!==false,
  prices:want.map(s=>({sizeId:s.id,cents:price(given.find(p=>(p?.sizeId??null)===s.id)?.cents,s.label?`Preis ${s.label}`:"Preis")}))};
}
const checkCategory=raw=>({name:text(raw?.name,"Name der Kategorie",60,true),subtitle:text(raw?.subtitle,"Zusatz",40),note:text(raw?.note,"Hinweis",300),active:raw?.active!==false});
const checkExtra=raw=>({label:text(raw?.label,"Zusatz",80,true),cents:price(raw?.cents,"Zusatzpreis")});

const api={ADDITIVES,ALLERGENS,codeName,parts,plain,euro,byNumber,sizeName,sections,checkProduct,checkCategory,checkExtra};
root.PiMenu=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(globalThis);
