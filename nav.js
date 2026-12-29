/* Zurück-Navigation für Kundenseite (app.js) und Admin-Panel (admin.js).
   Jeder Eintrag im Browserverlauf trägt seine Tiefe {pi:n}. So ist bekannt, ob es innerhalb der App eine vorherige
   Seite gibt; der Zurück-Button führt nie aus der App hinaus. Muss vor allen anderen Skripten mit hashchange laden. */
window.PiNav=(()=>{
"use strict";
const layers=[]; // offene Fenster: Funktion schließt eines und meldet true
let guard=null;  // {dirty(), ask()}: ungespeicherte Eingaben
let quiet=null;  // nach einem selbst ausgelösten Sprung: dieses Ereignis nicht an die Seite melden
const depth=()=>Number.isInteger(history.state?.pi)?history.state.pi:null;
// Von einer anderen Seite dieser Website gekommen (z. B. Datenschutz, Admin-Panel): dorthin geht es auch zurück
const inside=()=>history.length>1&&document.referrer.startsWith(location.origin+"/");
let n=depth()??(inside()?1:0);
const mark=url=>history.replaceState({...history.state,pi:n},"",url??location.href);
mark();

const closeLayer=()=>layers.some(f=>f());
window.addEventListener("hashchange",e=>{
 const to=depth(),target=location.hash;
 if(quiet){const f=quiet;quiet=null;e.stopImmediatePropagation();f();return;}
 // Zurück-Geste bei offenem Fenster: nur das Fenster schließen
 if(to!==null&&to<n&&closeLayer()){e.stopImmediatePropagation();quiet=()=>{};history.go(n-to);return;}
 if(guard?.dirty()){
  e.stopImmediatePropagation();
  const step=to===null?-1:n-to;
  quiet=async()=>{if(!await guard.ask())return;if(to===null)location.hash=target;else history.go(-step);};
  history.go(step);return;
 }
 if(to===null){n++;mark();}else n=to;
});

// Seite wechseln, ohne einen neuen Eintrag anzulegen
async function replace(hash){
 if(guard?.dirty()&&!await guard.ask())return;
 if(location.hash===hash)return;
 mark(hash);
 window.dispatchEvent(new HashChangeEvent("hashchange"));
}
return {
 layers,replace,mark,
 guard(g){guard=g;},
 can:()=>n>0,
 // parent: übergeordnete Seite, falls die App direkt hier geöffnet wurde
 back(parent){if(closeLayer())return;if(n>0)history.back();else replace(parent);}
};
})();
