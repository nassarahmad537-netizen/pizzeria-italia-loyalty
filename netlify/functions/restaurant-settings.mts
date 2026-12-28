// Pizzeria Italia – Restaurant-Einstellungen (Zeiten, Liefergebiete, Schließungen)
//
// GET  öffentlich: gespeicherte Einstellungen für Startseite und Lieferbereich.
// PUT  nur Manager: einzelne Bereiche ändern (Prüfung in ../lib/manager.mts).
//
// Gespeichert wird ein einziges Dokument in Netlify Blobs. Die Supabase-Datenbank mit
// Kundenkonten, Treuekarten und Stempeln bleibt unberührt.
import R from "../../restaurant.js";
import { denyUnlessManager, json } from "../lib/manager.mts";
import { DOC, live, preview, read } from "../lib/settings.mts";

export default async (req: Request, context: any) => {
  const isLive = context?.deploy?.context === "production";
  try {
    if (req.method === "GET") {
      const doc = await read(isLive);
      return json(200, { settings: doc?.settings ?? null, updated_at: doc?.updated_at ?? null });
    }

    const denied = await denyUnlessManager(req);
    if (denied) return denied;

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
