CREATE TABLE "deliveries" (
	"id" serial PRIMARY KEY,
	"order_id" integer,
	"status" text DEFAULT 'open' NOT NULL,
	"zone" text NOT NULL,
	"plz" text DEFAULT '' NOT NULL,
	"contact" jsonb,
	"collect_cents" integer DEFAULT 0 NOT NULL,
	"due_at" timestamp with time zone,
	"meters" integer,
	"pay_cents" integer,
	"to_all" boolean DEFAULT false NOT NULL,
	"driver_id" integer,
	"reason" text DEFAULT '' NOT NULL,
	"payout_id" integer,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"picked_up_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "deliveries_status_check" CHECK ("status" in ('open','searching','accepted','picked_up','delivered','cancelled')),
	CONSTRAINT "deliveries_driver_check" CHECK (case when "status" in ('accepted','picked_up','delivered') then "driver_id" is not null when "status" in ('open','searching') then "driver_id" is null else true end),
	CONSTRAINT "deliveries_offer_check" CHECK ("status" in ('open','cancelled') or ("meters" is not null and "pay_cents" is not null)),
	CONSTRAINT "deliveries_source_check" CHECK (("order_id" is null) <> ("contact" is null)),
	CONSTRAINT "deliveries_amount_check" CHECK ("collect_cents" >= 0 and coalesce("pay_cents", 0) >= 0 and coalesce("meters", 0) >= 0),
	CONSTRAINT "deliveries_payout_check" CHECK ("payout_id" is null or "status" = 'delivered')
);
--> statement-breakpoint
CREATE TABLE "delivery_offers" (
	"delivery_id" integer NOT NULL,
	"driver_id" integer NOT NULL,
	"status" text DEFAULT 'offered' NOT NULL,
	"offered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	CONSTRAINT "delivery_offers_status_check" CHECK ("status" in ('offered','accepted','declined','withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "driver_config" (
	"key" text PRIMARY KEY,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "driver_devices" (
	"endpoint" text PRIMARY KEY,
	"driver_id" integer NOT NULL,
	"subscription" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "driver_documents" (
	"id" serial PRIMARY KEY,
	"driver_id" integer NOT NULL,
	"kind" text NOT NULL,
	"blob_key" text NOT NULL,
	"type" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "driver_documents_kind_check" CHECK ("kind" in ('license_front','license_back','vehicle','insurance'))
);
--> statement-breakpoint
CREATE TABLE "driver_log" (
	"id" serial PRIMARY KEY,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"staff_id" text,
	"driver_id" integer,
	"delivery_id" integer,
	"action" text NOT NULL,
	"text" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "driver_payouts" (
	"id" serial PRIMARY KEY,
	"driver_id" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"method" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"paid_on" date NOT NULL,
	"staff_id" text NOT NULL,
	"void_reason" text,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "driver_payouts_method_check" CHECK ("method" in ('cash','transfer')),
	CONSTRAINT "driver_payouts_amount_check" CHECK ("amount_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "driver_sessions" (
	"hash" text PRIMARY KEY,
	"driver_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "driver_tokens" (
	"hash" text PRIMARY KEY,
	"driver_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drivers" (
	"id" serial PRIMARY KEY,
	"status" text DEFAULT 'draft' NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"street" text NOT NULL,
	"plz" text NOT NULL,
	"city" text NOT NULL,
	"vehicle" text NOT NULL,
	"upload_hash" text,
	"terms_version" text NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"online" boolean DEFAULT false NOT NULL,
	"online_at" timestamp with time zone,
	"password_hash" text,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drivers_status_check" CHECK ("status" in ('draft','pending','active','inactive','rejected','erased')),
	CONSTRAINT "drivers_vehicle_check" CHECK ("vehicle" in ('car','scooter','bike')),
	CONSTRAINT "drivers_online_check" CHECK (not "online" or ("status" = 'active' and "online_at" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_order_key" ON "deliveries" ("order_id") WHERE "status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "deliveries_status_idx" ON "deliveries" ("status");--> statement-breakpoint
CREATE INDEX "deliveries_driver_idx" ON "deliveries" ("driver_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_offers_key" ON "delivery_offers" ("delivery_id","driver_id");--> statement-breakpoint
CREATE INDEX "delivery_offers_driver_idx" ON "delivery_offers" ("driver_id","status");--> statement-breakpoint
CREATE INDEX "driver_devices_driver_idx" ON "driver_devices" ("driver_id");--> statement-breakpoint
CREATE UNIQUE INDEX "driver_documents_kind_key" ON "driver_documents" ("driver_id","kind");--> statement-breakpoint
CREATE INDEX "driver_log_driver_idx" ON "driver_log" ("driver_id","id");--> statement-breakpoint
CREATE INDEX "driver_log_delivery_idx" ON "driver_log" ("delivery_id","id");--> statement-breakpoint
CREATE INDEX "driver_payouts_driver_idx" ON "driver_payouts" ("driver_id");--> statement-breakpoint
CREATE INDEX "driver_sessions_driver_idx" ON "driver_sessions" ("driver_id");--> statement-breakpoint
CREATE INDEX "driver_tokens_driver_idx" ON "driver_tokens" ("driver_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drivers_email_key" ON "drivers" (lower("email")) WHERE "status" in ('pending','active','inactive');--> statement-breakpoint
CREATE INDEX "drivers_status_idx" ON "drivers" ("status");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_payout_id_driver_payouts_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "driver_payouts"("id");--> statement-breakpoint
ALTER TABLE "delivery_offers" ADD CONSTRAINT "delivery_offers_delivery_id_deliveries_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id");--> statement-breakpoint
ALTER TABLE "delivery_offers" ADD CONSTRAINT "delivery_offers_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");--> statement-breakpoint
ALTER TABLE "driver_devices" ADD CONSTRAINT "driver_devices_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");--> statement-breakpoint
ALTER TABLE "driver_documents" ADD CONSTRAINT "driver_documents_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");--> statement-breakpoint
ALTER TABLE "driver_payouts" ADD CONSTRAINT "driver_payouts_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");--> statement-breakpoint
ALTER TABLE "driver_sessions" ADD CONSTRAINT "driver_sessions_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");--> statement-breakpoint
ALTER TABLE "driver_tokens" ADD CONSTRAINT "driver_tokens_driver_id_drivers_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id");