// Pizzeria Italia – Fahrer-Zugang, unabhängig vom Kunden-Login
//
// POST   /api/driver/session    {email, password}   anmelden (Sitzung als HttpOnly-Cookie, nur für /api/driver)
// DELETE /api/driver/session                        abmelden
// POST   /api/driver/forgot     {email}             Link zum Zurücksetzen per E-Mail; die Antwort ist immer gleich
// POST   /api/driver/password   {token, password}   Passwort mit Einmal-Link festlegen und anmelden
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { drivers, driverSessions, driverTokens } from "../../db/driver-schema.js";
import D from "../../driver.js";
import { answer, body, checkHash, clearCookie, closeSession, hashPassword, http, later, log, mailDriver, openSession, passwordLink, sha } from "../lib/drivers.mts";
import { json } from "../lib/manager.mts";

const withCookie = (r: Response, value: string) => { r.headers.append("set-cookie", value); return r; };
const TRIES = 10, LOCK = 15, RESET = 60; // Fehlversuche bis zur Sperre, Sperre und Gültigkeit des Links in Minuten

export default (req: Request, context: any) => answer("driver-login", req, async () => {
  const action = new URL(req.url).pathname.split("/")[3];
  if (req.method === "DELETE" && action === "session") {
    await closeSession(req);
    return withCookie(json(200, { ok: true }), clearCookie());
  }
  if (req.method !== "POST") return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
  const raw = await body(req, 2000);
  const find = async () => (await db.select().from(drivers).where(and(sql`lower(${drivers.email}) = ${D.clean(raw.email).toLowerCase()}`, eq(drivers.status, "active"))))[0];

  if (action === "session") {
    const me = await find(), locked = !!me?.lockedUntil && me.lockedUntil > new Date();
    const ok = await checkHash(String(raw.password ?? "").slice(0, 200), locked ? null : me?.passwordHash);
    if (!ok) {
      if (me && !locked) {
        const [r] = await db.update(drivers).set({ failedLogins: sql`${drivers.failedLogins} + 1` }).where(eq(drivers.id, me.id)).returning({ n: drivers.failedLogins });
        if (r.n >= TRIES) {
          await db.update(drivers).set({ failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK * 60_000) }).where(eq(drivers.id, me.id));
          await log(db, { actor: "system", driverId: me.id, action: "locked", text: `${TRIES} falsche Passwörter, Anmeldung für ${LOCK} Minuten gesperrt` });
        }
      }
      throw http(401, "LOGIN_FAILED", "E-Mail-Adresse oder Passwort ist falsch. Nach mehreren Fehlversuchen ist die Anmeldung für 15 Minuten gesperrt.");
    }
    await db.update(drivers).set({ failedLogins: 0, lockedUntil: null }).where(eq(drivers.id, me!.id));
    return withCookie(json(200, { ok: true }), await openSession(db, me!.id));
  }

  if (action === "forgot") {
    const origin = new URL(req.url).origin;
    later(context, (async () => {
      const me = await find();
      if (!me) return;
      // Höchstens alle zwei Minuten eine E-Mail
      const [recent] = await db.select({ h: driverTokens.hash }).from(driverTokens).where(and(eq(driverTokens.driverId, me.id),
        gt(driverTokens.expiresAt, new Date(Date.now() + (RESET - 2) * 60_000)), lt(driverTokens.expiresAt, new Date(Date.now() + RESET * 60_000))));
      if (recent) return;
      const link = await passwordLink(db, me.id, origin, RESET);
      await mailDriver(me.email, { title: "Neues Passwort für den Fahrerbereich", lines: ["Über den Button legst du ein neues Passwort fest. Der Link gilt eine Stunde.", "Hast du das nicht angefordert, kannst du diese E-Mail ignorieren."], button: ["Passwort festlegen", link], key: `${me.id}-reset-${Date.now()}` });
    })());
    return json(200, { ok: true });
  }

  if (action === "password") {
    const password = D.checkPassword(raw.password), hash = sha(String(raw.token ?? "")), stored = await hashPassword(password);
    const set = await db.transaction(async (tx) => {
      const [t] = await tx.delete(driverTokens).where(and(eq(driverTokens.hash, hash), gt(driverTokens.expiresAt, new Date()))).returning();
      const [me] = t ? await tx.update(drivers).set({ passwordHash: stored, failedLogins: 0, lockedUntil: null }).where(and(eq(drivers.id, t.driverId), eq(drivers.status, "active"))).returning({ id: drivers.id }) : [];
      if (!me) throw http(410, "LINK_EXPIRED", "Dieser Link ist abgelaufen oder schon benutzt. Fordere unter „Passwort vergessen“ einen neuen an.");
      await tx.delete(driverTokens).where(eq(driverTokens.driverId, me.id));
      await tx.delete(driverSessions).where(eq(driverSessions.driverId, me.id)); // auf allen Geräten neu anmelden
      await log(tx, { actor: "driver", driverId: me.id, action: "password" });
      return openSession(tx, me.id);
    });
    return withCookie(json(200, { ok: true }), set);
  }
  return json(404, { error: "NOT_FOUND", message: "Nicht gefunden." });
});

export const config = {
  path: ["/api/driver/session", "/api/driver/forgot", "/api/driver/password"], method: ["POST", "DELETE"],
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
