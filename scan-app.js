/* QR-Scanner in der installierten Android-App (APK).
   Die App öffnet die Seite im Standardbrowser des Handys. Dessen eingebaute Barcode-Erkennung
   (BarcodeDetector) antwortet auf manchen Geräten nie – html5-qrcode wartet dann endlos:
   Kamerabild ist da, aber kein Code wird erkannt. In der App liest deshalb immer die mitgelieferte
   Erkennung; die des Browsers läuft nur zusätzlich und kann nichts mehr blockieren.
   Im normalen Browser bleibt alles unverändert (app=false). */
window.PiScan=(()=>{
 const KEY="pi-android-app";
 let app=false;
 if(/Android/i.test(navigator.userAgent)){
  let saved=false;
  try{saved=sessionStorage.getItem(KEY)==="1";}catch{}
  app=saved||document.referrer.startsWith("android-app://")||new URLSearchParams(location.search).get("app")==="1"||matchMedia("(display-mode: standalone)").matches;
  if(app)try{sessionStorage.setItem(KEY,"1");}catch{}
 }
 return {
  app,
  // Zweites Argument für new Html5Qrcode(...); undefined = bisheriges Verhalten
  options:app?{useBarCodeDetectorIfSupported:false,verbose:false}:undefined,
  // Liest zusätzlich das ganze Kamerabild (nicht nur den Rahmen), solange active() gilt
  assist(scanner,active,onText){
   if(!app)return;
   const cv=document.createElement("canvas"),cx=cv.getContext("2d",{willReadFrequently:true});
   const video=()=>{const v=document.querySelector("#reader video");return v&&v.videoWidth&&v.readyState>1?v:null;};
   const loop=async read=>{
    while(active()){
     try{const v=video(),t=v&&await read(v);if(t&&active()){onText(t);return;}}catch{}
     await new Promise(r=>setTimeout(r,250));
    }
   };
   loop(async v=>{
    const q=Math.min(v.videoWidth,v.videoHeight);
    cv.width=cv.height=Math.min(480,q);
    cx.drawImage(v,(v.videoWidth-q)/2,(v.videoHeight-q)/2,q,q,0,0,cv.width,cv.height);
    return (await scanner.qrcode?.decodeAsync(cv))?.text;
   });
   if("BarcodeDetector" in window)try{
    const d=new BarcodeDetector({formats:["qr_code"]});
    loop(async v=>(await d.detect(v))[0]?.rawValue);
   }catch{}
  }
 };
})();
