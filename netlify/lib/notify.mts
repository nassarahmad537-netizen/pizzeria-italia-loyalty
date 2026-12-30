// Nachrichten zu Bestellungen: Push und E-Mail an den Kunden, Push an die Geräte des Restaurants.
// Der Versand läuft auf dem Server und hängt nie davon ab, dass eine Seite geöffnet ist.
import { eq } from "drizzle-orm";
import * as webpush from "web-push";
import { db } from "../../db/index.js";
import { orderConfig, orderEvents, orders, staffDevices } from "../../db/schema.js";
import O from "../../order.js";
import M from "../../menu.js";
import { esc, resend, senderAddress } from "./mail.mts";
import { getConfig, type Order } from "./orders.mts";

const CONTACT = "https://pizzeria-italia-treue.de";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Schlüsselpaar für Push: entsteht einmalig beim ersten Bedarf und bleibt in der Datenbank
export async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  const have = await getConfig("vapid");
  if (have) return have;
  await db.insert(orderConfig).values({ key: "vapid", value: webpush.generateVAPIDKeys() }).onConflictDoNothing();
  return getConfig("vapid");
}

// Nur Adressen der bekannten Push-Dienste, damit niemand den Server andere Ziele aufrufen lässt
const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];
export function checkSubscription(s: any) {
  let u: URL | null = null;
  try { u = new URL(s?.endpoint); } catch { /* unten */ }
  const key = (v: any) => typeof v === "string" && /^[\w+/=-]{10,200}$/.test(v);
  if (!u || u.protocol !== "https:" || String(s.endpoint).length > 1000 || !HOSTS.some((h) => h.test(u!.hostname)) || !key(s.keys?.p256dh) || !key(s.keys?.auth)) return null;
  return { endpoint: u.href, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

// true = angenommen, false = Gerät abgemeldet; andere Fehler werden geworfen
export async function push(sub: any, data: Record<string, any>) {
  try {
    await webpush.sendNotification(sub, JSON.stringify(data), {
      vapidDetails: { subject: CONTACT, ...(await vapid()) }, TTL: 3600, urgency: "high", timeout: 8000,
    });
    return true;
  } catch (e: any) {
    if (e?.statusCode === 404 || e?.statusCode === 410) return false;
    throw e;
  }
}

// Bis zu drei Versuche; dieselbe Resend-Kennung verhindert doppelte E-Mails
export async function tries(fn: () => Promise<boolean>, label: string) {
  for (const pause of [0, 2000, 6000]) {
    if (pause) await wait(pause);
    try { return await fn(); } catch (e: any) { console.error("notify", label, e?.statusCode ?? "", e?.message); }
  }
  return false;
}

function mail(o: Order, n: { title: string; body: string }, url: string) {
  const items = o.items as any[];
  const line = (x: any) => `${x.qty} × ${x.number ? x.number + " " : ""}${M.plain(x.name)}${x.size ? `, ${x.size}` : ""}`;
  const more = (x: any) => [...x.extras.map((e: any) => `+ ${O.extraText(e)}`), ...(x.note ? [`Wunsch: ${x.note}`] : [])];
  const where = o.mode === "delivery" ? `Lieferung an ${o.street}, ${o.plz} ${o.zone}` : "Abholung: Hauptstraße 461, 26689 Augustfehn";
  const wish = o.wantedAt ? `Wunschzeit: ${O.when(o.wantedAt)}` : "Wunschzeit: so schnell wie möglich";
  const sums = [...(o.feeCents ? [["Liefergebühr", o.feeCents]] : []), ["Gesamt, bar zu bezahlen", o.totalCents]] as [string, number][];
  const text = [n.title, "", n.body, "", `Bestellung Nr. ${o.id}`, where, wish, "",
    ...items.flatMap((x) => [`${line(x)}: ${M.euro(x.cents)}`, ...more(x).map((m) => `  ${m}`)]), "",
    ...sums.map(([k, v]) => `${k}: ${M.euro(v)}`), "", `Status ansehen: ${url}`, "", "Fragen? Ruf uns an: 04489 / 404 64 50", "Pizzeria Italia, Hauptstraße 461, 26689 Augustfehn"].join("\n");
  const row = (a: string, b: string, s = "") => `<tr><td style="padding:7px 0;border-top:1px solid #eee5cf;${s}">${a}</td><td align="right" style="padding:7px 0 7px 12px;border-top:1px solid #eee5cf;white-space:nowrap;vertical-align:top;${s}">${b}</td></tr>`;
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(n.title)}</title></head>
<body style="margin:0;padding:20px 12px;background:#f3efe6;font-family:Arial,Helvetica,sans-serif;color:#1c2720;font-size:15px;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px"><tr><td style="padding:26px 24px">
<div style="font-family:Georgia,serif;font-size:18px;color:#775614">Pizzeria Italia</div>
<h1 style="font-family:Georgia,serif;font-size:24px;line-height:1.2;margin:14px 0 8px">${esc(n.title)}</h1>
<p style="margin:0 0 16px">${esc(n.body)}</p>
<p style="margin:0 0 16px">Bestellung Nr. ${o.id}<br>${esc(where)}<br>${esc(wish)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">
${items.map((x) => row(esc(line(x)) + more(x).map((m) => `<br><span style="color:#6b706a">${esc(m)}</span>`).join(""), M.euro(x.cents))).join("")}
${sums.map(([k, v], i) => row(k, M.euro(v), i === sums.length - 1 ? "font-weight:bold" : "")).join("")}</table>
<p style="margin:22px 0"><a href="${esc(url)}" style="display:inline-block;padding:13px 22px;border-radius:10px;background:#c5a765;color:#172019;font-weight:bold;text-decoration:none">Status ansehen</a></p>
<p style="margin:0;color:#6b706a;font-size:13px">Fragen? Ruf uns an: <a href="tel:+4944894046450" style="color:#775614">04489 / 404 64 50</a><br>Hauptstraße 461, 26689 Augustfehn</p>
</td></tr></table></body></html>`;
  return { text, html };
}

// kind siehe notice() in order.js. Das Ergebnis steht danach im Verlauf, das Restaurant sieht es bei der Bestellung.
export async function notifyCustomer(o: Order, eventId: number, kind: string, origin: string) {
  const n = O.notice(o, kind);
  if (!n) return;
  const url = `${origin}/#bestellung=${o.token}`, jobs: Promise<boolean>[] = [];
  if (o.push) jobs.push(tries(async () => {
    const ok = await push(o.push, { title: n.title, body: n.body, url, tag: `order-${o.id}` });
    if (!ok) await db.update(orders).set({ push: null }).where(eq(orders.id, o.id));
    return ok;
  }, "push"));
  const key = process.env.RESEND_API_KEY;
  if (o.email && key) jobs.push(tries(async () => {
    const from = await senderAddress(key);
    if (!from) throw new Error("kein Absender");
    const r = await resend("/emails", key, {
      method: "POST", headers: { "idempotency-key": `order-${o.token.slice(0, 12)}-${eventId}` },
      body: { from, to: [o.email], subject: `${n.title} (Nr. ${o.id})`, ...mail(o, n, url) },
    });
    if (!r.ok) throw new Error(`Resend ${r.status}`);
    return true;
  }, "mail"));
  const done = await Promise.all(jobs);
  const notice = done.some(Boolean) ? "sent" : jobs.length || o.email ? "failed" : "none";
  await db.update(orderEvents).set({ notice }).where(eq(orderEvents.id, eventId));
}

// Eine Nachricht an alle angemeldeten Geräte des Restaurants. Abgemeldete Geräte werden entfernt.
export async function pushStaff(data: { title: string; body: string; url: string; tag: string; stay?: boolean }) {
  const list = await db.select().from(staffDevices);
  const done = await Promise.all(list.map(async (d) => {
    let gone = false;
    const ok = await tries(async () => {
      const r = await push(d.subscription, data);
      gone = !r;
      return r;
    }, "staff");
    if (gone) await db.delete(staffDevices).where(eq(staffDevices.endpoint, d.endpoint));
    return ok;
  }));
  return { devices: list.length, sent: done.filter(Boolean).length };
}

export async function notifyStaff(o: Order, origin: string) {
  const body = `${o.mode === "delivery" ? `Lieferung ${o.zone}` : "Abholung"}, ${M.euro(o.totalCents)}, ${o.wantedAt ? O.when(o.wantedAt) : "so schnell wie möglich"}`;
  const r = await pushStaff({ title: `Neue Bestellung Nr. ${o.id}`, body, url: `${origin}/admin#orders`, tag: `new-${o.id}`, stay: true });
  if (!r.sent) console.warn(`Bestellung ${o.id}: kein Gerät des Restaurants benachrichtigt (${r.devices} angemeldet)`);
}

// Testnachricht an genau ein Gerät. false = Gerät ist beim Push-Dienst abgemeldet
export const pushTest = (subscription: any, origin: string) =>
  push(subscription, { title: "Testnachricht", body: "So meldet dieses Gerät neue Bestellungen und neue Kunden.", url: `${origin}/admin#orders`, tag: `test-${Date.now()}` });
