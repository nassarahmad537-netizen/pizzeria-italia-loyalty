CREATE TABLE "menu_categories" (
	"id" serial PRIMARY KEY,
	"name" text NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"position" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_extras" (
	"id" serial PRIMARY KEY,
	"category_id" integer NOT NULL,
	"size_id" integer,
	"label" text NOT NULL,
	"per_item" boolean NOT NULL,
	"cents" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "menu_extras_cents_check" CHECK ("cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "menu_prices" (
	"id" serial PRIMARY KEY,
	"product_id" integer NOT NULL,
	"size_id" integer,
	"cents" integer NOT NULL,
	CONSTRAINT "menu_prices_cents_check" CHECK ("cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "menu_products" (
	"id" serial PRIMARY KEY,
	"category_id" integer NOT NULL,
	"number" text DEFAULT '' NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"review_note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_sizes" (
	"id" serial PRIMARY KEY,
	"category_id" integer NOT NULL,
	"label" text NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "menu_extras_category_idx" ON "menu_extras" ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_prices_product_size_key" ON "menu_prices" ("product_id",coalesce("size_id", 0));--> statement-breakpoint
CREATE INDEX "menu_products_category_idx" ON "menu_products" ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_products_number_key" ON "menu_products" ("number") WHERE "number" <> '';--> statement-breakpoint
CREATE INDEX "menu_sizes_category_idx" ON "menu_sizes" ("category_id");--> statement-breakpoint
ALTER TABLE "menu_extras" ADD CONSTRAINT "menu_extras_category_id_menu_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "menu_categories"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "menu_extras" ADD CONSTRAINT "menu_extras_size_id_menu_sizes_id_fkey" FOREIGN KEY ("size_id") REFERENCES "menu_sizes"("id");--> statement-breakpoint
ALTER TABLE "menu_prices" ADD CONSTRAINT "menu_prices_product_id_menu_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "menu_products"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "menu_prices" ADD CONSTRAINT "menu_prices_size_id_menu_sizes_id_fkey" FOREIGN KEY ("size_id") REFERENCES "menu_sizes"("id");--> statement-breakpoint
ALTER TABLE "menu_products" ADD CONSTRAINT "menu_products_category_id_menu_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "menu_categories"("id");--> statement-breakpoint
ALTER TABLE "menu_sizes" ADD CONSTRAINT "menu_sizes_category_id_menu_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "menu_categories"("id") ON DELETE CASCADE;