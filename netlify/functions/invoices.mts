// Pizzeria Italia – Rechnungsnummern und Umsatz der neuen Auswertungsperiode (ab 28.12.2026)
//
// POST /api/invoices/scan       Mitarbeiter: {token, amountCents, requestId} oder {token, orderId}
//                               vergibt automatisch eine Rechnungsnummer und bucht den Stempel
// GET  /api/invoices/pickups    Mitarbeiter: heutige Online-Abholungen, für die noch ein Stempel möglich ist
// GET  /api/invoices            Manager: Auswertung und Rechnungsliste (from, to als Datum)
// PUT  /api/invoices/:id        Manager: {reason} Rechnung aus einem Kartenscan stornieren
//
// Der Stempel entsteht unverändert in Supabase über staff_add_loyalty_stamp() mit den Rechten des Mitarbeiters.
// Die Rechnung liegt getrennt davon in Netlify Database. Frühere Rechnungen bleiben unberührt in Supabase.
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { invoices, orders } from "../../db/schema.js";
import { json, rpc, staffOrDeny, type Staff } from "../lib/manager.mts";
import { isLive, nextNumber } from "../lib/orders.mts";

const PERIOD = "2026-12-28";
const MIN_CENTS = 3000; // wie in staff_add_loyalty_stamp(): ein Stempel gilt erst über 30 €

const stamp = async (staff: Staff, qr: string, number: string, cents: number) => {
  const res = await rpc("staff_add_loyalty_stamp", staff.token, { p_qr_token: qr, p_invoice_number: number, p_invoice_amount: cents / 100, p_purchase_type: "in_person" });
  if (res.status >= 500) throw new Error(`staff_add_loyalty_stamp: ${res.status}`);
  const data: any = await res.json().catch(() => null);
  return res.ok ? { ok: true as const, card: Array.isArray(data) ? data[0] : data } : { ok: false as const, error: String(data?.message || "Der Stempel wurde abgelehnt."), status: res.status };
};
const used = (r: { ok: boolean; error?: string }) => !r.ok && !!r.error?.includes("INVOICE_ALREADY_USED");
const refuse = (error: string) => json(409, { error, message: error });

async function scanOrder(staff: Staff, qr: string, orderId: number) {
  const [row] = await db.select({ o: orders, i: invoices }).from(orders).innerJoin(invoices, eq(invoices.orderId, orders.id)).where(eq(orders.id, orderId));
  if (!row || row.o.mode !== "pickup" || row.i.status === "cancelled") return json(400, { error: "INVALID", message: "Für diese Bestellung ist kein Stempel möglich." });
  if (row.i.stamped) return json(409, { error: "INVALID", message: "Für diese Bestellung gibt es schon einen Stempel." });
  const r = await stamp(staff, qr, row.i.number, row.i.amountCents);
  if (!r.ok && !used(r)) return refuse(r.error);
  await db.update(invoices).set({ stamped: true }).where(eq(invoices.id, row.i.id));
  return json(200, { number: row.i.number, amountCents: row.i.amountCents, card: r.ok ? r.card : null });
}

async function scan(staff: Staff, body: any, live: boolean) {
  const qr = String(body?.token || "").trim();
  if (!qr || qr.length > 300) return json(400, { error: "INVALID", message: "Bitte zuerst die Kundenkarte scannen." });
  if (body.orderId != null) return Number.isInteger(body.orderId) ? scanOrder(staff, qr, body.orderId) : json(400, { error: "INVALID", message: "Unbekannte Bestellung." });
  const cents = body.amountCents, requestId = String(body.requestId || "");
  if (!Number.isInteger(cents) || cents > 500000 || !/^[\w-]{16,64}$/.test(requestId)) return json(400, { error: "INVALID", message: "Bitte den Rechnungsbetrag prüfen." });
  if (cents <= MIN_CENTS) return refuse("INVOICE_MUST_EXCEED_MINIMUM");

  const [fresh] = await db.insert(invoices).values({ number: nextNumber(live), requestId, source: "scan", amountCents: cents, staffId: staff.id })
    .onConflictDoNothing({ target: invoices.requestId }).returning();
  const [inv] = fresh ? [fresh] : await db.select().from(invoices).where(eq(invoices.requestId, requestId));
  if (inv.amountCents !== cents || inv.status === "cancelled" || inv.status === "rejected") return json(409, { error: "INVALID", message: "Dieser Vorgang ist schon abgeschlossen. Bitte neu scannen." });
  if (inv.status === "confirmed") return json(200, { number: inv.number, amountCents: cents, card: null });

  let number = inv.number, r = await stamp(staff, qr, number, cents);
  // Neue Nummer, aber in Supabase schon von Hand vergeben: nächste Nummer nehmen.
  // Bei einer Wiederholung heißt „schon benutzt“ dagegen: Der erste Versuch hat geklappt, nur die Antwort fehlte.
  for (let i = 0; i < 3 && fresh && used(r); i++) {
    [{ number }] = await db.update(invoices).set({ number: nextNumber(live) }).where(eq(invoices.id, inv.id)).returning({ number: invoices.number });
    r = await stamp(staff, qr, number, cents);
  }
  if (!r.ok && !(used(r) && !fresh)) {
    await db.update(invoices).set({ status: "rejected", cancelledAt: new Date(), reason: r.error.slice(0, 200) }).where(eq(invoices.id, inv.id));
    return refuse(r.error);
  }
  await db.update(invoices).set({ status: "confirmed", confirmedAt: new Date(), stamped: true }).where(eq(invoices.id, inv.id));
  return json(200, { number, amountCents: cents, card: r.ok ? r.card : null });
}

// Umsatz zählt am Tag der Zahlung (confirmed_at). Offene und stornierte Rechnungen zählen nie als Umsatz.
async function report(q: URLSearchParams) {
  const date = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") && !isNaN(Date.parse(v!)) ? v! : null);
  const from = [date(q.get("from")) || PERIOD, PERIOD].sort()[1], to = date(q.get("to"));
  const at = sql`(coalesce(${invoices.confirmedAt}, ${invoices.createdAt}) at time zone 'Europe/Berlin')::date`;
  const range = and(sql`${at} >= ${from}::date`, to ? sql`${at} <= ${to}::date` : undefined);
  const [sums, days, rows] = await Promise.all([
    db.select({ status: invoices.status, source: invoices.source, n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${invoices.amountCents}),0)::int` })
      .from(invoices).where(range).groupBy(invoices.status, invoices.source),
    db.select({ day: sql<string>`${at}::text`, cents: sql<number>`sum(${invoices.amountCents})::int` })
      .from(invoices).where(and(range, eq(invoices.status, "confirmed"))).groupBy(sql`1`).orderBy(sql`1`),
    q.get("summary") === "1" ? [] : db.select({
      id: invoices.id, number: invoices.number, source: invoices.source, orderId: invoices.orderId, amountCents: invoices.amountCents, status: invoices.status,
      stamped: invoices.stamped, staffId: invoices.staffId, reason: invoices.reason, createdAt: invoices.createdAt, confirmedAt: invoices.confirmedAt,
    }).from(invoices).where(range).orderBy(desc(invoices.id)).limit(2000),
  ]);
  const sum = (status: string) => sums.filter((s) => s.status === status).reduce((a, s) => ({ n: a.n + s.n, cents: a.cents + s.cents }), { n: 0, cents: 0 });
  return { period: PERIOD, from, to, confirmed: sum("confirmed"), open: sum("open"), cancelled: sum("cancelled"), days, invoices: rows };
}

export default async (req: Request, context: any) => {
  try {
    const { staff, denied } = await staffOrDeny(req);
    if (denied) return denied;
    const id = context.params?.id, url = new URL(req.url);
    if (req.method === "POST" && id === "scan") return await scan(staff, await req.json().catch(() => null), isLive(context));
    if (req.method === "GET" && id === "pickups") {
      const list = await db.select({ id: orders.id, name: orders.name, totalCents: orders.totalCents }).from(orders).innerJoin(invoices, eq(invoices.orderId, orders.id))
        .where(and(eq(orders.mode, "pickup"), eq(invoices.stamped, false), inArray(invoices.status, ["open", "confirmed"]), sql`${invoices.amountCents} > ${MIN_CENTS}`, gte(orders.updatedAt, sql`now() - interval '18 hours'`)))
        .orderBy(desc(orders.id)).limit(50);
      return json(200, { pickups: list });
    }
    if (!staff.manager) return json(403, { error: "MANAGER_ACCESS_REQUIRED", message: "Nur der Manager darf diese Aktion ausführen." });
    if (req.method === "GET" && !id) return json(200, await report(url.searchParams));
    if (req.method === "PUT" && /^\d{1,9}$/.test(id || "")) {
      const body: any = await req.json().catch(() => null), reason = String(body?.reason || "").replace(/\s+/g, " ").trim();
      if (reason.length < 3 || reason.length > 200) return json(400, { error: "INVALID", message: "Bitte einen Grund angeben (3 bis 200 Zeichen)." });
      const done = await db.update(invoices).set({ status: "cancelled", cancelledAt: new Date(), reason })
        .where(and(eq(invoices.id, Number(id)), eq(invoices.source, "scan"), inArray(invoices.status, ["open", "confirmed"]))).returning({ id: invoices.id });
      return done.length ? json(200, { ok: true }) : json(409, { error: "INVALID", message: "Diese Rechnung lässt sich hier nicht stornieren." });
    }
    return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
  } catch (e) {
    console.error("invoices", e);
    return json(502, { error: "UNAVAILABLE", message: "Die Rechnungen sind gerade nicht erreichbar. Bitte gleich noch einmal versuchen." });
  }
};

export const config = { path: ["/api/invoices", "/api/invoices/:id"], method: ["GET", "POST", "PUT"] };
