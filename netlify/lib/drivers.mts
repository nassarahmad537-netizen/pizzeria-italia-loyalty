// Gemeinsames für das Fahrer- und Liefersystem: Fahrer-Zugang, Protokoll, Nachrichten und der Abgleich offener Aufträge.
// Fahrer haben eigene Zugänge in eigenen Tabellen, völlig getrennt von den Kunden- und Mitarbeiterkonten in Supabase.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deliveries, driverConfig, driverDevices, driverDocuments, driverLog, drivers, driverSessions, driverTokens } from "../../db/driver-schema.js";
import D from "../../driver.js";
import { esc, resend, senderAddress } from "./mail.mts";
import { json } from "./manager.mts";
import { push, pushStaff, tries } from "./notify.mts";
import { isLive } from "./orders.mts";

export type Driver = typeof drivers.$inferSelect;
export type Delivery = typeof deliveries.$inferSelect;
type Tx = Pick<typeof db, "select" | "insert" | "update" | "delete" | "execute">;

export const http = (status: number, code: string, message: string) => Object.assign(new Error(message), { http: status, code });
export const bad = (message: string) => http(400, "INVALID", message);
export const constraint = (e: any) => (e?.cause?.code ?? e?.code) === "23505"; // schon vorhanden (eindeutiger Index)

// Einheitliche Fehlerantworten. Fremde Seiten dürfen nichts auslösen, auch nicht mit dem Cookie eines Fahrers.
export async function answer(name: string, req: Request, run: () => Promise<Response>) {
  try {
    const site = req.headers.get("sec-fetch-site"), from = req.headers.get("origin");
    if (req.method !== "GET" && (site ? site !== "same-origin" : from && from !== new URL(req.url).origin)) throw http(403, "ORIGIN", "Diese Anfrage kommt von einer fremden Seite.");
    return await run();
  } catch (e: any) {
    if (e?.http) return json(e.http, { error: e.code, message: e.message });
    if (e?.code === "INVALID") return json(400, { error: e.code, message: e.message, field: e.field });
    console.error(name, e);
    return json(502, { error: "UNAVAILABLE", message: "Der Server ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen." });
  }
}
export async function body(req: Request, max = 20000): Promise<any> {
  const t = await req.text();
  let d: any = null;
  if (t.length <= max) try { d = JSON.parse(t); } catch { /* unten */ }
  if (!d || typeof d !== "object" || Array.isArray(d)) throw bad("Die Angaben sind nicht lesbar.");
  return d;
}

// Vorschauen speichern Dokumente getrennt von der echten Seite
export const documents = (context: any) => getStore({ name: isLive(context) ? "driver-documents" : "driver-documents-preview", consistency: "strong" });

export async function getDriverConfig(key: "pay" | "terms"): Promise<any> {
  const [row] = await db.select().from(driverConfig).where(eq(driverConfig.key, key));
  return row?.value ?? null;
}
export const setDriverConfig = (tx: Tx, key: "pay" | "terms", value: any) =>
  tx.insert(driverConfig).values({ key, value }).onConflictDoUpdate({ target: driverConfig.key, set: { value } });
export async function currentTerms(): Promise<{ text: string; version: string }> {
  const text = (await getDriverConfig("terms"))?.text ?? D.TERMS;
  return { text, version: sha(text).slice(0, 12) };
}

export const log = (tx: Tx, e: { actor: "staff" | "driver" | "applicant" | "system"; staffId?: string; driverId?: number | null; deliveryId?: number; action: string; text?: string }) =>
  tx.insert(driverLog).values(e);

// ---- Zugang ----
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) =>
  scrypt(pw.normalize("NFKC"), salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `s1.${salt.toString("base64url")}.${(await derive(pw, salt)).toString("base64url")}`;
}
// Ohne gespeichertes Passwort wird trotzdem gerechnet: Die Antwortzeit verrät nicht, ob es den Zugang gibt
export async function checkHash(pw: string, stored: string | null | undefined) {
  const [, salt, want] = (stored ?? `s1.${"A".repeat(22)}.${"A".repeat(43)}`).split(".");
  const same = timingSafeEqual(await derive(pw, Buffer.from(salt, "base64url")), Buffer.from(want, "base64url"));
  return same && !!stored;
}

const COOKIE = "pi_driver", DAYS = 30;
const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/api/driver; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
export const clearCookie = () => cookie("", 0);
const sessionToken = (req: Request) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(req.headers.get("cookie") || "")?.[1] ?? null;
export async function openSession(tx: Tx, driverId: number) {
  const t = secret();
  await tx.insert(driverSessions).values({ hash: sha(t), driverId, expiresAt: new Date(Date.now() + DAYS * 86_400_000) });
  return cookie(t, DAYS * 86_400);
}
export async function closeSession(req: Request) {
  const t = sessionToken(req);
  if (t) await db.delete(driverSessions).where(eq(driverSessions.hash, sha(t)));
}
// Angemeldeter und zugelassener Fahrer, sonst Fehler 401. Deaktivierte kommen sofort nicht mehr hinein.
export async function requireDriver(req: Request): Promise<Driver> {
  const t = sessionToken(req);
  const [row] = t ? await db.select({ d: drivers }).from(driverSessions).innerJoin(drivers, eq(drivers.id, driverSessions.driverId))
    .where(and(eq(driverSessions.hash, sha(t)), gt(driverSessions.expiresAt, new Date()), eq(drivers.status, "active"))) : [];
  if (!row) throw http(401, "SESSION_REQUIRED", "Bitte melde dich an.");
  if (!row.d.lastSeenAt || Date.now() - row.d.lastSeenAt.getTime() > 60_000) await db.update(drivers).set({ lastSeenAt: new Date() }).where(eq(drivers.id, row.d.id));
  return row.d;
}
// Link zum Festlegen des Passworts. Der Schlüssel steht hinter #, kommt also nie in Server-Protokolle.
export async function passwordLink(tx: Tx, driverId: number, origin: string, minutes: number) {
  const t = secret();
  await tx.insert(driverTokens).values({ hash: sha(t), driverId, expiresAt: new Date(Date.now() + minutes * 60_000) });
  return `${origin}/fahrer#passwort=${t}`;
}

// ---- Nachrichten ----
export async function mailDriver(to: string, m: { title: string; lines: string[]; button?: [string, string]; key: string }) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  return tries(async () => {
    const from = await senderAddress(key);
    if (!from) throw new Error("kein Absender");
    const foot = "Fragen? Ruf uns an: 04489 / 404 64 50";
    const text = [m.title, "", ...m.lines.flatMap((l) => [l, ""]), ...(m.button ? [`${m.button[0]}: ${m.button[1]}`, ""] : []), foot, "Pizzeria Italia, Hauptstraße 461, 26689 Augustfehn"].join("\n");
    const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(m.title)}</title></head>
<body style="margin:0;padding:20px 12px;background:#f3efe6;font-family:Arial,Helvetica,sans-serif;color:#1c2720;font-size:15px;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px"><tr><td style="padding:26px 24px">
<div style="font-family:Georgia,serif;font-size:18px;color:#775614">Pizzeria Italia, Lieferteam</div>
<h1 style="font-family:Georgia,serif;font-size:24px;line-height:1.2;margin:14px 0 8px">${esc(m.title)}</h1>
${m.lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join("")}
${m.button ? `<p style="margin:22px 0"><a href="${esc(m.button[1])}" style="display:inline-block;padding:13px 22px;border-radius:10px;background:#c5a765;color:#172019;font-weight:bold;text-decoration:none">${esc(m.button[0])}</a></p>` : ""}
<p style="margin:0;color:#6b706a;font-size:13px">${foot}<br>Hauptstraße 461, 26689 Augustfehn</p>
</td></tr></table></body></html>`;
    const r = await resend("/emails", key, { method: "POST", headers: { "idempotency-key": `driver-${m.key}` }, body: { from, to: [to], subject: m.title, text, html } });
    if (!r.ok) throw new Error(`Resend ${r.status}`);
    return true;
  }, "driver mail");
}

// Push an alle Geräte der Fahrer. Wer kein Gerät angemeldet hat, bekommt dieselbe Nachricht per E-Mail.
export async function tellDrivers(ids: number[], n: { title: string; body: string; tag: string; stay?: boolean }, origin: string) {
  if (!ids.length) return;
  const [devices, people] = await Promise.all([
    db.select().from(driverDevices).where(inArray(driverDevices.driverId, ids)),
    db.select({ id: drivers.id, email: drivers.email }).from(drivers).where(inArray(drivers.id, ids)),
  ]);
  const url = `${origin}/fahrer`, stamp = Date.now().toString(36);
  await Promise.all(people.map(async (p) => {
    const sent = await Promise.all(devices.filter((d) => d.driverId === p.id).map((d) => tries(async () => {
      const ok = await push(d.subscription, { ...n, url });
      if (!ok) await db.delete(driverDevices).where(eq(driverDevices.endpoint, d.endpoint));
      return ok;
    }, "driver push")));
    if (!sent.some(Boolean)) await mailDriver(p.email, { title: n.title, lines: [n.body], button: ["Fahrerbereich öffnen", url], key: `${p.id}-${n.tag}-${stamp}` });
  }));
}
export const tellStaff = (n: { title: string; body: string; tag: string; stay?: boolean }, origin: string) => pushStaff({ ...n, url: `${origin}/admin#drivers` });

// Nachrichten gehen nach der Antwort hinaus und können sie nie scheitern lassen
export const later = (context: any, ...jobs: (Promise<any> | undefined)[]) =>
  context.waitUntil(Promise.allSettled(jobs).then((r) => r.forEach((x) => { if (x.status === "rejected") console.error("driver notify", x.reason); })));

// ---- Abgleich ----
// Läuft vor jedem Lesen und nach jeder Antwort eines Fahrers. Jeder Schritt ist einzeln gültig und darf beliebig oft laufen.
// Bestellungen werden dabei nur gelesen: Eine stornierte Bestellung storniert ihren Lieferauftrag, nie umgekehrt.
export async function sync(context: any, origin: string) {
  const off = await db.update(drivers).set({ online: false }).where(and(eq(drivers.online, true), sql`${drivers.onlineAt} < now() - make_interval(hours => ${D.ONLINE_HOURS})`)).returning({ id: drivers.id });
  for (const d of off) await log(db, { actor: "system", driverId: d.id, action: "offline", text: `automatisch nach ${D.ONLINE_HOURS} Stunden` });

  const gone = await db.update(deliveries).set({ status: "cancelled", cancelledAt: new Date(), reason: "Bestellung storniert" })
    .where(and(inArray(deliveries.status, D.ACTIVE), sql`exists (select 1 from orders o where o.id = deliveries.order_id and o.status = 'cancelled')`))
    .returning({ id: deliveries.id, driverId: deliveries.driverId });
  for (const d of gone) await log(db, { actor: "system", deliveryId: d.id, driverId: d.driverId, action: "cancelled", text: "Bestellung storniert" });

  await db.execute(sql`update delivery_offers f set status = 'withdrawn', answered_at = now() from deliveries d, drivers p
    where f.delivery_id = d.id and f.driver_id = p.id and f.status = 'offered' and (d.status <> 'searching' or not p.online or p.status <> 'active')`);

  const idle = await db.update(deliveries).set({ status: "open" })
    .where(and(eq(deliveries.status, "searching"), eq(deliveries.toAll, false), sql`not exists (select 1 from delivery_offers f where f.delivery_id = deliveries.id and f.status = 'offered')`))
    .returning({ id: deliveries.id, orderId: deliveries.orderId });
  for (const d of idle) await log(db, { actor: "system", deliveryId: d.id, action: "open", text: "kein angefragter Fahrer mehr offen" });

  later(context,
    ...gone.filter((d) => d.driverId).map((d) => tellDrivers([d.driverId!], cancelledNotice(d.id), origin)),
    ...idle.map((d) => tellStaff({ title: `${label(d)}: Fahrer hat abgelehnt`, body: "Bitte einen weiteren Fahrer anfragen.", tag: `delivery-${d.id}`, stay: true }, origin)));
}
export const label = (d: { id: number; orderId: number | null }) => (d.orderId ? `Bestellung Nr. ${d.orderId}` : `Lieferauftrag L${d.id}`);
export const cancelledNotice = (id: number) => ({ title: "Lieferung storniert", body: `Lieferauftrag L${id} wurde storniert. Bitte melde dich im Restaurant, falls du schon unterwegs bist.`, tag: `delivery-${id}`, stay: true });
export const offerNotice = (d: Delivery) => ({ title: "Neues Lieferangebot", body: `${d.zone}, ${D.km(d.meters!)}, Vergütung ${D.euro(d.payCents!)}`, tag: `delivery-${d.id}`, stay: true });

// ---- Daten löschen ----
// Entfernt alle personenbezogenen Angaben und Dokumente. Lieferungen und Zahlungen bleiben ohne Namen für die Buchhaltung.
export async function erase(driverId: number, context: any) {
  const docs = await db.select().from(driverDocuments).where(eq(driverDocuments.driverId, driverId));
  const store = documents(context);
  for (const d of docs) await store.delete(d.blobKey);
  await db.transaction(async (tx) => {
    for (const t of [driverDocuments, driverTokens, driverSessions, driverDevices]) await tx.delete(t).where(eq(t.driverId, driverId));
    await tx.update(drivers).set({ status: "erased", name: `Fahrer ${driverId}`, phone: "", email: "", street: "", plz: "", city: "", note: "", passwordHash: null, uploadHash: null, online: false }).where(eq(drivers.id, driverId));
  });
}
