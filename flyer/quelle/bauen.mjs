// Baut beide Flyerseiten aus inhalt.json. Aufruf siehe LIESMICH.md. Ergebnis im Arbeitsordner: Hintergrund (300 dpi), Vektorebene, Vorschau.
import {readFileSync,writeFileSync,mkdirSync,rmSync} from "node:fs";
import {pathToFileURL,fileURLToPath} from "node:url";
import {createRequire} from "node:module";
const hier=fileURLToPath(new URL(".",import.meta.url)),aus=process.argv[2],modus=process.argv[3]||"entwurf";
const {chromium}=createRequire(process.cwd()+"/")("playwright");
mkdirSync(aus,{recursive:true});
const D=JSON.parse(readFileSync(hier+"inhalt.json")),K=D.kopf;
// "Käse[1,g]" -> hochgestellte Kennzeichen, die nie allein in die nächste Zeile rutschen
const rich=t=>t.replace(/&/g,"&amp;").replace(/(\S+?)-?\[([^\]]+)\]([-,.]?)/g,(m)=>"<nobr>"+m.replace(/\[([^\]]+)\]/g,"<sup>$1</sup>")+"</nobr>");
const kat=n=>D.karte.find(k=>k.name===n);
const GR=`<div class="gr">${K.groessen.map(([a,b])=>`<span>${a}<b>${b}</b></span>`).join("")}</div>`;
const kopf=(k,gr)=>`<div class="kopf"><h2>${k.name}${k.zusatz?` <small>${k.zusatz}</small>`:""}</h2><i></i>${gr?`${GR}`:""}</div>`;
const hin=k=>k.hinweis.length?`<div class="hin">${k.hinweis.map(h=>`<div>${rich(h)}</div>`).join("")}</div>`:"";
// Kurze Zusätze stehen wie im Original neben dem Namen
const KURZ=new Set("2 4 10 61 62 121 122 124 180 190 202 203 204".split(" "));
const ger=(k,von=0,bis=1e9)=>k.gerichte.filter(g=>+g[0]>=von&&+g[0]<=bis).map(([n,name,d,...p])=>{
 const kurz=KURZ.has(n);
 return `<div class="g" data-n="${n}"><span class="n">${n}</span><span><b>${rich(name)}</b>${kurz&&d?` <span class="k">${rich(d)}</span>`:""}</span><span class="p">${p.map(x=>`<span>${x}</span>`).join("")}</span>${d&&!kurz?`<span class="d">${rich(d)}</span>`:""}</div>`}).join("");
const block=(n,gr)=>{const k=kat(n);return kopf(k,gr)+hin(k)+ger(k)};
const sp=(i,h)=>`<div class="sp" style="left:${10+105*i}mm">${h}</div>`;
const tri=`<i style="background:#159447"></i><i style="background:#fff"></i><i style="background:#d63b35"></i>`;
const svg=f=>readFileSync(hier+f,"utf8");
const insta=`<svg viewBox="0 0 24 24"><path fill="none" stroke="#f4f1e8" stroke-width="2" d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zM12 7.4a4.6 4.6 0 1 0 0 9.2a4.6 4.6 0 1 0 0-9.2z"/><circle cx="17.4" cy="6.6" r="1.3" fill="#f4f1e8"/></svg>`;
const fb=`<svg viewBox="0 0 24 24"><path fill="#f4f1e8" d="M5 1h14a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4h-3.3v-8.2h2.9l.5-3.4h-3.4V9.2c0-1 .5-1.9 2-1.9h1.5V4.4s-1.4-.2-2.7-.2c-2.800 0-4.600 1.700-4.600 4.700v2.500H8.800v3.400h3.100V23H5a4 4 0 0 1-4-4V5a4 4 0 0 1 4-4z"/></svg>`;
const bild=(f,x,y,w,h,pos,extra="")=>`<div style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;background-image:url(fotos/${f}.jpg);background-size:${pos};${extra}"></div>`;
const weich=(l,r,u)=>`-webkit-mask-image:linear-gradient(90deg,transparent,#000 ${l}%,#000 ${100-r}%,transparent),linear-gradient(#000 ${u}%,transparent 97%);`;

const aussen=`<div id="bg">
<div class="mische" style="left:0;top:0;width:108mm;height:60mm;background:url(fotos/baguette-pasta.jpg) 1mm -6mm/104mm auto;${weich(5,8,70)}"></div>
<div class="mische" style="left:103mm;top:0;width:112mm;height:60mm;background:url(fotos/burger.jpg) -2mm -11mm/112mm auto;${weich(12,12,68)}"></div>
<div class="mische" style="left:210mm;top:0;width:108mm;height:60mm;background:url(fotos/salat.jpg) 0 -11mm/108mm auto;${weich(14,2,62)}"></div>
<div style="left:318mm;top:0;width:108mm;height:128mm;background:linear-gradient(rgba(16,20,18,.62),rgba(16,20,18,0) 46mm),url(fotos/titel.jpg) 0 -36mm/108mm auto;-webkit-mask-image:linear-gradient(#000 70%,transparent 97%)"></div>
<div style="left:326mm;top:138mm;width:91mm;height:64.5mm;border-radius:4mm;background:#fffdf8"></div></div>
<div id="fg">${sp(0,block("Baguettes")+block("Nudelgerichte"))}${sp(1,block("XL-Burger")+block("Italia Spezial"))}
${sp(2,block("Salate")+block("Beilagen")+block("Für den kleinen Hunger")+`<div class="zus"><b>ZUSATZSTOFFE:</b> ${D.zusatzstoffe} <b>ALLERGENE:</b> ${D.allergene}</div>`)}
<div class="titel"><div class="logo">${svg("logo.svg")}</div>
<h1>Pizzeria Italia</h1><div class="trikolore" style="top:121mm">${tri}</div>
<p class="marken">${K.marken}</p><p class="adr">${K.adresse}</p>
<div class="app"><strong>${K.online}</strong><p>${K.onlineHinweis}</p>${K.wege.map(w=>`<div class="weg">${svg(w.qr)}<b>${w.titel}</b>${w.zeilen.map(z=>`<em>${z}</em>`).join("")}</div>`).join("")}</div>
<div class="tel"><small>${K.telefon[0]}</small><span>${K.telefon[1]}</span></div>
<div class="zeiten"><div><h3>Öffnungszeiten</h3>${K.oeffnung.map(([a,b])=>`<p><b>${a}</b> <span>${b}</span></p>`).join("")}</div><div><h3>Lieferservice</h3>${K.lieferung.map(([a,b])=>`<p><b>${a}</b> <span>${b}</span></p>`).join("")}</div></div>
<p class="liefer">${K.lieferkostenTitel}</p><div class="umkreis">${K.lieferkosten.map(([o,p])=>`<p>${o.join("<br>")} <b>${p}</b></p>`).join("")}</div><p class="kosten">${K.mindest}</p>
<div class="fuss">${insta}${fb}<span>${K.gueltig}</span></div></div></div>`;

const pz=kat("Pizza"),TEIL=24;
const innen=`<div id="bg"><div style="left:0;top:0;width:426mm;height:51mm;background:url(fotos/pizza-reihe.jpg) 0 -6mm/426mm auto"></div>
<div id="kebabbild" style="border-radius:4mm;background:url(fotos/kebab.jpg) 50% 46%/cover"></div></div>
<div id="fg"><div class="band">${tri}</div>
${sp(0,kopf(pz,true)+hin(pz)+ger(pz,1,TEIL))}${sp(1,`<div class="kopf"><h2>Pizza</h2><i></i>${GR}</div>`+ger(pz,TEIL+1,41)+block("Familienpizza"))}
${sp(2,block("Pizza Calzone")+block("Rollos")+`<div id="kebabplatz" style="flex:1"></div>`)}${sp(3,block("Kebab")+block("Italia Grill-Spezialitäten")+block("Schnitzel"))}</div>`;

// Spalten auf gleiche Höhe bringen: Rest gleichmäßig auf die Zeilenabstände verteilen
const setzen=()=>{const mm=96/25.4,o=[];
 document.querySelectorAll(".sp").forEach((s,i)=>{
  const kinder=[...s.children];const gew=kinder.map((k,j)=>j===0?0:k.matches(".kopf")?3.4:k.matches(".zus")?3:k.previousElementSibling.matches(".hin")?1.3:k.matches(".hin")?.2:k.id?3:1);
  const summe=gew.reduce((a,b)=>a+b);kinder.forEach(k=>k.style.marginTop=0);
  const inhalt=kinder.filter(k=>!k.id).reduce((a,k)=>a+k.getBoundingClientRect().height+parseFloat(getComputedStyle(k).marginBottom),0);
  let frei=s.clientHeight-inhalt,e=frei/summe;if(s.querySelector("#kebabplatz"))e=1.75*mm;
  kinder.forEach((k,j)=>k.style.marginTop=gew[j]*e+"px");
  o.push({spalte:i,abstand_mm:+(e/mm).toFixed(2),ueberlauf:s.scrollHeight>s.clientHeight+1});
 });
 document.querySelectorAll(".kopf>i").forEach(e=>{if(e.offsetWidth<12*mm)e.style.visibility="hidden"}); // kein Linienstummel neben langen Titeln
 const p=document.getElementById("kebabplatz"),b=document.getElementById("kebabbild");
 if(p){const r=p.getBoundingClientRect();Object.assign(b.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"});o.push({kebab_mm:+(r.height/mm).toFixed(1)});}
 document.querySelectorAll("#fg *").forEach(e=>{if(e.scrollWidth>e.clientWidth+2&&e.clientWidth&&getComputedStyle(e).display!=="inline")o.push({breit:e.className||e.tagName,t:e.textContent.slice(0,40)})});
 return o;};
const b=await chromium.launch();
await Promise.all([["aussen",aussen],["innen",innen]].map(async([n,h])=>{
 const datei=hier+`.${n}.html`;writeFileSync(datei,`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="flyer.css"><body class="${n}">${h}`);
 const faktor=modus==="druck"?300/96:1.4;
 const p=await b.newPage({viewport:{width:1611,height:1146},deviceScaleFactor:faktor});
 await p.goto(pathToFileURL(datei).href);await p.evaluate(()=>document.fonts.ready);
 console.log(n,JSON.stringify(await p.evaluate(setzen)));
 if(modus==="druck"){
  await p.evaluate(()=>document.body.classList.add("nurbg"));await p.screenshot({path:`${aus}/${n}-bg.png`});
  await p.evaluate(()=>document.body.classList.replace("nurbg","nurfg"));
  await p.pdf({path:`${aus}/${n}-fg.pdf`,width:"426mm",height:"303mm",printBackground:true,preferCSSPageSize:true});
 }else await p.screenshot({path:`${aus}/${n}.png`});
 rmSync(datei);
}));
await b.close();
