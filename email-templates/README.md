# E-Mail-Vorlagen (Supabase Auth)

Fünf einheitliche Vorlagen im Pizzeria-Italia-Design. Sie werden **manuell** in Supabase eingefügt –
am Code oder an der Datenbank muss dafür nichts geändert werden.

| Datei | Supabase-Vorlage | Betreff |
|---|---|---|
| confirm-signup.html | Confirm signup | Pizzeria Italia – Bitte bestätige deine E-Mail |
| invite.html | Invite user | Pizzeria Italia – Einladung zur Treuekarte |
| magic-link.html | Magic link | Pizzeria Italia – Dein Anmeldelink |
| change-email.html | Change email address | Pizzeria Italia – E-Mail-Änderung bestätigen |
| reset-password.html | Reset password | Pizzeria Italia – Passwort zurücksetzen |

## 1. Absendername „Pizzeria Italia“ einstellen

1. https://supabase.com/dashboard öffnen und das Projekt der Treuekarte wählen
   (Projekt-ID `mebwfbcreoaavwfeqhmg`).
2. Links **Authentication** → **Emails** → Reiter **SMTP Settings**.
3. **Enable Custom SMTP** muss eingeschaltet bleiben (ist es bereits, wenn Resend genutzt wird).
4. Nur das Feld **Sender name** auf `Pizzeria Italia` setzen.
5. **Sender email**, **Host**, **Port**, **Username** und **Password** **nicht ändern**.
   Das Passwortfeld leer lassen – das gespeicherte Passwort bleibt dann erhalten.
6. **Save changes** klicken.

Die Resend-DNS-Einträge der Domain bleiben unverändert.

## 2. Vorlagen aktivieren (für jede der fünf Zeilen oben)

1. **Authentication** → **Emails** → Reiter **Templates**.
2. Die Vorlage aus der Tabelle anklicken, z. B. **Confirm signup**.
3. Im Feld **Subject** den Betreff aus der Tabelle eintragen.
4. Im Feld **Message body** (Ansicht **Source**) den gesamten bisherigen Inhalt löschen und den
   **kompletten Inhalt** der passenden `.html`-Datei einfügen (von `<!doctype html>` bis `</html>`).
5. **Save changes** klicken.
6. Für die übrigen vier Vorlagen wiederholen.

Wichtig: Platzhalter wie `{{ .ConfirmationURL }}` nicht verändern – Supabase setzt dort den Link ein.

## 3. Link-Ziel prüfen (nur kontrollieren)

**Authentication** → **URL Configuration**:
- **Site URL**: `https://pizzeria-italia-treue.de`
- **Redirect URLs** enthält `https://pizzeria-italia-treue.de/**`

Sonst führen die Buttons in den E-Mails nicht zur Treuekarte.

## 4. Test

1. Auf https://pizzeria-italia-treue.de mit einer eigenen Test-E-Mail-Adresse auf **Passwort vergessen?** tippen.
2. In der E-Mail prüfen: Absender „Pizzeria Italia“, Logo, Adresse und Telefonnummer sichtbar, Button funktioniert.

Das Logo in den E-Mails wird von https://pizzeria-italia-treue.de/logo.png geladen und ist sichtbar,
sobald die Seite veröffentlicht ist.
