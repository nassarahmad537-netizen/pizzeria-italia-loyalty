// Pizzeria Italia – neuen Kunden melden: POST /api/customer-new
//
// Die App ruft das nach der ersten Anmeldung eines neuen Kontos auf. Ob das Konto echt, bestätigt und neu ist,
// prüft der Server bei Supabase mit dem Zugangstoken des Kunden. Dort wird nur gelesen, nichts geändert.
// Gemerkt wird nur ein Prüfwert der Kontonummer (Netlify Blobs), damit jedes Konto genau einmal gemeldet wird.
import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { authUser, json } from "../lib/manager.mts";
import { isNewCustomer } from "../lib/new-customer.mts";
import { pushStaff } from "../lib/notify.mts";
import { isLive } from "../lib/orders.mts";

export default async (req: Request, context: any) => {
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const user = token ? await authUser(token) : null;
    if (!user) return json(401, { error: "SESSION_REQUIRED", message: "Bitte anmelden." });
    if (!isNewCustomer(user)) return json(200, { ok: true });

    // Vorschauen merken getrennt, damit Tests dort keine Meldung der echten Seite verbrauchen
    const seen = getStore({ name: isLive(context) ? "new-customers" : "new-customers-preview", consistency: "strong" });
    const key = createHash("sha256").update(String(user.id)).digest("hex");
    const { modified } = await seen.setJSON(key, { at: new Date().toISOString() }, { onlyIfNew: true });
    if (modified) {
      const origin = new URL(req.url).origin;
      context.waitUntil((async () => {
        // Ohne Namen: Die Nachricht kann auf dem Sperrbildschirm stehen
        const r = await pushStaff({ title: "Neuer Kunde", body: "Ein neuer Kunde hat sich für die Treuekarte registriert.", url: `${origin}/admin#customers`, tag: `customer-${key.slice(0, 12)}` });
        if (r.devices && !r.sent) await seen.delete(key); // nicht zugestellt: beim nächsten Öffnen der App erneut versuchen
      })().catch((e) => console.error("customer-new push", e)));
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error("customer-new", e);
    return json(502, { error: "UNAVAILABLE", message: "Gerade nicht erreichbar." });
  }
};

export const config = {
  path: "/api/customer-new", method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
