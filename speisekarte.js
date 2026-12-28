/* Speisekarte für Kunden. Daten: /api/menu, Regeln: menu.js. app.js ruft open() auf, sobald der Bereich sichtbar wird.
   Ein Tipp auf ein Gericht öffnet die Auswahl in warenkorb.js. */
window.PiMenuPage=(()=>{
"use strict";
const M=window.PiMenu;
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rich=s=>M.parts(s).map(p=>p.text?esc(p.text):`<sup title="${esc(p.codes.map(c=>`${c}: ${M.codeName(c)||"?"}`).join(", "))}">${esc(p.codes.join(","))}</sup>`).join("");
const CACHE="pi-menu";
let shown=null,loadedAt=0,busy=false,spy=null;

const dish=p=>`<li class="dish" data-product="${p.id}" data-no="${esc(p.number.toLowerCase())}"><span class="dish-no">${esc(p.number)}</span><div><h3>${rich(p.name)}</h3>${p.description?`<p>${rich(p.description)}</p>`:""}</div>${p.prices.map(r=>`<b class="dish-price" data-price="${r.id}">${M.euro(r.cents)}</b><button type="button" class="dish-add" data-add="${r.id}" aria-label="${esc(M.plain(p.name))} in den Warenkorb">+</button>`).join("")}</li>`;
const extra=e=>`<li class="dish extra"><span class="dish-no" aria-hidden="true">+</span><div><h3>${rich(e.label)}</h3>${e.perItem?"<p>Preis je Zutat</p>":""}</div><b class="dish-price">+${M.euro(e.cents)}</b></li>`;
function draw(cats){
 const list=M.sections(cats);
 $("menuCats").innerHTML=list.map(c=>`<button type="button" data-cat="${c.key}">${esc(M.plain(`${c.name} ${c.subtitle}`).trim())}</button>`).join("");
 $("menuList").innerHTML=list.map(c=>`<section class="mcat" id="mcat-${c.key}" data-cat="${c.key}">
<h2>${rich(c.name)}${c.subtitle?` <small>${rich(c.subtitle)}</small>`:""}</h2>${c.note?`<p class="mcat-note">${rich(c.note)}</p>`:""}
<ul>${c.extras.map(extra).join("")}${c.products.map(dish).join("")}</ul></section>`).join("");
 filter();watch();
}
// Kategorie markieren, die gerade oben im Bild steht
function watch(){
 spy?.disconnect();
 spy=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting)mark(e.target.dataset.cat);},{rootMargin:"-90px 0px -70% 0px"});
 document.querySelectorAll(".mcat").forEach(s=>spy.observe(s));
}
function mark(id){
 const nav=$("menuCats");
 nav.querySelectorAll("button").forEach(b=>{
  if(b.dataset.cat!==id){b.removeAttribute("aria-current");return;}
  if(b.hasAttribute("aria-current"))return;
  b.setAttribute("aria-current","true");
  nav.scrollTo({left:b.offsetLeft-nav.clientWidth/2+b.offsetWidth/2});
 });
}
function filter(){
 const q=$("menuSearch").value.toLowerCase().trim(),words=q.split(/\s+/).filter(Boolean),no=/^\d+[a-z]?$/.test(q);
 let n=0;
 document.querySelectorAll(".mcat").forEach(s=>{
  const cat=s.querySelector("h2").textContent.toLowerCase();let hits=0;
  s.querySelectorAll(".dish").forEach(d=>{
   const extra=d.classList.contains("extra");
   // Text ohne Kennzeichen durchsuchen, sonst stünde „2,3,4“ mitten im Wort
   d._text??=[...d.querySelectorAll("h3,p")].map(e=>{const x=e.cloneNode(true);x.querySelectorAll("sup").forEach(y=>y.remove());return x.textContent;}).join(" ").toLowerCase();
   const hit=!q||(!extra&&(no?d.dataset.no.startsWith(q):words.every(w=>d._text.includes(w)||cat.includes(w))));
   d.classList.toggle("hidden",!hit);if(hit&&!extra)hits++;
  });
  s.classList.toggle("hidden",!hits);n+=hits;
 });
 $("menuCats").classList.toggle("hidden",!!q);
 $("menuEmpty").classList.toggle("hidden",!shown||n>0);
 $("menuEmpty").textContent=q?`Nichts gefunden für „${$("menuSearch").value.trim()}“.`:"Die Speisekarte ist gerade leer.";
}
function take(cats){
 const t=JSON.stringify(cats);
 if(t===shown)return;
 shown=t;draw(cats);window.PiCart?.menu(cats);
}
async function sync(){
 if(busy)return;
 busy=true;$("menuFail").classList.add("hidden");$("menuWait").classList.toggle("hidden",!!shown);
 try{
  const r=await fetch("/api/menu",{cache:"no-store",signal:AbortSignal.timeout?.(12000)});
  if(!r.ok)throw new Error(r.status);
  const {categories}=await r.json();
  take(categories);loadedAt=Date.now();
  try{localStorage.setItem(CACHE,JSON.stringify(categories));}catch{}
 }catch{$("menuFail").classList.toggle("hidden",!!shown);}
 busy=false;$("menuWait").classList.add("hidden");
}
function open(){
 if(!shown)try{const c=JSON.parse(localStorage.getItem(CACHE));if(c)take(c);}catch{}
 if(Date.now()-loadedAt>60000)sync();
}
// Die ganze Zeile öffnet das Gericht; die Taste daneben ist für Tastatur und Vorlesehilfen
$("menuList").onclick=e=>{const p=e.target.closest(".dish")?.querySelector("[data-add]");if(p)window.PiCart?.add(Number(p.dataset.add));};
$("menuSearch").oninput=filter;
$("menuSearchForm").onsubmit=e=>{e.preventDefault();document.activeElement?.blur();};
$("menuRetry").onclick=sync;
$("menuCats").onclick=e=>{const b=e.target.closest("[data-cat]");if(b)$("mcat-"+b.dataset.cat).scrollIntoView();};
$("menuLegendBtn").onclick=()=>{$("menuLegend").open=true;$("menuLegend").scrollIntoView();};
const dl=o=>Object.entries(o).map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("");
$("menuLegendBody").innerHTML=`<h3>Zusatzstoffe</h3><dl>${dl(M.ADDITIVES)}</dl><h3>Allergene</h3><dl>${dl(M.ALLERGENS)}</dl>`;
return {open,rich,reload(){loadedAt=0;return sync();}};
})();
