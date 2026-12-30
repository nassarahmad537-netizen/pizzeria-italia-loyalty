// Verhindert auf allen Seiten das Vergrößern der ganzen Seite auf Touch-Geräten (auf Wunsch des Restaurants).
// Doppeltippen und Zwei-Finger-Zoom sperren schon der Viewport-Eintrag jeder Seite und touch-action im CSS.
// Safari auf dem iPhone beachtet den Viewport-Eintrag nicht, deshalb hier zusätzlich die Safari-eigenen Zoom-Gesten.
if(matchMedia("(any-pointer:coarse)").matches)
 for(const g of ["gesturestart","gesturechange"])document.addEventListener(g,e=>e.preventDefault(),{passive:false});
