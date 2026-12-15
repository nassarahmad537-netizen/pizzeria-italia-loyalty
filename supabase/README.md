# Supabase-Migration: CRM-Erweiterung

Die Datei `migration-crm.sql` wird **einmal manuell** ausgeführt. Sie ist rein additiv:
keine bestehende Tabelle, Spalte, Policy oder Funktion wird geändert oder gelöscht,
und alle Kunden, Karten, Stempel, Rechnungen, Belohnungen und Mitarbeiterkonten bleiben erhalten.

## Ausführen

1. Zuerst die Netlify-Vorschau prüfen (die neuen Bereiche bleiben dort ausgeblendet,
   bis die Migration läuft – die Treuekarte funktioniert unverändert).
2. Supabase-Dashboard → Projekt der Treuekarte → **SQL Editor** → **New query**.
3. Den **kompletten Inhalt** von `migration-crm.sql` einfügen und **Run** klicken.
4. Erwartet: „Success. No rows returned“.
   - Meldung `CRM: Shop von Pizzeria Italia nicht eindeutig`: In Abschnitt 0 die Zeile
     `v_override text := null;` durch `v_override text := '<ID des Pizzeria-Shops>';` ersetzen
     (ID aus `select id, name from public.shops;`) und erneut ausführen.
   - Bei jedem anderen Fehler wird automatisch nichts übernommen (eine Transaktion).
5. Prüfen (nur lesend):
   ```sql
   select public.crm_shop_id();   -- muss die ID von Pizzeria Italia sein
   select id, public, file_size_limit from storage.buckets
    where id in ('customer-avatars','promotion-images');
   ```
6. Seite neu laden, mit einem Testkunden und dem Manager-Konto testen.

Die Datei kann gefahrlos erneut ausgeführt werden.

## Was angelegt wird

- Tabellen `customer_preferences` (Foto, Geburtstag, Benachrichtigungen, Werbe-Einwilligung mit Zeitpunkt),
  `promotions`, `customer_notifications` – RLS an, kein direkter Zugriff, nur über Funktionen.
- Kundenfunktionen (nur eigene Daten): `get_my_profile`, `update_my_profile`, `set_my_avatar`,
  `get_my_history`, `get_my_notifications`, `mark_my_notifications_read`, `get_active_promotions`.
- Managerfunktionen (Prüfung über die bestehende `get_my_loyalty_dashboard`-Rolle, nur Shop Pizzeria Italia):
  `manager_list_customers`, `manager_get_customer`, `manager_list_promotions`, `manager_save_promotion`,
  `manager_delete_promotion`, `manager_delete_expired_promotions`.
- Trigger `crm_card_notify` (loyalty_cards) und `crm_promo_notify` (promotions): erzeugen nur
  In-App-Nachrichten, Fehler darin brechen nie einen Stempel oder eine Einlösung ab.
- Storage: `customer-avatars` (privat, 2 MB, JPG/PNG/WebP, jeder nur eigener Ordner, Manager lesen
  über kurzlebige signierte Links) und `promotion-images` (öffentlich lesbar, nur Manager schreiben).
- Für `anon` ist keine der neuen Funktionen oder Tabellen freigegeben.

## Rückgängig machen (nur falls nötig)

Die neuen Objekte können ohne Auswirkung auf die bestehenden Daten entfernt werden:
`drop trigger crm_card_notify on public.loyalty_cards;` und danach die drei neuen Tabellen
sowie die Funktionen mit Präfix `crm_`, `manager_` und die oben genannten Kundenfunktionen.

---

# Migration: Verwaltungs-Erweiterung (`migration-admin.sql`)

Für das Management-Dashboard (`/admin`). **Bereits am 15.12.2026 im Live-Projekt angewendet**
(Name `admin_dashboard_readonly_reports`) – nur bei einem neuen Projekt erneut ausführen.

- Zwei neue, **nur lesende** Funktionen: `manager_activity(p_from, p_to, p_limit)` (Stempel,
  Einlösungen, erreichte Belohnungen eines Zeitraums – für Aktivitäten, Berichte, CSV-Export) und
  `manager_notification_stats(p_from, p_to)` (gesendete/gelesene In-App-Nachrichten je Angebot).
- Beide prüfen die Managerrolle über das bestehende `crm_require_manager()`; für `anon` gesperrt.
- Keine Tabellen, Spalten, Policies, Trigger, Buckets oder Daten werden geändert.
- Rückgängig: `drop function public.manager_activity(timestamptz, timestamptz, integer);` und
  `drop function public.manager_notification_stats(timestamptz, timestamptz);`
