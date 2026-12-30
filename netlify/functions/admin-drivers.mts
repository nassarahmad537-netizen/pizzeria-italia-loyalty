// Pizzeria Italia – Fahrer-Verwaltung (nur Manager)
//
// GET  /api/admin/drivers                      alle Bewerbungen und Fahrer mit Beträgen, Vergütung, Vertragsbedingungen, Zahlungen
// GET  /api/admin/drivers/log?before=          Protokoll
// GET  /api/admin/drivers/:id                  Dokumente, offene Lieferungen, Verlauf einer Person
// GET  /api/admin/drivers/:id/documents/:sub   ein Dokument (jeder Abruf steht im Protokoll)
// PUT  /api/admin/drivers/:id                  {action: approve | reject | activate | deactivate | invite | note | erase, …}
// POST /api/admin/drivers/:id/payouts          {ids, amountCents, method, paidOn, note} Zahlung dokumentieren
// PUT  /api/admin/drivers/payouts/:kind        {reason} falsch erfasste Zahlung stornieren
// PUT  /api/admin/drivers/config               {pay} oder {terms}
import { and, desc, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deliveries, driverDevices, driverDocuments, driverLog, driverPayouts, drivers, driverSessions, driverTokens } from "../../db/driver-schema.js";
import D from "../../driver.js";
import { answer, bad, body, currentTerms, documents, erase, getDriverConfig, http, log, mailDriver, passwordLink, setDriverConfig, sync } from "../lib/drivers.mts";
import { json, staffOrDeny, type Staff } from "../lib/manager.mts";

const INVITE = 7 * 24 * 60; // Einladung gilt sieben Tage
const gone = () => http(404, "NOT_FOUND", "Diesen Fahrer gibt es nicht.");
const hide = ({ passwordHash, uploadHash, failedLogins, lockedUntil, ...d }: typeof drivers.$inferSelect) => ({ ...d, hasLogin: !!passwordHash });

async function overview() {
  const [people, sums, payouts, pay, terms] = await Promise.all([
    db.select().from(drivers).where(ne(drivers.status, "draft")).orderBy(desc(drivers.submittedAt)),
    db.select({
      id: deliveries.driverId, done: sql<number>`count(*) filter (where ${deliveries.status} = 'delivered')::int`,
      running: sql<number>`count(*) filter (where ${deliveries.status} in ('accepted','picked_up'))::int`,
      openCount: sql<number>`count(*) filter (where ${deliveries.status} = 'delivered' and ${deliveries.payoutId} is null)::int`,
      openCents: sql<number>`coalesce(sum(${deliveries.payCents}) filter (where ${deliveries.status} = 'delivered' and ${deliveries.payoutId} is null), 0)::int`,
      paidCents: sql<number>`coalesce(sum(${deliveries.payCents}) filter (where ${deliveries.payoutId} is not null), 0)::int`,
      last: sql<string | null>`max(${deliveries.deliveredAt})`.mapWith(deliveries.deliveredAt),
    }).from(deliveries).where(sql`${deliveries.driverId} is not null`).groupBy(deliveries.driverId),
    db.select().from(driverPayouts).orderBy(desc(driverPayouts.id)).limit(200),
    getDriverConfig("pay"), currentTerms(),
  ]);
  return {
    drivers: people.map((p) => ({ ...hide(p), done: 0, running: 0, openCount: 0, openCents: 0, paidCents: 0, last: null, ...sums.find((s) => s.id === p.id), id: p.id })),
    payouts, pay, terms: terms.text,
  };
}

// Nachricht mit Einmal-Link. Der Link kommt auch in die Antwort, falls die E-Mail nicht ankommt.
async function invite(d: { id: number; name: string; email: string }, origin: string, first: boolean) {
  const link = await passwordLink(db, d.id, origin, INVITE);
  const mailed = await mailDriver(d.email, {
    title: first ? "Willkommen im Lieferteam" : "Dein Zugang zum Fahrerbereich", key: `${d.id}-invite-${Date.now()}`,
    lines: [`Hallo ${d.name}, ${first ? "deine Bewerbung ist angenommen." : "hier ist dein neuer Zugangslink."}`, "Lege jetzt dein Passwort für den Fahrerbereich fest. Danach kannst du dich verfügbar schalten und Lieferangebote bekommen. Der Link gilt sieben Tage."],
    button: ["Passwort festlegen", link],
  });
  await log(db, { actor: "system", driverId: d.id, action: "mail", text: `Zugangslink ${mailed ? "gesendet" : "nicht zugestellt"}` });
  return { link, mailed };
}

async function change(id: number, raw: any, staff: Staff, context: any, origin: string) {
  const action = raw.action, by = { actor: "staff" as const, staffId: staff.id, driverId: id };
  const reason = D.clean(raw.reason);
  if (reason.length > 300) throw bad("Höchstens 300 Zeichen.");
  const move = (from: string[], set: Partial<typeof drivers.$inferInsert>, name: string, text = "") => db.transaction(async (tx) => {
    const [d] = await tx.select().from(drivers).where(eq(drivers.id, id)).for("no key update");
    if (!d || d.status === "draft") throw gone();
    if (!from.includes(d.status)) throw http(409, "STALE", "Der Status wurde gerade geändert. Die Liste ist jetzt aktuell.");
    if (name === "deactivated") {
      const [run] = await tx.select({ n: sql<number>`count(*)::int` }).from(deliveries).where(and(eq(deliveries.driverId, id), inArray(deliveries.status, ["accepted", "picked_up"])));
      if (run.n) throw http(409, "BUSY", "Dieser Fahrer hat noch laufende Lieferungen. Bitte diese zuerst abschließen oder den Fahrer abziehen.");
      for (const t of [driverSessions, driverTokens, driverDevices]) await tx.delete(t).where(eq(t.driverId, id));
    }
    const [row] = await tx.update(drivers).set(set).where(eq(drivers.id, id)).returning();
    await log(tx, { ...by, action: name, text });
    return row;
  });
  let extra = {};
  if (action === "approve") extra = await invite(await move(["pending"], { status: "active", decidedAt: new Date() }, "approved"), origin, true);
  else if (action === "invite") {
    const [d] = await db.select().from(drivers).where(and(eq(drivers.id, id), eq(drivers.status, "active")));
    if (!d) throw gone();
    await log(db, { ...by, action: "invited" });
    extra = await invite(d, origin, false);
  } else if (action === "reject") {
    const d = await move(["pending"], { status: "rejected", decidedAt: new Date() }, "rejected");
    const mailed = await mailDriver(d.email, {
      title: "Zu deiner Bewerbung im Lieferteam", key: `${id}-rejected`,
      lines: [`Hallo ${d.name}, danke für deine Bewerbung. Leider können wir sie gerade nicht annehmen.`, ...(reason ? [reason] : []), "Deine Unterlagen löschen wir spätestens nach sechs Monaten, auf Wunsch auch sofort."],
    });
    await log(db, { actor: "system", driverId: id, action: "mail", text: `Absage ${mailed ? "gesendet" : "nicht zugestellt"}` });
    extra = { mailed };
  } else if (action === "deactivate") { await move(["active"], { status: "inactive", online: false }, "deactivated"); await sync(context, origin); }
  else if (action === "activate") extra = await invite(await move(["inactive"], { status: "active" }, "activated"), origin, false);
  else if (action === "note") {
    const note = String(raw.note ?? "").trim();
    if (note.length > 1000) throw bad("Notiz: Höchstens 1000 Zeichen.");
    await move(["pending", "active", "inactive", "rejected"], { note }, "note");
  } else if (action === "erase") {
    const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(deliveries).where(and(eq(deliveries.driverId, id), eq(deliveries.status, "delivered"), isNull(deliveries.payoutId)));
    if (open.n) throw http(409, "UNPAID", "Es gibt noch offene Beträge. Bitte zuerst die Zahlung dokumentieren.");
    await move(["rejected", "inactive"], { note: "" }, "erased");
    await erase(id, context);
  } else throw bad("Unbekannte Aktion.");
  return extra;
}

async function pay(id: number, raw: any, staff: Staff) {
  const ids: number[] = Array.isArray(raw.ids) ? raw.ids : [], note = D.clean(raw.note);
  if (!ids.length || !ids.every(Number.isInteger)) throw bad("Bitte mindestens eine Lieferung auswählen.");
  if (!Object.hasOwn(D.METHOD, raw.method ?? "")) throw bad("Bitte die Zahlungsart wählen.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.paidOn ?? "") || !(Math.abs(Date.parse(raw.paidOn) - Date.now()) < 400 * 86_400_000)) throw bad("Bitte ein gültiges Datum wählen.");
  if (note.length > 200) throw bad("Notiz: Höchstens 200 Zeichen.");
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(deliveries).where(and(inArray(deliveries.id, ids), eq(deliveries.driverId, id), eq(deliveries.status, "delivered"), isNull(deliveries.payoutId))).orderBy(deliveries.id).for("update");
    const amountCents = rows.reduce((a, r) => a + r.payCents!, 0);
    if (rows.length !== new Set(ids).size || amountCents !== raw.amountCents) throw http(409, "STALE", "Die offenen Beträge haben sich geändert. Bitte prüfe die Auswahl noch einmal.");
    const [p] = await tx.insert(driverPayouts).values({ driverId: id, amountCents, method: raw.method, paidOn: raw.paidOn, note, staffId: staff.id }).returning();
    await tx.update(deliveries).set({ payoutId: p.id }).where(inArray(deliveries.id, rows.map((r) => r.id)));
    await log(tx, { actor: "staff", staffId: staff.id, driverId: id, action: "paid", text: `Zahlung ${p.id}: ${D.euro(amountCents)}, ${rows.length} Lieferungen, ${D.METHOD[raw.method]}` });
    return p;
  });
}

export default (req: Request, context: any) => answer("admin-drivers", req, async () => {
  const { staff, denied } = await staffOrDeny(req);
  if (denied) return denied;
  if (!staff.manager) throw http(403, "MANAGER_ACCESS_REQUIRED", "Nur der Manager darf diese Aktion ausführen.");
  const url = new URL(req.url), origin = url.origin, [first, kind, sub] = url.pathname.split("/").slice(4);
  const id = /^\d{1,9}$/.test(first ?? "") ? Number(first) : 0;

  if (req.method === "GET") {
    if (!first) { await sync(context, origin); return json(200, await overview()); }
    if (first === "log") {
      const before = Number(url.searchParams.get("before")) || 0;
      const rows = await db.select({ e: driverLog, name: drivers.name }).from(driverLog).leftJoin(drivers, eq(drivers.id, driverLog.driverId))
        .where(before ? lt(driverLog.id, before) : undefined).orderBy(desc(driverLog.id)).limit(51);
      return json(200, { rows: rows.slice(0, 50).map((r) => ({ ...r.e, name: r.name })), more: rows.length > 50 });
    }
    if (!id) throw gone();
    if (kind === "documents" && /^\d{1,9}$/.test(sub ?? "")) {
      const [doc] = await db.select().from(driverDocuments).where(and(eq(driverDocuments.id, Number(sub)), eq(driverDocuments.driverId, id)));
      const data = doc && await documents(context).get(doc.blobKey, { type: "arrayBuffer" });
      if (!data) throw http(404, "NOT_FOUND", "Dieses Dokument gibt es nicht mehr.");
      await log(db, { actor: "staff", staffId: staff.id, driverId: id, action: "viewed", text: D.DOC[doc.kind] });
      return new Response(data, { headers: { "content-type": doc.type, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'", "content-disposition": "attachment" } });
    }
    const [docs, open, events] = await Promise.all([
      db.select({ id: driverDocuments.id, kind: driverDocuments.kind, type: driverDocuments.type, bytes: driverDocuments.bytes }).from(driverDocuments).where(eq(driverDocuments.driverId, id)).orderBy(driverDocuments.id),
      db.select({ id: deliveries.id, orderId: deliveries.orderId, zone: deliveries.zone, meters: deliveries.meters, payCents: deliveries.payCents, deliveredAt: deliveries.deliveredAt }).from(deliveries)
        .where(and(eq(deliveries.driverId, id), eq(deliveries.status, "delivered"), isNull(deliveries.payoutId))).orderBy(deliveries.deliveredAt),
      db.select().from(driverLog).where(eq(driverLog.driverId, id)).orderBy(desc(driverLog.id)).limit(40),
    ]);
    return json(200, { docs, open, events });
  }

  const raw = await body(req);
  if (req.method === "POST" && id && kind === "payouts") return json(201, { payout: await pay(id, raw, staff) });
  if (req.method !== "PUT") return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
  if (first === "config") {
    await db.transaction(async (tx) => {
      if (raw.pay) {
        const pay = D.checkPay(raw.pay);
        await setDriverConfig(tx, "pay", pay);
        await log(tx, { actor: "staff", staffId: staff.id, action: "pay", text: pay.mode === "zone" ? `nach Lieferort: ${Object.entries<any>(pay.zones).filter(([, z]) => z.cents !== null).map(([n, z]) => `${n} ${D.euro(z.cents)}`).join(", ")}` : `nach Entfernung: ${pay.tiers.map((t: any) => `bis ${D.km(t.meters)} ${D.euro(t.cents)}`).join(", ")}` });
      } else {
        const text = String(raw.terms ?? "").replace(/\r\n/g, "\n").trim();
        if (text.length < 50 || text.length > 15000) throw bad("Vertragsbedingungen: Bitte 50 bis 15.000 Zeichen eintragen.");
        await setDriverConfig(tx, "terms", { text });
        await log(tx, { actor: "staff", staffId: staff.id, action: "terms" });
      }
    });
    return json(200, await overview());
  }
  if (first === "payouts" && /^\d{1,9}$/.test(kind ?? "")) {
    const reason = D.clean(raw.reason);
    if (reason.length < 3 || reason.length > 200) throw bad("Bitte einen Grund angeben (3 bis 200 Zeichen).");
    await db.transaction(async (tx) => {
      const [p] = await tx.update(driverPayouts).set({ voidedAt: new Date(), voidReason: reason }).where(and(eq(driverPayouts.id, Number(kind)), isNull(driverPayouts.voidedAt))).returning();
      if (!p) throw http(409, "STALE", "Diese Zahlung ist schon storniert.");
      await tx.update(deliveries).set({ payoutId: null }).where(eq(deliveries.payoutId, p.id));
      await log(tx, { actor: "staff", staffId: staff.id, driverId: p.driverId, action: "unpaid", text: `Zahlung ${p.id}: ${reason}` });
    });
    return json(200, await overview());
  }
  if (!id) throw gone();
  const extra = await change(id, raw, staff, context, origin);
  return json(200, { ...(await overview()), ...extra });
});

export const config = { path: ["/api/admin/drivers", "/api/admin/drivers/:id", "/api/admin/drivers/:id/:kind", "/api/admin/drivers/:id/:kind/:sub"], method: ["GET", "PUT", "POST"] };
