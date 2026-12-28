-- Textkorrekturen der Speisekarte, vom Betreiber bestätigt (nur Nr. 82 und Nr. 152, keine Preise).
UPDATE "menu_products" SET "name" = 'Kebab-Rollo', "review_note" = NULL, "updated_at" = now()
WHERE "number" = '82' AND "name" = 'Kebab Kebab-Rollo';
--> statement-breakpoint
UPDATE "menu_products" SET "description" = 'mit Broccoli, Gorgonzola[g] und Sahnesauce[g]', "review_note" = NULL, "updated_at" = now()
WHERE "number" = '152' AND "description" = 'mit Gorgonzola[g] und Sahnesauce[g]';
