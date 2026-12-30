// Pizzeria Italia – Lieferaufträge im Admin-Panel (Mitarbeiter und Manager)
//
// GET  /api/admin/deliveries               laufende Aufträge und die heute abgeschlossenen, verfügbare Fahrer, Vergütung
// GET  /api/admin/deliveries?history=1     alle, mit before (ID) zum Blättern
// POST /api/admin/deliveries               {orderId} oder {manual: {…}}, dazu {meters, payCents, to}
// PUT  /api/admin/deliveries/:id           {action: request, to, meters, payCents} | {action: release | pickup | deliver} | {action: cancel, reason}
//                                          to: "all" = alle verfügbaren Fahrer, Zahl = genau dieser, null = noch niemand
//
// Verbindung zum Bestellablauf: Bestellungen werden hier nur gelesen. Ihren Status ändert weiterhin allein admin-orders.mts.
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deliveries, deliveryOffers, drivers } from "../../db/driver-schema.js";
import { orders } from "../../db/schema.js";
import D from "../../driver.js";
import R from "../../restaurant.js";
import { answer, bad, body, cancelledNotice, constraint, getDriverConfig, http, later, log, offerNotice, sync, tellDrivers, type Delivery } from "../lib/drivers.mts";
import { json, staffOrDeny, type Staff } from "../lib/manager.mts";
import { isLive } from "../lib/orders.mts";
import { read } from "../lib/settings.mts";

const today = sql`(date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin')`;
const READY = ["confirmed", "preparing", "ready", "on_the_way"]; // ab der Bestätigung kann ein Fahrer angefordert werden

async function list(where: any, limit: number) {
  const rows = await db.select({
    j: deliveries, driver: { id: drivers.id, name: drivers.name, phone: drivers.phone },
    o: { name: orders.name, phone: orders.phone, street: orders.street, note: orders.note, readyAt: orders.readyAt, wantedAt: orders.wantedAt, status: orders.status },
  }).from(deliveries).leftJoin(drivers, eq(drivers.id, deliveries.driverId)).leftJoin(orders, eq(orders.id, deliveries.orderId)).where(where).orderBy(desc(deliveries.id)).limit(limit);
  const ids = rows.map((r) => r.j.id);
  const offers = ids.length ? await db.select({ deliveryId: deliveryOffers.deliveryId, driverId: deliveryOffers.driverId, status: deliveryOffers.status, name: drivers.name }).from(deliveryOffers)
    .innerJoin(drivers, eq(drivers.id, deliveryOffers.driverId)).where(inArray(deliveryOffers.deliveryId, ids)).orderBy(deliveryOffers.offeredAt) : [];
  return rows.map(({ j: { contact, createdBy, ...j }, driver, o }) => ({
    ...j, driver, dueAt: o?.readyAt ?? o?.wantedAt ?? j.dueAt, orderStatus: o?.status ?? null,
    customer: o ? { name: o.name, phone: o.phone, street: o.street, note: o.note } : contact,
    offers: offers.filter((f) => f.deliveryId === j.id).map(({ driverId, status, name }) => ({ driverId, status, name })),
  }));
}

async function overview(staff: Staff, context: any) {
  const [rows, free, pay, doc, applications] = await Promise.all([
    list(or(inArray(deliveries.status, D.ACTIVE), gte(deliveries.deliveredAt, today), gte(deliveries.cancelledAt, today)), 200),
    db.select({
      id: drivers.id, name: drivers.name, vehicle: drivers.vehicle, online: drivers.online,
      running: sql<number>`(select count(*) from deliveries d where d.driver_id = drivers.id and d.status in ('accepted','picked_up'))::int`,
    }).from(drivers).where(eq(drivers.status, "active")).orderBy(desc(drivers.online), drivers.name),
    getDriverConfig("pay"), read(isLive(context)),
    staff.manager ? db.select({ id: drivers.id, name: drivers.name, status: drivers.status, at: drivers.submittedAt }).from(drivers)
      .where(and(inArray(drivers.status, ["pending", "active", "inactive", "rejected"]), gte(drivers.submittedAt, new Date(Date.now() - 90 * 86_400_000)))).orderBy(desc(drivers.id)) : [],
  ]);
  R.configure(doc?.settings ?? null);
  return { deliveries: rows, drivers: free, pay, zones: R.DATA.zones.map((z: any) => ({ name: z.name, plz: z.plz })), applications };
}

// Entfernung und Vergütung. Eigene Beträge darf nur der Manager setzen, sonst gilt die eingestellte Vergütung.
async function price(raw: any, zone: string, staff: Staff, have?: Delivery) {
  const meters = raw.meters ?? have?.meters ?? null;
  if (meters !== null && !(Number.isInteger(meters) && meters >= 100 && meters <= D.MAX_METERS)) throw bad("Entfernung: Bitte 0,1 bis 100 km eintragen.");
  const own = staff.manager ? raw.payCents ?? null : null;
  if (own !== null && !(Number.isInteger(own) && own >= 0 && own <= D.MAX_PAY)) throw bad("Vergütung: Bitte einen Betrag bis 200 € eintragen.");
  const q = D.quote(await getDriverConfig("pay"), zone, meters);
  // Ein schon festgelegter Betrag bleibt, solange sich die Entfernung nicht ändert
  return { meters: q.meters, payCents: own ?? (have?.payCents != null && have.meters === q.meters ? have.payCents : q.cents) };
}

// Fahrer fragen. Muss in derselben Transaktion laufen, in der der Auftrag gesperrt oder angelegt wurde.
async function ask(tx: any, d: Delivery, to: "all" | number, p: { meters: number | null; payCents: number | null }, staff: Staff) {
  if (p.meters === null) throw bad("Bitte die Entfernung eintragen. Der Fahrer sieht sie vor der Annahme.");
  if (p.payCents === null) throw bad(staff.manager ? "Bitte die Vergütung eintragen. Der Fahrer sieht sie vor der Annahme." : "Für diesen Ort ist noch keine Vergütung eingestellt. Bitte den Manager fragen.");
  const people = await tx.select({ id: drivers.id }).from(drivers).where(and(eq(drivers.status, "active"), eq(drivers.online, true), to === "all" ? undefined : eq(drivers.id, to)));
  if (to !== "all" && !people.length) throw http(409, "OFFLINE", "Dieser Fahrer ist gerade nicht verfügbar.");
  const asked = await tx.select().from(deliveryOffers).where(eq(deliveryOffers.deliveryId, d.id));
  // „Alle“ fragt Fahrer, die schon abgelehnt haben, nur bei geänderter Vergütung erneut
  const same = d.payCents === p.payCents && d.meters === p.meters;
  const ids = people.map((x: any) => x.id).filter((id: number) => {
    const s = asked.find((a: any) => a.driverId === id)?.status;
    return !(same && (s === "offered" || (to === "all" && s === "declined")));
  });
  const [row] = await tx.update(deliveries).set({ ...p, status: "searching", toAll: to === "all" || (d.status === "searching" && d.toAll) }).where(eq(deliveries.id, d.id)).returning();
  if (ids.length) await tx.insert(deliveryOffers).values(ids.map((driverId: number) => ({ deliveryId: d.id, driverId })))
    .onConflictDoUpdate({ target: [deliveryOffers.deliveryId, deliveryOffers.driverId], set: { status: "offered", offeredAt: new Date(), answeredAt: null } });
  await log(tx, { actor: "staff", staffId: staff.id, deliveryId: d.id, driverId: to === "all" ? null : to, action: "searching", text: `${to === "all" ? "alle verfügbaren Fahrer" : "ein Fahrer"}, ${D.km(p.meters)}, ${D.euro(p.payCents)}` });
  return { row, ids };
}

const target = (v: any) => {
  if (v == null || v === "all") return v ?? null;
  if (!Number.isInteger(v)) throw bad("Bitte einen Fahrer wählen.");
  return v;
};

async function create(raw: any, staff: Staff) {
  const to = target(raw.to);
  let base: any;
  if (raw.orderId != null) {
    if (!Number.isInteger(raw.orderId)) throw bad("Diese Bestellung gibt es nicht.");
    const [o] = await db.select().from(orders).where(eq(orders.id, raw.orderId));
    if (!o || o.mode !== "delivery") throw bad("Diese Bestellung wird nicht geliefert.");
    if (!READY.includes(o.status)) throw http(409, "NOT_READY", o.status === "new" ? "Bitte die Bestellung zuerst bestätigen." : "Diese Bestellung ist schon abgeschlossen.");
    base = { orderId: o.id, zone: o.zone, plz: o.plz, collectCents: o.totalCents };
  } else base = D.checkManual(raw.manual);
  const p = await price(raw, base.zone, staff);
  try {
    return await db.transaction(async (tx) => {
      const [d] = await tx.insert(deliveries).values({ ...base, ...p, createdBy: staff.id }).returning();
      await log(tx, { actor: "staff", staffId: staff.id, deliveryId: d.id, action: "created", text: d.orderId ? `aus Bestellung Nr. ${d.orderId}` : "von Hand" });
      return to === null ? { row: d, ids: [] } : ask(tx, d, to, p, staff);
    });
  } catch (e) { throw constraint(e) ? http(409, "EXISTS", "Für diese Bestellung gibt es schon einen Lieferauftrag.") : e; }
}

async function change(id: number, raw: any, staff: Staff) {
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(deliveries).where(eq(deliveries.id, id)).for("update");
    if (!d) throw http(404, "NOT_FOUND", "Diesen Lieferauftrag gibt es nicht.");
    const stale = () => http(409, "STALE", "Der Lieferauftrag wurde gerade geändert. Die Liste ist jetzt aktuell.");
    const write = async (set: any, action: string, text = "") => {
      const [row] = await tx.update(deliveries).set(set).where(eq(deliveries.id, id)).returning();
      if (action !== "picked_up" && action !== "delivered") await tx.update(deliveryOffers).set({ status: "withdrawn", answeredAt: new Date() }).where(and(eq(deliveryOffers.deliveryId, id), inArray(deliveryOffers.status, ["offered", "accepted"])));
      await log(tx, { actor: "staff", staffId: staff.id, deliveryId: id, driverId: d.driverId, action, text });
      return row;
    };
    if (raw.action === "request") {
      const to = target(raw.to);
      if (to === null) throw bad("Bitte wählen, wer gefragt werden soll.");
      if (!["open", "searching"].includes(d.status)) throw stale();
      return { ...(await ask(tx, d, to, await price(raw, d.zone, staff, d), staff)), before: d };
    }
    if (raw.action === "release") {
      if (!["searching", "accepted"].includes(d.status)) throw stale();
      return { row: await write({ status: "open", driverId: null, acceptedAt: null, toAll: false }, "released"), before: d, ids: [] };
    }
    if (raw.action === "cancel") {
      const reason = D.clean(raw.reason);
      if (reason.length < 3 || reason.length > 200) throw bad("Bitte einen Grund angeben (3 bis 200 Zeichen).");
      if (!D.ACTIVE.includes(d.status)) throw stale();
      return { row: await write({ status: "cancelled", cancelledAt: new Date(), reason }, "cancelled", reason), before: d, ids: [] };
    }
    // Von Hand weiterschalten, zum Beispiel wenn das Handy des Fahrers leer ist
    if (raw.action === "pickup" && d.status === "accepted") return { row: await write({ status: "picked_up", pickedUpAt: new Date() }, "picked_up"), before: d, ids: [] };
    if (raw.action === "deliver" && d.status === "picked_up") return { row: await write({ status: "delivered", deliveredAt: new Date() }, "delivered"), before: d, ids: [] };
    throw ["pickup", "deliver"].includes(raw.action) ? stale() : bad("Unbekannte Aktion.");
  });
}

export default (req: Request, context: any) => answer("admin-deliveries", req, async () => {
  const { staff, denied } = await staffOrDeny(req);
  if (denied) return denied;
  const url = new URL(req.url), origin = url.origin, id = context.params?.id;
  await sync(context, origin);
  if (req.method === "GET" && !id) {
    if (url.searchParams.get("history") === "1") {
      const before = Number(url.searchParams.get("before")) || 0, rows = await list(before ? lt(deliveries.id, before) : undefined, 31);
      return json(200, { deliveries: rows.slice(0, 30), more: rows.length > 30 });
    }
    return json(200, await overview(staff, context));
  }
  const raw = await body(req);
  if (req.method === "POST" && !id) {
    const { row, ids } = await create(raw, staff);
    if (ids.length) later(context, tellDrivers(ids, offerNotice(row), origin));
    return json(201, { ...(await overview(staff, context)), id: row.id, asked: ids.length });
  }
  if (req.method === "PUT" && /^\d{1,9}$/.test(id ?? "")) {
    const { row, ids, before } = await change(Number(id), raw, staff);
    if (ids.length) later(context, tellDrivers(ids, offerNotice(row), origin));
    if (before.driverId && raw.action === "cancel") later(context, tellDrivers([before.driverId], cancelledNotice(row.id), origin));
    if (before.driverId && raw.action === "release") later(context, tellDrivers([before.driverId], { title: "Lieferung zurückgenommen", body: `Auftrag L${row.id} übernimmt jemand anderes. Du musst nichts mehr tun.`, tag: `delivery-${row.id}`, stay: true }, origin));
    return json(200, { ...(await overview(staff, context)), id: row.id, asked: ids.length });
  }
  return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
});

export const config = { path: ["/api/admin/deliveries", "/api/admin/deliveries/:id"], method: ["GET", "POST", "PUT"] };
