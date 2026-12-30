/* Fahrerbewerbung. Regeln: driver.js. Server: netlify/functions/driver-apply.mts.
   Erst werden die Angaben geprüft, dann die Nachweise einzeln hochgeladen, dann wird abgeschickt.
   Bricht die Verbindung ab, macht ein erneuter Tipp auf „Absenden“ an derselben Stelle weiter. */
(()=>{
"use strict";
const D=window.PiDriver,$=id=>document.getElementById(id),form=$("form"),files={},sent=new Set();
let terms=null,draft=null; // draft: {token, docs, key}: angelegte Bewerbung und die Angaben, zu denen sie gehört

async function call(method,path,body,headers={}){
 let r,d=null;
 try{r=await fetch("/api/driver/apply"+path,{method,cache:"no-store",headers:{...(body instanceof Blob?{"content-type":body.type}:{"content-type":"application/json"}),...headers},body:body instanceof Blob?body:body?JSON.stringify(body):undefined});}
 catch{throw new Error("Keine Verbindung. Bitte prüfe dein Internet und tippe noch einmal auf „Absenden“.");}
 try{d=await r.json();}catch{}
 if(!r.ok||!d)throw Object.assign(new Error(d?.message||(r.status===429?"Zu viele Versuche. Bitte warte eine Minute.":"Der Server ist gerade nicht erreichbar.")),{code:d?.error,field:d?.field,status:r.status});
 return d;
}
async function loadTerms(){terms=(await call("GET","")).terms;$("terms").textContent=terms.text;}
const first=loadTerms().catch(()=>{$("terms").textContent="Die Bedingungen laden gerade nicht. Bitte lade die Seite neu.";});

// ---- Nachweise ----
const ICON={add:'<path d="M12 16V5M7.5 9 12 4.5 16.5 9M4.5 15.500V19a1.5 1.5 0 0 0 1.5 1.500h12a1.5 1.5 0 0 0 1.5-1.500v-3.5"/>',ok:'<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.7 2.700L16.2 9.5"/>'};
const svg=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
function drawDocs(){
 const v=form.vehicle.value;
 $("docsBox").classList.toggle("hidden",!v);
 $("docs").replaceChildren(...(v?D.docsFor(v):[]).map(k=>{
  const l=document.createElement("label"),f=files[k];
  l.className="file"+(f?" done":"");l.dataset.k=k;
  l.innerHTML=`${svg(f?"ok":"add")}<span><b>${D.DOC[k]}</b><small></small></span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf">`;
  l.querySelector("small").textContent=f?`${f.name}, zum Ändern tippen`:k==="insurance"&&v==="bike"?"Private Haftpflichtversicherung":"Foto aufnehmen oder Datei wählen";
  l.querySelector("input").onchange=e=>take(k,e.target.files[0]);
  return l;
 }));
}
// Fotos verkleinern: lesbar, aber schnell hochgeladen. Entfernt dabei auch Aufnahmeort und Kameradaten.
async function shrink(file){
 if(file.type==="application/pdf"){if(file.size>D.MAX_BYTES)throw new Error("Das PDF ist größer als 4 MB. Bitte nimm stattdessen ein Foto.");return file;}
 let bmp;try{bmp=await createImageBitmap(file);}catch{throw new Error("Diese Datei lässt sich nicht öffnen. Bitte wähle ein Foto (JPG, PNG) oder ein PDF.");}
 const s=Math.min(1,2200/Math.max(bmp.width,bmp.height)),c=document.createElement("canvas");
 c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
 for(const q of [.86,.7,.5]){const b=await new Promise(r=>c.toBlob(r,"image/jpeg",q));if(b&&b.size<=D.MAX_BYTES)return b;}
 throw new Error("Das Foto ist zu groß.");
}
async function take(k,file){
 if(!file)return;
 say("");
 try{files[k]={blob:await shrink(file),name:file.name};sent.delete(k);}catch(e){say(`${D.DOC[k]}: ${e.message}`);}
 drawDocs();
}
$("vehicle").onchange=drawDocs;

// ---- Absenden ----
function say(t,field){
 $("msg").textContent=t;
 form.querySelectorAll("[aria-invalid]").forEach(e=>e.removeAttribute("aria-invalid"));
 const e=field&&form.querySelector(`[name="${field==="name"?(form.first.value.trim()?"last":"first"):field}"]`);
 if(e){e.setAttribute("aria-invalid","true");e.focus();}
 if(t)$("msg").scrollIntoView({block:"nearest"});
}
form.onsubmit=async e=>{
 e.preventDefault();
 const b=$("send"),v=n=>form[n].value;
 if(b.disabled)return;
 b.disabled=true;say("");
 try{
  await first;if(!terms)await loadTerms();
  const raw={name:`${v("first").trim()} ${v("last").trim()}`,phone:v("phone"),email:v("email"),street:v("street"),plz:v("plz"),city:v("city"),vehicle:v("vehicle"),website:v("website"),privacy:form.privacy.checked,terms:form.terms.checked,termsVersion:terms.version};
  if(!v("first").trim()||!v("last").trim())throw Object.assign(new Error("Bitte Vor- und Nachname eintragen."),{field:"name"});
  D.checkApplication(raw);
  const need=D.docsFor(raw.vehicle),miss=need.filter(k=>!files[k]);
  if(miss.length){document.querySelectorAll(".file").forEach(l=>l.classList.toggle("bad",miss.includes(l.dataset.k)));throw new Error(`Es fehlt noch: ${miss.map(k=>D.DOC[k]).join(", ")}.`);}
  const key=JSON.stringify(raw);
  if(draft?.key!==key){b.textContent="Angaben werden geprüft …";draft={...await call("POST","",raw),key};sent.clear();}
  const h={"x-upload-key":draft.token};
  for(const [i,k] of need.entries())if(!sent.has(k)){b.textContent=`Nachweis ${i+1} von ${need.length} wird hochgeladen …`;await call("PUT","/"+k,files[k].blob,h);sent.add(k);}
  b.textContent="Wird abgeschickt …";
  await call("POST","/submit",{},h);
  $("page").innerHTML=`<section class="done-box" tabindex="-1">${svg("ok")}<h1>Deine Bewerbung ist da</h1><span class="status-chip">Ausstehend</span><p>Danke! Wir prüfen deine Angaben und Unterlagen. Die Entscheidung kommt per E-Mail an <b data-mail></b>.</p><p class="small">Fragen? Ruf uns an: <a href="tel:+4944894046450">04489 / 404 64 50</a></p><a class="btn" href="/" style="margin-top:22px">Zur Startseite</a></section>`;
  document.querySelector("[data-mail]").textContent=raw.email.trim();
  scrollTo(0,0);document.querySelector(".done-box").focus();
 }catch(x){
  if(x.status===404)draft=null; // Entwurf abgelaufen: beim nächsten Versuch neu anlegen
  if(x.code==="TERMS_CHANGED"){form.terms.checked=false;await loadTerms().catch(()=>{});document.querySelector(".terms").open=true;}
  say(x.message,x.field);
  b.disabled=false;b.textContent="Bewerbung absenden";
 }
};
drawDocs();
})();
