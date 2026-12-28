// Pizzeria Italia – Speisekarte
//
// GET    /api/menu                   öffentlich: sichtbare Kategorien und Produkte
// GET    /api/menu?all=1             Manager: alles, auch Ausgeblendetes und Prüfhinweise
// POST   /api/menu/products          Manager: Produkt anlegen
// PUT    /api/menu/products/:id      Manager: Produkt ändern
// DELETE /api/menu/products/:id      Manager: Produkt löschen
// POST, PUT, DELETE /api/menu/categories[/:id]   Manager: Kategorien samt Zusatzpreisen
//
// Gespeichert wird in Netlify Database. Die Supabase-Datenbank mit Kundenkonten, Treuekarten
// und Stempeln wird nur zur Managerprüfung gefragt. Vorschauen haben eine eigene Kopie der Karte.
import { and, eq, isNull, max } from "drizzle-orm";
import { db } from "../../db/index.js";
import { categories, extras, prices, products, sizes } from "../../db/schema.js";
import M from "../../menu.js";
import { denyUnlessManager, json } from "../lib/manager.mts";
import { load } from "../lib/menu-data.mts";

const invalid = (message: string) => Object.assign(new Error(message), { code: "INVALID_MENU" });
const missing = () => json(404, { error: "NOT_FOUND", message: "Dieser Eintrag existiert nicht mehr. Bitte die Seite aktualisieren." });

const sizesOf = (categoryId: number) =>
  db.select().from(sizes).where(eq(sizes.categoryId, categoryId)).orderBy(sizes.position, sizes.id);

async function saveProduct(id: number | null, body: any) {
  if (id === null) {
    const [c] = Number.isInteger(body?.categoryId) ? await db.select().from(categories).where(eq(categories.id, body.categoryId)) : [];
    if (!c) throw invalid("Bitte eine Kategorie wählen.");
    const { prices: list, ...data } = M.checkProduct(body, await sizesOf(c.id));
    await db.transaction(async (tx) => {
      const [p] = await tx.insert(products).values({ ...data, categoryId: c.id }).returning({ id: products.id });
      await tx.insert(prices).values(list.map((r: any) => ({ ...r, productId: p.id })));
    });
    return true;
  }
  const [p] = await db.select().from(products).where(eq(products.id, id));
  if (!p) return false;
  const { prices: list, ...data } = M.checkProduct(body, await sizesOf(p.categoryId));
  await db.transaction(async (tx) => {
    await tx.update(products)
      .set({ ...data, updatedAt: new Date(), ...(body.reviewed === true ? { reviewNote: null } : {}) })
      .where(eq(products.id, id));
    for (const r of list) {
      await tx.update(prices).set({ cents: r.cents })
        .where(and(eq(prices.productId, id), r.sizeId === null ? isNull(prices.sizeId) : eq(prices.sizeId, r.sizeId)));
    }
  });
  return true;
}

async function saveCategory(id: number | null, body: any) {
  const data = M.checkCategory(body);
  if (id === null) {
    const [last] = await db.select({ n: max(categories.position) }).from(categories);
    await db.insert(categories).values({ ...data, position: (last?.n ?? 0) + 1 });
    return true;
  }
  const list = (Array.isArray(body?.extras) ? body.extras : []).map((e: any) => {
    if (!Number.isInteger(e?.id)) throw invalid("Unbekannter Zusatzpreis.");
    return { id: e.id as number, ...M.checkExtra(e) };
  });
  return db.transaction(async (tx) => {
    const done = await tx.update(categories).set(data).where(eq(categories.id, id)).returning({ id: categories.id });
    for (const { id: extraId, ...e } of list) {
      await tx.update(extras).set(e).where(and(eq(extras.id, extraId), eq(extras.categoryId, id)));
    }
    return done.length > 0;
  });
}

async function remove(kind: string, id: number) {
  if (kind === "products") return (await db.delete(products).where(eq(products.id, id)).returning({ id: products.id })).length > 0;
  return (await db.delete(categories).where(eq(categories.id, id)).returning({ id: categories.id })).length > 0;
}

export default async (req: Request, context: any) => {
  try {
    const { kind, id: rawId } = context.params || {};
    if (req.method === "GET") {
      if (kind) return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
      const all = new URL(req.url).searchParams.get("all") === "1";
      const denied = all ? await denyUnlessManager(req) : null;
      return denied ?? json(200, { categories: await load(all) });
    }

    const denied = await denyUnlessManager(req);
    if (denied) return denied;
    const id = rawId === undefined ? null : /^\d{1,9}$/.test(rawId) ? Number(rawId) : NaN;
    if (!["products", "categories"].includes(kind) || Number.isNaN(id) || (req.method === "POST") !== (id === null)) {
      return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
    }
    let ok: boolean;
    if (req.method === "DELETE") ok = await remove(kind, id!);
    else {
      let body: any = null;
      try { body = JSON.parse(await req.text()); } catch { /* unten abgefangen */ }
      if (!body || typeof body !== "object") throw invalid("Die Angaben sind nicht lesbar.");
      ok = kind === "products" ? await saveProduct(id, body) : await saveCategory(id, body);
    }
    return ok ? json(200, { categories: await load(true) }) : missing();
  } catch (e: any) {
    if (e?.code === "INVALID_MENU") return json(400, { error: e.code, message: e.message });
    const pg = e?.cause?.code ?? e?.code;
    if (pg === "23505") return json(409, { error: "NUMBER_TAKEN", message: "Diese Nummer gibt es auf der Speisekarte schon." });
    if (pg === "23503") return json(409, { error: "NOT_EMPTY", message: "Die Kategorie enthält noch Produkte. Bitte zuerst die Produkte löschen oder die Kategorie ausblenden." });
    console.error("menu", e);
    return json(502, { error: "UNAVAILABLE", message: "Die Speisekarte ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen." });
  }
};

export const config = {
  path: ["/api/menu", "/api/menu/:kind", "/api/menu/:kind/:id"],
  method: ["GET", "POST", "PUT", "DELETE"],
};
