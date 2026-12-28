// Pizzeria Italia – Restaurant-Einstellungen (Zeiten, Liefergebiete, Schließungen)
//
// GET  öffentlich: gespeicherte Einstellungen für Startseite und Lieferbereich.
// PUT  nur Manager: einzelne Bereiche ändern. Die Rolle prüft Supabase über die bestehende
//      Funktion crm_is_manager() mit dem Token des Nutzers – wie in admin-email.mts.
//
// Gespeichert wird ein einziges Dokument in Netlify Blobs. Die Supabase-Datenbank mit
// Kundenkonten, Treuekarten und Stempeln bleibt unberührt.
import { getStore } from "@netlify/blobs";
import R from "../../restaurant.js";

const SUPABASE_URL = "https://mebwfbcreoaavwfeqhmg.supabase.co";
// Öffentlicher Publishable Key (steht ebenso in index.html) – kein Geheimnis.
const SUPABASE_KEY = "sb_publishable_dtahj85y1-jDsgAtLTOW9Q_2kAZcpeO";
const DOC = "settings";

const json = (status: number, body: Record<string, any>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const live = () => getStore({ name: "restaurant", consistency: "strong" });
// Vorschauen speichern getrennt, damit Tests dort nie die echte Seite ändern
const preview = () => getStore({ name: "restaurant-preview", consistency: "strong" });

async function read(isLive: boolean) {
  const own = isLive ? null : await preview().get(DOC, { type: "json" });
  return own ?? (await live().get(DOC, { type: "json" }));
}

async function isManager(token: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/crm_is_manager`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}",
  });
  if (res.status === 401) return null;
  if (res.status >= 500) throw new Error(`crm_is_manager: ${res.status}`);
  return res.ok && (await res.json()) === true;
}

export default async (req: Request, context: any) => {
  const isLive = context?.deploy?.context === "production";
  try {
    if (req.method === "GET") {
      const doc = await read(isLive);
      return json(200, { settings: doc?.settings ?? null, updated_at: doc?.updated_at ?? null });
    }

    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json(401, { error: "SESSION_REQUIRED", message: "Bitte anmelden." });
    const mgr = await isManager(token);
    if (mgr === null) return json(401, { error: "SESSION_INVALID", message: "Sitzung abgelaufen. Bitte neu anmelden." });
    if (!mgr) return json(403, { error: "MANAGER_ACCESS_REQUIRED", message: "Nur der Manager darf diese Aktion ausführen." });

    const text = await req.text();
    if (text.length > 20000) return json(413, { error: "TOO_LARGE", message: "Die Einstellungen sind zu umfangreich." });
    let patch: any = null;
    try { patch = JSON.parse(text); } catch { /* unten abgefangen */ }
    const keys = patch && typeof patch === "object" && !Array.isArray(patch) ? Object.keys(patch) : [];
    if (!keys.length || keys.some((k) => !R.KEYS.includes(k))) {
      return json(400, { error: "INVALID_SETTINGS", message: "Unbekannte oder leere Einstellungen." });
    }

    const doc = await read(isLive);
    let settings;
    try { settings = R.check({ ...(doc?.settings || {}), ...patch }); }
    catch (e: any) {
      if (e?.code !== "INVALID_SETTINGS") throw e;
      return json(400, { error: e.code, message: e.message });
    }
    const updated_at = new Date().toISOString();
    await (isLive ? live() : preview()).setJSON(DOC, { settings, updated_at });
    return json(200, { settings, updated_at });
  } catch (e) {
    console.error("restaurant-settings", e);
    return json(502, { error: "UNAVAILABLE", message: "Die Einstellungen sind gerade nicht erreichbar. Bitte gleich noch einmal versuchen." });
  }
};

export const config = { path: "/api/restaurant-settings", method: ["GET", "PUT"] };
