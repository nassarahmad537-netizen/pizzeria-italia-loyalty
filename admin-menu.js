/* ================= Speisekarte =================
   Produkte, Preise, Kategorien und Zusatzpreise. Prüfregeln: menu.js.
   Gespeichert wird über netlify/functions/menu.mts (Managerrolle wird dort geprüft).
   Das offene Formular ist ein eigenes Element: Suchen und Filtern verwirft keine Eingaben. */
"use strict";
(()=>{
const M=window.PiMenu;
let cats=null,form=null; // form: {key,el,dirty}
unsaved.push({is:()=>S.view==="menu"&&!!form?.dirty,drop(){form=null;}});
const find=id=>{for(const c of cats)for(const p of c.products)if(p.id===id)return {c,p};return null;};
const rich=s=>M.parts(s).map(p=>p.text?esc(p.text):`<sup>${esc(p.codes.join(","))}</sup>`).join("");
const label=p=>`${p.number?p.number+" ":""}${M.plain(p.name)}`;

async function api(method,path,body){
 const {data:{session}}=await db.auth.getSession();
 if(!session)throw new Error("Sitzung abgelaufen. Bitte neu anmelden.");
 const res=await fetch("/api/menu"+path,{method,cache:"no-store",headers:{authorization:"Bearer "+session.access_token,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 let d=null;try{d=await res.json();}catch{}
 if(!res.ok||!d?.categories)throw Object.assign(new Error(d?.message||`Die Speisekarte ist nicht erreichbar (${res.status}).`),{code:d?.error});
 cats=d.categories;
}

const field=(k,l,v,o="")=>`<label class="f" for="mf-${k}">${l}</label><input id="mf-${k}" data-f="${k}" value="${esc(v)}" ${o}>`;
const money=(attr,l,v)=>`<div><label class="f">${esc(l)}<input ${attr} inputmode="decimal" maxlength="7" value="${v==null?"":cents(v)}" placeholder="0,00"></label></div>`;
const HINT=`<p class="small">Zusatzstoffe und Allergene in eckigen Klammern direkt hinter die Zutat schreiben: Salami[2,3,4]. Kunden sehen sie klein und hochgestellt.</p>`;
const buttons=(del)=>`<div class="actions"><button type="submit">Speichern</button><button type="button" class="ghost" data-a="cancel">Abbrechen</button>${del?`<button type="button" class="danger" data-a="delete">Löschen</button>`:""}</div>`;
const visible=(on,t)=>`<label class="check"><input type="checkbox" data-f="active"${on?" checked":""}><span>${t}</span></label>`;

function productForm(c,p){
 const list=c.sizes.length?c.sizes:[{id:null,label:""}];
 return `${p?.reviewNote?`<div class="note"><b>Bitte prüfen:</b> ${esc(p.reviewNote)}<label class="check"><input type="checkbox" data-f="reviewed"><span>Geprüft, Hinweis entfernen</span></label></div>`:""}
 <div class="mf-top"><div>${field("number","Nummer",p?.number,'inputmode="numeric" maxlength="5"')}</div><div>${field("name","Name",p?.name,'maxlength="80"')}</div></div>
 <label class="f" for="mf-description">Zutaten und Beschreibung</label><textarea id="mf-description" data-f="description" maxlength="400" rows="3">${esc(p?.description)}</textarea>${HINT}
 <div class="mf-prices">${list.map(s=>money(`data-size="${s.id??""}"`,s.label?`Preis ${M.sizeName(s.label)} in €`:"Preis in €",p?.prices.find(r=>r.sizeId===s.id)?.cents)).join("")}</div>
 ${visible(p?.active!==false,"Auf der Speisekarte anzeigen")}${buttons(!!p)}`;
}
function categoryForm(c){
 const size=id=>c.sizes.find(s=>s.id===id)?.label;
 return `${field("name","Name der Kategorie",c?.name,'maxlength="60"')}${field("subtitle","Zusatz hinter dem Namen (freiwillig)",c?.subtitle,'maxlength="40"')}
 <label class="f" for="mf-note">Hinweis unter der Überschrift (freiwillig)</label><textarea id="mf-note" data-f="note" maxlength="300" rows="2">${esc(c?.note)}</textarea>${HINT}
 ${c?.extras.length?`<div class="mini">Zusatzpreise</div>${c.extras.map(e=>`<div class="mf-extra" data-extra="${e.id}"><div><label class="f">Text${size(e.sizeId)?` (${esc(M.sizeName(size(e.sizeId)))})`:""}<input data-x="label" maxlength="80" value="${esc(e.label)}"></label></div>${money('data-x="cents"',e.perItem?"€ je Zutat":"€ je Gericht",e.cents)}</div>`).join("")}`:""}
 ${visible(c?.active!==false,"Kategorie auf der Speisekarte anzeigen")}${buttons(!!c&&!c.products.length)}`;
}

function read(el){
 const o={};
 el.querySelectorAll("[data-f]").forEach(i=>{o[i.dataset.f]=i.type==="checkbox"?i.checked:i.value;});
 const size=[...el.querySelectorAll("[data-size]")];
 if(size.length)o.prices=size.map(i=>({sizeId:i.dataset.size?Number(i.dataset.size):null,cents:toCents(i.value)}));
 const ex=[...el.querySelectorAll("[data-extra]")];
 if(ex.length)o.extras=ex.map(b=>({id:Number(b.dataset.extra),label:b.querySelector("[data-x=label]").value,cents:toCents(b.querySelector("[data-x=cents]").value)}));
 return o;
}
async function openForm(key){
 if(form?.key===key)return close();
 if(form?.dirty&&!await ask("Änderungen verwerfen?","Die Eingaben im offenen Formular sind noch nicht gespeichert.","Verwerfen",true))return;
 const [type,raw]=key.split(":"),id=Number(raw);
 const el=document.createElement("form");el.className="mform";el.noValidate=true;
 const hit=type==="p"?find(id):null,c=hit?.c||cats.find(x=>x.id===id);
 el.innerHTML=type==="p"?productForm(hit.c,hit.p):type==="new"?productForm(c):categoryForm(c);
 form={key,el,dirty:false};
 el.oninput=()=>{form.dirty=true;};
 el.onsubmit=e=>{e.preventDefault();busy(el.querySelector("[type=submit]"),()=>save(type,id,c,el));};
 el.onclick=e=>{const a=e.target.closest("[data-a]")?.dataset.a;if(a==="cancel")close();if(a==="delete")busy(e.target.closest("button"),()=>del(type,id));};
 list();
 el.scrollIntoView({block:"nearest"});
 if(type!=="p")el.querySelector("input").focus();
}
function close(){form=null;list();}
async function save(type,id,c,el){
 try{
  const o=read(el),product=type==="p"||type==="new";
  // gleiche Prüfung wie auf dem Server, sofortige Rückmeldung
  if(product)M.checkProduct(o,c.sizes);else{M.checkCategory(o);(o.extras||[]).forEach(M.checkExtra);}
  if(type==="new")o.categoryId=id;
  await api(type==="p"||type==="cat"?"PUT":"POST",(product?"/products":"/categories")+(type==="p"||type==="cat"?"/"+id:""),o);
  const what=M.plain(o.name).trim();
  logEv("info","Speisekarte",what+" gespeichert");toast(what+" gespeichert. Kunden sehen die Änderung automatisch.");
  close();
 }catch(e){toast(errText(e),"err");if(e?.code!=="INVALID_MENU")logEv("error","Speisekarte",errText(e));}
}
async function del(type,id){
 const name=type==="p"?label(find(id).p):M.plain(cats.find(c=>c.id===id).name);
 if(!await ask(`${name} löschen?`,type==="p"?"Das Produkt wird endgültig entfernt. Zum Pausieren reicht es, den Haken bei „Auf der Speisekarte anzeigen“ zu entfernen.":"Die Kategorie wird endgültig entfernt.","Löschen",true))return;
 try{
  await api("DELETE",`/${type==="p"?"products":"categories"}/${id}`);
  logEv("info","Speisekarte",name+" gelöscht");toast(name+" gelöscht.");
  close();
 }catch(e){toast(errText(e),"err");logEv("error","Speisekarte",errText(e));}
}

const row=(c,p)=>`<button type="button" class="mrow${p.active?"":" off"}" data-open="p:${p.id}" aria-expanded="${form?.key==="p:"+p.id}"><span class="no">${esc(p.number||"–")}</span><span class="nm"><b>${rich(p.name)}</b><span>${rich(p.description)}</span>${p.reviewNote?`<span class="badge warn">Bitte prüfen</span>`:""}${p.active?"":`<span class="badge mute">Ausgeblendet</span>`}</span><span class="pr">${p.prices.map(r=>`<span>${c.sizes.length?`<small>${esc(c.sizes.find(s=>s.id===r.sizeId)?.label)}</small>`:""}${M.euro(r.cents)}</span>`).join("")}</span></button>`;
function list(){
 const box=$("mList");if(!box)return;
 const q=$("mQ").value.toLowerCase().trim(),cat=Number($("mCat").value),st=$("mState").value;
 const hit=(c,p)=>form?.key==="p:"+p.id||((!q||`${p.number} ${M.plain(p.name)} ${M.plain(p.description)}`.toLowerCase().includes(q))&&(!st||(st==="check"?!!p.reviewNote:!p.active)));
 const own=c=>form&&(form.key==="new:"+c.id||form.key==="cat:"+c.id);
 let n=0;
 box.innerHTML=cats.map(c=>{
  const ps=c.products.filter(p=>hit(c,p));
  if(!own(c)&&((cat&&c.id!==cat&&!ps.some(p=>form?.key==="p:"+p.id))||(!ps.length&&(q||st))))return "";
  n+=ps.length;
  return `<section class="card mcard" data-cat="${c.id}"><header><h3>${rich(c.name)}${c.subtitle?` <small>${rich(c.subtitle)}</small>`:""}</h3>${c.active?"":`<span class="badge mute">Ausgeblendet</span>`}</header>
  ${c.note?`<p class="small">${rich(c.note)}</p>`:""}${c.extras.length?`<p class="small">${c.extras.map(e=>`${rich(e.label)}${e.sizeId?` ${esc(c.sizes.find(s=>s.id===e.sizeId)?.label)}`:""}: +${M.euro(e.cents)}${e.perItem?" je Zutat":""}`).join(" · ")}</p>`:""}
  <div class="actions"><button type="button" class="ghost sm" data-open="new:${c.id}">Produkt hinzufügen</button><button type="button" class="ghost sm" data-open="cat:${c.id}">Kategorie bearbeiten</button></div>
  <div data-slot="new:${c.id}"></div><div data-slot="cat:${c.id}"></div>
  <div class="mrows">${ps.map(p=>row(c,p)+(form?.key==="p:"+p.id?`<div data-slot="p:${p.id}"></div>`:"")).join("")}</div></section>`;
 }).join("")||emptyBox("Keine Produkte gefunden.","i-search");
 $("mNewSlot").replaceChildren();
 if(form)(document.querySelector(`[data-slot="${form.key}"]`)||$("mNewSlot")).append(form.el);
 const all=cats.flatMap(c=>c.products),open=all.filter(p=>p.reviewNote).length;
 $("mCount").textContent=n===all.length?`${n} Produkte in ${cats.length} Kategorien`:`${n} von ${all.length} Produkten`;
 $("mCheck").classList.toggle("hidden",!open);
 $("mCheckTxt").textContent=`${open===1?"Eine Angabe":open+" Angaben"} aus der gedruckten Speisekarte ${open===1?"ist":"sind"} unklar und bitte zu prüfen.`;
}

V.menu=async(el,soft)=>{
 if(soft&&el.dataset.v==="menu"&&$("mList"))return;
 el.dataset.v="menu";
 const top=head("Betrieb","Speisekarte","Produkte, Preise und Zusatzpreise. Änderungen erscheinen nach dem Speichern automatisch in der Kundenansicht.",`<button id="mNewCat" class="ghost hidden">Neue Kategorie</button>`);
 el.innerHTML=`<div class="view">${top}<div class="sk" style="height:220px"></div></div>`;
 const here=()=>S.view==="menu"&&el.dataset.v==="menu";
 try{await api("GET","?all=1");}
 catch(e){
  if(!here())return;
  el.innerHTML=`<div class="view">${top}<div class="note bad">${esc(errText(e))}</div><div class="actions"><button id="mRetry" class="ghost">${ico("i-refresh")}Erneut laden</button></div></div>`;
  $("mRetry").onclick=()=>V.menu(el);
  return;
 }
 if(!here())return;
 form=null;
 el.innerHTML=`<div class="view">${top}
 <div id="mCheck" class="note mcheck hidden"><span id="mCheckTxt"></span><button type="button" id="mCheckBtn" class="ghost sm">Anzeigen</button></div>
 <div class="toolbar"><div class="search">${ico("i-search")}<input id="mQ" type="search" placeholder="Nummer, Name oder Zutat" aria-label="Produkte suchen"></div>
 <select id="mCat" aria-label="Kategorie"><option value="">Alle Kategorien</option>${cats.map(c=>`<option value="${c.id}">${esc(M.plain(c.name))}</option>`).join("")}</select>
 <select id="mState" aria-label="Status"><option value="">Alle Produkte</option><option value="check">Bitte prüfen</option><option value="off">Ausgeblendet</option></select></div>
 <p id="mCount" class="small"></p><div id="mNewSlot"></div><div id="mList" class="mlist"></div></div>`;
 $("mNewCat").classList.remove("hidden");
 $("mNewCat").onclick=()=>openForm("newcat");
 $("mQ").oninput=list;$("mCat").onchange=list;$("mState").onchange=list;
 $("mCheckBtn").onclick=()=>{$("mQ").value="";$("mCat").value="";$("mState").value="check";list();};
 $("mList").onclick=e=>{const b=e.target.closest("[data-open]");if(b)openForm(b.dataset.open);};
 list();
};
})();
