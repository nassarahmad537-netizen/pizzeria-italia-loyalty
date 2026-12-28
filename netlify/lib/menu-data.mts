// Speisekarte aus der Datenbank, für /api/menu und für die Preisprüfung jeder Bestellung.
import { db } from "../../db/index.js";
import { categories, extras, prices, products, sizes } from "../../db/schema.js";
import M from "../../menu.js";

// all: auch Ausgeblendetes und Prüfhinweise (nur für den Manager)
export async function load(all: boolean) {
  const [cs, ss, ps, rs, es] = await Promise.all([
    db.select().from(categories).orderBy(categories.position, categories.id),
    db.select().from(sizes).orderBy(sizes.position, sizes.id),
    db.select().from(products),
    db.select().from(prices),
    db.select().from(extras).orderBy(extras.position, extras.id),
  ]);
  const order = new Map(ss.map((s, i) => [s.id, i]));
  return cs.filter((c) => all || c.active).map((c) => ({
    id: c.id, name: c.name, subtitle: c.subtitle, note: c.note, active: c.active,
    sizes: ss.filter((s) => s.categoryId === c.id).map((s) => ({ id: s.id, label: s.label })),
    extras: es.filter((e) => e.categoryId === c.id)
      .map((e) => ({ id: e.id, label: e.label, sizeId: e.sizeId, perItem: e.perItem, cents: e.cents })),
    products: ps.filter((p) => p.categoryId === c.id && (all || p.active)).sort(M.byNumber).map((p) => ({
      id: p.id, number: p.number, name: p.name, description: p.description,
      prices: rs.filter((r) => r.productId === p.id)
        .sort((a, b) => (order.get(a.sizeId!) ?? 0) - (order.get(b.sizeId!) ?? 0))
        .map((r) => ({ id: r.id, sizeId: r.sizeId, cents: r.cents })),
      ...(all ? { active: p.active, reviewNote: p.reviewNote, updatedAt: p.updatedAt } : {}),
    })),
  }));
}
