// Fahrer- und Liefersystem. Eigenständige Tabellen neben Speisekarte und Bestellungen (schema.ts):
// Nichts hier verweist per Fremdschlüssel auf bestehende Tabellen, und keine bestehende Tabelle wird verändert.
// Kundenkonten, Treuekarten und Stempel liegen in Supabase und kommen hier nicht vor.
// Beträge in Cent, Entfernungen in Metern.
import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Bewerbung und Fahrer sind dieselbe Zeile. status:
// draft = Unterlagen werden noch hochgeladen (nie im Admin-Panel sichtbar), pending = Ausstehend, active = zugelassen,
// inactive = deaktiviert, rejected = abgelehnt, erased = personenbezogene Daten und Dokumente gelöscht
export const drivers = pgTable("drivers", {
  id: serial().primaryKey(),
  status: text().notNull().default("draft"),
  name: text().notNull(),
  phone: text().notNull(),
  email: text().notNull(),
  street: text().notNull(),
  plz: text().notNull(),
  city: text().notNull(),
  vehicle: text().notNull(),
  uploadHash: text("upload_hash"), // Prüfwert des Schlüssels zum Hochladen, nur im Entwurf
  termsVersion: text("terms_version").notNull(), // Fassung der Vertragsbedingungen, der zugestimmt wurde
  consentAt: at("consent_at").notNull(),
  note: text().notNull().default(""), // interne Notiz der Administration
  online: boolean().notNull().default(false),
  onlineAt: at("online_at"), // nach 12 Stunden gilt der Fahrer von selbst als offline
  passwordHash: text("password_hash"),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: at("locked_until"),
  lastSeenAt: at("last_seen_at"),
  submittedAt: at("submitted_at"),
  decidedAt: at("decided_at"),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  // Eine offene Bewerbung oder ein Zugang je E-Mail-Adresse. Abgelehnte dürfen sich neu bewerben.
  uniqueIndex("drivers_email_key").on(sql`lower(${t.email})`).where(sql`${t.status} in ('pending','active','inactive')`),
  index("drivers_status_idx").on(t.status),
  check("drivers_status_check", sql`${t.status} in ('draft','pending','active','inactive','rejected','erased')`),
  check("drivers_vehicle_check", sql`${t.vehicle} in ('car','scooter','bike')`),
  check("drivers_online_check", sql`not ${t.online} or (${t.status} = 'active' and ${t.onlineAt} is not null)`),
]);

// Die Datei selbst liegt in Netlify Blobs unter blobKey und ist nur über die geprüfte Schnittstelle erreichbar
export const driverDocuments = pgTable("driver_documents", {
  id: serial().primaryKey(),
  driverId: integer("driver_id").notNull().references(() => drivers.id),
  kind: text().notNull(),
  blobKey: text("blob_key").notNull(),
  type: text().notNull(),
  bytes: integer().notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("driver_documents_kind_key").on(t.driverId, t.kind),
  check("driver_documents_kind_check", sql`${t.kind} in ('license_front','license_back','vehicle','insurance')`),
]);

// Einmal-Links zum Festlegen des Passworts. Gespeichert wird nur der Prüfwert.
export const driverTokens = pgTable("driver_tokens", {
  hash: text().primaryKey(),
  driverId: integer("driver_id").notNull().references(() => drivers.id),
  expiresAt: at("expires_at").notNull(),
}, (t) => [index("driver_tokens_driver_idx").on(t.driverId)]);

export const driverSessions = pgTable("driver_sessions", {
  hash: text().primaryKey(),
  driverId: integer("driver_id").notNull().references(() => drivers.id),
  expiresAt: at("expires_at").notNull(),
}, (t) => [index("driver_sessions_driver_idx").on(t.driverId)]);

export const driverDevices = pgTable("driver_devices", {
  endpoint: text().primaryKey(),
  driverId: integer("driver_id").notNull().references(() => drivers.id),
  subscription: jsonb().notNull(),
}, (t) => [index("driver_devices_driver_idx").on(t.driverId)]);

// Einzelwerte: "pay" (Vergütung), "terms" (Vertragsbedingungen)
export const driverConfig = pgTable("driver_config", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
});

// Dokumentierte Zahlungen. Falsch erfasste werden storniert, nie gelöscht.
export const driverPayouts = pgTable("driver_payouts", {
  id: serial().primaryKey(),
  driverId: integer("driver_id").notNull().references(() => drivers.id),
  amountCents: integer("amount_cents").notNull(),
  method: text().notNull(),
  note: text().notNull().default(""),
  paidOn: date("paid_on").notNull(),
  staffId: text("staff_id").notNull(),
  voidReason: text("void_reason"),
  voidedAt: at("voided_at"),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  index("driver_payouts_driver_idx").on(t.driverId),
  check("driver_payouts_method_check", sql`${t.method} in ('cash','transfer')`),
  check("driver_payouts_amount_check", sql`${t.amountCents} >= 0`),
]);

// Lieferaufträge. orderId ist nur die Nummer der Online-Bestellung: Name, Adresse und Telefon werden bei Bedarf
// lesend aus der Bestellung geholt und hier nicht kopiert. Die Bestellung selbst wird nie geändert.
// contact: Kundendaten eines von Hand angelegten Auftrags {name, phone, street, note}
// status: open = Offen, searching = Fahrer gesucht, accepted = Angenommen, picked_up = Abgeholt, delivered = Zugestellt, cancelled = Storniert
export const deliveries = pgTable("deliveries", {
  id: serial().primaryKey(),
  orderId: integer("order_id"),
  status: text().notNull().default("open"),
  zone: text().notNull(),
  plz: text().notNull().default(""),
  contact: jsonb(),
  collectCents: integer("collect_cents").notNull().default(0), // beim Kunden bar zu kassieren
  dueAt: at("due_at"),
  meters: integer(),
  payCents: integer("pay_cents"),
  toAll: boolean("to_all").notNull().default(false), // Anfrage geht an alle verfügbaren Fahrer, auch an später dazukommende
  driverId: integer("driver_id").references(() => drivers.id),
  reason: text().notNull().default(""),
  payoutId: integer("payout_id").references(() => driverPayouts.id),
  createdBy: text("created_by").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
  acceptedAt: at("accepted_at"),
  pickedUpAt: at("picked_up_at"),
  deliveredAt: at("delivered_at"),
  cancelledAt: at("cancelled_at"),
}, (t) => [
  uniqueIndex("deliveries_order_key").on(t.orderId).where(sql`${t.status} <> 'cancelled'`),
  index("deliveries_status_idx").on(t.status),
  index("deliveries_driver_idx").on(t.driverId, t.status),
  check("deliveries_status_check", sql`${t.status} in ('open','searching','accepted','picked_up','delivered','cancelled')`),
  // Angenommen, abgeholt oder zugestellt gibt es nur mit genau einem Fahrer, offen und gesucht nur ohne
  check("deliveries_driver_check", sql`case when ${t.status} in ('accepted','picked_up','delivered') then ${t.driverId} is not null when ${t.status} in ('open','searching') then ${t.driverId} is null else true end`),
  // Kein Angebot ohne Entfernung und Vergütung
  check("deliveries_offer_check", sql`${t.status} in ('open','cancelled') or (${t.meters} is not null and ${t.payCents} is not null)`),
  check("deliveries_source_check", sql`(${t.orderId} is null) <> (${t.contact} is null)`),
  check("deliveries_amount_check", sql`${t.collectCents} >= 0 and coalesce(${t.payCents}, 0) >= 0 and coalesce(${t.meters}, 0) >= 0`),
  check("deliveries_payout_check", sql`${t.payoutId} is null or ${t.status} = 'delivered'`),
]);

// Wer wurde gefragt und wie hat er geantwortet. withdrawn = Angebot zurückgezogen oder von jemand anderem angenommen
export const deliveryOffers = pgTable("delivery_offers", {
  deliveryId: integer("delivery_id").notNull().references(() => deliveries.id),
  driverId: integer("driver_id").notNull().references(() => drivers.id),
  status: text().notNull().default("offered"),
  offeredAt: at("offered_at").notNull().defaultNow(),
  answeredAt: at("answered_at"),
}, (t) => [
  uniqueIndex("delivery_offers_key").on(t.deliveryId, t.driverId),
  index("delivery_offers_driver_idx").on(t.driverId, t.status),
  check("delivery_offers_status_check", sql`${t.status} in ('offered','accepted','declined','withdrawn')`),
]);

// Protokoll aller wichtigen Änderungen. text enthält nie Namen, Adressen oder Telefonnummern.
export const driverLog = pgTable("driver_log", {
  id: serial().primaryKey(),
  at: at("at").notNull().defaultNow(),
  actor: text().notNull(), // staff, driver, applicant, system
  staffId: text("staff_id"),
  driverId: integer("driver_id"),
  deliveryId: integer("delivery_id"),
  action: text().notNull(),
  text: text().notNull().default(""),
}, (t) => [index("driver_log_driver_idx").on(t.driverId, t.id), index("driver_log_delivery_idx").on(t.deliveryId, t.id)]);
