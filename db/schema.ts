// Speisekarte. Eigene Datenbank (Netlify Database), getrennt von Supabase:
// Kundenkonten, Treuekarten, Stempel und QR-Codes liegen dort und werden hier nie berührt.
//
// Beträge in Cent. Zusatzstoffe und Allergene stehen im Text in eckigen Klammern: Salami[2,3,4].
// Für den Warenkorb: menu_prices.id steht für genau ein Produkt in genau einer Größe,
// menu_extras.id für einen Zusatzpreis. Beide IDs bleiben beim Bearbeiten gleich.
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgSequence, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const categories = pgTable("menu_categories", {
  id: serial().primaryKey(),
  name: text().notNull(),
  subtitle: text().notNull().default(""),
  note: text().notNull().default(""),
  position: integer().notNull(),
  active: boolean().notNull().default(true),
});

// Größen einer Kategorie (klein/groß). Ohne Eintrag hat jedes Produkt genau einen Preis.
export const sizes = pgTable("menu_sizes", {
  id: serial().primaryKey(),
  categoryId: integer("category_id").notNull().references(() => categories.id, { onDelete: "cascade" }),
  label: text().notNull(),
  position: integer().notNull(),
}, (t) => [index("menu_sizes_category_idx").on(t.categoryId)]);

// Reihenfolge = Nummer auf der Karte (siehe byNumber in menu.js)
export const products = pgTable("menu_products", {
  id: serial().primaryKey(),
  categoryId: integer("category_id").notNull().references(() => categories.id),
  number: text().notNull().default(""),
  name: text().notNull(),
  description: text().notNull().default(""),
  active: boolean().notNull().default(true),
  // Offene Frage an den Betreiber, nur im Admin-Panel sichtbar
  reviewNote: text("review_note"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("menu_products_category_idx").on(t.categoryId),
  uniqueIndex("menu_products_number_key").on(t.number).where(sql`${t.number} <> ''`),
]);

export const prices = pgTable("menu_prices", {
  id: serial().primaryKey(),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  sizeId: integer("size_id").references(() => sizes.id),
  cents: integer().notNull(),
}, (t) => [
  uniqueIndex("menu_prices_product_size_key").on(t.productId, sql`coalesce(${t.sizeId}, 0)`),
  check("menu_prices_cents_check", sql`${t.cents} >= 0`),
]);

// Zusatzpreise einer Kategorie. perItem: Preis je Zutat (mehrfach wählbar), sonst einmal je Gericht.
export const extras = pgTable("menu_extras", {
  id: serial().primaryKey(),
  categoryId: integer("category_id").notNull().references(() => categories.id, { onDelete: "cascade" }),
  sizeId: integer("size_id").references(() => sizes.id),
  label: text().notNull(),
  perItem: boolean("per_item").notNull(),
  cents: integer().notNull(),
  position: integer().notNull(),
}, (t) => [
  index("menu_extras_category_idx").on(t.categoryId),
  check("menu_extras_cents_check", sql`${t.cents} >= 0`),
]);

// ---- Bestellungen und Rechnungen ----
// Eigene Tabellen, ohne Verweis auf Supabase: Kundenkonten, Treuekarten und Stempel bleiben getrennt.

// items: Abbild der bestellten Gerichte mit Preisen zum Bestellzeitpunkt (siehe orderLine in order.js),
// damit spätere Änderungen an der Speisekarte alte Bestellungen nie verändern.
export const orders = pgTable("orders", {
  id: serial().primaryKey(),
  token: text().notNull().unique(), // geheimer Schlüssel der Statusseite des Kunden
  requestId: text("request_id").notNull().unique(), // verhindert doppelte Bestellungen bei erneutem Senden
  mode: text().notNull(),
  status: text().notNull().default("new"),
  name: text().notNull(),
  phone: text().notNull(),
  email: text().notNull().default(""),
  street: text().notNull().default(""),
  zone: text().notNull().default(""),
  plz: text().notNull().default(""),
  note: text().notNull().default(""),
  items: jsonb().notNull(),
  goodsCents: integer("goods_cents").notNull(),
  feeCents: integer("fee_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  wantedAt: timestamp("wanted_at", { withTimezone: true }), // null = so schnell wie möglich
  readyAt: timestamp("ready_at", { withTimezone: true }), // zugesagte Abhol- oder Lieferzeit
  reason: text().notNull().default(""), // Grund bei Ablehnung oder Stornierung
  push: jsonb(), // Push-Anmeldung des Kunden für diese Bestellung
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("orders_status_idx").on(t.status),
  index("orders_created_idx").on(t.createdAt),
  check("orders_mode_check", sql`${t.mode} in ('pickup','delivery')`),
  check("orders_status_check", sql`${t.status} in ('new','confirmed','preparing','ready','on_the_way','completed','cancelled')`),
  check("orders_total_check", sql`${t.totalCents} = ${t.goodsCents} + ${t.feeCents} and ${t.goodsCents} >= 0 and ${t.feeCents} >= 0`),
]);

// Verlauf. notice: Ergebnis der Kundennachricht (pending, sent, failed, none = kein Weg angegeben, skip = keine nötig)
export const orderEvents = pgTable("order_events", {
  id: serial().primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  status: text().notNull(),
  text: text().notNull().default(""),
  notice: text().notNull().default("skip"),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("order_events_order_idx").on(t.orderId)]);

export const invoiceSeq = pgSequence("invoice_number_seq", { startWith: 1 });

// Rechnungen ab der neuen Auswertungsperiode. Nichts wird gelöscht, nur der Status ändert sich:
// open = noch nicht kassiert, confirmed = Umsatz, cancelled = storniert, rejected = Stempel abgelehnt (kein Kauf)
export const invoices = pgTable("invoices", {
  id: serial().primaryKey(),
  number: text().notNull().unique(),
  requestId: text("request_id").unique(),
  source: text().notNull(),
  orderId: integer("order_id").unique().references(() => orders.id),
  amountCents: integer("amount_cents").notNull(),
  status: text().notNull().default("open"),
  stamped: boolean().notNull().default(false),
  staffId: text("staff_id"),
  reason: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, (t) => [
  index("invoices_created_idx").on(t.createdAt),
  check("invoices_source_check", sql`${t.source} in ('scan','order')`),
  check("invoices_status_check", sql`${t.status} in ('open','confirmed','cancelled','rejected')`),
  check("invoices_amount_check", sql`${t.amountCents} >= 0`),
]);

// Geräte des Restaurants, die bei neuen Bestellungen eine Push-Nachricht bekommen
export const staffDevices = pgTable("staff_devices", {
  endpoint: text().primaryKey(),
  subscription: jsonb().notNull(),
  staffId: text("staff_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Einzelwerte: "ordering" (Bestellannahme an/aus), "vapid" (Schlüsselpaar für Push)
export const orderConfig = pgTable("order_config", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
});

// ---- Kundenkonto und Bewertungen ----
// Beide Tabellen hängen nur an der Bestellung; orders und invoices bleiben unverändert.

// Zuordnung Bestellung -> Kundenkonto. customerId ist die Kontokennung aus Supabase (dort wird nur die Anmeldung geprüft).
// via: checkout = beim Bestellen angemeldet, import = vom Kunden selbst übernommen. Nie automatisch über Telefon oder E-Mail.
export const orderOwners = pgTable("order_owners", {
  orderId: integer("order_id").primaryKey().references(() => orders.id),
  customerId: text("customer_id").notNull(),
  via: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("order_owners_customer_idx").on(t.customerId),
  check("order_owners_via_check", sql`${t.via} in ('checkout','import')`),
]);

// Höchstens eine Bewertung je Bestellung. deleted: Inhalt entfernt, nur die Tatsache bleibt (keine zweite Bewertung)
export const reviews = pgTable("reviews", {
  orderId: integer("order_id").primaryKey().references(() => orders.id),
  stars: integer(),
  comment: text().notNull().default(""),
  name: text().notNull().default(""), // öffentlicher Name; leer = Anonym
  status: text().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("reviews_status_idx").on(t.status, t.createdAt),
  check("reviews_status_check", sql`${t.status} in ('pending','approved','hidden','deleted')`),
  check("reviews_stars_check", sql`case when ${t.status} = 'deleted' then ${t.stars} is null and ${t.comment} = '' and ${t.name} = '' else ${t.stars} is not null and ${t.stars} between 1 and 5 end`),
]);
