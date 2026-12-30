// Pizzeria Italia – nächtliches Aufräumen im Fahrersystem (Fristen wie in fahrer-datenschutz.html)
//
// - nicht abgeschickte Bewerbungen samt Dokumenten nach einem Tag
// - abgelehnte Bewerbungen nach sechs Monaten
// - Kundendaten von Hand angelegter Lieferaufträge 30 Tage nach Abschluss
// - abgelaufene Sitzungen und Links
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { deliveries, driverDocuments, drivers, driverSessions, driverTokens } from "../../db/driver-schema.js";
import { documents, erase, log } from "../lib/drivers.mts";

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

export default async (_req: Request, context: any) => {
  const drafts = await db.select({ id: drivers.id }).from(drivers).where(and(eq(drivers.status, "draft"), lt(drivers.createdAt, ago(1))));
  for (const { id } of drafts) {
    for (const d of await db.select().from(driverDocuments).where(eq(driverDocuments.driverId, id))) await documents(context).delete(d.blobKey);
    await db.delete(driverDocuments).where(eq(driverDocuments.driverId, id));
    await db.delete(drivers).where(and(eq(drivers.id, id), eq(drivers.status, "draft")));
  }
  const rejected = await db.select({ id: drivers.id }).from(drivers).where(and(eq(drivers.status, "rejected"), lt(drivers.decidedAt, ago(180))));
  for (const { id } of rejected) {
    await erase(id, context);
    await log(db, { actor: "system", driverId: id, action: "erased", text: "sechs Monate nach der Ablehnung" });
  }
  const jobs = await db.update(deliveries).set({ contact: {} }).where(and(sql`${deliveries.contact} <> '{}'::jsonb`, inArray(deliveries.status, ["delivered", "cancelled"]),
    or(lt(deliveries.deliveredAt, ago(30)), lt(deliveries.cancelledAt, ago(30))))).returning({ id: deliveries.id });
  await db.delete(driverSessions).where(lt(driverSessions.expiresAt, new Date()));
  await db.delete(driverTokens).where(lt(driverTokens.expiresAt, new Date()));
  console.log(`Aufgeräumt: ${drafts.length} Entwürfe, ${rejected.length} Ablehnungen, ${jobs.length} Kundendaten`);
};

export const config = { schedule: "17 2 * * *" };
