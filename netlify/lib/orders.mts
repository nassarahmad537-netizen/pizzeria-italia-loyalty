// Gemeinsames für die Bestell-Schnittstellen: Einzelwerte, Ansichten, Rechnungsnummern.
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { orderConfig, orderEvents, orders } from "../../db/schema.js";

export type Order = typeof orders.$inferSelect;
export const isLive = (context: any) => context?.deploy?.context === "production";

export async function getConfig(key: string): Promise<any> {
  const [row] = await db.select().from(orderConfig).where(eq(orderConfig.key, key));
  return row?.value ?? null;
}
export const setConfig = (key: string, value: any) =>
  db.insert(orderConfig).values({ key, value }).onConflictDoUpdate({ target: orderConfig.key, set: { value } });

// Auf der echten Seite ist die Bestellannahme aus, bis das Restaurant sie einschaltet. Vorschauen sind zum Testen offen.
export async function orderingOpen(context: any) {
  const v = await getConfig("ordering");
  return v ? v.open === true : !isLive(context);
}

// Fortlaufende Nummer aus der Datenbank, zum Beispiel PI-2026-000042. Zwei gleichzeitige Käufe bekommen nie dieselbe.
// Vorschauen haben eine eigene Datenbank, teilen sich aber Supabase mit der echten Seite: Ihre Nummern
// beginnen deshalb mit TEST und können echte Rechnungsnummern nie blockieren.
export const nextNumber = (live: boolean) => {
  const prefix = live ? "PI-" : `TEST-${crypto.randomUUID().slice(0, 4)}-`;
  return sql<string>`(select ${prefix}::text || to_char(now() at time zone 'Europe/Berlin', 'YYYY') || '-' || lpad(n::text, greatest(6, length(n::text)), '0') from nextval('invoice_number_seq') as n)`;
};

export const eventsOf = (id: number) =>
  db.select().from(orderEvents).where(eq(orderEvents.orderId, id)).orderBy(orderEvents.id);

// Was der Kunde mit seinem geheimen Link sieht: keine Telefonnummer, keine E-Mail-Adresse
export async function customerView(o: Order, invoice: string | null) {
  return {
    id: o.id, status: o.status, mode: o.mode, items: o.items, goodsCents: o.goodsCents, feeCents: o.feeCents, totalCents: o.totalCents,
    street: o.street, zone: o.zone, plz: o.plz, note: o.note, wantedAt: o.wantedAt, readyAt: o.readyAt, reason: o.reason,
    createdAt: o.createdAt, invoice, push: !!o.push,
    events: (await eventsOf(o.id)).map((e) => ({ status: e.status, at: e.at })),
  };
}
