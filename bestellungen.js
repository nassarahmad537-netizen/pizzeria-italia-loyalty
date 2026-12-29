/* „Meine Bestellungen“, Bewertung abgeben und Bewertungen auf der Startseite. Regeln: order.js.
   Server: netlify/functions/my-orders.mts, orders.mts (Bewertung abgeben), reviews.mts (Startseite).
   Bestellungen dieses Geräts und die einzelne Bestellseite verwaltet warenkorb.js (PiCart). */
window.PiMyOrders=(()=>{
"use strict";
const M=window.PiMenu,O=window.PiOrder,C=window.PiCart;
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date=d=>new Date(d).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin",day:"numeric",month:"long",year:"numeric"});
const stars=n=>`<span class="stars" role="img" aria-label="${n} von 5 Sternen">${O.starText(n)}</span>`;

let page=null,view=null,data=null,failed=false,older=[],more=false,note=null,timer=null,run=0;
const member=()=>view==="customerView";

// Anmeldung aus index.html. Dauert die Antwort zu lange, geht es ohne Konto weiter.
async function auth(){
 try{
  if(typeof db==="undefined")return {};
  const r=await Promise.race([db.auth.getSession(),new Promise(f=>setTimeout(f,3000,null))]),t=r?.data?.session?.access_token;
  return t?{authorization:"Bearer "+t}:{};
 }catch{return {};}
}
async function post(path,body){
 const r=await fetch(path,{method:"POST",cache:"no-store",headers:{"content-type":"application/json",...await auth()},body:JSON.stringify(body),signal:AbortSignal.timeout?.(15000)});
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d)throw new Error(d?.message||(r.status===429?"Zu viele Versuche. Bitte warte eine Minute.":"Das hat nicht geklappt. Bitte versuche es noch einmal."));
 return d;
}
const errText=e=>/fetch|load failed|network|abort|timed? ?out/i.test(e?.message||"")?"Keine Verbindung. Bitte versuche es noch einmal.":e.message;

// ---- Liste ----
async function load(){
 const mine=++run;
 try{
  const d=await post("/api/my-orders",{tokens:C.tokens()});
  if(mine!==run)return;
  data=d;failed=false;if(!older.length)more=d.more;
  if(d.account)C.own([...d.account,...older].map(o=>o.token));
  C.status([...(d.account||[]),...d.device]);
 }catch{if(mine!==run)return;failed=true;}
 if(page==="orders")draw();
}
async function loadOlder(btn){
 btn.disabled=true;
 const last=[...data.account,...older].at(-1);
 try{const d=await post("/api/my-orders",{tokens:[],before:last.id});older=[...older,...(d.account||[])];more=d.more;}
 catch(e){note={bad:true,t:errText(e)};}
 draw();
}
const what=o=>o.items.map(x=>`${x.qty} × ${M.plain(x.name)}`).join(", ");
const badge=o=>`<span class="mo-st ${o.status==="cancelled"?"off":O.ACTIVE.includes(o.status)?"live":""}">${O.STATUS[o.status]}</span>`;
function claimHtml(o,device){
 if(!device||!member())return "";
 return o.linked?`<p class="co-hint">Diese Bestellung gehört zu einem anderen Konto.</p>`:`<button type="button" class="secondary mo-claim" data-claim="${o.token}">In mein Konto übernehmen</button>`;
}
function live(o,device){
 const steps=["new","confirmed","preparing","ready",...(o.mode==="delivery"?["on_the_way"]:[]),"completed"],at=steps.indexOf(o.status);
 const eta=o.status==="new"?`Gewünscht: ${o.wantedAt?O.when(o.wantedAt):"so schnell wie möglich"}`:o.readyAt?`${o.mode==="delivery"?"Voraussichtlich bei dir":"Voraussichtlich fertig"}: ${O.when(o.readyAt)}`:"";
 return `<li class="mo-live"><a href="#bestellung=${o.token}"><span class="mo-top"><b>${O.STATUS[o.status]}</b><span>Nr. ${o.id}</span></span>
<span class="mo-bar" role="img" aria-label="Schritt ${at+1} von ${steps.length}">${steps.map((_,i)=>`<i class="${i<=at?"on":""}"></i>`).join("")}</span>
${eta?`<strong>${esc(eta)}</strong>`:""}<span class="mo-what">${esc(what(o))}</span><span class="mo-top"><span>${o.mode==="delivery"?"Lieferung":"Abholung"}</span><b>${M.euro(o.totalCents)}</b></span></a>${claimHtml(o,device)}</li>`;
}
function past(o,device){
 return `<li><a href="#bestellung=${o.token}"><span class="mo-top"><b>${date(o.createdAt)}</b><b>${M.euro(o.totalCents)}</b></span><span class="mo-what">${esc(what(o))}</span><span class="mo-top"><span>Nr. ${o.id}</span>${badge(o)}</span>${o.status==="completed"?`<span class="mo-rate">${o.reviewed?"Bewertet":"Jetzt bewerten"}</span>`:""}</a>${claimHtml(o,device)}</li>`;
}
function draw(){
 const el=$("ordersView"),old=$("moLink")?.value,open=$("moAdd")?.open;
 const top=`<h1>Meine Bestellungen</h1>${note?`<div class="status" role="status">${esc(note.t)}</div>`:""}`;
 if(!data){
  el.innerHTML=top+(failed?`<div class="status">Deine Bestellungen laden gerade nicht.</div><button type="button" class="secondary" data-retry>Erneut laden</button>`:`<div class="loy-wait boot" aria-hidden="true"><i></i><i></i><i></i></div>`);
  return;
 }
 const acc=[...(data.account||[]),...older],dev=data.device,is=o=>O.ACTIVE.includes(o.status);
 const now=[...acc.filter(is).map(o=>[o,false]),...dev.filter(is).map(o=>[o,true])].sort((a,b)=>b[0].id-a[0].id);
 const done=acc.filter(o=>!is(o)),rest=dev.filter(o=>!is(o));
 const sec=(t,html,sub="")=>`<section><h2>${t}</h2>${sub?`<p class="co-hint">${sub}</p>`:""}<ul class="mo">${html}</ul></section>`;
 const warn=member()&&data.accountError?`<div class="status">${data.accountError==="SESSION"?"Deine Anmeldung ist abgelaufen. Bitte melde dich neu an, um die Bestellungen in deinem Konto zu sehen.":"Die Bestellungen in deinem Konto laden gerade nicht."}</div>`:"";
 const fresh=failed?`<div class="status">Keine Verbindung. Du siehst den letzten Stand.</div>`:"";
 el.innerHTML=top+warn+fresh
  +(now.length?sec("Laufend",now.map(([o,d])=>live(o,d)).join("")):"")
  +(done.length?sec("Frühere Bestellungen",done.map(o=>past(o)).join("")):"")
  +(more?`<button type="button" class="secondary" data-older>Ältere laden</button>`:"")
  +(rest.length?sec(member()?"Noch nicht in deinem Konto":"Auf diesem Gerät",rest.map(o=>past(o,true)).join(""),member()?"Mit diesem Gerät bestellt. Übernimm sie, dann siehst du sie überall, wo du angemeldet bist.":""):"")
  +(!now.length&&!done.length&&!rest.length&&!warn?`<p>${member()?"In deinem Konto gibt es noch keine Bestellung.":"Auf diesem Gerät gibt es noch keine Bestellung."}</p><a class="btn" href="#speisekarte">Zur Speisekarte</a>`:"")
  +(member()?`<details id="moAdd" class="mo-add"${open?" open":""}><summary>Bestellung von einem anderen Gerät übernehmen</summary><form id="moForm" novalidate><label for="moLink">Link aus der Bestell-E-Mail</label><input id="moLink" type="text" inputmode="url" autocomplete="off" maxlength="300" placeholder="https://…#bestellung=…" value="${esc(old||"")}"><button type="submit" class="secondary">Übernehmen</button></form></details>`
   :`<div class="mo-login"><p>Mit einem Konto siehst du deine Bestellungen auf jedem Gerät.</p><a class="btn secondary" href="#konto">Anmelden oder Konto erstellen</a></div>`);
}
async function claim(token){
 try{const d=await post("/api/my-orders/claim",{tokens:[token]});C.own([token]);return {t:`Bestellung Nr. ${d.claimed[0]} ist jetzt in deinem Konto.`};}
 catch(e){return {bad:true,t:errText(e)};}
}
$("ordersView").addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b)return;
 if("retry" in b.dataset){failed=false;draw();load();}
 if("older" in b.dataset)loadOlder(b);
 if(b.dataset.claim){b.disabled=true;note=await claim(b.dataset.claim);await load();window.scrollTo(0,0);}
});
$("ordersView").addEventListener("submit",async e=>{
 e.preventDefault();
 const t=/(?:^|=)\s*([0-9a-f]{40})\s*$/.exec($("moLink").value.trim())?.[1],b=e.target.querySelector("button");
 if(!t){note={bad:true,t:"Das ist kein Bestelllink. Kopiere den Link „Status ansehen“ aus deiner Bestell-E-Mail."};draw();window.scrollTo(0,0);return;}
 b.disabled=true;note=await claim(t);if(!note.bad)$("moLink").value="";
 await load();window.scrollTo(0,0);
});
const poll=()=>{if(!document.hidden&&page==="orders"&&data&&[...(data.account||[]),...data.device].some(o=>O.ACTIVE.includes(o.status)))load();};
document.addEventListener("visibilitychange",poll);

// ---- Einzelne Bestellung: bewerten und ins Konto übernehmen (Platzhalter in drawOrder, warenkorb.js) ----
let draft=null; // {token,stars,comment,name,anon}: bleibt beim Neuzeichnen erhalten
function contactName(){try{return String(JSON.parse(localStorage.getItem("pi-contact"))?.name||"").trim().split(/\s+/)[0].slice(0,30);}catch{return "";}}
function detail(o,token,update){
 const box=$("osReview"),own=$("osClaim");
 if(own&&member()&&!o.linked){
  own.innerHTML=`<button type="button" class="secondary">In mein Konto übernehmen</button>`;
  own.firstChild.onclick=async()=>{own.firstChild.disabled=true;const r=await claim(token);if(r.bad){own.insertAdjacentHTML("beforeend",`<div class="status" role="alert">${esc(r.t)}</div>`);own.firstChild.disabled=false;}else update({...o,linked:true});};
 }
 if(!box||o.status!=="completed")return;
 if(o.review){
  const r=o.review,text={pending:"Danke! Wir prüfen deine Bewertung, bevor sie öffentlich erscheint.",approved:"Danke! Deine Bewertung ist veröffentlicht.",hidden:"Danke für deine Bewertung. Sie wird nicht öffentlich angezeigt.",deleted:"Deine Bewertung wurde entfernt."}[r.status];
  box.innerHTML=`<section class="rv-box"><h2>Deine Bewertung</h2>${r.stars?`<p>${stars(r.stars)} <span class="rv-name">${esc(r.name||"Anonym")}</span></p>`:""}${r.comment?`<p class="rv-text">${esc(r.comment)}</p>`:""}<p class="co-hint">${text}</p></section>`;
  return;
 }
 if(draft?.token!==token)draft={token,stars:0,comment:"",name:contactName(),anon:false};
 box.innerHTML=`<form class="rv-box" novalidate><h2 id="rvT">Wie war deine Bestellung?</h2>
<div class="rv-stars" role="radiogroup" aria-labelledby="rvT">${[1,2,3,4,5].map(n=>`<label><input type="radio" name="stars" value="${n}"${draft.stars===n?" checked":""} aria-label="${n} von 5 Sternen"><span aria-hidden="true">★</span></label>`).join("")}</div>
<label for="rvC">Kommentar (freiwillig)</label><textarea id="rvC" rows="3" maxlength="${O.MAX_COMMENT}">${esc(draft.comment)}</textarea>
<label for="rvN">Vorname, öffentlich sichtbar</label><input id="rvN" maxlength="30" autocomplete="given-name" value="${esc(draft.name)}">
<label class="rv-anon"><input type="checkbox" id="rvA"${draft.anon?" checked":""}> Ohne Namen, als „Anonym“ anzeigen</label>
<div class="status hidden" role="alert"></div><button type="submit">Bewertung absenden</button>
<p class="co-hint">Wir prüfen jede Bewertung, bevor sie auf der Startseite erscheint. Nach dem Absenden lässt sie sich nicht mehr ändern. <a href="/datenschutz">Datenschutz</a></p></form>`;
 const f=box.firstChild,say=t=>{const m=f.querySelector(".status");m.textContent=t;m.classList.toggle("hidden",!t);};
 const paint=()=>{f.querySelectorAll(".rv-stars label").forEach((l,i)=>l.classList.toggle("on",i<draft.stars));$("rvN").disabled=draft.anon;};
 f.oninput=()=>{draft.stars=Number(f.querySelector("[name=stars]:checked")?.value)||0;draft.comment=$("rvC").value;draft.name=$("rvN").value;draft.anon=$("rvA").checked;say("");paint();};
 f.onsubmit=async e=>{
  e.preventDefault();say("");
  let body;
  try{
   if(draft.stars&&!draft.anon&&!O.clean(draft.name))throw new Error("Bitte deinen Vornamen eintragen oder „Anonym“ wählen.");
   body=O.checkReview({...draft,name:draft.anon?"":draft.name});
  }catch(x){return say(x.message);}
  const b=f.querySelector("[type=submit]");b.disabled=true;
  try{const d=await post(`/api/orders/${token}/review`,body);draft=null;data=null;update(d.order);$("osReview")?.scrollIntoView({block:"nearest"});}
  catch(x){say(errText(x));b.disabled=false;}
 };
 paint();
}

// ---- Startseite ----
let seen=0;
async function home(){
 if(Date.now()-seen<300000)return;
 seen=Date.now();
 try{
  const r=await fetch("/api/reviews",{signal:AbortSignal.timeout?.(10000)});if(!r.ok)throw 0;
  const d=await r.json(),el=$("homeReviews");
  el.classList.toggle("hidden",!d.count);if(!d.count)return;
  const avg=d.avg.toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1});
  el.innerHTML=`<div class="hr-head"><h2>Bewertungen</h2><p><b>${avg}</b>${`<span class="stars part" style="--p:${d.avg*20}%" role="img" aria-label="${avg} von 5 Sternen">★★★★★</span>`}<small>aus ${d.count} ${d.count===1?"Bewertung":"Bewertungen"}</small></p></div>
<ul>${d.latest.map(x=>`<li>${stars(x.stars)}${x.comment?`<p class="rv-text">${esc(x.comment)}</p>`:""}<small>${esc(x.name||"Anonym")}, ${date(x.at)}</small></li>`).join("")}</ul>
<p class="hr-note">Bewerten kann nur, wer online bestellt hat und dessen Bestellung abgeschlossen ist. Wir lesen jede Bewertung vor der Veröffentlichung.</p>`;
 }catch{seen=0;}
}

function show(p,v){
 const was=member(),changed=p!==page||(p==="orders"&&v!==view);
 page=p;view=v;
 $("guestOrders").classList.toggle("hidden",!C.tokens().length);
 if(p==="home")home();
 if(p==="order"&&was!==member())C.redraw();
 clearInterval(timer);timer=null;
 if(p!=="orders"){note=null;return;}
 timer=setInterval(poll,20000);
 if(was!==member()){data=null;older=[];more=false;}
 if(changed){draw();if(view)load();} // erst wenn feststeht, ob jemand angemeldet ist
}
return {show,auth,detail,
 // Abmelden: Bestellungen des Kontos auch von diesem Gerät entfernen
 signedOut(){run++;data=null;older=[];more=false;note=null;draft=null;C.forget();}
};
})();
