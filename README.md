# pizzeria-italia-loyalty
 Digital Loyalty System for Pizzeria Italia Augustfehn

- Öffnungszeiten, Lieferzeiten, Gebühren, Mindestbestellwert und Schließungen: im Admin-Panel unter „Restaurant-Einstellungen“ pflegen
- `restaurant.js` – Startwerte und gemeinsame Regeln dafür
- `netlify/functions/restaurant-settings.mts` – liest und speichert die Einstellungen (Netlify Blobs)
- `app.js`, `app.css` – Startseite, Navigation, Infoseite
- `index.html` – Anmeldung, Treuekarte, Mitarbeiterbereich
- Tests: `node --test tests/restaurant.test.cjs`
