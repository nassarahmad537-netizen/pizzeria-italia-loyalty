/* Warenkorb, Bestellabschluss und Bestellstatus für Kunden. Regeln und Preise: order.js, Speisekarte: speisekarte.js.
   Der Warenkorb liegt nur im Browser. Bestellt wird über /api/orders; dort rechnet der Server alles neu. */
window.PiCart=(()=>{
"use strict";
const M=window.PiMenu,O=window.PiOrder,R=window.PiRestaurant;
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d;}catch{return d;}};
const put=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{}};
const PHONE=`<a href="${R.DATA.phoneHref}">${R.DATA.phone}</a>`;

let cats=null,open=null,pushKey=null,page=null; // open: Bestellannahme offen? null = noch unbekannt
let cart=get("pi-cart",[]),mine=get("pi-orders",[]); // mine: Bestellungen auf diesem Gerät, neueste zuerst; u: gehört zum angemeldeten Konto
let form={mode:"pickup",time:"",note:"",...get("pi-contact",{})},requestId=null;
if(!Array.isArray(cart))cart=[];if(!Array.isArray(mine))mine=[];

// Höchstens zehn merken. Zuerst fallen Bestellungen weg, die ohnehin im Konto stehen, nie die gerade aufgegebene
function remember(list){
 while(list.length>10){const i=list.slice(1).map(o=>!!o.u).lastIndexOf(true)+1;list.splice(i||list.length-1,1);}
 mine=list;put("pi-orders",mine);
}

// ---- Warenkorb ----
function view(x){try{return O.orderLine(cats,x);}catch(e){return {error:e.message,raw:x};}}
const goods=()=>cart.reduce((a,x)=>a+(view(x).cents||0),0);
const count=()=>cart.reduce((a,x)=>a+x.qty,0);
function save(){requestId=null;put("pi-cart",cart);bar();}
function bar(){
 const el=$("cartBar"),n=count(),live=mine.find(o=>O.ACTIVE.includes(o.status));
 let html="",href="#warenkorb";
 if(open&&cats&&n&&page==="menu")html=`<span>${n} ${n===1?"Gericht":"Gerichte"}</span><b>Warenkorb ansehen</b><span>${M.euro(goods())}</span>`;
 else if(live&&(page==="home"||page==="menu")){html=`<span>Bestellung Nr. ${live.id}</span><b>${O.STATUS[live.status]}</b>`;href="#bestellung="+live.token;}
 else if(open&&n&&page==="home")html=`<span>${n} ${n===1?"Gericht":"Gerichte"} im Warenkorb</span><b>Weiter bestellen</b>`;
 el.innerHTML=html;el.href=href;el.classList.toggle("hidden",!html);
 document.body.classList.toggle("has-bar",!!html);
}

// ---- Gericht auswählen ----
const dlg=document.createElement("dialog");
window.PiNav?.layers.push(()=>dlg.open&&(dlg.close(),true));
dlg.id="dishDlg";dlg.setAttribute("aria-labelledby","ddName");document.body.append(dlg);
let cur=null; // {priceId,extras,note,qty,index}
function ingredients(c){
 // Vorschläge aus den Zutaten derselben Karte, jede andere Zutat lässt sich eintippen
 const out=new Map();
 for(const p of c.products)for(const t of M.plain(p.description).replace(/^mit /,"").split(/, | und /)){const s=t.trim();if(s.length>2&&s.length<25&&!/-$|\d/.test(s)&&!out.has(s.toLowerCase()))out.set(s.toLowerCase(),s);}
 return [...out.values()].sort((a,b)=>a.localeCompare(b,"de"));
}
function pick(x){
 cur={extras:[],note:"",qty:1,index:null,...JSON.parse(JSON.stringify(x))};
 drawDish();
 if(!dlg.open)dlg.showModal();
}
function drawDish(){
 const {c,p,r}=O.find(cats,cur.priceId),rich=window.PiMenuPage.rich,xs=O.extrasFor(c,r.sizeId);
 dlg.innerHTML=`<form method="dialog" novalidate>
<div class="dd-head"><h2 id="ddName">${p.number?`<small>${esc(p.number)}</small> `:""}${rich(p.name)}</h2><button type="button" class="dd-x" data-x aria-label="Schließen">×</button></div>
${p.description?`<p class="dd-desc">${rich(p.description)}</p>`:""}${c.note?`<p class="dd-desc">${rich(c.note)}</p>`:""}
${p.prices.length>1?`<fieldset><legend>Größe</legend><div class="dd-sizes">${p.prices.map(q=>`<label><input type="radio" name="size" value="${q.id}"${q.id===r.id?" checked":""}><span>${esc(M.sizeName(c.sizes.find(s=>s.id===q.sizeId)?.label||""))}<b>${M.euro(q.cents)}</b></span></label>`).join("")}</div></fieldset>`:""}
${xs.map(x=>x.perItem?`<fieldset data-x-id="${x.id}"><legend>${rich(x.label)} <small>je +${M.euro(x.cents)}</small></legend><div class="dd-chips"></div><div class="dd-add"><input type="text" list="ddList" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="Zutat eintippen" aria-label="${esc(M.plain(x.label))}"><button type="button" class="secondary" data-plus="${x.id}">Dazu</button></div></fieldset>`
 :`<label class="dd-check"><input type="checkbox" data-once="${x.id}"${cur.extras.some(e=>e.id===x.id)?" checked":""}><span>${rich(x.label)}</span><b>+${M.euro(x.cents)}</b></label>`).join("")}
<datalist id="ddList">${xs.some(x=>x.perItem)?ingredients(c).map(s=>`<option value="${esc(s)}">`).join(""):""}</datalist>
<label class="dd-note">Wunsch zu diesem Gericht<input type="text" id="ddNote" maxlength="140" autocomplete="off" placeholder="z. B. ohne Zwiebeln" value="${esc(cur.note)}"></label>
<div class="dd-foot"><div class="qty"><button type="button" data-q="-1" aria-label="Weniger">−</button><output id="ddQty"></output><button type="button" data-q="1" aria-label="Mehr">+</button></div><button type="submit" id="ddOk"></button></div>
<p id="ddMsg" class="dd-msg" role="alert"></p></form>`;
 sums();
}
function sums(){
 dlg.querySelectorAll("[data-x-id]").forEach(f=>{f.querySelector(".dd-chips").innerHTML=cur.extras.map((e,i)=>e.id===Number(f.dataset.xId)?`<button type="button" data-del="${i}" aria-label="${esc(e.text)} entfernen">${esc(e.text)} <span aria-hidden="true">×</span></button>`:"").join("");});
 const v=view(cur);
 $("ddQty").textContent=cur.qty;
 $("ddOk").textContent=v.error?"Bitte prüfen":`${cur.index===null?"In den Warenkorb":"Übernehmen"}, ${M.euro(v.cents)}`;
 $("ddMsg").textContent=v.error||"";
 return !v.error;
}
function plus(input,id){
 const t=O.clean(input.value);
 if(t.length<2)return;
 cur.extras.push({id,text:t});input.value="";sums();
}
dlg.addEventListener("click",e=>{
 if(e.target===dlg||e.target.closest("[data-x]"))return dlg.close();
 const b=e.target.closest("button");if(!b)return;
 if(b.dataset.q){cur.qty=Math.min(O.MAX_QTY,Math.max(1,cur.qty+Number(b.dataset.q)));sums();}
 if(b.dataset.del){cur.extras.splice(Number(b.dataset.del),1);sums();}
 if(b.dataset.plus)plus(b.previousElementSibling,Number(b.dataset.plus));
});
dlg.addEventListener("keydown",e=>{
 if(e.key!=="Enter"||e.target.tagName!=="INPUT")return;
 e.preventDefault(); // Eingabetaste fügt eine Zutat hinzu, statt das Fenster abzuschicken
 const f=e.target.closest("[data-x-id]");if(f)plus(e.target,Number(f.dataset.xId));else e.target.blur();
});
dlg.addEventListener("change",e=>{
 const t=e.target;
 if(t.name==="size"){
  // Extras gelten je Größe: auf den Eintrag mit gleichem Namen umstellen
  const {c,r}=O.find(cats,cur.priceId),to=O.find(cats,Number(t.value));
  cur.note=$("ddNote").value;
  cur.extras=cur.extras.map(x=>{const a=O.extrasFor(c,r.sizeId).find(q=>q.id===x.id),b=O.extrasFor(c,to.r.sizeId).find(q=>q.label===a?.label);return b&&{...x,id:b.id};}).filter(Boolean);
  cur.priceId=to.r.id;drawDish();dlg.querySelector("[name=size]:checked").focus();
 }
 if(t.dataset.once){const id=Number(t.dataset.once);cur.extras=cur.extras.filter(x=>x.id!==id);if(t.checked)cur.extras.push({id});sums();}
});
dlg.addEventListener("submit",e=>{
 e.preventDefault();
 // Noch nicht übernommene Zutat nicht still verlieren und nicht still berechnen
 const rest=[...dlg.querySelectorAll(".dd-add input")].find(i=>O.clean(i.value));
 if(rest){$("ddMsg").textContent=`Bitte „${O.clean(rest.value)}“ mit „Dazu“ übernehmen oder löschen.`;rest.focus();return;}
 cur.note=O.clean($("ddNote").value);
 if(!sums())return;
 const {index,...x}=cur;
 if(index===null){
  const same=cart.find(y=>JSON.stringify({...y,qty:0})===JSON.stringify({...pickKeys(x),qty:0}));
  if(same&&same.qty+x.qty<=O.MAX_QTY)same.qty+=x.qty;else cart.push(pickKeys(x));
 }else cart[index]=pickKeys(x);
 save();dlg.close();
 if(page==="cart")drawCart();
});
const pickKeys=x=>({priceId:x.priceId,extras:x.extras,note:x.note,qty:x.qty});

// ---- Warenkorb-Seite mit Bestellabschluss ----
const lineHtml=(v,extra="")=>`<div><h3>${v.number?`<small>${esc(v.number)}</small> `:""}${esc(M.plain(v.name))}</h3><p>${[v.size,...v.extras.map(e=>"+ "+O.extraText(e)),v.note&&`Wunsch: ${v.note}`].filter(Boolean).map(esc).join("<br>")}</p>${extra}</div>`;
function times(){
 const kind=form.mode==="delivery"?"delivery":"open",now=R.status(kind).on,days=R.slots(kind);
 const opts=days.map(d=>`<optgroup label="${d.label}">${d.times.map(m=>`<option value="${d.date}|${m}">${d.label==="Heute"?"":d.label+", "}${R.time(m)} Uhr</option>`).join("")}</optgroup>`).join("");
 return now?`<option value="now">So schnell wie möglich</option>${opts}`:opts?`<option value="">Bitte wählen</option>${opts}`:`<option value="">Zurzeit keine Zeiten verfügbar</option>`;
}
const setTime=()=>{const s=$("coTime");s.innerHTML=times();if([...s.options].some(o=>o.value===form.time))s.value=form.time;form.time=s.value;};
function drawCart(){
 const el=$("cartView");
 if(open===false){el.innerHTML=`<h1>Warenkorb</h1><div class="status">Online-Bestellungen sind gerade nicht möglich. Ruf uns gern an: ${PHONE}</div><a class="btn secondary" href="#speisekarte">Zur Speisekarte</a>`;return;}
 if(!cart.length){el.innerHTML=`<h1>Warenkorb</h1><p>Dein Warenkorb ist leer.</p><a class="btn" href="#speisekarte">Zur Speisekarte</a>`;return;}
 if(!cats||open===null){el.innerHTML=`<h1>Warenkorb</h1><div class="loy-wait boot" aria-hidden="true"><i></i><i></i><i></i></div>`;return;}
 const f=(id,l,v,o="")=>`<label for="co-${id}">${l}</label><input id="co-${id}" data-f="${id}" value="${esc(v||"")}" ${o}>`;
 el.innerHTML=`<h1>Warenkorb</h1><div class="co-grid"><section aria-label="Gerichte"><ul id="coItems" class="co-items"></ul><a class="linkbtn" href="#speisekarte">Weitere Gerichte hinzufügen</a></section>
<form id="coForm" novalidate>
<div class="seg" role="group" aria-label="Abholung oder Lieferung"><button type="button" data-mode="pickup">Abholung</button><button type="button" data-mode="delivery">Lieferung</button></div>
<div id="coPick" class="co-hint">Abholen in der ${esc(R.DATA.address)}</div>
<div id="coDeliver">${f("street","Straße und Hausnummer",form.street,'autocomplete="street-address" maxlength="100"')}
<label for="co-zone">Ort</label><select id="co-zone" data-f="zone"><option value="">Bitte wählen</option>${R.DATA.zones.map(z=>`<option value="${esc(z.name)}"${z.name===form.zone?" selected":""}>${esc(z.plz)} ${esc(z.name)}, Lieferung ${z.fee?M.euro(z.fee):"kostenlos"}</option>`).join("")}</select></div>
<label for="coTime">Wann?</label><select id="coTime"></select>
${f("name","Name",form.name,'autocomplete="name" maxlength="80"')}${f("phone","Telefonnummer für Rückfragen",form.phone,'type="tel" autocomplete="tel" maxlength="30"')}${f("email","E-Mail für die Bestätigung (freiwillig)",form.email,'type="email" autocomplete="email" maxlength="120"')}
<label for="co-note">Hinweis zur Bestellung (freiwillig)</label><textarea id="co-note" data-f="note" maxlength="300" rows="2">${esc(form.note)}</textarea>
<table class="co-sum"></table>
<p class="co-hint" id="coPay"></p>
<div id="coMsg" class="status hidden" role="alert"></div>
<button type="submit" id="coSend">Zahlungspflichtig bestellen</button>
<p class="co-hint">Deine Angaben nutzen wir nur für diese Bestellung. <a href="/datenschutz">Datenschutz</a></p></form></div>`;
 drawItems();drawMode();
}
function drawItems(){
 $("coItems").innerHTML=cart.map((x,i)=>{const v=view(x);
  return v.error?`<li class="bad"><div><p>${esc(v.error)}</p></div><button type="button" class="linkbtn" data-rm="${i}">Entfernen</button></li>`
  :`<li>${lineHtml(v,`<div class="co-acts"><button type="button" class="linkbtn" data-edit="${i}">Bearbeiten</button><button type="button" class="linkbtn" data-rm="${i}">Entfernen</button></div>`)}<div class="co-side"><b>${M.euro(v.cents)}</b><div class="qty"><button type="button" data-d="-1" data-i="${i}" aria-label="Weniger">−</button><output>${v.qty}</output><button type="button" data-d="1" data-i="${i}" aria-label="Mehr">+</button></div></div></li>`;}).join("");
 total();
}
function drawMode(){
 const d=form.mode==="delivery";
 document.querySelectorAll("#coForm [data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===form.mode)));
 $("coDeliver").classList.toggle("hidden",!d);$("coPick").classList.toggle("hidden",d);
 $("coPay").textContent=d?"Du bezahlst bar bei der Lieferung.":"Du bezahlst bar bei der Abholung.";
 setTime();total();
}
function total(){
 const g=goods(),q=form.mode==="delivery"?R.quote(form.zone,g):null,sum=g+(q?.fee||0);
 const row=(a,b,c="")=>`<tr class="${c}"><th scope="row">${a}</th><td>${b}</td></tr>`;
 document.querySelector(".co-sum").innerHTML=(form.mode==="delivery"?row("Zwischensumme",M.euro(g))+row("Liefergebühr",q?M.euro(q.fee):"Ort wählen"):"")+row("Gesamt",M.euro(sum),"all")
  +(form.mode==="delivery"&&g<R.DATA.minOrder?row(`Noch ${M.euro(R.DATA.minOrder-g)} bis zum Mindestbestellwert von ${M.euro(R.DATA.minOrder)}`,"","miss"):"");
 return sum;
}
const say=(t,html)=>{const m=$("coMsg");m.classList.toggle("hidden",!t);if(html)m.innerHTML=t;else m.textContent=t;};
$("cartView").addEventListener("click",e=>{
 const b=e.target.closest("button");if(!b)return;
 const d=b.dataset;
 if(d.edit)pick({...cart[d.edit],index:Number(d.edit)});
 if(d.rm){cart.splice(Number(d.rm),1);save();cart.length?drawItems():drawCart();}
 if(d.d){const x=cart[d.i],n=x.qty+Number(d.d);if(n<1)cart.splice(Number(d.i),1);else x.qty=Math.min(O.MAX_QTY,n);save();cart.length?drawItems():drawCart();}
 if(d.mode){form.mode=d.mode;drawMode();}
});
$("cartView").addEventListener("input",e=>{const k=e.target.dataset.f;if(k){form[k]=e.target.value;if(k==="zone")total();}if(e.target.id==="coTime")form.time=e.target.value;});
$("cartView").addEventListener("submit",async e=>{
 e.preventDefault();
 const send=$("coSend");if(send.disabled)return;
 say("");
 const [date,min]=form.time.split("|");
 if(!form.time)return say("Bitte eine Zeit wählen.");
 const body={items:cart,mode:form.mode,name:form.name,phone:form.phone,email:form.email,street:form.street,zone:form.zone,note:form.note,time:form.time==="now"?null:{date,min:Number(min)}};
 try{body.totalCents=O.checkOrder(body,cats).totalCents;}
 catch(x){if(x.code==="TIME_GONE")setTime();return say(x.message);}
 body.requestId=requestId??=crypto.randomUUID();
 send.disabled=true;send.textContent="Wird gesendet …";
 try{
  const r=await fetch("/api/orders",{method:"POST",headers:{"content-type":"application/json",...await window.PiMyOrders?.auth()},body:JSON.stringify(body),signal:AbortSignal.timeout?.(20000)});
  const d=await r.json().catch(()=>null);
  if(!r.ok||!d?.token){
   if(["PRICE_CHANGED","ITEM_GONE"].includes(d?.error)){await window.PiMenuPage.reload();drawItems();}
   if(d?.error==="TIME_GONE")setTime();
   if(d?.error==="ORDERING_CLOSED")sync();
   say(d?.message||(r.status===429?"Zu viele Versuche. Bitte warte eine Minute.":"Die Bestellung konnte nicht gesendet werden. Bitte versuche es noch einmal."));
  }else{
   put("pi-contact",{name:form.name,phone:form.phone,email:form.email,street:form.street,zone:form.zone});
   remember([{id:d.id,token:d.token,status:"new",...(d.linked?{u:1}:{})},...mine.filter(o=>o.token!==d.token)]);
   cart=[];form.note="";form.time="";save();
   window.PiNav.replace("#bestellung="+d.token);return; // „Zurück“ überspringt den leeren Warenkorb
  }
 }catch{say(`Keine Antwort vom Server. Tippe noch einmal auf Bestellen, deine Bestellung wird dabei nicht doppelt aufgenommen. Oder ruf uns an: ${PHONE}`,true);}
 send.disabled=false;send.textContent="Zahlungspflichtig bestellen";
});

// ---- Bestellstatus ----
const inAccount=new Set(); // Schlüssel der Bestellungen im angemeldeten Konto
let order=null,orderErr=null,token=null,timer=null,pushMsg="";
const pushable=()=>!!pushKey&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
async function loadOrder(){
 if(!token)return;
 const t=token;
 try{
  const r=await fetch("/api/orders/"+t,{cache:"no-store",signal:AbortSignal.timeout?.(12000)});
  if(t!==token)return;
  if(r.status===404){order=null;orderErr="Diese Bestellung gibt es nicht.";}
  else if(r.ok){
   order=(await r.json()).order;orderErr=null;
   const known=mine.find(o=>o.token===t);
   if(known)known.status=order.status;
   remember(known||inAccount.has(t)?mine:[{id:order.id,token:t,status:order.status},...mine]);
  }else throw 0;
 }catch{if(!order)orderErr="Der Status lädt gerade nicht. Neuer Versuch läuft.";}
 if(page==="order")drawOrder();
 bar();
}
function drawOrder(){
 const el=$("orderView");
 if(!token){el.innerHTML=`<h1>Bestellungen</h1><p>Auf diesem Gerät gibt es noch keine Bestellung.</p><a class="btn" href="#speisekarte">Zur Speisekarte</a>`;return;}
 if(!order){el.innerHTML=`<h1>Deine Bestellung</h1>`+(orderErr?`<div class="status">${esc(orderErr)}</div>`:`<div class="loy-wait boot" aria-hidden="true"><i></i><i></i><i></i></div>`);return;}
 const o=order,off=o.status==="cancelled",rejected=off&&!o.events.some(e=>e.status==="confirmed"),active=O.ACTIVE.includes(o.status);
 const late=o.status==="new"&&Date.now()-new Date(o.createdAt)>6e5;
 const steps=["new","confirmed","preparing","ready",...(o.mode==="delivery"?["on_the_way"]:[]),"completed"],at=steps.indexOf(o.status);
 const title={new:"Wir prüfen deine Bestellung",confirmed:"Bestellung bestätigt",preparing:"Wir bereiten dein Essen zu",ready:o.mode==="pickup"?"Abholbereit":"Fertig, gleich geht es los",on_the_way:"Unterwegs zu dir",completed:"Guten Appetit!",cancelled:rejected?"Leider nicht angenommen":"Bestellung storniert"}[o.status];
 const line=off?(o.reason?`Grund: ${o.reason}`:""):o.status==="new"?`Gewünscht: ${o.wantedAt?O.when(o.wantedAt):"so schnell wie möglich"}`:active&&o.readyAt?`${o.mode==="delivery"?"Voraussichtlich bei dir":"Voraussichtlich fertig"}: ${O.when(o.readyAt)}`:"";
 el.innerHTML=`<p class="os-no">Bestellung Nr. ${o.id}</p><h1 class="${off?"off":""}">${esc(title)}</h1>${line?`<p class="os-eta">${esc(line)}</p>`:""}
${late?`<div class="status">Das dauert länger als üblich. Ruf uns bitte kurz an: ${PHONE}</div>`:""}
${off?"":`<ol class="os-steps">${steps.map((s,i)=>`<li class="${i<at||o.status==="completed"?"done":i===at?"now":""}"${i===at?' aria-current="step"':""}>${s==="new"?"Eingegangen":O.STATUS[s]}</li>`).join("")}</ol>`}
${active?(o.push?`<p class="os-push">Du bekommst eine Nachricht auf dieses Gerät, sobald sich etwas Wichtiges ändert.</p>`
 :pushable()&&Notification.permission!=="denied"?`<button type="button" id="osPush" class="secondary">Auf diesem Gerät benachrichtigen</button>`
 :`<p class="os-push">Diese Seite aktualisiert sich von selbst. Lass sie am besten offen.</p>`):""}${pushMsg?`<div class="status">${esc(pushMsg)}</div>`:""}<div id="osReview"></div>
<section class="os-box"><ul class="co-items">${o.items.map(v=>`<li>${lineHtml(v)}<div class="co-side"><b>${M.euro(v.cents)}</b><span>${v.qty} ×</span></div></li>`).join("")}</ul>
<table class="co-sum">${o.feeCents?`<tr><th scope="row">Liefergebühr</th><td>${M.euro(o.feeCents)}</td></tr>`:""}<tr class="all"><th scope="row">Gesamt</th><td>${M.euro(o.totalCents)}</td></tr></table>
<p class="co-hint">${o.mode==="delivery"?`Lieferung an ${esc(o.street)}, ${esc(o.plz)} ${esc(o.zone)}. Barzahlung bei der Lieferung.`:`Abholung: ${esc(R.DATA.address)}. Barzahlung bei der Abholung.`}${o.note?`<br>Hinweis: ${esc(o.note)}`:""}${o.invoice&&!off?`<br>Rechnungsnummer: ${esc(o.invoice)}`:""}</p></section>
<p class="co-hint">Etwas ändern oder stornieren? Ruf uns an: ${PHONE}</p>
<div id="osClaim"></div><a class="btn secondary" href="#bestellungen">Meine Bestellungen</a>`;
 const t=token;window.PiMyOrders?.detail(o,t,x=>{if(t!==token)return;order=x;drawOrder();});
 const b=$("osPush");if(b)b.onclick=enablePush;
}
async function subscribe(){
 if(await Notification.requestPermission()!=="granted")throw new Error("Benachrichtigungen sind für diese Seite nicht erlaubt.");
 const reg=await navigator.serviceWorker.ready,raw=atob(pushKey.replace(/-/g,"+").replace(/_/g,"/"));
 const key=Uint8Array.from(raw,c=>c.charCodeAt(0)),same=s=>{const k=s.options.applicationServerKey;return k&&String(new Uint8Array(k))===String(key);};
 let s=await reg.pushManager.getSubscription();
 if(s&&!same(s)){await s.unsubscribe();s=null;}
 return s||reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
}
async function enablePush(){
 $("osPush").disabled=true;pushMsg="";
 try{
  const s=await subscribe();
  const r=await fetch(`/api/orders/${token}/push`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(s)});
  if(!r.ok)throw new Error((await r.json().catch(()=>null))?.message||"Bitte versuche es noch einmal.");
  order.push=true;
 }catch(e){pushMsg=`Das hat nicht geklappt. ${/[äöüß]|nicht|Bitte/.test(e.message)?e.message:"Dein Browser unterstützt es hier nicht."}`;}
 drawOrder();
}
const poll=()=>{if(!document.hidden&&page==="order"&&(!order||O.ACTIVE.includes(order.status)))loadOrder();};

// ---- Verbindung zu Seite und Speisekarte ----
async function sync(){
 try{
  const r=await fetch("/api/order-config",{cache:"no-store",signal:AbortSignal.timeout?.(12000)});
  if(!r.ok)throw 0;
  const d=await r.json();open=d.open;pushKey=d.pushKey;
 }catch{open??=false;}
 document.body.classList.toggle("can-order",!!open);
 bookable();put("pi-ordering",!!open);
 bar();
 if(page==="cart"&&(!$("coForm")||!open))drawCart();
 if(page==="order")drawOrder();
}
// Hauptknopf der Startseite: „Online bestellen“ nur, wenn Bestellungen an sind und es dafür noch eine Zeit gibt
function bookable(on=open){
 document.body.classList.toggle("can-book",!!on&&["open","delivery"].some(k=>R.status(k).on||R.slots(k).length));
}
bookable(get("pi-ordering",false)); // letzter Stand, damit der Knopf beim Öffnen nicht umspringt
let synced=0;
function show(p){
 const h=location.hash.split("=")[1]||null,changed=p!==page;page=p;
 if(["home","menu","cart","order"].includes(p)&&Date.now()-synced>60000){synced=Date.now();sync();}
 if(p==="cart"&&changed)drawCart();
 if(p==="order"){
  const t=/^[0-9a-f]{40}$/.test(h||"")?h:mine[0]?.token||null;
  if(t!==token||changed){if(t!==token){order=null;orderErr=null;pushMsg="";}token=t;drawOrder();loadOrder();}
  timer??=setInterval(poll,12000);
 }else{clearInterval(timer);timer=null;}
 // Offene Bestellung: Stand in der Leiste auf Start und Speisekarte aktuell halten
 if(changed&&(p==="home"||p==="menu")){const l=mine.find(o=>O.ACTIVE.includes(o.status));if(l){token=l.token;order=null;loadOrder();}}
 bar();
}
document.addEventListener("visibilitychange",poll);
return {
 show,subscribe,
 // für „Meine Bestellungen“ (bestellungen.js)
 tokens:()=>mine.map(o=>o.token),
 own(list){list.forEach(t=>inAccount.add(t));mine.forEach(o=>{if(inAccount.has(o.token))o.u=1;});put("pi-orders",mine);},
 status(list){mine.forEach(o=>{const x=list.find(y=>y.token===o.token);if(x)o.status=x.status;});put("pi-orders",mine);bar();},
 forget(){inAccount.clear();mine=mine.filter(o=>!o.u);put("pi-orders",mine);bar();},
 redraw(){if(page==="order"&&order)drawOrder();},
 add(priceId){if(open&&cats)pick({priceId});},
 menu(c){cats=c;bar();if(page==="cart")$("coForm")?drawItems():drawCart();},
 rules(){if(open!==null)bookable();if(page==="cart"&&$("coForm")){setTime();total();}}
};
})();
