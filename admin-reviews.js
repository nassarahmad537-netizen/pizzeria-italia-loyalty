/* ================= Bewertungen =================
   Nur Manager. Server: netlify/functions/reviews.mts. Öffentlich erscheint nur, was hier freigegeben ist. */
"use strict";
window.PiReviews=(()=>{
const O=window.PiOrder,call=window.PiOrders.call;
const ST={pending:["Offen","warn"],approved:["Freigegeben","ok"],hidden:["Ausgeblendet","mute"]};
const F0={status:"",stars:"",from:"",to:""};
let pending=0,data=null,err=null,f={...F0},n=30,run=0,user=null;

function pills(){document.querySelectorAll("[data-pill=reviews]").forEach(e=>{e.textContent=pending;e.classList.toggle("hidden",!pending);});}
async function count(){
 if(!S.mgr)return;
 try{pending=(await call("GET","/api/admin/reviews?count=1")).pending;}catch{}
 pills();
}
async function load(){
 const mine=++run,p=new URLSearchParams({n});
 for(const [k,v] of Object.entries(f))if(v)p.set(k,v);
 try{const d=await call("GET","/api/admin/reviews?"+p);if(mine!==run)return;data=d;err=null;pending=d.stats.pending;pills();}
 catch(e){if(mine!==run)return;err=e;}
 if(S.view==="reviews")draw();
}
const avg=v=>v==null?"–":v.toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1});
const card=r=>`<article class="card rvw" data-r="${r.id}"><header><span class="rvw-stars" role="img" aria-label="${r.stars} von 5 Sternen">${O.starText(r.stars)}</span><span class="badge ${ST[r.status][1]}">${ST[r.status][0]}</span></header>
${r.comment?`<p class="rvw-text">${esc(r.comment)}</p>`:`<p class="small">Ohne Kommentar</p>`}
<p class="small">${esc(fmtDT(r.at))}, öffentlich als <b>${esc(r.name||"Anonym")}</b><br>Bestellt von ${esc(r.customer)}</p>
${r.orderStatus!=="completed"?`<div class="note">Diese Bestellung wurde storniert. Die Bewertung erscheint deshalb nicht öffentlich.</div>`:""}
<button type="button" class="linkbtn" data-order="${r.id}">Bestellung Nr. ${r.id} ansehen</button>
<div class="rvw-acts">${r.status!=="approved"?`<button type="button" data-set="approved">Freigeben</button>`:""}${r.status!=="hidden"?`<button type="button" class="ghost" data-set="hidden">Ausblenden</button>`:""}<button type="button" class="ghost" data-del>Löschen</button></div></article>`;
function draw(){
 const el=$("rvBody");if(!el)return;
 if(!data){el.innerHTML=err?`<div class="note bad">${esc(errText(err))}</div>`:skel(4,96);return;}
 const s=data.stats,max=Math.max(1,...s.dist),any=Object.values(f).some(Boolean);
 el.innerHTML=`${err?`<div class="note bad">${esc(errText(err))}</div>`:""}<div class="kpis">${kpi("Durchschnitt",avg(s.avgAll),`öffentlich ${avg(s.avg)}`,"i-star",true)}${kpi("Bewertungen",fmtN(s.total),`davon ${fmtN(s.shown)} öffentlich`,"i-check")}${kpi("Offen",fmtN(s.pending),"warten auf Freigabe","i-clock")}</div>
<section class="card rvw-dist"><header><h3>Verteilung</h3></header>${[5,4,3,2,1].map(k=>`<div><span>${k} ${k===1?"Stern":"Sterne"}</span><i><b style="width:${s.dist[k-1]/max*100}%"></b></i><span class="num">${s.dist[k-1]}</span></div>`).join("")}</section>
${data.reviews.length?`<div class="rvw-list">${data.reviews.map(card).join("")}</div>${data.more?`<button type="button" class="ghost ord-more" data-more>Weitere laden</button>`:""}`:`<section class="card">${emptyBox(any?"Keine Bewertungen in dieser Auswahl.":"Noch keine Bewertungen. Gäste können jede abgeschlossene Online-Bestellung über ihren Bestelllink bewerten.","i-star")}</section>`}`;
}
V.reviews=(el,soft)=>{
 if(user!==S.user?.id){user=S.user?.id;data=null;f={...F0};n=30;}
 if(soft&&el.dataset.v==="reviews"&&$("rvBody")){load();return;}
 el.dataset.v="reviews";
 const opts=(cur,list)=>list.map(([v,l])=>`<option value="${v}"${v===cur?" selected":""}>${l}</option>`).join("");
 el.innerHTML=`<div class="view">${head("Kundenmeinungen","Bewertungen","Öffentlich erscheint nur, was du freigibst. Entscheide nach dem Inhalt, zum Beispiel bei Beleidigungen, und nicht nach der Zahl der Sterne. Sonst kann der gezeigte Durchschnitt als irreführend gelten.")}
<section class="card noprint"><div class="rvw-filter">
<div><label class="f" for="rvS">Status</label><select id="rvS" data-f="status">${opts(f.status,[["","Alle"],["pending","Offen"],["approved","Freigegeben"],["hidden","Ausgeblendet"]])}</select></div>
<div><label class="f" for="rvN">Sterne</label><select id="rvN" data-f="stars">${opts(f.stars,[["","Alle"],...[5,4,3,2,1].map(k=>[String(k),k===1?"1 Stern":k+" Sterne"])])}</select></div>
<div><label class="f" for="rvF">Von</label><input id="rvF" type="date" data-f="from" value="${esc(f.from)}"></div>
<div><label class="f" for="rvT">Bis</label><input id="rvT" type="date" data-f="to" value="${esc(f.to)}"></div></div></section>
<div id="rvBody" style="margin-top:14px"></div></div>`;
 el.querySelector(".rvw-filter").onchange=e=>{const k=e.target.dataset.f;if(!k)return;f[k]=e.target.value;n=30;load();};
 $("rvBody").onclick=async e=>{
  const b=e.target.closest("button");if(!b)return;
  if("more" in b.dataset){n=Math.min(300,n+30);b.disabled=true;return load();}
  if(b.dataset.order)return window.PiOrders.find(Number(b.dataset.order));
  const id=Number(b.closest("[data-r]")?.dataset.r);if(!id)return;
  const del="del" in b.dataset;
  if(del&&!await ask("Bewertung löschen?",`Sterne, Kommentar und Name zur Bestellung Nr. ${id} werden endgültig entfernt. Der Gast kann diese Bestellung nicht noch einmal bewerten.`,"Löschen",true))return;
  await busy(b,async()=>{
   try{
    await call(del?"DELETE":"PUT","/api/admin/reviews/"+id,del?undefined:{status:b.dataset.set});
    toast(del?"Bewertung gelöscht.":b.dataset.set==="approved"?"Bewertung freigegeben.":"Bewertung ausgeblendet.");
    logEv("info","Bewertung",`Bestellung ${id}: ${del?"gelöscht":ST[b.dataset.set][0]}`);
   }catch(x){toast(errText(x),"err");}
   await load();
  });
 };
 draw();load();
};
return {pills,count};
})();
