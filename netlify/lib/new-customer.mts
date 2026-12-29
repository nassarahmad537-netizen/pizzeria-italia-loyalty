// Wann gilt ein Konto als neuer Kunde? Eigene Datei ohne Abhängigkeiten, damit die Tests sie direkt prüfen können.
const DAY = 86_400_000;

// user: Antwort von Supabase Auth. Gemeldet wird erst nach bestätigter E-Mail-Adresse, damit niemand mit
// erfundenen Adressen Nachrichten auslöst. Ältere Konten zählen nie als neu, auch nicht direkt nach der Einführung.
export function isNewCustomer(user: any, now = Date.now()) {
  const made = Date.parse(user?.created_at), ok = Date.parse(user?.email_confirmed_at);
  return !!user?.id && made > now - 7 * DAY && ok > now - DAY && ok < now + 300_000;
}
