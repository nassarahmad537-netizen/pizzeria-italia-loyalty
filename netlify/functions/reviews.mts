// Pizzeria Italia – Bewertungen (abgeben: POST /api/orders/:token/review in orders.mts)
//
// GET    /api/reviews                  öffentlich: Durchschnitt, Anzahl und die drei neuesten freigegebenen Bewertungen
// GET    /api/admin/reviews            Manager: alle, mit status, stars, from, to (JJJJ-MM-TT) und n (Anzahl)
// GET    /api/admin/reviews?count=1    Manager: nur die Zahl der offenen Bewertungen
// PUT    /api/admin/reviews/:id        Manager: {status: "approved" | "hidden"}; id = Bestellnummer
// DELETE /api/admin/reviews/:id        Manager: Sterne, Kommentar und Name endgültig entfernen
import { and, desc, eq, gte, lt, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { orders, reviews } from "../../db/schema.js";
import { denyUnlessManager, json } from "../lib/manager.mts";

const num = (q: any) => sql<number>`${q}::int`;
// Wird eine Bestellung später storniert, zählt ihre Bewertung öffentlich nicht mehr
const PUBLIC = and(eq(reviews.status, "approved"), eq(orders.status, "completed"));
const average = sql<number | null>`avg(${reviews.stars}) filter (where ${PUBLIC})::float`;
const day = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") && !Number.isNaN(Date.parse(v!)) ? v! : null);
const berlin = (d: string, plus = 0) => sql`((${d}::date + ${plus}::int)::timestamp at time zone 'Europe/Berlin')`;

async function open() {
  const [latest, [sum]] = await Promise.all([
    db.select({ stars: reviews.stars, comment: reviews.comment, name: reviews.name, at: reviews.createdAt }).from(reviews)
      .innerJoin(orders, eq(orders.id, reviews.orderId)).where(PUBLIC).orderBy(desc(reviews.createdAt), desc(reviews.orderId)).limit(3),
    db.select({ avg: average, count: num(sql`count(*) filter (where ${PUBLIC})`) }).from(reviews).innerJoin(orders, eq(orders.id, reviews.orderId)),
  ]);
  const res = json(200, { avg: sum.avg, count: sum.count, latest });
  // Eine Minute im CDN: spart Aufrufe, Ausblenden wirkt trotzdem schnell
  res.headers.set("cache-control", "public, max-age=0, must-revalidate");
  res.headers.set("netlify-cdn-cache-control", "public, s-maxage=60");
  return res;
}

async function admin(q: URLSearchParams) {
  const pending = num(sql`count(*) filter (where ${reviews.status} = 'pending')`);
  if (q.get("count") === "1") return json(200, { pending: (await db.select({ n: pending }).from(reviews))[0].n });
  const status = q.get("status") || "", stars = Number(q.get("stars")) || 0, from = day(q.get("from")), to = day(q.get("to"));
  const n = Math.min(300, Math.max(1, Number(q.get("n")) || 30));
  const [rows, [stats]] = await Promise.all([
    db.select({
      id: reviews.orderId, stars: reviews.stars, comment: reviews.comment, name: reviews.name, status: reviews.status, at: reviews.createdAt,
      customer: orders.name, orderStatus: orders.status, orderedAt: orders.createdAt,
    }).from(reviews).innerJoin(orders, eq(orders.id, reviews.orderId)).where(and(
      ne(reviews.status, "deleted"),
      ["pending", "approved", "hidden"].includes(status) ? eq(reviews.status, status) : undefined,
      stars >= 1 && stars <= 5 ? eq(reviews.stars, stars) : undefined,
      from ? gte(reviews.createdAt, berlin(from)) : undefined, to ? lt(reviews.createdAt, berlin(to, 1)) : undefined,
    )).orderBy(desc(reviews.createdAt), desc(reviews.orderId)).limit(n + 1),
    db.select({
      avg: average, shown: num(sql`count(*) filter (where ${PUBLIC})`), total: num(sql`count(*)`), pending,
      avgAll: sql<number | null>`avg(${reviews.stars})::float`,
      dist: sql<number[]>`json_build_array(${sql.join([1, 2, 3, 4, 5].map((s) => sql`count(*) filter (where ${reviews.stars} = ${s})`), sql`, `)})`,
    }).from(reviews).innerJoin(orders, eq(orders.id, reviews.orderId)).where(ne(reviews.status, "deleted")),
  ]);
  return json(200, { reviews: rows.slice(0, n), more: rows.length > n, stats });
}

export default async (req: Request, context: any) => {
  try {
    const url = new URL(req.url), isAdmin = url.pathname.startsWith("/api/admin/");
    if (!isAdmin) return req.method === "GET" ? await open() : json(405, { error: "METHOD", message: "Nicht möglich." });
    const denied = await denyUnlessManager(req);
    if (denied) return denied;
    const raw = context.params?.id;
    if (req.method === "GET" && !raw) return await admin(url.searchParams);
    if (!/^\d{1,9}$/.test(raw || "") || req.method === "GET") return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });

    let set: Partial<typeof reviews.$inferInsert>;
    if (req.method === "DELETE") set = { status: "deleted", stars: null, comment: "", name: "" };
    else {
      const to = (await req.json().catch(() => null) as any)?.status;
      if (!["approved", "hidden"].includes(to)) return json(400, { error: "INVALID", message: "Unbekannte Aktion." });
      set = { status: to };
    }
    const done = await db.update(reviews).set({ ...set, updatedAt: new Date() })
      .where(and(eq(reviews.orderId, Number(raw)), ne(reviews.status, "deleted"))).returning({ id: reviews.orderId });
    return done.length ? json(200, { ok: true }) : json(404, { error: "NOT_FOUND", message: "Diese Bewertung gibt es nicht mehr." });
  } catch (e) {
    console.error("reviews", e);
    return json(502, { error: "UNAVAILABLE", message: "Die Bewertungen sind gerade nicht erreichbar. Bitte gleich noch einmal versuchen." });
  }
};

export const config = { path: ["/api/reviews", "/api/admin/reviews", "/api/admin/reviews/:id"], method: ["GET", "PUT", "DELETE"] };
