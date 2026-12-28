// Pizzeria Italia – Bestellstatus für Kunden
//
// GET  /api/order-config          öffentlich: Bestellannahme offen? Schlüssel für Push-Nachrichten
// GET  /api/orders/:token         Status einer Bestellung, nur mit ihrem geheimen Schlüssel
// POST /api/orders/:token/push    Push-Nachrichten für diese Bestellung einschalten
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { invoices, orders } from "../../db/schema.js";
import { json } from "../lib/manager.mts";
import { checkSubscription, vapid } from "../lib/notify.mts";
import { customerView, orderingOpen } from "../lib/orders.mts";

export default async (req: Request, context: any) => {
  try {
    if (new URL(req.url).pathname.replace(/\/$/, "") === "/api/order-config") {
      const [open, keys] = await Promise.all([orderingOpen(context), vapid()]);
      return json(200, { open, pushKey: keys.publicKey });
    }
    const token = String(context.params?.token ?? ""), action = context.params?.action;
    const gone = () => json(404, { error: "NOT_FOUND", message: "Diese Bestellung gibt es nicht." });
    if (!/^[0-9a-f]{40}$/.test(token)) return gone();
    const [row] = await db.select({ o: orders, invoice: invoices.number }).from(orders)
      .leftJoin(invoices, eq(invoices.orderId, orders.id)).where(eq(orders.token, token));
    if (!row) return gone();
    if (req.method === "GET" && !action) return json(200, { order: await customerView(row.o, row.invoice) });
    if (req.method === "POST" && action === "push") {
      const sub = checkSubscription(await req.json().catch(() => null));
      if (!sub) return json(400, { error: "INVALID_PUSH", message: "Dein Browser unterstützt diese Benachrichtigungen nicht." });
      await db.update(orders).set({ push: sub }).where(eq(orders.id, row.o.id));
      return json(200, { ok: true });
    }
    return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
  } catch (e) {
    console.error("orders", e);
    return json(502, { error: "UNAVAILABLE", message: "Der Bestellstatus ist gerade nicht erreichbar." });
  }
};

export const config = { path: ["/api/order-config", "/api/orders/:token", "/api/orders/:token/:action"], method: ["GET", "POST"] };
