// Pizzeria Italia – „Meine Bestellungen“
//
// POST /api/my-orders         {tokens, before?}  Bestellungen des angemeldeten Kontos (account) und Bestellungen dieses
//                             Geräts, deren geheimen Schlüssel der Browser kennt (device). Ohne Anmeldung: account = null
// POST /api/my-orders/claim   {tokens}           angemeldet: Bestellungen mit geheimem Schlüssel ins Konto übernehmen
//
// Übernommen wird nur, was der Kunde selbst antippt und wofür er den Schlüssel hat. Es gibt keine Zuordnung über
// Telefonnummer oder E-Mail-Adresse: Beide sind ungeprüft, Fremde könnten sonst Adressen anderer Kunden sehen.
// Per POST, damit die Schlüssel nicht in Adressen und Protokollen landen.
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { db } from "../../db/index.js";
import { orderOwners, orders, reviews } from "../../db/schema.js";
import { bearer, customerId, json } from "../lib/manager.mts";
import { claim } from "../lib/orders.mts";

const PAGE = 20;
const cols = {
  id: orders.id, token: orders.token, status: orders.status, mode: orders.mode, items: orders.items, totalCents: orders.totalCents,
  wantedAt: orders.wantedAt, readyAt: orders.readyAt, createdAt: orders.createdAt, owner: orderOwners.customerId, reviewed: reviews.orderId,
};
const query = () => db.select(cols).from(orders)
  .leftJoin(orderOwners, eq(orderOwners.orderId, orders.id)).leftJoin(reviews, eq(reviews.orderId, orders.id)).$dynamic();
type Row = Awaited<ReturnType<typeof query>>[number];
// Nur was die Liste zeigt: ohne Name, Telefonnummer und Adresse
const view = ({ owner, items, reviewed, ...o }: Row) => ({
  ...o, linked: !!owner, reviewed: reviewed !== null,
  items: (items as any[]).map((x) => ({ qty: x.qty, name: x.name, size: x.size })),
});

export default async (req: Request, context: any) => {
  try {
    const body: any = await req.json().catch(() => null);
    const tokens: string[] = [...new Set<string>((Array.isArray(body?.tokens) ? body.tokens : []).filter((t: any) => typeof t === "string" && /^[0-9a-f]{40}$/.test(t)))].slice(0, 10);

    if (context.params?.action === "claim") {
      const me = await customerId(req);
      if (!me) return json(401, { error: "SESSION_REQUIRED", message: "Bitte melde dich an." });
      const rows = tokens.length ? await db.select({ id: orders.id }).from(orders).where(inArray(orders.token, tokens)) : [];
      if (!rows.length) return json(404, { error: "NOT_FOUND", message: "Diese Bestellung gibt es nicht." });
      const mine = await Promise.all(rows.map((r) => claim(r.id, me, "import")));
      if (!mine.some(Boolean)) return json(409, { error: "TAKEN", message: "Diese Bestellung gehört schon zu einem anderen Konto." });
      return json(200, { claimed: rows.filter((_, i) => mine[i]).map((r) => r.id) });
    }
    if (context.params?.action) return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });

    // Ist die Anmeldung gerade nicht prüfbar, bleiben wenigstens die Bestellungen dieses Geräts sichtbar
    let me: string | null = null, accountError: string | null = null;
    try { me = await customerId(req); if (!me && bearer(req)) accountError = "SESSION"; }
    catch (e: any) { console.error("my-orders auth", e?.message); accountError = "UNAVAILABLE"; }
    const before = Number.isInteger(body?.before) ? body.before : 0;
    const [acc, dev] = await Promise.all([
      me ? query().where(and(eq(orderOwners.customerId, me), before ? lt(orders.id, before) : undefined)).orderBy(desc(orders.id)).limit(PAGE + 1) : [],
      tokens.length ? query().where(inArray(orders.token, tokens)).orderBy(desc(orders.id)) : [],
    ]);
    return json(200, {
      account: me ? acc.slice(0, PAGE).map(view) : null, more: acc.length > PAGE, accountError,
      device: dev.filter((o) => !me || o.owner !== me).map(view),
    });
  } catch (e) {
    console.error("my-orders", e);
    return json(502, { error: "UNAVAILABLE", message: "Deine Bestellungen sind gerade nicht erreichbar." });
  }
};

export const config = {
  path: ["/api/my-orders", "/api/my-orders/:action"], method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 40, aggregateBy: ["ip", "domain"] },
};
