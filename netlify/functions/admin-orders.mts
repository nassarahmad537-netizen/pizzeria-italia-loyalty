// Pizzeria Italia – Bestellverwaltung (Mitarbeiter und Manager, Prüfung in ../lib/manager.mts)
//
// GET  /api/admin/orders                   offene Bestellungen und die abgeschlossenen von heute
// GET  /api/admin/orders?history=1         Manager: alle Bestellungen, mit q (Suche, "#12" = genau diese Nummer) und before (ID) zum Blättern
// PUT  /api/admin/orders/:id               {status, from, minutes?, readyAt?, reason?} oder {minutes}|{readyAt} = neue Zeit
// PUT  /api/admin/orders/config            {open} Bestellannahme ein- oder ausschalten
// PUT  /api/admin/orders/device            {subscription} dieses Gerät benachrichtigen, mit test: true zusätzlich eine Testnachricht;
//                                          {endpoint, off: true} dieses Gerät abmelden
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { invoices, orderEvents, orders, staffDevices } from "../../db/schema.js";
import O from "../../order.js";
import { json, staffOrDeny, type Staff } from "../lib/manager.mts";
import { checkSubscription, notifyCustomer, pushTest, vapid } from "../lib/notify.mts";
import { isLive, nextNumber, orderingOpen, setConfig } from "../lib/orders.mts";

const bad = (message: string) => Object.assign(new Error(message), { http: 400, code: "INVALID" });

const stale = () => Object.assign(new Error("Die Bestellung wurde gerade auf einem anderen Gerät geändert. Die Liste ist jetzt aktuell."), { http: 409, code: "STALE" });

async function list(where: any, limit: number) {
  const rows = await db.select({ o: orders, invoice: invoices.number, invoiceStatus: invoices.status }).from(orders)
    .leftJoin(invoices, eq(invoices.orderId, orders.id)).where(where).orderBy(desc(orders.id)).limit(limit);
  const ids = rows.map((r) => r.o.id);
  const evs = ids.length ? await db.select().from(orderEvents).where(inArray(orderEvents.orderId, ids)).orderBy(orderEvents.id) : [];
  return rows.map(({ o: { token, requestId, push, ...o }, invoice }) => ({
    ...o, invoice, reachable: !!push || !!o.email,
    events: evs.filter((e) => e.orderId === o.id).map(({ status, text, notice, at }) => ({ status, text, notice, at })),
  }));
}
const today = sql`(date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin')`;

function readyFrom(body: any): Date | null {
  if (body.minutes != null) {
    if (!Number.isInteger(body.minutes) || body.minutes < 5 || body.minutes > 300) throw bad("Bitte eine Zeit zwischen 5 und 300 Minuten wählen.");
    return new Date(Date.now() + body.minutes * 60_000);
  }
  if (body.readyAt != null) {
    const d = new Date(body.readyAt), diff = d.getTime() - Date.now();
    if (!(diff > -3_600_000 && diff < 8 * 86_400_000)) throw bad("Bitte eine gültige Uhrzeit wählen.");
    return d;
  }
  return null;
}

async function change(id: number, body: any, staff: Staff, live: boolean) {
  const readyAt = readyFrom(body), to = body.status ?? null;
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
    if (!o) throw Object.assign(new Error("Diese Bestellung gibt es nicht."), { http: 404, code: "NOT_FOUND" });
    // Zwei Geräte gleichzeitig: Der zweite Klick bezieht sich auf einen alten Stand
    if (body.from !== o.status) throw stale();
    let kind: string, text = "";
    const set: Partial<typeof orders.$inferInsert> = { updatedAt: new Date() };
    if (!to) {
      if (!readyAt || !O.ACTIVE.includes(o.status) || o.status === "new") throw bad("Die Zeit lässt sich nur bei bestätigten Bestellungen ändern.");
      set.readyAt = readyAt; kind = "time"; text = "Neue Zeit";
    } else {
      if (!O.next(o).includes(to)) throw bad("Dieser Schritt ist hier nicht möglich.");
      if (o.status === "completed" && !staff.manager) throw Object.assign(new Error("Abgeschlossene Bestellungen darf nur der Manager stornieren."), { http: 403, code: "MANAGER_ACCESS_REQUIRED" });
      set.status = to; kind = to;
      if (to === "confirmed") {
        if (!readyAt) throw bad("Bitte die voraussichtliche Zeit angeben.");
        set.readyAt = readyAt;
        await tx.insert(invoices).values({ number: nextNumber(live), source: "order", orderId: id, amountCents: o.totalCents, staffId: staff.id });
      }
      if (to === "completed") await tx.update(invoices).set({ status: "confirmed", confirmedAt: new Date() }).where(eq(invoices.orderId, id));
      if (to === "cancelled") {
        const reason = O.clean(body.reason);
        if (reason.length < 3 || reason.length > 200) throw bad("Bitte einen Grund angeben (3 bis 200 Zeichen).");
        set.reason = text = reason;
        if (o.status === "new") kind = "rejected";
        await tx.update(invoices).set({ status: "cancelled", cancelledAt: new Date(), reason }).where(eq(invoices.orderId, id));
      }
    }
    const [row] = await tx.update(orders).set(set).where(and(eq(orders.id, id), eq(orders.status, o.status))).returning();
    if (!row) throw stale();
    const tell = !!O.notice(row, kind);
    const [ev] = await tx.insert(orderEvents).values({ orderId: id, status: row.status, text, notice: tell ? "pending" : "skip" }).returning();
    return { row, ev, kind, tell };
  });
}

export default async (req: Request, context: any) => {
  try {
    const { staff, denied } = await staffOrDeny(req);
    if (denied) return denied;
    const target = context.params?.id, live = isLive(context);
    if (req.method === "GET" && !target) {
      const q = new URL(req.url).searchParams;
      if (q.get("history") === "1") {
        if (!staff.manager) return json(403, { error: "MANAGER_ACCESS_REQUIRED", message: "Nur der Manager darf diese Aktion ausführen." });
        const s = O.clean(q.get("q")).slice(0, 60), before = Number(q.get("before")) || 0, like = `%${s.replace(/[\\%_]/g, "\\$&")}%`;
        const nr = /^#(\d{1,9})$/.exec(s);
        const rows = await list(nr ? eq(orders.id, Number(nr[1])) : and(before ? lt(orders.id, before) : undefined,
          s ? or(ilike(orders.name, like), ilike(orders.phone, like), ilike(invoices.number, like), /^\d{1,9}$/.test(s) ? eq(orders.id, Number(s)) : undefined) : undefined), 31);
        return json(200, { orders: rows.slice(0, 30), more: rows.length > 30 });
      }
      const [rows, open, keys, devices] = await Promise.all([
        list(or(inArray(orders.status, O.ACTIVE), gte(orders.updatedAt, today)), 200), orderingOpen(context), vapid(),
        db.select({ n: sql<number>`count(*)::int` }).from(staffDevices),
      ]);
      return json(200, { orders: rows, open, pushKey: keys.publicKey, devices: devices[0].n });
    }
    if (req.method !== "PUT" || !target) return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
    const body: any = await req.json().catch(() => null);
    if (!body || typeof body !== "object") throw bad("Die Angaben sind nicht lesbar.");
    if (target === "config") {
      await setConfig("ordering", { open: body.open === true, at: new Date().toISOString(), by: staff.id });
      return json(200, { open: body.open === true });
    }
    if (target === "device") {
      if (body.off === true) {
        await db.delete(staffDevices).where(eq(staffDevices.endpoint, String(body.endpoint ?? "")));
        return json(200, { ok: true });
      }
      const subscription = checkSubscription(body.subscription);
      if (!subscription) throw bad("Dieser Browser unterstützt keine Push-Nachrichten.");
      await db.insert(staffDevices).values({ endpoint: subscription.endpoint, subscription, staffId: staff.id })
        .onConflictDoUpdate({ target: staffDevices.endpoint, set: { subscription, staffId: staff.id } });
      if (body.test === true) {
        let ok = false;
        try { ok = await pushTest(subscription, new URL(req.url).origin); } catch (e: any) {
          console.error("push test", e?.statusCode ?? "", e?.message);
          return json(502, { error: "PUSH_FAILED", message: `Der Push-Dienst hat die Nachricht nicht angenommen${e?.statusCode ? ` (${e.statusCode})` : ""}. Bitte gleich noch einmal versuchen.` });
        }
        if (!ok) {
          await db.delete(staffDevices).where(eq(staffDevices.endpoint, subscription.endpoint));
          return json(410, { error: "GONE", message: "Dieses Gerät ist beim Push-Dienst abgemeldet. Bitte neu einschalten." });
        }
      }
      return json(200, { ok: true });
    }
    if (!/^\d{1,9}$/.test(target)) return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
    const done = await change(Number(target), body, staff, live);
    if (done.tell) context.waitUntil(notifyCustomer(done.row, done.ev.id, done.kind, new URL(req.url).origin));
    return json(200, { order: (await list(eq(orders.id, done.row.id), 1))[0] });
  } catch (e: any) {
    if ((e?.cause?.code ?? e?.code) === "23505") e = stale(); // je Bestellung höchstens eine Rechnung
    if (e?.http) return json(e.http, { error: e.code, message: e.message });
    console.error("admin-orders", e);
    return json(502, { error: "UNAVAILABLE", message: "Die Bestellungen sind gerade nicht erreichbar. Bitte gleich noch einmal versuchen." });
  }
};

export const config = { path: ["/api/admin/orders", "/api/admin/orders/:id"], method: ["GET", "PUT"] };
