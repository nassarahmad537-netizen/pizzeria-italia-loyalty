// Pizzeria Italia – Bestellung aufgeben: POST /api/orders (öffentlich, Konto freiwillig)
//
// Der Browser schickt nur, was bestellt wird. Preise, Extras, Liefergebühr, Mindestbestellwert und Zeiten
// prüft und berechnet der Server aus Speisekarte und Restaurant-Einstellungen neu (checkOrder in order.js).
import { and, count, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { orderEvents, orders } from "../../db/schema.js";
import O from "../../order.js";
import R from "../../restaurant.js";
import { customerId, json } from "../lib/manager.mts";
import { load } from "../lib/menu-data.mts";
import { notifyCustomer, notifyStaff } from "../lib/notify.mts";
import { claim, isLive, orderingOpen } from "../lib/orders.mts";
import { read } from "../lib/settings.mts";

// Angemeldete Kunden bekommen die Bestellung in ihr Konto. Klappt das nicht, geht die Bestellung trotzdem durch;
// der Kunde kann sie dann unter „Meine Bestellungen“ selbst übernehmen.
async function link(orderId: number, who: Promise<string | null>) {
  try {
    const id = await who;
    return id ? await claim(orderId, id, "checkout") : false;
  } catch (e) { console.error("order link", e); return false; }
}

export default async (req: Request, context: any) => {
  try {
    const raw = await req.text();
    let body: any = null;
    if (raw.length <= 40000) try { body = JSON.parse(raw); } catch { /* unten abgefangen */ }
    if (!body || !/^[\w-]{16,64}$/.test(String(body.requestId || ""))) return json(400, { error: "INVALID_ORDER", message: "Die Bestellung ist nicht lesbar. Bitte die Seite neu laden." });
    const who = Promise.race([customerId(req), new Promise<null>((r) => setTimeout(r, 4000, null))]).catch((e) => { console.error("order customer", e?.message); return null; });
    const sameRequest = () => db.select({ id: orders.id, token: orders.token }).from(orders).where(eq(orders.requestId, body.requestId));

    // Erneut gesendet, weil die Antwort nicht ankam: dieselbe Bestellung zurückgeben
    const [before] = await sameRequest();
    if (before) return json(200, { ...before, linked: await link(before.id, who) });

    if (!(await orderingOpen(context))) return json(409, { error: "ORDERING_CLOSED", message: "Gerade nehmen wir keine Online-Bestellungen an. Bitte ruf uns an: 04489 / 404 64 50." });
    const [cats, doc] = await Promise.all([load(false), read(isLive(context))]);
    R.configure(doc?.settings ?? null);
    const o = O.checkOrder(body, cats);
    if (body.totalCents !== o.totalCents) {
      return json(409, { error: "PRICE_CHANGED", message: "Die Preise haben sich gerade geändert. Bitte prüfe den neuen Gesamtbetrag und bestelle dann noch einmal." });
    }
    const [open] = await db.select({ n: count() }).from(orders).where(and(eq(orders.phone, o.phone), eq(orders.status, "new")));
    if (open.n >= 3) return json(429, { error: "TOO_MANY", message: "Von dieser Nummer warten schon mehrere Bestellungen auf Bestätigung. Bitte ruf uns an: 04489 / 404 64 50." });

    const made = await db.transaction(async (tx) => {
      const [row] = await tx.insert(orders)
        .values({ ...o, requestId: body.requestId, token: (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "").slice(0, 40) })
        .onConflictDoNothing({ target: orders.requestId }).returning();
      if (!row) return null;
      const [ev] = await tx.insert(orderEvents).values({ orderId: row.id, status: "new", notice: "pending" }).returning();
      return { row, ev };
    });
    if (!made) {
      const [same] = await sameRequest();
      return json(200, { ...same, linked: await link(same.id, who) });
    }

    const origin = new URL(req.url).origin;
    context.waitUntil(Promise.allSettled([notifyStaff(made.row, origin), notifyCustomer(made.row, made.ev.id, "new", origin)]));
    return json(201, { id: made.row.id, token: made.row.token, linked: await link(made.row.id, who) });
  } catch (e: any) {
    if (["INVALID_ORDER", "ITEM_GONE", "TIME_GONE"].includes(e?.code)) return json(400, { error: e.code, message: e.message });
    console.error("order-create", e);
    return json(502, { error: "UNAVAILABLE", message: "Die Bestellung konnte nicht gesendet werden. Bitte versuche es noch einmal oder ruf uns an: 04489 / 404 64 50." });
  }
};

export const config = {
  path: "/api/orders", method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 8, aggregateBy: ["ip", "domain"] },
};
