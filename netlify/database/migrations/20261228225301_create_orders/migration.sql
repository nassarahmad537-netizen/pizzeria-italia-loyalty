CREATE SEQUENCE "public"."invoice_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" serial PRIMARY KEY,
	"number" text NOT NULL UNIQUE,
	"request_id" text UNIQUE,
	"source" text NOT NULL,
	"order_id" integer UNIQUE,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"stamped" boolean DEFAULT false NOT NULL,
	"staff_id" text,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "invoices_source_check" CHECK ("source" in ('scan','order')),
	CONSTRAINT "invoices_status_check" CHECK ("status" in ('open','confirmed','cancelled','rejected')),
	CONSTRAINT "invoices_amount_check" CHECK ("amount_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_config" (
	"key" text PRIMARY KEY,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_events" (
	"id" serial PRIMARY KEY,
	"order_id" integer NOT NULL,
	"status" text NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"notice" text DEFAULT 'skip' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY,
	"token" text NOT NULL UNIQUE,
	"request_id" text NOT NULL UNIQUE,
	"mode" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"street" text DEFAULT '' NOT NULL,
	"zone" text DEFAULT '' NOT NULL,
	"plz" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"items" jsonb NOT NULL,
	"goods_cents" integer NOT NULL,
	"fee_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"wanted_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"reason" text DEFAULT '' NOT NULL,
	"push" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_mode_check" CHECK ("mode" in ('pickup','delivery')),
	CONSTRAINT "orders_status_check" CHECK ("status" in ('new','confirmed','preparing','ready','on_the_way','completed','cancelled')),
	CONSTRAINT "orders_total_check" CHECK ("total_cents" = "goods_cents" + "fee_cents" and "goods_cents" >= 0 and "fee_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "staff_devices" (
	"endpoint" text PRIMARY KEY,
	"subscription" jsonb NOT NULL,
	"staff_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "invoices_created_idx" ON "invoices" ("created_at");--> statement-breakpoint
CREATE INDEX "order_events_order_idx" ON "order_events" ("order_id");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" ("status");--> statement-breakpoint
CREATE INDEX "orders_created_idx" ON "orders" ("created_at");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");