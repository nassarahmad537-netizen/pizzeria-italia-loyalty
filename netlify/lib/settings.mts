// Restaurant-Einstellungen (Zeiten, Liefergebiete) in Netlify Blobs, gelesen von restaurant-settings.mts und order-create.mts.
import { getStore } from "@netlify/blobs";

export const DOC = "settings";

export const live = () => getStore({ name: "restaurant", consistency: "strong" });
// Vorschauen speichern getrennt, damit Tests dort nie die echte Seite ändern
export const preview = () => getStore({ name: "restaurant-preview", consistency: "strong" });

export async function read(isLive: boolean) {
  const own = isLive ? null : await preview().get(DOC, { type: "json" });
  return own ?? (await live().get(DOC, { type: "json" }));
}
