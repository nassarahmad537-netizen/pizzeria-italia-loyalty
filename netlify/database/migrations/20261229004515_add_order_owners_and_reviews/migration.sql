CREATE TABLE "order_owners" (
	"order_id" integer PRIMARY KEY,
	"customer_id" text NOT NULL,
	"via" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_owners_via_check" CHECK ("via" in ('checkout','import'))
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"order_id" integer PRIMARY KEY,
	"stars" integer,
	"comment" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_status_check" CHECK ("status" in ('pending','approved','hidden','deleted')),
	CONSTRAINT "reviews_stars_check" CHECK (case when "status" = 'deleted' then "stars" is null and "comment" = '' and "name" = '' else "stars" is not null and "stars" between 1 and 5 end)
);
--> statement-breakpoint
CREATE INDEX "order_owners_customer_idx" ON "order_owners" ("customer_id");--> statement-breakpoint
CREATE INDEX "reviews_status_idx" ON "reviews" ("status","created_at");--> statement-breakpoint
ALTER TABLE "order_owners" ADD CONSTRAINT "order_owners_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");