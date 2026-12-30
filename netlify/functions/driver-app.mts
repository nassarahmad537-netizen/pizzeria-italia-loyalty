// Pizzeria Italia – Fahrerbereich (nur angemeldete, zugelassene Fahrer; jede Abfrage ist auf den eigenen Fahrer beschränkt)
//
// GET /api/driver/me                 Status, Angebote, laufende Lieferungen, Beträge
// GET /api/driver/history?before=    eigene Lieferungen und Zahlungen
// PUT /api/driver/online             {online}
// PUT /api/driver/device             {subscription} oder {endpoint, off: true}
// PUT /api/driver/jobs/:id           {action: accept, payCents} | {action: decline | pickup | deliver}
//
// Vor der Annahme sieht ein Fahrer nur Ort, Entfernung, Zeit und Vergütung. Name, Adresse und Telefonnummer gibt es
// ausschließlich für eigene laufende Lieferungen; nach der Zustellung verschwinden sie wieder. Standorte werden nie erfasst.
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deliveries, deliveryOffers, driverDevices, driverPayouts, drivers } from "../../db/driver-schema.js";
import { orders } from "../../db/schema.js";
import D from "../../driver.js";
import { answer, bad, body, http, label, later, log, requireDriver, sync, tellDrivers, tellStaff, type Driver } from "../lib/drivers.mts";
import { json } from "../lib/manager.mts";
import { checkSubscription, vapid } from "../lib/notify.mts";

const dueAt = sql<string | null>`coalesce(${orders.readyAt}, ${orders.wantedAt}, ${deliveries.dueAt})`.mapWith(deliveries.dueAt);

async function me(d: Driver) {
  // Wer verfügbar ist, bekommt auch Anfragen an alle, die vor seinem Einschalten gestellt wurden
  if (d.online) await db.execute(sql`insert into delivery_offers (delivery_id, driver_id) select id, ${d.id}::int from deliveries where status = 'searching' and to_all
    on conflict (delivery_id, driver_id) do update set status = 'offered', offered_at = now(), answered_at = null where delivery_offers.status = 'withdrawn'`);
  const [offers, active, [sum], keys] = await Promise.all([
    d.online ? db.select({ id: deliveries.id, zone: deliveries.zone, meters: deliveries.meters, payCents: deliveries.payCents, dueAt }).from(deliveryOffers)
      .innerJoin(deliveries, eq(deliveries.id, deliveryOffers.deliveryId)).leftJoin(orders, eq(orders.id, deliveries.orderId))
      .where(and(eq(deliveryOffers.driverId, d.id), eq(deliveryOffers.status, "offered"), eq(deliveries.status, "searching"))).orderBy(deliveries.id) : [],
    db.select({ j: deliveries, dueAt, name: orders.name, phone: orders.phone, street: orders.street, note: orders.note }).from(deliveries)
      .leftJoin(orders, eq(orders.id, deliveries.orderId)).where(and(eq(deliveries.driverId, d.id), inArray(deliveries.status, ["accepted", "picked_up"]))).orderBy(deliveries.acceptedAt),
    db.select({
      open: sql<number>`coalesce(sum(${deliveries.payCents}) filter (where ${deliveries.payoutId} is null), 0)::int`,
      paid: sql<number>`coalesce(sum(${deliveries.payCents}) filter (where ${deliveries.payoutId} is not null), 0)::int`,
      count: sql<number>`count(*)::int`,
    }).from(deliveries).where(and(eq(deliveries.driverId, d.id), eq(deliveries.status, "delivered"))),
    vapid(),
  ]);
  return {
    driver: { name: d.name, vehicle: d.vehicle, online: d.online, until: d.online ? new Date(d.onlineAt!.getTime() + D.ONLINE_HOURS * 3_600_000) : null },
    offers,
    active: active.map(({ j, dueAt, ...o }) => ({
      id: j.id, orderId: j.orderId, status: j.status, zone: j.zone, plz: j.plz, meters: j.meters, payCents: j.payCents, collectCents: j.collectCents, dueAt,
      customer: j.orderId ? o : j.contact,
    })),
    sum, pushKey: keys.publicKey,
  };
}

async function act(d: Driver, id: number, raw: any) {
  const action = raw.action;
  return db.transaction(async (tx) => {
    // Immer erst den Fahrer, dann den Auftrag sperren: Deaktivieren und Annehmen können sich nicht überholen
    const [own] = await tx.select().from(drivers).where(eq(drivers.id, d.id)).for("no key update");
    if (own.status !== "active") throw http(401, "SESSION_REQUIRED", "Bitte melde dich an.");
    const [j] = await tx.select().from(deliveries).where(eq(deliveries.id, id)).for("update");
    const [offer] = j ? await tx.select().from(deliveryOffers).where(and(eq(deliveryOffers.deliveryId, id), eq(deliveryOffers.driverId, d.id))) : [];
    // Fremde Aufträge verhalten sich wie nicht vorhandene
    if (!j || !offer) throw http(404, "NOT_FOUND", "Diesen Auftrag gibt es für dich nicht.");
    const answerOffer = (status: string) => tx.update(deliveryOffers).set({ status, answeredAt: new Date() }).where(and(eq(deliveryOffers.deliveryId, id), eq(deliveryOffers.driverId, d.id)));

    if (action === "accept") {
      if (j.driverId === d.id && j.status === "accepted") return { j, done: false }; // doppelt getippt
      if (j.status !== "searching" || offer.status !== "offered") throw http(409, "TAKEN", "Dieser Auftrag ist nicht mehr frei.");
      if (!own.online) throw http(409, "OFFLINE", "Bitte schalte dich zuerst auf „Online“.");
      if (raw.payCents !== j.payCents) throw http(409, "CHANGED", "Das Angebot wurde gerade geändert. Bitte sieh es dir noch einmal an.");
      const [row] = await tx.update(deliveries).set({ status: "accepted", driverId: d.id, acceptedAt: new Date() })
        .where(and(eq(deliveries.id, id), eq(deliveries.status, "searching"))).returning();
      await tx.update(deliveryOffers).set({ status: "withdrawn", answeredAt: new Date() }).where(and(eq(deliveryOffers.deliveryId, id), eq(deliveryOffers.status, "offered")));
      await answerOffer("accepted");
      await log(tx, { actor: "driver", driverId: d.id, deliveryId: id, action: "accepted", text: D.euro(j.payCents!) });
      return { j: row, done: true };
    }
    if (action === "decline") {
      if (offer.status === "declined") return { j, done: false };
      if (j.status !== "searching" || offer.status !== "offered") throw http(409, "TAKEN", "Dieser Auftrag ist nicht mehr frei.");
      await answerOffer("declined");
      await log(tx, { actor: "driver", driverId: d.id, deliveryId: id, action: "declined" });
      return { j, done: true };
    }
    const step = { pickup: ["accepted", "picked_up", "pickedUpAt"], deliver: ["picked_up", "delivered", "deliveredAt"] }[action as string];
    if (!step) throw bad("Unbekannte Aktion.");
    if (j.driverId !== d.id) throw http(404, "NOT_FOUND", "Diesen Auftrag gibt es für dich nicht.");
    if (j.status === step[1]) return { j, done: false };
    if (j.status !== step[0]) throw http(409, "STALE", "Dieser Schritt ist gerade nicht möglich. Die Ansicht wird aktualisiert.");
    const [row] = await tx.update(deliveries).set({ status: step[1], [step[2]]: new Date() }).where(eq(deliveries.id, id)).returning();
    await log(tx, { actor: "driver", driverId: d.id, deliveryId: id, action: step[1] });
    return { j: row, done: true };
  });
}

export default (req: Request, context: any) => answer("driver-app", req, async () => {
  let d = await requireDriver(req);
  const url = new URL(req.url), origin = url.origin, part = url.pathname.split("/")[3];
  const fresh = async () => {
    await sync(context, origin);
    [d] = await db.select().from(drivers).where(eq(drivers.id, d.id));
    return json(200, await me(d));
  };
  if (req.method === "GET" && part === "me") return fresh();

  if (req.method === "GET" && part === "history") {
    const before = Number(url.searchParams.get("before")) || 0;
    const [rows, payouts] = await Promise.all([
      db.select({
        id: deliveries.id, orderId: deliveries.orderId, status: deliveries.status, zone: deliveries.zone, meters: deliveries.meters, payCents: deliveries.payCents,
        at: sql<string>`coalesce(${deliveries.deliveredAt}, ${deliveries.cancelledAt})`.mapWith(deliveries.deliveredAt), paid: sql<boolean>`${deliveries.payoutId} is not null`,
      }).from(deliveries).where(and(eq(deliveries.driverId, d.id), inArray(deliveries.status, ["delivered", "cancelled"]), before ? lt(deliveries.id, before) : undefined)).orderBy(desc(deliveries.id)).limit(31),
      db.select({ id: driverPayouts.id, amountCents: driverPayouts.amountCents, method: driverPayouts.method, paidOn: driverPayouts.paidOn }).from(driverPayouts)
        .where(and(eq(driverPayouts.driverId, d.id), sql`${driverPayouts.voidedAt} is null`)).orderBy(desc(driverPayouts.paidOn), desc(driverPayouts.id)).limit(100),
    ]);
    return json(200, { rows: rows.slice(0, 30), more: rows.length > 30, payouts });
  }
  if (req.method !== "PUT") return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
  const raw = await body(req, 5000);

  if (part === "online") {
    const online = raw.online === true;
    const [row] = await db.update(drivers).set({ online, onlineAt: online ? new Date() : d.onlineAt }).where(and(eq(drivers.id, d.id), eq(drivers.status, "active"))).returning({ id: drivers.id });
    if (row && online !== d.online) await log(db, { actor: "driver", driverId: d.id, action: online ? "online" : "offline" });
    return fresh();
  }
  if (part === "device") {
    if (raw.off === true) await db.delete(driverDevices).where(and(eq(driverDevices.endpoint, String(raw.endpoint ?? "")), eq(driverDevices.driverId, d.id)));
    else {
      const subscription = checkSubscription(raw.subscription);
      if (!subscription) throw bad("Dieser Browser unterstützt keine Push-Nachrichten.");
      await db.insert(driverDevices).values({ endpoint: subscription.endpoint, subscription, driverId: d.id })
        .onConflictDoUpdate({ target: driverDevices.endpoint, set: { subscription, driverId: d.id } });
    }
    return json(200, { ok: true });
  }
  if (part === "jobs" && /^\d{1,9}$/.test(context.params?.id ?? "")) {
    await sync(context, origin); // eine inzwischen stornierte Bestellung nicht mehr annehmen lassen
    const { j, done } = await act(d, Number(context.params.id), raw);
    if (done && raw.action === "accept") later(context,
      tellDrivers([d.id], { title: "Lieferung angenommen", body: `Auftrag L${j.id} nach ${j.zone}. Bitte jetzt im Restaurant abholen.`, tag: `delivery-${j.id}` }, origin),
      tellStaff({ title: `${label(j)}: Fahrer gefunden`, body: `Lieferung nach ${j.zone} ist angenommen.`, tag: `delivery-${j.id}` }, origin));
    if (done && ["pickup", "deliver"].includes(raw.action)) later(context,
      tellStaff({ title: `${label(j)}: ${D.STATUS[j.status]}`, body: `Lieferung nach ${j.zone}.`, tag: `delivery-${j.id}` }, origin));
    return fresh();
  }
  return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
});

export const config = { path: ["/api/driver/me", "/api/driver/history", "/api/driver/online", "/api/driver/device", "/api/driver/jobs/:id"], method: ["GET", "PUT"] };
