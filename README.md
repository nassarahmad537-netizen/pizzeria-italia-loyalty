# pizzeria-italia-loyalty
 Digital Loyalty System for Pizzeria Italia Augustfehn

- Öffnungszeiten, Lieferzeiten, Gebühren, Mindestbestellwert und Schließungen: im Admin-Panel unter „Restaurant-Einstellungen“ pflegen
- `restaurant.js` – Startwerte und gemeinsame Regeln dafür
- `netlify/functions/restaurant-settings.mts` – liest und speichert die Einstellungen (Netlify Blobs)
- `app.js`, `app.css` – Startseite, Navigation, Infoseite
- `nav.js` – Zurück-Button und Verlauf für Kundenseite und Admin-Panel: vorherige Seite, sonst übergeordnete; schließt zuerst offene Fenster und fragt bei ungespeicherten Eingaben nach
- `kein-zoom.js` – sperrt zusammen mit Viewport und `touch-action` das Vergrößern auf Smartphones; auf jeder neuen Seite einbinden
- `index.html` – Anmeldung, Treuekarte, Mitarbeiterbereich
- Speisekarte: Produkte, Preise und Zusatzpreise im Admin-Panel unter „Speisekarte“ pflegen; gespeichert in Netlify Database (`db/schema.ts`), Schnittstelle `netlify/functions/menu.mts`, Regeln `menu.js`, Kundenansicht `speisekarte.js`
- Bestellungen: Regeln und Statusfolge `order.js`, Warenkorb und Statusseite `warenkorb.js`, Admin-Ansichten `admin-orders.js`; Schnittstellen `netlify/functions/order-create.mts`, `orders.mts`, `admin-orders.mts`. Auf der echten Seite ist die Bestellannahme aus, bis sie unter „Bestellungen“ eingeschaltet wird.
- „Meine Bestellungen“ und Bewertungen: Kundenansicht `bestellungen.js`, Admin-Ansicht `admin-reviews.js`; Schnittstellen `netlify/functions/my-orders.mts` und `reviews.mts`, Bewertung abgeben über den geheimen Link in `orders.mts`. Bestellungen kommen nur beim angemeldeten Bestellen oder durch eigenes Übernehmen ins Konto.
- Sicherung der Bestelldatenbank: `scripts/db-backup.mjs` (erstellen, prüfen, vergleichen, zurückspielen). Die Dateien enthalten Kundendaten und gehören nicht ins Repository.
- Rechnungen: automatische Nummern und Umsatz ab 28.12.2026 in `netlify/functions/invoices.mts`; frühere Rechnungen bleiben unverändert in Supabase.
- Push-Nachrichten an das Restaurant (neue Bestellung, neuer Kunde): Geräteanmeldung `staff-push.js` im Mitarbeiterbereich der App und im Admin-Panel, Versand `netlify/lib/notify.mts`, neue Kunden `netlify/functions/customer-new.mts`. Auf dem iPhone nur in der App vom Home-Bildschirm.
- Fahrer- und Liefersystem, eigenständig neben Bestellungen und Treuekarte:
  - Banner `fahrer-banner.css` (Markup in `index.html`), Bewerbung `fahrer-werden.html/.js`, Fahrerbereich `fahrer.html/.js`, Datenschutz `fahrer-datenschutz.html`, Admin-Ansicht `admin-drivers.js/.css`, gemeinsame Regeln `driver.js`
  - Schnittstellen `netlify/functions/driver-*.mts`, `admin-drivers.mts` (nur Manager), `admin-deliveries.mts` (auch Mitarbeiter), Gemeinsames `netlify/lib/drivers.mts`
  - Eigene Tabellen in `db/driver-schema.ts` ohne Verweis auf bestehende. Bestellungen werden nur gelesen: Der Bestellstatus ändert sich nie durch einen Fahrer, eine stornierte Bestellung storniert aber ihren Lieferauftrag.
  - Fahrer haben eigene Zugänge (nicht Supabase). Dokumente liegen in Netlify Blobs und sind nur über die geprüfte Schnittstelle erreichbar, jeder Abruf wird protokolliert.
  - Vergütung und Vertragsbedingungen: im Admin-Panel unter „Fahrer-Verwaltung“, „Vergütung“. Ohne Einstellung gibt es keine festen Preise. Löschfristen: `driver-cleanup.mts`
- Tests: `npm test`
